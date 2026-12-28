package io.github.axor7.spritfair;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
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

    /** Obere Hälfte in der einen, untere in der anderen Farbe. In der Mitte liegt immer die Seite darüber. */
    static class EdgeDrawable extends Drawable {

        private final Paint paint = new Paint();
        private int top;
        private int bottom;

        EdgeDrawable(int color) {
            top = color;
            bottom = color;
        }

        @Override
        public void draw(Canvas canvas) {
            Rect r = getBounds();
            paint.setColor(top);
            canvas.drawRect(r.left, r.top, r.right, r.centerY(), paint);
            paint.setColor(bottom);
            canvas.drawRect(r.left, r.centerY(), r.right, r.bottom, paint);
        }

        @Override
        public void setAlpha(int alpha) {}

        @Override
        public void setColorFilter(ColorFilter filter) {}

        @Override
        public int getOpacity() {
            return PixelFormat.OPAQUE;
        }
    }

    private EdgeDrawable edges;

    @Override
    public void load() {
        // Nur einmal setzen und danach umfärben: Ein neuer Hintergrund würde die Abstände des Fensters zurücksetzen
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
            getActivity().getWindow().getDecorView().invalidate();
            call.resolve();
        });
    }
}
