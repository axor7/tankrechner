package io.github.axor7.spritfair;

import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONException;
import org.json.JSONObject;

/** „Max ist losgefahren“ und „Max ist in 10 Minuten da“ für Mitfahrer, auch bei geschlossener App. Verschickt von supabase/functions/ride-push. */
public class PushService extends FirebaseMessagingService {

    private static final String CHANNEL = "driver";
    private static final int FIRST_ID = 10; // 1 ist die Mitteilung zur eigenen Fahrt (RideNotice)

    /** Neue Kennung von Google. An den Server geht sie beim nächsten Öffnen der App (js/push.js). */
    @Override
    public void onRegistered(@NonNull String fid) {
        SharedPreferences prefs = PushPlugin.prefs(this);
        if (prefs.getBoolean("on", false)) prefs.edit().putString("fid", fid).apply();
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        SharedPreferences prefs = PushPlugin.prefs(this);
        if (!prefs.getBoolean("on", false) || MainActivity.isVisible()) return; // in der offenen App steht es schon auf „Fahrt“
        try {
            show(this, new JSONObject(open(prefs.getString("key", ""), String.valueOf(message.getData().get("box")))), message.getSentTime());
        } catch (GeneralSecurityException | JSONException | IllegalArgumentException e) {
            // nicht für diesen Schlüssel: vor dem letzten Einschalten verschickt
        }
    }

    /** Gegenstück zu seal() in ride-push: 12 Byte Zufall, dann der Text (AES-GCM). */
    static String open(String key, String box) throws GeneralSecurityException {
        byte[] data = Base64.getDecoder().decode(box);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(Base64.getDecoder().decode(key), "AES"), new GCMParameterSpec(128, data, 0, 12));
        return new String(cipher.doFinal(data, 12, data.length - 12), StandardCharsets.UTF_8);
    }

    @SuppressLint("MissingPermission")
    static void show(Context context, JSONObject note, long sentAt) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Dein Fahrer ist unterwegs", NotificationManager.IMPORTANCE_HIGH));
        String title = note.optString("title");
        String text = note.optString("text");
        NotificationCompat.Builder notice = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notice)
            .setColor(context.getColor(R.color.notice))
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setWhen(sentAt > 0 ? sentAt : System.currentTimeMillis())
            .setShowWhen(true)
            .setAutoCancel(true)
            .setTimeoutAfter(60 * Outlook.MINUTE) // danach sitzt du im Auto
            .setContentIntent(GlancePlugin.open(context, "rides", null));
        manager.notify(FIRST_ID + Math.floorMod(title.hashCode(), 1000), notice.build()); // dieselbe Nachricht noch einmal ersetzt sich selbst
    }
}
