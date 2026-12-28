package io.github.axor7.spritfair;

import android.app.Activity;
import android.content.ComponentName;
import android.content.pm.PackageManager;
import android.os.Build;
import java.util.List;

/** Wechselt das Symbol auf dem Startbildschirm zwischen normal und Pro. */
final class AppIcon {
    private AppIcon() {}

    static boolean isPro(Activity a) {
        return a.getPackageManager().getComponentEnabledSetting(name(a, true)) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    static void set(Activity a, boolean pro) {
        if (isPro(a) == pro) return;
        PackageManager pm = a.getPackageManager();
        int on = PackageManager.COMPONENT_ENABLED_STATE_ENABLED, off = PackageManager.COMPONENT_ENABLED_STATE_DISABLED, keep = PackageManager.DONT_KILL_APP;
        if (Build.VERSION.SDK_INT >= 31) a.getSplashScreen().setSplashScreenTheme(pro ? R.style.AppTheme_NoActionBarLaunch_Pro : R.style.AppTheme_NoActionBarLaunch);
        if (Build.VERSION.SDK_INT >= 33) {
            pm.setComponentEnabledSettings(List.of(
                new PackageManager.ComponentEnabledSetting(name(a, pro), on, keep),
                new PackageManager.ComponentEnabledSetting(name(a, !pro), off, keep)));
        } else {
            pm.setComponentEnabledSetting(name(a, pro), on, keep);
            pm.setComponentEnabledSetting(name(a, !pro), off, keep);
        }
    }

    private static ComponentName name(Activity a, boolean pro) {
        return new ComponentName(a, a.getPackageName() + (pro ? ".IconPro" : ".IconNormal"));
    }
}
