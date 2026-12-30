package io.github.axor7.spritfair;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Die eine Mitteilung zur Fahrt: erst der Countdown bis zur Abfahrt oder Abholung, beim Fahrer danach der nächste Halt.
 * Ab Android 16 ist sie eine „Live-Mitteilung“ und zeigt die Minuten auch oben in der Statusleiste, davor eine normale.
 * Alles kommt aus dem Plan. „Ist losgefahren“ behauptet sie deshalb nie, das ginge nur mit einer Nachricht vom Fahrer.
 */
final class RideNotice {

    /** Gemeinsame Nummer: Wer die Mitteilung anders füllt (z. B. ein Dienst für den Standort), ersetzt sie damit. */
    static final int ID = 1;

    private static final String CHANNEL = "ride";
    private static final long GRACE = 10 * Outlook.MINUTE; // so lange nach der Abfahrt bzw. Abholung bleibt der Countdown stehen
    private static final long LATE = 5 * Outlook.MINUTE; // so lange nach der geplanten Zeit gilt ein Halt ohne Tippen als erledigt

    private RideNotice() {}

    // ---------- Was gerade gilt ----------
    // Gemerkt wird: remind (Minuten vorher, 0 = aus), under (Fahrt, die der Fahrer begonnen hat), passed (Name des letzten
    // erledigten Halts), gone (weggewischte oder beendete Fahrt, sie kommt nicht wieder)

    /** Zeigt, ändert oder entfernt die Mitteilung, je nach Uhrzeit. Gibt zurück, wann das nächste Mal nachzusehen ist (0 = nie). */
    static long refresh(Context context, long now) {
        if (LocationShareService.isRunning()) return 0; // solange füllt der Dienst die Mitteilung, danach ruft er wieder hier an
        SharedPreferences prefs = Outlook.prefs(context);
        Outlook outlook = Outlook.load(context);
        int remind = prefs.getInt("remind", 0);
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (remind == 0 || outlook.locked("live") || !manager.areNotificationsEnabled()) {
            manager.cancel(ID);
            return 0;
        }

        JSONObject under = outlook.ride(prefs.getString("under", ""));
        if (under != null && now < Outlook.over(under) + GRACE) {
            int next = nextStop(under, prefs.getString("passed", ""), now);
            show(context, build(context, under, next, outlook.savedAt, now));
            return Math.min(Outlook.over(under) + GRACE, stop(under, next).optLong("at") + LATE);
        }

        JSONObject ride = null;
        JSONArray rides = outlook.rides();
        for (int i = 0; i < rides.length() && ride == null; i++) {
            JSONObject r = rides.optJSONObject(i);
            if (!r.isNull("start") && r.optLong("start") + GRACE > now && !r.optString("id").equals(prefs.getString("gone", ""))) ride = r;
        }
        long from = ride == null ? 0 : ride.optLong("start") - remind * Outlook.MINUTE;
        if (ride == null || now < from - LATE) {
            manager.cancel(ID);
            return ride == null ? 0 : Timetable.before(now, from);
        }
        show(context, build(context, ride, -1, outlook.savedAt, now));
        return ride.optLong("start") + GRACE;
    }

    /** Der Fahrer ist losgefahren (Knopf in der Mitteilung oder in der App). Nur rund um die geplante Zeit, sonst wollte er nur die Strecke ansehen. */
    static void depart(Context context, String id) {
        JSONObject ride = Outlook.load(context).ride(id);
        long now = System.currentTimeMillis();
        if (ride == null || ride.isNull("start") || Math.abs(ride.optLong("start") - now) > 90 * Outlook.MINUTE) return;
        Outlook.prefs(context).edit().putString("under", id).putString("passed", stop(ride, 0).optString("name")).remove("gone").apply();
        Timetable.planNotice(context);
    }

    /** Der Fahrer hat einen Halt abgehakt. */
    static void pass(Context context, String name) {
        Outlook.prefs(context).edit().putString("passed", name).apply();
    }

    /** Weggewischt oder beendet. */
    static void end(Context context, String id) {
        Outlook.prefs(context).edit().putString("gone", id).remove("under").remove("passed").apply();
    }

    private static JSONObject stop(JSONObject ride, int i) {
        return Outlook.list(ride, "stops").optJSONObject(i);
    }

    /** Nummer des nächsten Halts nach dem letzten erledigten. Wer nicht tippt, rückt nach der geplanten Zeit weiter. */
    private static int nextStop(JSONObject ride, String passed, long now) {
        int last = Outlook.list(ride, "stops").length() - 1;
        int next = 1;
        for (int i = 0; i < last; i++) if (stop(ride, i).optString("name").equals(passed)) next = i + 1;
        while (next < last && stop(ride, next).optLong("at") + LATE <= now) next++;
        return next;
    }

    /** Das Teilen ging nicht von selbst los: „Losfahren“ zum Antippen, auch ohne Countdown, und noch einmal mit Ton. */
    static void offer(Context context, JSONObject ride, long now) {
        try {
            JSONObject ask = new JSONObject(ride.toString())
                .put("start", now)
                .put("title", "Fährst du gerade los?")
                .put("text", "Tippe auf „Losfahren“, damit du deinen Standort teilst.");
            NotificationManagerCompat.from(context).cancel(ID);
            show(context, build(context, ask, -1, now, now));
        } catch (JSONException e) {
            throw new IllegalStateException(e); // kommt nicht vor, die Fahrt war schon JSON
        }
    }

    // ---------- Aufbau ----------

    private static void show(Context context, Notification notice) {
        try {
            NotificationManagerCompat.from(context).notify(ID, notice);
        } catch (SecurityException e) {
            // Erlaubnis inzwischen entzogen
        }
    }

    /**
     * Baut die Mitteilung. ride: eine Fahrt aus dem Ausblick (js/glance.js), Zeiten dürfen vorher durch echte ersetzt sein.
     * next: Nummer des nächsten Halts, −1 = noch nicht losgefahren. asOf: von wann die Angaben sind.
     */
    static Notification build(Context context, JSONObject ride, int next, long asOf, long now) {
        return build(context, ride, next, asOf, now, null);
    }

    /**
     * sharing: Wer fährt, teilt gerade den Standort (LocationShareService). Der Satz sagt, wer ihn sieht. Halte hakt dann das
     * Auto selbst ab, und „Beenden“ oder Wegwischen beendet auch das Teilen.
     */
    static Notification build(Context context, JSONObject ride, int next, long asOf, long now, String sharing) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Vor und während der Fahrt", NotificationManager.IMPORTANCE_DEFAULT);
        manager.createNotificationChannel(channel);
        String id = ride.optString("id");
        boolean driver = "driver".equals(ride.optString("role"));
        NotificationCompat.Builder notice = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notice)
            .setColor(context.getColor(R.color.notice))
            .setOngoing(true)
            .setRequestPromotedOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(true)
            .setContentIntent(GlancePlugin.open(context, "rides", null))
            .setDeleteIntent(Timetable.intent(context, Timetable.GONE, id));
        if (!Outlook.dayOf(asOf).equals(Outlook.dayOf(now))) notice.setSubText(new Outlook(ride, asOf).asOf(Outlook.dayOf(now)));

        if (next < 0) {
            long start = ride.optLong("start");
            notice
                .setContentTitle(ride.optString("title").replace("{zeit}", Outlook.clock(start)))
                .setContentText(ride.optString("text"))
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setWhen(start)
                .setTimeoutAfter(Math.max(Outlook.MINUTE, start + GRACE - now))
                .addAction(0, "Ich kann nicht", GlancePlugin.open(context, "rides", ride.optString("date")));
            if (!driver) notice.addAction(0, "Bin da", share(context, ride.optString("here")));
            else if (!ride.optString("nav").isEmpty()) notice.addAction(0, "Losfahren", DepartActivity.intent(context, id));
            return live(notice);
        }

        JSONArray stops = Outlook.list(ride, "stops");
        int last = stops.length() - 1;
        JSONObject to = stops.optJSONObject(next);
        JSONObject after = next < last ? stops.optJSONObject(next + 1) : null;
        String place = to.optString("place");
        String then = after == null ? "" : "Danach " + after.optString("name") + " um " + Outlook.clock(after.optLong("at")) + " Uhr.";
        notice
            .setContentTitle("Um " + Outlook.clock(to.optLong("at")) + (next == last ? " Uhr am Ziel: " : " Uhr bei ") + to.optString("name"))
            .setContentText(sharing != null ? sharing + " " + then : then.isEmpty() || place.isEmpty() ? place + then : place + ". " + then)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setWhen(to.optLong("at"))
            .setStyle(progress(context, stops, next));
        if (sharing != null) notice.setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);
        else notice.setTimeoutAfter(Math.max(Outlook.MINUTE, Outlook.over(ride) + GRACE - now));
        if (next < last && sharing == null) notice.addAction(0, to.optString("done", "Weiter"), Timetable.intent(context, Timetable.PASS, to.optString("name")));
        notice.addAction(0, "Beenden", Timetable.intent(context, Timetable.GONE, id));
        return live(notice);
    }

    /** Die erste Fassung von Android 16 nimmt nur eingefärbte Mitteilungen als Live-Mitteilung an, alle späteren nur nicht eingefärbte. */
    private static Notification live(NotificationCompat.Builder notice) {
        Notification built = notice.build();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA || built.hasPromotableCharacteristics()) return built;
        Notification colored = notice.setColorized(true).build();
        return colored.hasPromotableCharacteristics() ? colored : built;
    }

    /** Der Balken: je Abschnitt so lang wie geplant, Punkte in den Farben der Leute, das Auto am letzten erledigten Halt. */
    private static NotificationCompat.ProgressStyle progress(Context context, JSONArray stops, int next) {
        NotificationCompat.ProgressStyle style = new NotificationCompat.ProgressStyle()
            .setStyledByProgress(false)
            .setProgressTrackerIcon(IconCompat.createWithResource(context, R.drawable.ic_notice_car))
            .setProgressEndIcon(IconCompat.createWithResource(context, R.drawable.ic_notice_goal));
        int done = 0;
        int position = 0;
        for (int i = 1; i < stops.length(); i++) {
            JSONObject stop = stops.optJSONObject(i);
            int minutes = (int) Math.max(1, (stop.optLong("at") - stops.optJSONObject(i - 1).optLong("at")) / Outlook.MINUTE);
            style.addProgressSegment(new NotificationCompat.ProgressStyle.Segment(minutes).setColor(context.getColor(i < next ? R.color.notice : R.color.notice_track)));
            position += minutes;
            if (i < next) done = position;
            if (i < stops.length() - 1) style.addProgressPoint(new NotificationCompat.ProgressStyle.Point(position).setColor(Color.parseColor(stop.optString("color", "#4c5b72"))));
        }
        return style.setProgress(done);
    }

    /** „Bin da“: den Text über WhatsApp und Co. schicken, wie der Knopf in der App. */
    private static PendingIntent share(Context context, String text) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        Intent chooser = Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, chooser, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
