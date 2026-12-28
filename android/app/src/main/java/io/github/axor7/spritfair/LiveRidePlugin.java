package io.github.axor7.spritfair;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.SystemClock;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;

/**
 * Verbindet js/liveride.js mit dem Standort-Dienst.
 * - start({ notice }): fragt nach Erlaubnis und startet. Fehler-Codes: LOCATION, PRECISE, NOTIFICATIONS, OFF
 * - update({ notice, pace }), stop()
 * - allow({ on }): hat zugestimmt; dann startet auch „Losfahren“ in der Mitteilung das Teilen
 * - Ereignisse: „location“ { lat, lng, accuracy, at } und „stopped“ { reason }
 */
@CapacitorPlugin(
    name = "LiveRide",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class LiveRidePlugin extends Plugin implements LocationShareService.Listener {

    @Override
    public void load() {
        LocationShareService.setListener(this);
    }

    @PluginMethod
    public void start(PluginCall call) {
        List<String> missing = new ArrayList<>();
        if (getPermissionState("location") != PermissionState.GRANTED) missing.add("location");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState("notifications") != PermissionState.GRANTED) missing.add("notifications");
        if (missing.isEmpty()) launch(call);
        else requestPermissionForAliases(missing.toArray(new String[0]), call, "launch");
    }

    /** Ohne sichtbare Mitteilung wird nicht geteilt: Wer fährt, soll immer sehen und beenden können, dass es läuft. */
    @PermissionCallback
    private void launch(PluginCall call) {
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            boolean rough = granted(Manifest.permission.ACCESS_COARSE_LOCATION);
            call.reject("Keine Erlaubnis für den Standort", rough ? "PRECISE" : "LOCATION");
        } else if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            call.reject("Keine Erlaubnis für Mitteilungen", "NOTIFICATIONS");
        } else if (!LocationManagerCompat.isLocationEnabled(getContext().getSystemService(LocationManager.class))) {
            call.reject("Standort ist ausgeschaltet", "OFF");
        } else {
            LocationShareService.start(getContext(), call.getString("notice", "{}"));
            call.resolve();
        }
    }

    static boolean allowed(Context context) {
        return Outlook.prefs(context).getBoolean("share", false);
    }

    @PluginMethod
    public void allow(PluginCall call) {
        Outlook.prefs(getContext()).edit().putBoolean("share", call.getBoolean("on", false)).apply();
        call.resolve();
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void update(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            LocationShareService.update(call.getString("notice"), call.getString("pace"));
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            LocationShareService.stop("page");
            call.resolve();
        });
    }

    @Override
    public void onLocation(Location l) {
        long at = System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1_000_000; // nach der Uhr des Handys, nicht der Satelliten
        notifyListeners("location", new JSObject().put("lat", l.getLatitude()).put("lng", l.getLongitude()).put("accuracy", l.hasAccuracy() ? l.getAccuracy() : 0).put("at", at));
    }

    @Override
    public void onStopped(String reason) {
        notifyListeners("stopped", new JSObject().put("reason", reason));
    }

    @Override
    protected void handleOnDestroy() {
        LocationShareService.stop("page");
        LocationShareService.setListener(null);
    }
}
