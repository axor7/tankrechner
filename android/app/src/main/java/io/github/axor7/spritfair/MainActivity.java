package io.github.axor7.spritfair;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static boolean visible;

    static boolean isVisible() {
        return visible;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(SaveFilePlugin.class);
        registerPlugin(LookPlugin.class);
        registerPlugin(LiveRidePlugin.class);
        registerPlugin(GlancePlugin.class);
        registerPlugin(PushPlugin.class);
        registerPlugin(GooglePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Kein weißes Aufblitzen im Dunkelmodus, bis die Seite gezeichnet ist
        if (getBridge() != null) getBridge().getWebView().setBackgroundColor(getColor(R.color.app_background));
    }

    @Override
    public void onStart() {
        super.onStart();
        visible = true;
    }

    @Override
    public void onStop() {
        visible = false;
        super.onStop();
    }
}
