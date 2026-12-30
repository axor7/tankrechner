package io.github.axor7.spritfair;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.util.SizeF;
import android.widget.RemoteViews;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Die vier Widgets für den Startbildschirm. Gezeichnet werden sie in WidgetArt, der Inhalt kommt aus Outlook. */
public abstract class Widgets extends AppWidgetProvider {

    /** Die Klassennamen stehen im Manifest und dürfen sich nach der Veröffentlichung nicht mehr ändern. */
    public static class Ride extends Widgets {}

    public static class RideWide extends Widgets {}

    public static class Week extends Widgets {}

    public static class Money extends Widgets {}

    enum Kind {
        // Name wie in js/glance.js, Bereich der App beim Antippen, übliche Größe in dp
        RIDE(Ride.class, "ride", "rides", R.drawable.widget_ride, R.color.widget_ride_text, 172, 172),
        RIDE_WIDE(RideWide.class, "rideWide", "rides", R.drawable.widget_ride, R.color.widget_ride_text, 340, 188),
        WEEK(Week.class, "week", "week", R.drawable.widget_week, R.color.widget_week_text, 340, 188),
        MONEY(Money.class, "money", "money", R.drawable.widget_money, R.color.widget_money_text, 172, 172);

        final Class<? extends Widgets> provider;
        final String part;
        final String screen;
        final int background;
        final int text;
        final float width;
        final float height;

        Kind(Class<? extends Widgets> provider, String part, String screen, int background, int text, float width, float height) {
            this.provider = provider;
            this.part = part;
            this.screen = screen;
            this.background = background;
            this.text = text;
            this.width = width;
            this.height = height;
        }

        static Kind of(String part) {
            for (Kind kind : values()) if (kind.part.equals(part)) return kind;
            return null;
        }
    }

    private Kind kind() {
        for (Kind kind : Kind.values()) if (kind.provider == getClass()) return kind;
        throw new IllegalStateException();
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        Timetable.planWidgets(context); // zeichnet alle
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        show(context, manager, id, kind(), options);
    }

    /** Zeichnet alle Widgets neu. Gibt zurück, ob es überhaupt welche gibt. */
    static boolean updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        boolean any = false;
        for (Kind kind : Kind.values()) {
            for (int id : manager.getAppWidgetIds(new ComponentName(context, kind.provider))) {
                show(context, manager, id, kind, manager.getAppWidgetOptions(id));
                any = true;
            }
        }
        return any;
    }

    /**
     * Android lehnt zu große Bilder mit einem Fehler ab, der die App beenden würde. Die Grenze sind anderthalb Bildschirme,
     * gemessen beim Einschalten des Handys. Nach dem Aufklappen oder mit einer höheren Auflösung reicht das nicht mehr,
     * dann gröber zeichnen.
     */
    private static void show(Context context, AppWidgetManager manager, int id, Kind kind, Bundle options) {
        for (float share = 1; share > 0.1f; share /= 2) {
            try {
                manager.updateAppWidget(id, views(context, kind, options, share));
                return;
            } catch (IllegalArgumentException e) {
                Log.w("Widgets", kind + " bei " + share + " Bildschirmen: " + e.getMessage());
            }
        }
    }

    // ---------- Aufbau ----------

    /** share: So viele Bildschirme dürfen alle Bilder zusammen belegen. */
    private static RemoteViews views(Context context, Kind kind, Bundle options, float share) {
        long now = System.currentTimeMillis();
        Outlook outlook = Outlook.load(context);
        WidgetArt day = new WidgetArt(context, false, outlook, now);
        WidgetArt night = new WidgetArt(context, true, outlook, now);
        String spoken = describe(kind, outlook, now);
        List<SizeF> sizes = sizes(kind, options);
        float density = context.getResources().getDisplayMetrics().density;
        float area = 0;
        for (SizeF size : sizes) area += 2 * size.getWidth() * size.getHeight();
        float screen = context.getResources().getDisplayMetrics().widthPixels * (float) context.getResources().getDisplayMetrics().heightPixels;
        float scale = Math.min(Math.min(density, 3), (float) Math.sqrt(share * screen / area));

        Map<SizeF, RemoteViews> bySize = new LinkedHashMap<>();
        for (SizeF size : sizes) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget);
            views.setInt(android.R.id.background, "setBackgroundResource", kind.background);
            views.setImageViewBitmap(R.id.widget_day, day.draw(kind, size.getWidth(), size.getHeight(), scale));
            views.setImageViewBitmap(R.id.widget_night, night.draw(kind, size.getWidth(), size.getHeight(), scale));
            views.setContentDescription(android.R.id.background, spoken);
            views.setOnClickPendingIntent(android.R.id.background, GlancePlugin.open(context, kind.screen, null));
            bySize.put(size, views);
        }
        if (sizes.size() == 1) return bySize.get(sizes.get(0));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return new RemoteViews(bySize);
        return new RemoteViews(bySize.get(sizes.get(1)), bySize.get(sizes.get(0))); // quer, hoch
    }

    /** Größen, in denen das Widget gebraucht wird (hoch und quer), in dp. */
    @SuppressWarnings("deprecation") // die neue Fassung mit Klasse gibt es erst ab Android 13
    private static List<SizeF> sizes(Kind kind, Bundle options) {
        List<SizeF> sizes = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ArrayList<SizeF> given = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (given != null) for (SizeF size : given) if (sizes.size() < 4 && !sizes.contains(size)) sizes.add(size);
        }
        int minW = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int maxW = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH);
        int minH = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT);
        int maxH = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        if (sizes.isEmpty() && minW > 0 && maxH > 0) {
            sizes.add(new SizeF(minW, maxH));
            if (maxW > 0 && minH > 0 && (maxW != minW || maxH != minH)) sizes.add(new SizeF(maxW, minH));
        }
        if (sizes.isEmpty()) sizes.add(new SizeF(kind.width, kind.height));
        return sizes;
    }

    /** Dasselbe in Worten, für die Sprachausgabe. */
    private static String describe(Kind kind, Outlook outlook, long now) {
        LocalDate today = Outlook.dayOf(now);
        if (!outlook.ready()) return "Spritfair öffnen";
        if (kind == Kind.MONEY) {
            JSONObject money = outlook.data.optJSONObject("money");
            return "Kasse: " + money.optString("label") + " " + money.optString("amount") + " " + money.optString("sub");
        }
        if (kind == Kind.WEEK) {
            JSONObject week = outlook.week(today);
            if (week == null) return "Keine Fahrten in den nächsten Wochen";
            StringBuilder text = new StringBuilder("Woche, dein Anteil ").append(week.optString("share"));
            JSONArray days = Outlook.list(week, "days");
            for (int i = 0; i < days.length(); i++) {
                JSONObject day = days.optJSONObject(i);
                int on = Outlook.list(day, "on").length();
                text.append(". ").append(Outlook.dayName(Outlook.date(day), today, true)).append(": ").append(on == 0 ? "keine Fahrt" : on == 1 ? "1 fährt mit" : on + " fahren mit");
            }
            return text.toString();
        }
        JSONObject ride = outlook.nextRide(now);
        if (ride == null) return "Keine Fahrt in den nächsten zwei Wochen";
        String day = Outlook.dayName(Outlook.date(ride), today, true);
        return (ride.isNull("start") ? day : day + " um " + Outlook.clock(ride.optLong("start")) + " Uhr") + ". " + String.join(" ", ride.optJSONArray("lines").optString(0), ride.optJSONArray("lines").optString(1));
    }
}
