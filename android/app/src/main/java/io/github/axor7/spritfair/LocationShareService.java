package io.github.axor7.spritfair;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.PendingIntent;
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
import androidx.core.app.NotificationChannelCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationListenerCompat;
import androidx.core.location.LocationManagerCompat;
import androidx.core.location.LocationRequestCompat;

/**
 * Standort während der Fahrt. Läuft nur, nachdem jemand am Steuer auf „Losfahren“ getippt und dem Teilen zugestimmt hat,
 * und zeigt so lange eine Mitteilung mit „Beenden“. Der Dienst speichert und sendet nichts: Er gibt den Standort an die
 * Seite weiter, und js/live.js entscheidet, wer ihn sehen darf. Es reicht die Erlaubnis „während der Nutzung“.
 */
public class LocationShareService extends Service {

    interface Listener {
        void onLocation(Location location);
        /** reason: „user“ (Beenden getippt), „removed“ (App weggewischt), „time“ (zu lange), „system“ */
        void onStopped(String reason);
    }

    private static final String CHANNEL = "fahrt";
    private static final int ID = 1;
    private static final String STOP = "stop";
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
    static void start(Context context, String title, String text) {
        ContextCompat.startForegroundService(context, new Intent(context, LocationShareService.class).putExtra("title", title).putExtra("text", text));
    }

    static void update(String title, String text, String pace) {
        if (running == null) return;
        if (title != null) running.show(title, text);
        if (pace != null) running.listen(pace);
    }

    static void stop() {
        if (running != null) running.end("page");
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || STOP.equals(intent.getAction())) {
            end("user");
            return START_NOT_STICKY;
        }
        running = this;
        manager = (LocationManager) getSystemService(LOCATION_SERVICE);
        NotificationManagerCompat.from(this).createNotificationChannel(
            new NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW).setName("Während der Fahrt").build()
        );
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
        try {
            ServiceCompat.startForeground(this, ID, notification(intent.getStringExtra("title"), intent.getStringExtra("text")), type);
        } catch (RuntimeException e) { // Erlaubnis fehlt oder App nicht mehr sichtbar
            end("system");
            return START_NOT_STICKY;
        }
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(() -> end("time"), MAX_MS);
        pace = null;
        listen("wait");
        return START_NOT_STICKY; // nach einem Abbruch nie von selbst wieder anfangen
    }

    /** Die einzige Stelle, die die Mitteilung baut. Hier kommt später die Live-Mitteilung mit Fortschritt hin. */
    private Notification notification(String title, String text) {
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, LocationShareService.class).setAction(STOP), flags);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_spritfair)
            .setColor(0xFF0B4EA2)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setCategory(NotificationCompat.CATEGORY_LOCATION_SHARING)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setContentIntent(open)
            .addAction(0, "Standort beenden", stop)
            .build();
    }

    @SuppressLint("MissingPermission") // geprüft in LiveRidePlugin; ohne Erlaubnis startet der Dienst gar nicht
    private void show(String title, String text) {
        NotificationManagerCompat.from(this).notify(ID, notification(title, text));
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
        if (listener != null && !reason.equals("page")) listener.onStopped(reason);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
