package io.github.axor7.spritfair;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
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
 * Standort während der Fahrt. Läuft nur, nachdem jemand am Steuer auf „Losfahren“ getippt und dem Teilen zugestimmt hat,
 * und zeigt so lange die Mitteilung zur Fahrt (RideNotice) mit „Beenden“. Der Dienst speichert und sendet nichts: Er gibt den Standort an die
 * Seite weiter, und js/live.js entscheidet, wer ihn sehen darf. Es reicht die Erlaubnis „während der Nutzung“.
 */
public class LocationShareService extends Service {

    interface Listener {
        void onLocation(Location location);
        /** reason: „page“ (die Seite selbst), „user“ (in der Mitteilung beendet), „removed“ (App weggewischt), „time“ (zu lange), „system“ */
        void onStopped(String reason);
    }

    private static final long MAX_MS = 3 * 60 * 60_000L; // Sicherung, falls die Seite sich nicht mehr meldet

    private static Listener listener;
    private static LocationShareService running;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final LocationListenerCompat onLocation = (location) -> { if (listener != null) listener.onLocation(location); };
    private LocationManager manager;
    private String reason = "system";
    private String pace;

    static void setListener(Listener next) {
        listener = next;
    }

    static boolean isRunning() {
        return running != null;
    }

    /** Darf nur aufgerufen werden, solange die App zu sehen ist (Regel von Android für Standort-Dienste). */
    static void start(Context context, String notice) {
        ContextCompat.startForegroundService(context, new Intent(context, LocationShareService.class).putExtra("notice", notice));
    }

    static void update(String notice, String pace) {
        if (running == null) return;
        if (notice != null) running.show(notice);
        if (pace != null) running.listen(pace);
    }

    static void stop(String reason) {
        if (running != null) running.end(reason);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        running = this;
        manager = (LocationManager) getSystemService(LOCATION_SERVICE);
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
        try {
            ServiceCompat.startForeground(this, RideNotice.ID, build(intent.getStringExtra("notice")), type);
        } catch (JSONException | RuntimeException e) { // Erlaubnis fehlt oder App nicht mehr sichtbar
            end("system");
            return START_NOT_STICKY;
        }
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(() -> end("time"), MAX_MS);
        pace = null;
        listen("wait");
        return START_NOT_STICKY; // nach einem Abbruch nie von selbst wieder anfangen
    }

    /** Dieselbe Mitteilung wie vor der Fahrt, jetzt mit echten Zeiten: { ride, next, sharing } aus js/liveride.js */
    private Notification build(String notice) throws JSONException {
        JSONObject n = new JSONObject(notice);
        long now = System.currentTimeMillis();
        JSONObject ride = n.getJSONObject("ride");
        int next = n.getInt("next");
        RideNotice.pass(this, ride.getJSONArray("stops").getJSONObject(next - 1).optString("name")); // dort geht es nach dem Teilen weiter
        return RideNotice.build(this, ride, next, now, now, n.getString("sharing"));
    }

    @SuppressLint("MissingPermission") // geprüft in LiveRidePlugin; ohne Erlaubnis startet der Dienst gar nicht
    private void show(String notice) {
        try {
            NotificationManagerCompat.from(this).notify(RideNotice.ID, build(notice));
        } catch (JSONException e) {
            end("system");
        }
    }

    /** Wie oft wird der Standort gebraucht? „wait“: fährt es los? · „slow“: nur für die Uhrzeit · „fast“: jemand sieht zu */
    @SuppressLint("MissingPermission")
    private void listen(String next) {
        if (next.equals(pace)) return;
        pace = next;
        long every = next.equals("fast") ? 6_000 : next.equals("slow") ? 20_000 : 15_000;
        String provider = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && manager.hasProvider(LocationManager.FUSED_PROVIDER)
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
            end("system");
        }
    }

    private void end(String why) {
        reason = why;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** App weggewischt: Ohne die Seite kann niemand entscheiden, wer den Standort sehen darf, also Schluss. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        end("removed");
    }

    @SuppressLint("MissingPermission")
    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (manager != null) LocationManagerCompat.removeUpdates(manager, onLocation);
        if (running == this) running = null;
        Timetable.planNotice(this); // ab hier gilt wieder der Plan
        if (listener != null) listener.onStopped(reason);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
