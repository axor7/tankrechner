package io.github.axor7.spritfair;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationListenerCompat;
import androidx.core.location.LocationManagerCompat;
import androidx.core.location.LocationRequestCompat;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Standort während der Fahrt. Läuft nur, nachdem die Person am Steuer dem Teilen zugestimmt hat, und nur, wenn sie an einem Fahrtag
 * zu Hause wegfährt (Departure) oder auf „Losfahren“ tippt. So lange steht die Mitteilung zur Fahrt da (RideNotice), mit „Beenden“.
 * Der Dienst speichert und sendet nichts: Er gibt den Standort an die unsichtbare Seite weiter (DrivePage), und js/live.js
 * entscheidet, wer ihn sehen darf.
 */
public class LocationShareService extends Service implements DrivePage.Host {

    interface Listener {
        /** Was die App gerade zeigen soll: { date, driver, title, text, stops } */
        void onView(JSONObject view);
        /** reason: „done“ (alle eingestiegen), „stopped“ (beendet), „waited“ (nicht losgefahren), „system“ (von Android), sonst siehe js/live.js */
        void onStopped(String reason);
    }

    private static final String WAITING = "Dein Standort wird erst geteilt, wenn du unterwegs bist."; // wie in js/live.js
    private static final long MAX_MS = 3 * 60 * 60_000L; // Sicherung, falls die Seite sich nicht mehr meldet
    private static final long GOODBYE_MS = 8_000; // so lange darf die Seite den Mitfahrern noch Bescheid sagen

    private static Listener listener;
    private static LocationShareService running;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private LocationManager manager;
    private DrivePage page;
    private final LocationListenerCompat onLocation = (location) -> { if (page != null) page.location(location); };
    private JSONObject view;
    private String pace;

    static void setListener(Listener next) {
        listener = next;
    }

    static boolean isRunning() {
        return running != null;
    }

    /** Was gerade geteilt wird, sonst null. */
    static JSONObject view() {
        return running == null ? null : running.view;
    }

    static boolean granted(Context context, String permission) {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED;
    }

    /** Was noch fehlt, sonst null. Ohne sichtbare Mitteilung wird nicht geteilt: Wer fährt, soll immer sehen und beenden können, dass es läuft. */
    static String problem(Context context) {
        if (!granted(context, Manifest.permission.ACCESS_FINE_LOCATION)) return granted(context, Manifest.permission.ACCESS_COARSE_LOCATION) ? "PRECISE" : "LOCATION";
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return "NOTIFICATIONS";
        return LocationManagerCompat.isLocationEnabled(context.getSystemService(LocationManager.class)) ? null : "OFF";
    }

    /**
     * Darf nur aufgerufen werden, solange die App zu sehen ist, nach einem Tippen in der Mitteilung oder, mit der Erlaubnis
     * „Immer zulassen“, wenn das Handy das Verlassen von zu Hause meldet (Regel von Android für Standort-Dienste).
     */
    static void start(Context context, String date) {
        if (isRunning()) return;
        if (problem(context) != null || ride(context, date) == null) throw new IllegalStateException("Fahrt oder Erlaubnis fehlt");
        ContextCompat.startForegroundService(context, new Intent(context, LocationShareService.class).putExtra("date", date));
    }

    private static JSONObject ride(Context context, String date) {
        return Outlook.load(context).ride(date + "|hin");
    }

    /** „Beenden“ in der Mitteilung oder in der App. */
    static void stop() {
        if (running != null) running.goodbye();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (running == this) return START_NOT_STICKY; // läuft schon
        String date = intent.getStringExtra("date");
        JSONObject ride = ride(this, date);
        manager = (LocationManager) getSystemService(LOCATION_SERVICE);
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
        long now = System.currentTimeMillis();
        try {
            ServiceCompat.startForeground(this, RideNotice.ID, RideNotice.build(this, ride, 1, now, now, WAITING), type);
        } catch (RuntimeException e) { // Fahrt oder Erlaubnis genau in diesem Moment verschwunden
            finish("system");
            return START_NOT_STICKY;
        }
        running = this;
        Departure.shared(this, ride.optString("id"));
        RideNotice.depart(this, ride.optString("id")); // nach dem Teilen geht es mit der Mitteilung aus dem Plan weiter
        page = new DrivePage(this, date, this);
        handler.postDelayed(this::goodbye, MAX_MS);
        listen("wait");
        return START_NOT_STICKY; // nach einem Abbruch nie von selbst wieder anfangen
    }

    @SuppressLint("MissingPermission") // geprüft in problem()
    @Override
    public void onShow(JSONObject state) {
        view = state.optJSONObject("view");
        JSONObject n = state.optJSONObject("notice");
        long now = System.currentTimeMillis();
        try {
            JSONObject ride = n.getJSONObject("ride");
            int next = n.getInt("next");
            RideNotice.pass(this, ride.getJSONArray("stops").getJSONObject(next - 1).optString("name")); // dort geht es nach dem Teilen weiter
            Notification notice = RideNotice.build(this, ride, next, now, now, n.getString("sharing"));
            if (pace != null) NotificationManagerCompat.from(this).notify(RideNotice.ID, notice);
        } catch (JSONException e) {
            finish("system");
            return;
        }
        if (pace != null) listen(state.optString("pace"));
        if (listener != null) listener.onView(view);
    }

    @Override
    public void onEnd(String reason) {
        finish(reason);
    }

    /** Wie oft wird der Standort gebraucht? „wait“: fährt es los? · „slow“: nur für die Uhrzeit · „fast“: jemand sieht zu */
    @SuppressLint("MissingPermission")
    private void listen(String next) {
        if (next.equals(pace)) return;
        pace = next;
        long every = next.equals("fast") ? 6_000 : next.equals("slow") ? 20_000 : 15_000;
        // Ohne Google-Play-Dienste kann der gemeinsame Ortungsdienst stumm bleiben (gesehen auf Android 16), GPS geht immer
        String provider = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && Departure.services(this) && manager.hasProvider(LocationManager.FUSED_PROVIDER)
            ? LocationManager.FUSED_PROVIDER
            : LocationManager.GPS_PROVIDER;
        LocationRequestCompat request = new LocationRequestCompat.Builder(every)
            .setQuality(LocationRequestCompat.QUALITY_HIGH_ACCURACY)
            .setMinUpdateIntervalMillis(every / 2)
            .build();
        try {
            LocationManagerCompat.removeUpdates(manager, onLocation);
            LocationManagerCompat.requestLocationUpdates(manager, provider, request, onLocation, Looper.getMainLooper());
        } catch (SecurityException | IllegalArgumentException e) {
            finish("system");
        }
    }

    /** Sofort kein Standort und keine Mitteilung mehr. Die Seite sagt nur noch den Mitfahrern Bescheid. */
    private void goodbye() {
        silence();
        handler.postDelayed(() -> finish("stopped"), GOODBYE_MS);
        try {
            page.stop();
        } catch (JSONException e) {
            finish("system");
        }
    }

    @SuppressLint("MissingPermission")
    private void silence() {
        handler.removeCallbacksAndMessages(null);
        pace = null;
        if (manager != null) LocationManagerCompat.removeUpdates(manager, onLocation);
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
    }

    private void finish(String reason) {
        silence();
        stopSelf();
        if (running != this) return;
        running = null;
        page.destroy();
        page = null;
        if (reason.equals("waited")) Departure.shared(this, ""); // war nur kurz vor der Tür, die Fahrt kommt noch
        Timetable.planNotice(this); // ab hier gilt wieder der Plan
        if (listener != null) listener.onStopped(reason);
    }

    @Override
    public void onDestroy() {
        if (running == this) finish("system"); // von Android beendet, sonst schon erledigt
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
