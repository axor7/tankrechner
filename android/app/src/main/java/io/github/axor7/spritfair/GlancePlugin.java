package io.github.axor7.spritfair;

import android.Manifest;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONException;

/**
 * Widgets und Mitteilungen aus Sicht der Seite: nimmt den Ausblick entgegen (js/glance.js) und schaltet die Erinnerung.
 * Ereignis „open“ { screen, date }: Jemand hat ein Widget oder „Ich kann nicht“ angetippt.
 * Mit screen „leave“: „Losfahren“ in der Mitteilung, und die Person am Steuer teilt ihren Standort.
 */
@CapacitorPlugin(name = "Glance", permissions = @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notices"))
public class GlancePlugin extends Plugin {

    private static final String OPEN = "io.github.axor7.spritfair.OPEN";

    /** Öffnet die App in einem Bereich. date: dort gleich für diesen Tag absagen, sonst null. */
    static PendingIntent open(Context context, String screen, String date) {
        return PendingIntent.getActivity(context, (screen + date).hashCode(), openIntent(context, screen, date), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static Intent openIntent(Context context, String screen, String date) {
        return new Intent(context, MainActivity.class).setAction(OPEN).putExtra("screen", screen).putExtra("date", date).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    @Override
    public void load() {
        Intent intent = getActivity().getIntent();
        // Aus „Zuletzt verwendet“ kommt der alte Wunsch noch einmal mit, der ist erledigt
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) handleOnNewIntent(intent);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (!OPEN.equals(intent.getAction())) return;
        notifyListeners("open", new JSObject().put("screen", intent.getStringExtra("screen")).put("date", intent.getStringExtra("date")), true);
    }

    @PluginMethod
    public void set(PluginCall call) {
        try {
            Outlook.save(getContext(), call.getString("outlook", "{}"));
        } catch (JSONException e) {
            call.reject("Ausblick ist kein JSON", e);
            return;
        }
        Timetable.planWidgets(getContext());
        Timetable.planNotice(getContext());
        call.resolve();
    }

    @PluginMethod
    public void state(PluginCall call) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(getContext());
        call.resolve(
            new JSObject()
                .put("minutes", Outlook.prefs(getContext()).getInt("remind", 0))
                .put("allowed", manager.areNotificationsEnabled())
                .put("live", Build.VERSION.SDK_INT < 36 ? "none" : manager.canPostPromotedNotifications() ? "on" : "off")
                .put("canAdd", AppWidgetManager.getInstance(getContext()).isRequestPinAppWidgetSupported())
        );
    }

    /** minutes: so lange vor der Fahrt erinnern, 0 = aus. Antwortet wie state. */
    @PluginMethod
    public void remind(PluginCall call) {
        boolean ask = call.getInt("minutes", 0) > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        if (ask) requestPermissionForAlias("notices", call, "asked");
        else asked(call);
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        boolean allowed = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        Outlook.prefs(getContext()).edit().putInt("remind", allowed ? call.getInt("minutes", 0) : 0).remove("gone").apply();
        Timetable.planNotice(getContext());
        state(call);
    }

    /** Einstellungen des Geräts zu den Mitteilungen der App, live: ob sie oben in der Statusleiste stehen dürfen. */
    @PluginMethod
    public void settings(PluginCall call) {
        Context context = getContext();
        boolean live = call.getBoolean("live", false) && Build.VERSION.SDK_INT >= 36;
        Intent intent = new Intent(live ? Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS : Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
        try {
            getActivity().startActivity(intent);
        } catch (ActivityNotFoundException e) {
            getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.getPackageName(), null)));
        }
        call.resolve();
    }

    /** Fragt den Startbildschirm, ob er das Widget ablegt. */
    @PluginMethod
    public void addWidget(PluginCall call) {
        Widgets.Kind kind = Widgets.Kind.of(call.getString("kind", ""));
        if (kind != null) AppWidgetManager.getInstance(getContext()).requestPinAppWidget(new ComponentName(getContext(), kind.provider), null, null);
        call.resolve();
    }

    /** „Losfahren“ in der App. */
    @PluginMethod
    public void depart(PluginCall call) {
        if (Outlook.prefs(getContext()).getInt("remind", 0) > 0) RideNotice.depart(getContext(), call.getString("id", ""));
        call.resolve();
    }
}
