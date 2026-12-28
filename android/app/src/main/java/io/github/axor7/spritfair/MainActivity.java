package io.github.axor7.spritfair;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(SaveFilePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Kein weißes Aufblitzen im Dunkelmodus, bis die Seite gezeichnet ist
        if (getBridge() != null) getBridge().getWebView().setBackgroundColor(getColor(R.color.app_background));
    }

    // Nur für den Versuch: am start --es icon pro|normal --es when now|later
    private String wanted;

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String icon = intent.getStringExtra("icon");
        if (icon == null) return;
        if ("now".equals(intent.getStringExtra("when"))) AppIcon.set(this, "pro".equals(icon));
        else wanted = icon;
    }

    @Override
    public void onStop() {
        super.onStop();
        if (wanted != null) AppIcon.set(this, "pro".equals(wanted));
        wanted = null;
    }
}
