package io.github.axor7.spritfair;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingEvent;
import com.google.android.gms.location.GeofencingRequest;
import com.google.android.gms.location.LocationServices;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Merkt von selbst, dass die Person am Steuer zu Hause wegfährt, und startet dann das Teilen (LocationShareService), auch bei
 * geschlossener App. Nur mit Zustimmung und „Immer zulassen“, nur an eigenen Fahrtagen und nur rund um die geplante Abfahrt: Vorher
 * und nachher fragt niemand nach dem Standort. Android sieht alle zwei bis drei Minuten nach. Ob wirklich gefahren und nicht nur
 * spazieren gegangen wird, prüft danach js/live.js.
 */
public class Departure extends BroadcastReceiver {

    private static final String ID = "home";
    private static final float RADIUS = 150; // m, kleiner empfiehlt Google nicht
    private static final long AROUND = 60 * Outlook.MINUTE; // so lange vor und nach der geplanten Abfahrt
    private static final long AGAIN = 10 * Outlook.MINUTE; // so bald noch einmal, wenn Android gerade nicht achtgeben kann

    /** Das Verlassen von zu Hause melden nur die Google-Play-Dienste. Fehlen sie oder sind sie aus, bleibt „Losfahren“ zum Tippen. */
    static boolean services(Context context) {
        return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS;
    }

    /** Kann dieses Handy das melden? Nein auch, wenn die „Standortgenauigkeit“ von Google aus ist, das zeigt sich erst beim Versuch. */
    static boolean supported(Context context) {
        return services(context) && !Outlook.prefs(context).getBoolean("refused", false);
    }

    /** Geht es ohne Tippen? */
    static boolean possible(Context context) {
        return permitted(context) && supported(context) && LocationShareService.problem(context) == null;
    }

    private static boolean permitted(Context context) {
        String always = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? Manifest.permission.ACCESS_BACKGROUND_LOCATION : Manifest.permission.ACCESS_FINE_LOCATION;
        return LiveRidePlugin.allowed(context) && LocationShareService.granted(context, always);
    }

    /** Die nächste eigene Hinfahrt, die noch nicht geteilt wurde und deren Zeitfenster noch nicht vorbei ist. */
    private static JSONObject next(Context context, long now) {
        String shared = Outlook.prefs(context).getString("shared", "");
        JSONArray rides = Outlook.load(context).rides();
        for (int i = 0; i < rides.length(); i++) {
            JSONObject ride = rides.optJSONObject(i);
            if (!ride.isNull("home") && !ride.isNull("start") && ride.optLong("start") + AROUND > now && !ride.optString("id").equals(shared)) return ride;
        }
        return null;
    }

    /** Achtgeben oder damit aufhören, je nach Uhrzeit. Gibt zurück, wann das nächste Mal nachzusehen ist (0 = nie). */
    @SuppressLint("MissingPermission") // geprüft in possible()
    static long refresh(Context context, long now) {
        JSONObject ride = permitted(context) ? next(context, now) : null;
        long from = ride == null ? 0 : ride.optLong("start") - AROUND;
        SharedPreferences prefs = Outlook.prefs(context);
        if (ride == null || now < from) {
            if (prefs.contains("fence") && services(context)) LocationServices.getGeofencingClient(context).removeGeofences(intent(context));
            forget(context);
            return ride == null ? 0 : Math.max(now + Outlook.MINUTE, Timetable.before(now, from));
        }
        if (!services(context)) return now + AGAIN; // sonst zeigt Google dazu eine eigene Mitteilung, in unserem Namen
        long until = ride.optLong("start") + AROUND;
        JSONObject home = ride.optJSONObject("home");
        String key = ride.optString("id") + home + until;
        if (key.equals(prefs.getString("fence", ""))) return until; // neu anmelden würde ein gerade laufendes Wegfahren verpassen
        Geofence fence = new Geofence.Builder()
            .setRequestId(ID)
            .setCircularRegion(home.optDouble("lat"), home.optDouble("lng"), RADIUS)
            .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_EXIT)
            .setExpirationDuration(until - now)
            .build();
        // Kein Auslöser beim Anmelden: Wer woanders übernachtet hat, ist nicht gerade losgefahren
        LocationServices.getGeofencingClient(context)
            .addGeofences(new GeofencingRequest.Builder().setInitialTrigger(0).addGeofence(fence).build(), intent(context))
            .addOnSuccessListener((done) -> prefs.edit().putString("fence", key).remove("refused").apply())
            .addOnFailureListener((e) -> refused(context, ride, System.currentTimeMillis()));
        return until;
    }

    /** Google gibt nicht acht: Standort oder „Standortgenauigkeit“ ist aus. Bald wieder versuchen und zur geplanten Abfahrt einmal fragen. */
    private static void refused(Context context, JSONObject ride, long now) {
        SharedPreferences prefs = Outlook.prefs(context);
        String id = ride.optString("id");
        long start = ride.optLong("start");
        boolean asks = LocationShareService.problem(context) == null;
        if (asks) prefs.edit().putBoolean("refused", true).apply();
        if (asks && now >= start && !LocationShareService.isRunning() && !id.equals(prefs.getString("asked", ""))) {
            prefs.edit().putString("asked", id).apply();
            RideNotice.offer(context, ride, now);
        }
        Timetable.wake(context, Timetable.DEPARTURE, now < start ? Math.min(now + AGAIN, start) : now + AGAIN);
    }

    /** Nach einem Neustart oder Update hat Android die Anmeldung vergessen. */
    static void forget(Context context) {
        Outlook.prefs(context).edit().remove("fence").apply();
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        GeofencingEvent event = GeofencingEvent.fromIntent(intent);
        if (event != null && !event.hasError() && event.getGeofenceTransition() == Geofence.GEOFENCE_TRANSITION_EXIT) left(context, System.currentTimeMillis());
    }

    /** Zuhause verlassen. Ab dem Ereignis erlaubt Android den Start aus dem Hintergrund nur 20 Sekunden lang, also nichts davor schieben. */
    static void left(Context context, long now) {
        JSONObject ride = possible(context) ? next(context, now) : null;
        if (ride == null || Math.abs(ride.optLong("start") - now) > AROUND) return;
        try {
            LocationShareService.start(context, ride.optString("date"));
        } catch (IllegalStateException e) {
            RideNotice.offer(context, ride, now); // Android lässt den Dienst gerade nicht starten, nach einem Tippen schon
        }
    }

    /** Diese Fahrt wird oder wurde geteilt. Wer sie beendet hat, soll nicht noch einmal geteilt werden. */
    static void shared(Context context, String id) {
        Outlook.prefs(context).edit().putString("shared", id).apply();
        Timetable.planDeparture(context);
    }

    private static PendingIntent intent(Context context) {
        int mutable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0; // der Ortungsdienst trägt das Ereignis ein
        return PendingIntent.getBroadcast(context, 0, new Intent(context, Departure.class), PendingIntent.FLAG_UPDATE_CURRENT | mutable);
    }
}
