// Nur in der App: verbindet die Seite mit dem Gerät. Wird von scripts/build-app.js gebündelt und vor js/main.js geladen.
// Die Seite selbst kennt nur js/platform.js und die üblichen Browser-Funktionen (navigator.share, navigator.clipboard).
import { registerPlugin, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Clipboard } from '@capacitor/clipboard';
import { Share } from '@capacitor/share';

const SaveFile = registerPlugin('SaveFile'); // android/app/src/main/java/…/SaveFilePlugin.java
const Look = registerPlugin('Look'); // …/LookPlugin.java
const LiveRide = registerPlugin('LiveRide'); // …/LiveRidePlugin.java
const Glance = registerPlugin('Glance'); // …/GlancePlugin.java
const Push = registerPlugin('Push'); // …/PushPlugin.java
const Google = registerPlugin('Google'); // …/GooglePlugin.java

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
    allow: (on) => LiveRide.allow({ on }), // zugestimmt: Das Handy merkt dann auch bei geschlossener App, dass es losgeht
    // state, ask: → { problem, auto, always, view }
    state: () => LiveRide.state(),
    ask: (always) => LiveRide.ask({ always }),
    start: (date) => LiveRide.start({ date }),
    stop: () => LiveRide.stop(),
    on: (event, fn) => LiveRide.addListener(event, fn),
  },
  // Mitteilungen bei geschlossener App (js/push.js), alle → { possible, on, allowed, fid, key }
  push: { state: () => Push.state(), on: () => Push.on(), off: () => Push.off() },
  // Anmelden mit Google (js/signin.js): signIn → { token }, ohne token abgebrochen
  google: { signIn: (options) => Google.signIn(options), forget: () => Google.forget() },
  glance: {
    set: (outlook) => Glance.set({ outlook }), // JSON aus js/glance.js
    // state, remind: → { minutes, allowed, live: 'on' | 'off' | 'none', canAdd }
    state: () => Glance.state(),
    remind: (minutes) => Glance.remind({ minutes }), // 0 = aus; fragt beim ersten Mal nach der Erlaubnis
    settings: (live) => Glance.settings({ live }),
    addWidget: (kind) => Glance.addWidget({ kind }),
    depart: (id) => Glance.depart({ id }), // der Fahrer ist auf „Losfahren“ gegangen
    onOpen: (fn) => { Glance.addListener('open', fn); },
  },
};

// Android WebView kennt kein navigator.share und erlaubt das Kopieren nicht überall
const define = (name, value) => Object.defineProperty(navigator, name, { value, configurable: true });

define('share', async ({ title, text, url }) => {
  try { await Share.share({ title, text, url }); } catch (e) {
    throw /cancel/i.test(e?.message) ? new DOMException(e.message, 'AbortError') : e;
  }
});
define('clipboard', { writeText: (string) => Clipboard.write({ string }) });
