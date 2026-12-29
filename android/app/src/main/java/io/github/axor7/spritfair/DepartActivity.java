package io.github.axor7.spritfair;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import org.json.JSONObject;

/**
 * „Losfahren“ in der Mitteilung: stellt sie auf „unterwegs“ um und öffnet die Navigation. Unsichtbar, aber eine Activity,
 * weil Android nach dem Tippen auf eine Mitteilung sonst keine andere App öffnen lässt.
 */
public class DepartActivity extends Activity {

    static PendingIntent intent(Context context, String id) {
        Intent intent = new Intent(context, DepartActivity.class).setAction(id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String id = getIntent().getAction();
        JSONObject ride = Outlook.load(this).ride(id);
        if (ride != null) {
            RideNotice.depart(this, id);
            share(ride);
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(ride.optString("nav"))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (ActivityNotFoundException e) {
                startActivity(new Intent(this, MainActivity.class));
            }
        }
        finish();
    }

    /** Wer zugestimmt hat, teilt jetzt auch den Standort. Geht es nicht, öffnet sich trotzdem die Navigation. */
    private void share(JSONObject ride) {
        if (!ride.optString("id").endsWith("|hin") || !LiveRidePlugin.allowed(this)) return;
        try {
            LocationShareService.start(this, ride.optString("date"));
        } catch (IllegalStateException e) {
            // Erlaubnis fehlt inzwischen oder der Standort ist aus
        }
    }
}
