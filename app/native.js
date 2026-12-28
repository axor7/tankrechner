// Nur in der App: verbindet die Seite mit dem Gerät. Wird von scripts/build-app.js gebündelt und vor js/main.js geladen.
// Die Seite selbst kennt nur js/platform.js und die üblichen Browser-Funktionen (navigator.share, navigator.clipboard).
import { registerPlugin, CapacitorHttp, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Clipboard } from '@capacitor/clipboard';
import { Share } from '@capacitor/share';

const SaveFile = registerPlugin('SaveFile'); // android/app/src/main/java/…/SaveFilePlugin.java
const Look = registerPlugin('Look'); // …/LookPlugin.java
const LiveRide = registerPlugin('LiveRide'); // …/LiveRidePlugin.java

Look.addListener('night', ({ night }) => { window.systemDark = night; window.applyTheme(); }); // js/theme.js

window.nativeApp = {
  version: __APP_VERSION__, // aus package.json
  onBackButton: (fn) => { App.addListener('backButton', () => { if (!fn()) App.minimizeApp(); }); },
  // top, bottom: { color, dark } der Seite an dieser Stelle; auf dunkler Fläche helle Symbole; null = so lassen
  systemBars({ top, bottom }) {
    Look.edges({ top: top?.color, bottom: bottom?.color });
    for (const [bar, at] of [[SystemBarType.StatusBar, top], [SystemBarType.NavigationBar, bottom]]) if (at) SystemBars.setStyle({ bar, style: at.dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
  },
  saveFile: (name, text, type) => SaveFile.save({ name, text, type }),
  // Standort beim Fahren (js/liveride.js). test: Test-APK mit LIVE=1 gebaut
  live: {
    test: __LIVE_TEST__,
    start: (text) => LiveRide.start(text),
    update: (now) => LiveRide.update(now),
    stop: () => LiveRide.stop(),
    on: (event, fn) => LiveRide.addListener(event, fn),
  },
  // Senden am Gerät vorbei an der Seite: Android bremst Anfragen der Seite, sobald eine andere App vorne ist (z. B. Google Maps)
  post: async (url, headers, data) => (await CapacitorHttp.post({ url, headers, data })).status,
};

// Android WebView kennt kein navigator.share und erlaubt das Kopieren nicht überall
const define = (name, value) => Object.defineProperty(navigator, name, { value, configurable: true });

define('share', async ({ title, text, url }) => {
  try { await Share.share({ title, text, url }); } catch (e) {
    throw /cancel/i.test(e?.message) ? new DOMException(e.message, 'AbortError') : e;
  }
});
define('clipboard', { writeText: (string) => Clipboard.write({ string }) });
