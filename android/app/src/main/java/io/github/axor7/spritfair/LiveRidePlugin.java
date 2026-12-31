package io.github.axor7.spritfair;

import android.Manifest;
import android.content.Context;
import android.os.Build;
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
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Verbindet js/liveride.js mit dem Standort-Dienst.
 * - state(): { problem, auto, always, view } – was fehlt noch (siehe LocationShareService.problem), geht es ohne Tippen, wie heißt
 *   „Immer zulassen“ auf diesem Handy (null: ohne Tippen geht es hier nicht), was wird gerade geteilt
 * - ask({ always }): fragt nach Standort und Mitteilungen, mit always nach „Immer zulassen“. Antwortet wie state
 * - allow({ on }): hat zugestimmt (oder nicht mehr)
 * - start({ date }), stop()
 * - Ereignisse: „view“ (siehe js/drive.js) und „stopped“ { reason }
 */
@CapacitorPlugin(
    name = "LiveRide",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }),
        @Permission(alias = "always", strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class LiveRidePlugin extends Plugin implements LocationShareService.Listener {

    @Override
    public void load() {
        LocationShareService.setListener(this);
    }

    /** Hat die Person am Steuer dem Teilen zugestimmt? */
    static boolean allowed(Context context) {
        return Outlook.prefs(context).getBoolean("share", false);
    }

    @PluginMethod
    public void allow(PluginCall call) {
        boolean on = call.getBoolean("on", false);
        if (on != allowed(getContext())) Outlook.prefs(getContext()).edit().putBoolean("share", on).remove("refused").apply(); // neu zugestimmt: noch einmal versuchen (Departure)
        Timetable.planDeparture(getContext());
        call.resolve();
    }

    @PluginMethod
    public void state(PluginCall call) {
        boolean asks = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R; // davor fragt Android in einem Fenster und ohne diese Seite
        Object always = asks ? getContext().getPackageManager().getBackgroundPermissionOptionLabel().toString() : "Immer zulassen";
        String problem = LocationShareService.problem(getContext());
        JSONObject view = LocationShareService.view();
        call.resolve(
            new JSObject()
                .put("problem", problem == null ? JSObject.NULL : problem)
                .put("auto", Departure.possible(getContext()))
                .put("always", Departure.supported(getContext()) ? always : JSObject.NULL)
                .put("view", view == null ? JSObject.NULL : view)
        );
    }

    /** Android erlaubt „Immer zulassen“ erst, wenn der Standort während der Nutzung schon erlaubt ist, deshalb in zwei Schritten. */
    @PluginMethod
    public void ask(PluginCall call) {
        List<String> missing = new ArrayList<>();
        if (call.getBoolean("always", false)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && getPermissionState("always") != PermissionState.GRANTED) missing.add("always");
        } else {
            if (!LocationShareService.granted(getContext(), Manifest.permission.ACCESS_FINE_LOCATION)) missing.add("location");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState("notifications") != PermissionState.GRANTED) missing.add("notifications");
        }
        if (missing.isEmpty()) asked(call);
        else requestPermissionForAliases(missing.toArray(new String[0]), call, "asked");
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        Timetable.planDeparture(getContext());
        state(call);
    }

    /** „Losfahren“ in der App. Fehler-Code: was fehlt, siehe LocationShareService.problem */
    @PluginMethod
    public void start(PluginCall call) {
        try {
            LocationShareService.start(getContext(), call.getString("date", ""));
            call.resolve();
        } catch (IllegalStateException e) {
            call.reject(e.getMessage(), LocationShareService.problem(getContext()));
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getBridge().executeOnMainThread(LocationShareService::stop);
        call.resolve();
    }

    @Override
    public void onView(JSONObject view) {
        try {
            notifyListeners("view", JSObject.fromJSONObject(view));
        } catch (JSONException e) {
            // kommt aus js/drive.js und ist immer lesbar
        }
    }

    @Override
    public void onStopped(String reason) {
        notifyListeners("stopped", new JSObject().put("reason", reason));
    }

    /** App geschlossen: Das Teilen läuft weiter, nur sieht hier niemand mehr zu. */
    @Override
    protected void handleOnDestroy() {
        LocationShareService.setListener(null);
    }
}
