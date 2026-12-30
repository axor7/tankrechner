package io.github.axor7.spritfair;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.FirebaseApp;
import com.google.firebase.installations.FirebaseInstallations;
import com.google.firebase.messaging.FirebaseMessaging;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * „Losgefahren“ und „gleich da“ bei geschlossener App ein- und ausschalten (js/push.js). Google erfährt erst beim Einschalten etwas
 * von diesem Handy: eine zufällige Kennung (fid). Den Text liest es nie, er kommt verschlüsselt (PushService).
 * - state(): { possible, on, allowed, fid, key }. possible: Die App ist mit google-services.json gebaut
 * - on(), off(): antworten wie state
 */
@CapacitorPlugin(name = "Push", permissions = @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notices"))
public class PushPlugin extends Plugin {

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("push", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void state(PluginCall call) {
        SharedPreferences prefs = prefs(getContext());
        call.resolve(
            new JSObject()
                .put("possible", !FirebaseApp.getApps(getContext()).isEmpty())
                .put("on", prefs.getBoolean("on", false))
                .put("allowed", NotificationManagerCompat.from(getContext()).areNotificationsEnabled())
                .put("fid", prefs.getString("fid", ""))
                .put("key", prefs.getString("key", ""))
        );
    }

    @PluginMethod
    public void on(PluginCall call) {
        boolean ask = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        if (ask) requestPermissionForAlias("notices", call, "asked");
        else asked(call);
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            state(call);
            return;
        }
        FirebaseMessaging messaging = FirebaseMessaging.getInstance();
        messaging.setAutoInitEnabled(true); // hält die Anmeldung ab jetzt frisch, neue Kennungen meldet PushService
        messaging
            .register()
            .onSuccessTask((done) -> FirebaseInstallations.getInstance().getId())
            .addOnSuccessListener((fid) -> {
                byte[] key = new byte[32];
                new SecureRandom().nextBytes(key);
                prefs(getContext()).edit().putBoolean("on", true).putString("fid", fid).putString("key", Base64.getEncoder().encodeToString(key)).apply();
                state(call);
            })
            .addOnFailureListener((e) -> {
                messaging.setAutoInitEnabled(false);
                call.reject("Das Einschalten hat nicht geklappt. Bitte prüfe deine Internetverbindung.", e);
            });
    }

    /** Ab sofort zeigt das Handy nichts mehr an, auch wenn es gerade kein Netz hat, um sich bei Google abzumelden. */
    @PluginMethod
    public void off(PluginCall call) {
        prefs(getContext()).edit().clear().apply();
        FirebaseMessaging messaging = FirebaseMessaging.getInstance();
        messaging.setAutoInitEnabled(false);
        messaging.unregister().addOnCompleteListener((done) -> FirebaseInstallations.getInstance().delete());
        state(call);
    }
}
