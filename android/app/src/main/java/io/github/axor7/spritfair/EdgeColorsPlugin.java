package io.github.axor7.spritfair;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.drawable.ColorDrawable;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Farbe hinter Status- und Navigationsleiste. Nötig bei älteren WebViews (unter Version 140): Dort endet die Seite an
 * den Leisten, und dahinter ist der Hintergrund des Fensters zu sehen. Er bekommt oben und unten die Farbe der Seite.
 */
@CapacitorPlugin(name = "EdgeColors")
public class EdgeColorsPlugin extends Plugin {

    /**
     * Obere Hälfte in der einen, untere in der anderen Farbe. In der Mitte liegt immer die Seite darüber.
     * Muss ein ColorDrawable sein: Das SystemBars-Plugin von Capacitor färbt den Hintergrund bei jedem Aufruf in der
     * Farbe des Themes. Ein ColorDrawable bleibt dabei erhalten, und setColor tut hier nichts. Alles andere würde ersetzt.
     */
    static class EdgeDrawable extends ColorDrawable {

        private final Paint paint = new Paint();
        private int top;
        private int bottom;

        EdgeDrawable(int color) {
            super(color);
            top = color;
            bottom = color;
        }

        @Override
        public void setColor(int color) {}

        @Override
        public void draw(Canvas canvas) {
            Rect r = getBounds();
            paint.setColor(top);
            canvas.drawRect(r.left, r.top, r.right, r.centerY(), paint);
            paint.setColor(bottom);
            canvas.drawRect(r.left, r.centerY(), r.right, r.bottom, paint);
        }
    }

    private EdgeDrawable edges;

    @Override
    public void load() {
        edges = new EdgeDrawable(getContext().getColor(R.color.app_background));
        getActivity().getWindow().setBackgroundDrawable(edges);
    }

    /** top, bottom: „#rrggbb“ oder weggelassen (bleibt, wie es ist). */
    @PluginMethod
    public void set(PluginCall call) {
        String top = call.getString("top");
        String bottom = call.getString("bottom");
        getBridge().executeOnMainThread(() -> {
            if (top != null) edges.top = Color.parseColor(top);
            if (bottom != null) edges.bottom = Color.parseColor(bottom);
            edges.invalidateSelf();
            call.resolve();
        });
    }
}
