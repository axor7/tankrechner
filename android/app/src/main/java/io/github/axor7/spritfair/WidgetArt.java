package io.github.axor7.spritfair;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.TextUtils;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Zeichnet die Widgets: dieselbe Straße, dieselben Kreise und dieselbe Schrift wie in der App. Widgets dürfen keine eigene
 * Schrift und keine eigenen Formen enthalten, deshalb entsteht ein Bild. Alle Maße in dp, gezeichnet auf einer gedachten
 * Fläche, die mit dem Widget wächst.
 */
final class WidgetArt {

    private final Context context;
    private final Typeface semibold;
    private final Typeface bold;
    private final Outlook outlook;
    private final long now;
    private final LocalDate today;

    private Canvas canvas;
    private float w;
    private float h;

    WidgetArt(Context base, boolean night, Outlook outlook, long now) {
        Configuration config = new Configuration(base.getResources().getConfiguration());
        config.uiMode = (config.uiMode & ~Configuration.UI_MODE_NIGHT_MASK) | (night ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO);
        context = base.createConfigurationContext(config);
        semibold = context.getResources().getFont(R.font.barlow_semibold);
        bold = context.getResources().getFont(R.font.barlow_bold);
        this.outlook = outlook;
        this.now = now;
        today = Outlook.dayOf(now);
    }

    /** width, height in dp, scale: Pixel je dp */
    Bitmap draw(Widgets.Kind kind, float width, float height, float scale) {
        Bitmap bitmap = Bitmap.createBitmap(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), Bitmap.Config.ARGB_8888);
        float zoom = Math.max(.7f, Math.min(1.4f, Math.min(width / kind.width, height / kind.height)));
        canvas = new Canvas(bitmap);
        canvas.scale(scale * zoom, scale * zoom);
        w = width / zoom;
        h = height / zoom;
        JSONObject ride = outlook.nextRide(now);
        JSONObject week = outlook.week(today);
        if (outlook.locked(kind.part)) message(kind, "Dieses Widget gehört zu Spritfair Pro.");
        else if (!outlook.ready()) message(kind, "Öffne Spritfair einmal, dann siehst du hier " + (kind == Widgets.Kind.MONEY ? "eure Kasse." : kind == Widgets.Kind.WEEK ? "eure Woche." : "deine Fahrt."));
        else if (kind == Widgets.Kind.MONEY) money(outlook.data.optJSONObject("money"));
        else if (kind == Widgets.Kind.WEEK ? week == null : ride == null) message(kind, "Keine Fahrt in den nächsten zwei Wochen.");
        else if (kind == Widgets.Kind.WEEK) week(week);
        else if (kind == Widgets.Kind.RIDE) rideSmall(ride);
        else rideWide(ride);
        return bitmap;
    }

    // ---------- Fahrt ----------

    private void rideSmall(JSONObject ride) {
        String asOf = outlook.asOf(today);
        text(label(ride, false), 16, 14, 18, 15, semibold, R.color.widget_ride_soft, w - 32 - (asOf.isEmpty() ? 0 : 8 + width(asOf, 13, semibold)));
        right(asOf, w - 16, 14, 18, 13, semibold, R.color.widget_ride_soft);
        text(time(ride), 16, 32, 46, 44, bold, R.color.widget_ride_text, w - 32);
        text(ride.optString("short"), 16, 78, 18, 15, semibold, R.color.widget_ride_text, w - 32);
        List<JSONObject> stops = fewStops(ride, (int) ((w - 56) / 38) + 1);
        road(stops, 0, h - 28, w, 28, 10, 12, 28, false);
    }

    private void rideWide(JSONObject ride) {
        JSONArray lines = Outlook.list(ride, "lines");
        text(label(ride, true), 20, 14, 18, 15, semibold, R.color.widget_ride_soft, w - 100);
        right(outlook.asOf(today), w - 20, 14, 18, 13, semibold, R.color.widget_ride_soft);
        text(time(ride), 20, 32, 48, 46, bold, R.color.widget_ride_text, w * .5f);
        right(lines.optString(0), w - 20, 37, 19, 15, semibold, R.color.widget_ride_text);
        right(lines.optString(1), w - 20, 56, 19, 15, semibold, R.color.widget_ride_text);
        boolean times = !ride.isNull("start");
        road(fewStops(ride, (int) ((w - 64) / 46) + 1), 8, h - (times ? 48 : 36), w - 16, 24, 18, 18, 38, times);
    }

    /** Groß steht die Uhrzeit, ohne Uhrzeit der Tag. */
    private String time(JSONObject ride) {
        return ride.isNull("start") ? Outlook.dayName(Outlook.date(ride), today, true).split(", ")[0] : Outlook.clock(ride.optLong("start"));
    }

    private String label(JSONObject ride, boolean full) {
        LocalDate day = Outlook.date(ride);
        return ride.isNull("start") ? Outlook.dayName(day, today, true).split(", ")[1] : Outlook.dayName(day, today, full);
    }

    /** Wenn der Platz nicht reicht: Start, eigener Halt und Ziel bleiben, dazwischen fallen die hinteren weg. */
    private static List<JSONObject> fewStops(JSONObject ride, int max) {
        JSONArray all = Outlook.list(ride, "stops");
        List<JSONObject> out = new ArrayList<>();
        for (int i = 0; i < all.length(); i++) out.add(all.optJSONObject(i));
        for (int i = out.size() - 2; i > 0 && out.size() > Math.max(3, max); i--) if (!out.get(i).optBoolean("me")) out.remove(i);
        return out;
    }

    /** Straße mit Halten von links nach rechts, abwechselnd oben und unten. y: Mitte der unteren Halte */
    private void road(List<JSONObject> stops, float left, float y, float width, float pad, float lift, float thick, float size, boolean times) {
        int n = stops.size();
        if (n < 2) return;
        float[] xs = new float[n];
        float[] ys = new float[n];
        Path path = new Path();
        for (int i = 0; i < n; i++) {
            xs[i] = left + pad + i * (width - 2 * pad) / (n - 1);
            ys[i] = y - (i % 2 == 0 ? lift : 0);
            if (i == 0) {
                path.moveTo(xs[0], ys[0]);
            } else {
                float mid = (xs[i] + xs[i - 1]) / 2;
                path.cubicTo(mid, ys[i - 1], mid, ys[i], xs[i], ys[i]);
            }
        }
        canvas.save();
        canvas.translate(0, 4);
        canvas.drawPath(path, line(R.color.widget_road_shadow, thick));
        canvas.restore();
        canvas.drawPath(path, line(R.color.widget_road, thick));
        Paint dash = line(R.color.widget_road_dash, 2);
        dash.setStrokeCap(Paint.Cap.BUTT);
        dash.setPathEffect(new DashPathEffect(new float[] { 6, 7 }, 0));
        canvas.drawPath(path, dash);
        for (int i = 0; i < n; i++) {
            JSONObject stop = stops.get(i);
            boolean me = stop.optBoolean("me");
            boolean goal = stop.optBoolean("goal");
            if (goal) {
                circle(xs[i], ys[i], size / 2, color(R.color.widget_accent));
                circle(xs[i], ys[i], size * .21f, color(R.color.widget_ride));
            } else {
                float s = me ? size + 6 : size;
                circle(xs[i], ys[i], s / 2, color(me ? R.color.widget_accent : R.color.widget_road));
                pearl(stop, xs[i], ys[i], s - 6);
            }
            if (times && !stop.isNull("at")) {
                text(Outlook.clock(stop.optLong("at")), xs[i], y + size / 2 + 4, 18, 15, bold, me || goal ? R.color.widget_accent : R.color.widget_ride_text, 60, Paint.Align.CENTER);
            }
        }
    }

    // ---------- Woche ----------

    private void week(JSONObject week) {
        JSONArray crew = Outlook.list(week, "crew");
        JSONArray days = Outlook.list(week, "days");
        boolean later = LocalDate.parse(week.optString("monday")).isAfter(today);
        String asOf = outlook.asOf(today);
        float end = text(later ? "Nächste Woche" : "Diese Woche", 20, 14, 24, 20, bold, R.color.widget_week_text, w - 130);
        String share = week.optString("share");
        text(asOf, end + 10, 14, 26, 13, semibold, R.color.widget_week_soft, w - 38 - end - width(share, 17, bold));
        right(share, w - 20, 14, 24, 17, bold, R.color.widget_week_text);
        int n = days.length();
        float gap = n > 5 ? 5 : 8;
        float width = (w - 32 - (n - 1) * gap) / n;
        float top = 46;
        float height = h - top - 14;
        // Feste Plätze je Person, damit man sie an jedem Tag an derselben Stelle findet
        int shown = Math.min(crew.length(), 6);
        int rows = Math.max(1, (shown + 1) / 2);
        float room = height - 50 - 9;
        float dot = Math.min(24, Math.min((width - 4) / 2 - 3, (room - (rows - 1) * 5) / rows));
        for (int i = 0; i < n; i++) {
            JSONObject day = days.optJSONObject(i);
            LocalDate date = Outlook.date(day);
            boolean isNow = date.equals(today);
            boolean past = date.isBefore(today);
            float x = 16 + i * (width + gap);
            Paint lane = fill(color(isNow ? R.color.widget_lane_now : past ? R.color.widget_lane_past : R.color.widget_lane));
            float r = Math.min(22, width / 2);
            canvas.drawRoundRect(x, top, x + width, top + height, r, r, lane);
            int text = isNow ? R.color.widget_lane_now_text : past ? R.color.widget_week_soft : R.color.widget_week_text;
            text(Outlook.weekday(date, false), x + width / 2, top + 9, 16, 14, semibold, text, width, Paint.Align.CENTER);
            text(String.valueOf(date.getDayOfMonth()), x + width / 2, top + 25, 21, 18, bold, text, width, Paint.Align.CENTER);
            JSONArray on = Outlook.list(day, "on");
            for (int k = 0; k < shown; k++) {
                boolean rides = false;
                for (int j = 0; j < on.length(); j++) rides |= on.optInt(j) == k;
                float cx = x + width / 2 + (shown == 1 ? 0 : (k % 2 == 0 ? -1 : 1) * (dot + 4) / 2);
                float cy = top + 55 + dot / 2 + (k / 2) * (dot + 5);
                if (rides) {
                    if (isNow) circle(cx, cy, dot / 2 + 1.5f, Color.WHITE);
                    pearl(crew.optJSONObject(k), cx, cy, dot);
                } else {
                    circle(cx, cy, 3.5f, color(isNow ? R.color.widget_dot_now : R.color.widget_dot));
                }
            }
        }
    }

    // ---------- Kasse ----------

    private void money(JSONObject money) {
        String asOf = outlook.asOf(today);
        String sub = money.optString("sub");
        String label = money.optString("label");
        float beside = w - 40 - width(asOf, 12.5f, semibold);
        // „Stand Mo“ steht oben rechts. Passt es dort nicht hin oder gibt es keine Unterzeile, steht es unter dem Betrag.
        boolean below = !asOf.isEmpty() && (sub.isEmpty() || width(label, 15, semibold) > beside);
        text(label, 16, 14, 18, 15, semibold, R.color.widget_money_text, below || asOf.isEmpty() ? w - 32 : beside);
        if (!below) right(asOf, w - 16, 14, 18, 12.5f, semibold, R.color.widget_money_text);
        text(money.optString("amount"), 16, 32, 44, 36, bold, R.color.widget_money_text, w - 32);
        text(below ? asOf : sub, 16, 76, 18, 15, semibold, R.color.widget_money_text, w - 32);
        JSONObject to = money.optJSONObject("to");
        if (to == null) return;
        JSONArray from = Outlook.list(money, "from");
        int lane = color(R.color.widget_money_lane);
        float y = h - 34;
        canvas.drawRoundRect(14, y - 20, w - 14, y + 20, 20, 20, fill(lane));
        float x = 34;
        int max = Math.min(from.length(), (int) ((w - 110) / 23) + 1);
        for (int i = 0; i < max; i++) {
            if (i > 0) x += 23;
            circle(x, y, 17, lane);
            pearl(from.optJSONObject(i), x, y, 30);
        }
        Paint dash = line(R.color.widget_money_dash, 2.5f);
        dash.setStrokeCap(Paint.Cap.BUTT);
        dash.setPathEffect(new DashPathEffect(new float[] { 5, 5 }, 0));
        Path path = new Path();
        path.moveTo(x + 21, y);
        path.lineTo(w - 54, y);
        canvas.drawPath(path, dash);
        pearl(to, w - 34, y, 30);
    }

    // ---------- Hinweis statt Inhalt ----------

    private void message(Widgets.Kind kind, String message) {
        TextPaint paint = paint(17, semibold, kind.text);
        StaticLayout layout = StaticLayout.Builder.obtain(message, 0, message.length(), paint, (int) (w - 36)).setAlignment(Layout.Alignment.ALIGN_NORMAL).setLineSpacing(0, .98f).build();
        canvas.save();
        canvas.translate(18, Math.max(12, (h - layout.getHeight()) / 2));
        layout.draw(canvas);
        canvas.restore();
    }

    // ---------- Bausteine ----------

    private int color(int id) {
        return context.getColor(id);
    }

    private static Paint fill(int color) {
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(color);
        return paint;
    }

    private Paint line(int color, float width) {
        Paint paint = fill(color(color));
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeWidth(width);
        return paint;
    }

    private void circle(float x, float y, float r, int color) {
        canvas.drawCircle(x, y, r, fill(color));
    }

    /** Kreis mit Buchstaben in der Farbe der Person, wie avatar() in js/kit.js. */
    private void pearl(JSONObject who, float x, float y, float size) {
        circle(x, y, size / 2, Color.parseColor(who.optString("color", "#4c5b72")));
        String mark = who.optString("mark");
        TextPaint paint = paint(size * (mark.length() > 1 ? .38f : .46f), bold, R.color.widget_ride_text);
        paint.setTextAlign(Paint.Align.CENTER);
        canvas.drawText(mark, x, y + paint.getTextSize() * .35f, paint);
    }

    private TextPaint paint(float size, Typeface face, int color) {
        TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        paint.setTypeface(face);
        paint.setTextSize(size);
        paint.setColor(color(color));
        paint.setFontFeatureSettings("tnum");
        if (size > 30) paint.setLetterSpacing(-.012f);
        return paint;
    }

    /** Eine Zeile ab top mit der Zeilenhöhe line. Zu lange Texte werden erst etwas kleiner, dann gekürzt. Gibt das Ende zurück. */
    private float text(String text, float x, float top, float line, float size, Typeface face, int color, float max, Paint.Align align) {
        if (text.isEmpty()) return x;
        TextPaint paint = paint(size, face, color);
        paint.setTextAlign(align);
        float width = paint.measureText(text);
        if (width > max) paint.setTextSize(size * Math.max(size > 30 ? .6f : .86f, max / width));
        String shown = TextUtils.ellipsize(text, paint, max + .5f, TextUtils.TruncateAt.END).toString();
        canvas.drawText(shown, x, top + line / 2 + paint.getTextSize() * .4f, paint);
        return x + paint.measureText(shown);
    }

    private float text(String text, float x, float top, float line, float size, Typeface face, int color, float max) {
        return text(text, x, top, line, size, face, color, max, Paint.Align.LEFT);
    }

    private float width(String text, float size, Typeface face) {
        return paint(size, face, R.color.widget_ride_text).measureText(text);
    }

    private void right(String text, float x, float top, float line, float size, Typeface face, int color) {
        text(text, x, top, line, size, face, color, w * .48f, Paint.Align.RIGHT);
    }
}
