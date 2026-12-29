package io.github.axor7.spritfair;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import org.json.JSONObject;

/**
 * Weckt zur rechten Zeit: Widgets um Mitternacht („Morgen“ wird „Heute“) und nach jeder Fahrt, die Mitteilung vor der
 * Abfahrt. Alles mit ungenauen Weckern, die kein Sonderrecht brauchen und den Akku schonen.
 */
public class Timetable extends BroadcastReceiver {

    private static final String WIDGETS = "widgets";
    private static final String NOTICE = "notice";
    private static final String DEPARTURE = "departure";
    static final String GONE = "gone";
    static final String PASS = "pass";

    static PendingIntent intent(Context context, String action, String about) {
        Intent intent = new Intent(context, Timetable.class).setAction(action).putExtra("about", about);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = String.valueOf(intent.getAction());
        String about = intent.getStringExtra("about");
        if (action.equals(GONE)) {
            RideNotice.end(context, about);
            LocationShareService.stop();
        }
        if (action.equals(PASS)) RideNotice.pass(context, about);
        if (action.equals(GONE) || action.equals(PASS) || action.equals(NOTICE)) {
            planNotice(context);
        } else if (action.equals(WIDGETS)) {
            planWidgets(context);
        } else if (action.equals(DEPARTURE)) {
            planDeparture(context);
        } else { // Neustart, Update, andere Uhrzeit
            Departure.forget(context);
            planDeparture(context);
            planNotice(context);
            planWidgets(context);
        }
    }

    /** Mitteilung auf den Stand von jetzt bringen und den nächsten Wecker stellen. */
    static void planNotice(Context context) {
        wake(context, NOTICE, RideNotice.refresh(context, System.currentTimeMillis()));
    }

    /** Rund um die nächste eigene Abfahrt darauf achten, dass es losgeht (Departure). */
    static void planDeparture(Context context) {
        wake(context, DEPARTURE, Departure.refresh(context, System.currentTimeMillis()));
    }

    /** next: 0 = nie */
    private static void wake(Context context, String action, long next) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent wake = intent(context, action, null);
        if (next == 0) alarms.cancel(wake);
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, wake);
    }

    /**
     * Wann aufwachen, damit es bis „target“ nicht zu spät wird? Ungenaue Wecker kommen bis zu drei Viertel der Wartezeit
     * später, höchstens eine Stunde. Deshalb in Schritten, die auch dann noch vor dem Ziel liegen.
     */
    static long before(long now, long target) {
        long left = target - now;
        long hour = 60 * Outlook.MINUTE;
        return left > 105 * Outlook.MINUTE ? target - hour : now + Math.max(5 * Outlook.MINUTE, left * 4 / 7);
    }

    /** Widgets neu zeichnen und den nächsten Wecker stellen. Der weckt das Gerät nicht: Es reicht, wenn jemand hinsieht. */
    static void planWidgets(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent wake = intent(context, WIDGETS, null);
        if (!Widgets.updateAll(context)) {
            alarms.cancel(wake);
            return;
        }
        long now = System.currentTimeMillis();
        long next = Outlook.midnightAfter(Outlook.dayOf(now));
        JSONObject ride = Outlook.load(context).nextRide(now);
        if (ride != null) next = Math.min(next, Outlook.over(ride));
        alarms.set(AlarmManager.RTC, next + 1000, wake);
    }
}
