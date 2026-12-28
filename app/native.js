// Nur in der App: verbindet die Seite mit dem Gerät. Wird von scripts/build-app.js gebündelt und vor js/main.js geladen.
// Die Seite selbst kennt nur js/platform.js und die üblichen Browser-Funktionen (navigator.share, navigator.clipboard).
import { registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Clipboard } from '@capacitor/clipboard';
import { Share } from '@capacitor/share';

const SaveFile = registerPlugin('SaveFile'); // android/app/src/main/java/…/SaveFilePlugin.java

window.nativeApp = {
  version: __APP_VERSION__, // aus package.json
  onBackButton: (fn) => { App.addListener('backButton', () => { if (!fn()) App.minimizeApp(); }); },
  saveFile: (name, text, type) => SaveFile.save({ name, text, type }),
};

// Android WebView kennt kein navigator.share und erlaubt das Kopieren nicht überall
const define = (name, value) => Object.defineProperty(navigator, name, { value, configurable: true });

define('share', async ({ title, text, url }) => {
  try { await Share.share({ title, text, url }); } catch (e) {
    throw /cancel/i.test(e?.message) ? new DOMException(e.message, 'AbortError') : e;
  }
});
define('clipboard', { writeText: (string) => Clipboard.write({ string }) });
