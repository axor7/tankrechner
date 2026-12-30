package io.github.axor7.spritfair;

import android.content.Context;
import android.content.SharedPreferences;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Der Ausblick, den die App auf dem Gerät ablegt (js/glance.js): die eigenen Fahrten der nächsten zwei Wochen, die Wochen
 * und die Kasse. Widgets und Mitteilungen lesen nur von hier und fragen keinen Server. Er ist deshalb so aktuell wie das
 * letzte Öffnen der App.
 */
final class Outlook {

    static final long MINUTE = 60_000L;

    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm", Locale.GERMAN);

    final JSONObject data;
    /** Von wann die Daten sind. */
    final long savedAt;

    Outlook(JSONObject data, long savedAt) {
        this.data = data;
        this.savedAt = savedAt;
    }

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("glance", Context.MODE_PRIVATE);
    }

    static void save(Context context, String json) throws JSONException {
        SharedPreferences prefs = prefs(context);
        SharedPreferences.Editor edit = prefs.edit().putString("outlook", json);
        if (new JSONObject(json).optBoolean("fresh", true) || !prefs.contains("savedAt")) edit.putLong("savedAt", System.currentTimeMillis());
        edit.apply();
    }

    static Outlook load(Context context) {
        SharedPreferences prefs = prefs(context);
        JSONObject data;
        try {
            data = new JSONObject(prefs.getString("outlook", "{}"));
        } catch (JSONException e) {
            data = new JSONObject();
        }
        return new Outlook(data, prefs.getLong("savedAt", 0));
    }

    /** Gehört dieser Teil zu Pro und ist nicht freigeschaltet? Die Aufteilung steht in js/glance.js. */
    boolean locked(String part) {
        JSONArray locked = list(data, "locked");
        for (int i = 0; i < locked.length(); i++) if (part.equals(locked.optString(i))) return true;
        return false;
    }

    /** Hat jemand die App eingerichtet und einen Platz in der Gruppe? */
    boolean ready() {
        return data.has("money") && !data.isNull("money");
    }

    JSONArray rides() {
        return list(data, "rides");
    }

    JSONObject ride(String id) {
        JSONArray rides = rides();
        for (int i = 0; i < rides.length(); i++) if (rides.optJSONObject(i).optString("id").equals(id)) return rides.optJSONObject(i);
        return null;
    }

    /** Die Fahrt, die gerade läuft oder als Nächstes kommt, sonst null. */
    JSONObject nextRide(long now) {
        JSONArray rides = rides();
        for (int i = 0; i < rides.length(); i++) if (over(rides.optJSONObject(i)) > now) return rides.optJSONObject(i);
        return null;
    }

    /** Ab wann eine Fahrt vorbei ist. Ohne Uhrzeiten am Ende des Tages. */
    static long over(JSONObject ride) {
        return ride.isNull("end") ? midnightAfter(date(ride)) : ride.optLong("end");
    }

    /** Diese Woche, nach dem letzten Fahrtag schon die nächste. */
    JSONObject week(LocalDate today) {
        JSONArray weeks = list(data, "weeks");
        for (int i = 0; i < weeks.length(); i++) {
            JSONArray days = list(weeks.optJSONObject(i), "days");
            for (int k = 0; k < days.length(); k++) {
                JSONObject day = days.optJSONObject(k);
                if (!date(day).isBefore(today) && list(day, "on").length() > 0) return weeks.optJSONObject(i);
            }
        }
        return null;
    }

    // ---------- Hilfen ----------

    static JSONArray list(JSONObject from, String name) {
        JSONArray list = from.optJSONArray(name);
        return list == null ? new JSONArray() : list;
    }

    static LocalDate date(JSONObject from) {
        return LocalDate.parse(from.optString("date"));
    }

    static LocalDate dayOf(long at) {
        return Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault()).toLocalDate();
    }

    static long midnightAfter(LocalDate day) {
        return day.plusDays(1).atTime(LocalTime.MIDNIGHT).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    static String clock(long at) {
        return CLOCK.format(Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault()));
    }

    /** „Stand Mo“, wenn die Daten nicht von heute sind (nach einer Woche „Stand 28.12.“), sonst leer. */
    String asOf(LocalDate today) {
        LocalDate day = dayOf(savedAt);
        if (day.equals(today)) return "";
        return "Stand " + (day.isAfter(today.minusDays(7)) ? weekday(day, false) : format("dd.MM.", day));
    }

    /** „Heute, Di“ · „Morgen, Di“ · „Mi, 13.1.“ – ausgeschrieben „Morgen, Dienstag“ · „Mittwoch, 13. Januar“ */
    static String dayName(LocalDate day, LocalDate today, boolean full) {
        String week = weekday(day, full);
        if (day.equals(today)) return "Heute, " + week;
        if (day.equals(today.plusDays(1))) return "Morgen, " + week;
        return week + ", " + format(full ? "d. MMMM" : "dd.MM.", day);
    }

    /** „Di“ oder „Dienstag“. Manche Android-Versionen schreiben „Di.“, der Punkt fällt weg. */
    static String weekday(LocalDate day, boolean full) {
        return format(full ? "EEEE" : "EE", day).replace(".", "");
    }

    private static String format(String pattern, LocalDate day) {
        return DateTimeFormatter.ofPattern(pattern, Locale.GERMAN).format(day);
    }
}
