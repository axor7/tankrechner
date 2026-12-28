// Tippt die Test-APK auf einem laufenden Emulator durch und legt Bildschirmfotos ab: node smoke.mjs <apk> <ordner>
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const [apk, out] = process.argv.slice(2);
const PKG = 'io.github.axor7.spritfair';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 64e6 }).toString().trim();
const sh = (cmd) => adb('shell', cmd);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });
// Ein leeres Bild ist unter 25 kB groß: dann hat das virtuelle Handy noch nicht gezeichnet.
async function shot(name) {
  const start = Date.now();
  let png;
  do { png = execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }); writeFileSync(`${out}/${name}.png`, png); if (png.length > 28_000) break; await sleep(500); } while (Date.now() - start < 20_000);
  if (png.length <= 28_000) throw new Error(`${name}: Bild bleibt leer`);
  if (Date.now() - start > 1500) console.log(`      ${name}: erst nach ${Date.now() - start} ms gezeichnet`);
}
const focus = () => sh('dumpsys window').match(/mCurrentFocus=.*/)?.[0] || '';
async function until(label, fn, ms = 30_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(400); }
  throw new Error(`${label}: Zeit abgelaufen (${last})`);
}

let ws; let seq = 0; const waiting = new Map();
async function connect() {
  ws?.close();
  await until('WebView', async () => {
    adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${sh(`pidof ${PKG}`)}`);
    const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((x) => x.type === 'page');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); };
    return true;
  }, 60_000);
}
async function js(expression, wait = true) {
  const id = ++seq;
  const answer = new Promise((r) => { waiting.set(id, r); });
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: wait, returnByValue: true, userGesture: true } }));
  const { result } = await Promise.race([answer, sleep(20_000).then(() => ({ result: { exceptionDetails: { text: 'keine Antwort' } } }))]);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
const click = (text) => js(`(() => { const e = [...document.querySelectorAll('dialog[open] button, dialog[open] .row, #screen button')].find((x) => (x.textContent + (x.getAttribute('aria-label') || '')).includes(${JSON.stringify(text)})); if (!e) throw new Error('nicht gefunden: ' + ${JSON.stringify(text)}); e.click(); return true; })()`);
const tab = (text) => js(`[...document.querySelectorAll('#tabs button')].find((x) => x.querySelector('.nav-label')?.textContent === ${JSON.stringify(text)}).click()`);
const screen = () => js(`document.body.dataset.screen + (document.getElementById('sheet').open ? '+fenster' : '')`);
const painted = () => until('gezeichnet', async () => { const t = await js(`performance.getEntriesByName('first-contentful-paint')[0]?.startTime`); return t && `geladen nach ${await js(`Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd)`)} ms, sichtbar nach ${Math.round(t)} ms`; });
const back = async () => { sh('input keyevent 4'); await sleep(900); };
const tapNode = (re) => {
  sh('uiautomator dump /sdcard/ui.xml'); const xml = sh('cat /sdcard/ui.xml');
  const node = xml.match(/<node [^>]*>/g).find((n) => re.test(n)); if (!node) return false;
  const [, x1, y1, x2, y2] = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).map(Number);
  sh(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`); return true;
};

// Auf langsamen Testrechnern meldet Android gern „Pixel Launcher reagiert nicht“. Das Fenster verdeckt sonst die App.
async function closeForeignErrors() {
  for (let i = 0; i < 5 && /Application Not Responding/.test(focus()) && !focus().includes(PKG); i++) { tapNode(/text="(Wait|Close app)"/); await sleep(2000); }
}

let failed = 0;
async function check(name, fn) {
  await closeForeignErrors();
  try { const r = await fn(); console.log(`ok    ${name}${r === undefined || r === true ? '' : `: ${r}`}`); } catch (e) { failed++; console.log(`FEHLT ${name}: ${e.message}`); try { await shot(`fehler-${failed}`); console.log(`      ${focus()}`); } catch { /* egal */ } }
}
const expect = async (want, fn = screen) => { let got; await until(`erwartet ${want}`, async () => { got = await fn(); if (got !== want) throw new Error(`ist ${got}`); return true; }, 8000); };

const webView = sh('dumpsys webviewupdate').match(/Current WebView package.*/)[0];
console.log(sh('getprop ro.build.version.release'), webView);
await until('Startbildschirm', async () => { await closeForeignErrors(); return /launcher/i.test(focus()) && !/Not Responding/.test(focus()); }, 90_000).catch((e) => console.log(e.message));
await check('installieren', () => { adb('install', '-r', apk); });
if (+webView.match(/, (\d+)/)[1] < 98) { // minWebViewVersion in capacitor.config.json
  await check('Hinweis statt weißer Seite', async () => { sh(`am start -W -n ${PKG}/.MainActivity`); await connect(); const t = await until('Hinweis', () => js(`document.querySelector('h1')?.textContent`)); await shot('1-veraltet'); if (!/aktualisieren/.test(t)) throw new Error(t); return t; });
  process.exit(failed ? 1 : 0);
}
await check('starten', async () => { sh(`am start -W -n ${PKG}/.MainActivity`); await connect(); await until('Willkommen', () => js(`!!document.querySelector('.welcome')`)); const t = await painted(); await sleep(1500); await shot('1-willkommen'); return `${await js(`document.querySelector('.welcome h1').textContent || document.querySelector('.welcome h1 img').alt`)}, ${t}`; });
await check('Sicherheitsabstände', () => js(`(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)'; document.body.append(d); const c = getComputedStyle(d); const r = 'oben ' + c.paddingTop + ', unten ' + c.paddingBottom + ', Fenster ' + innerWidth + 'x' + innerHeight + ', Bildschirm ' + window.screen.height; d.remove(); return r; })()`));
await check('Zurück aus Anmelden', async () => { await click('Anmelden'); await sleep(300); await shot('2-anmelden'); await back(); await until('Willkommen', () => js(`!!document.querySelector('.welcome')`), 5000); });
await check('Beispiel laden', async () => { await click('Beispiel ansehen'); await expect('rides'); await sleep(2500); await shot('3-fahrt'); });
await check('Fenster öffnen, Version', async () => { await tab('Gruppe'); await expect('group'); await shot('4-gruppe'); await click('Einstellungen'); await expect('group+fenster'); await sleep(400); await shot('5-einstellungen'); await click('Daten und Infos'); await sleep(400); await shot('5-daten'); return js(`[...document.querySelectorAll('#sheet .note')].map((x) => x.textContent).find((x) => x.includes('Version'))`); });
await check('Daten sichern', async () => {
  await click('Daten sichern'); await until('Speichern-Dialog', () => /documentsui/.test(focus()), 15_000); await sleep(1500); await shot('6-speichern');
  await until('Speichern-Knopf', () => tapNode(/text="(SAVE|Save|SPEICHERN|Speichern)"/), 15_000); await until('zurück in der App', () => focus().includes(PKG), 45_000);
  return until('Datei', () => sh('find /sdcard/Download /sdcard/Documents -name "spritfair-*.json" -size +1k 2>/dev/null'), 8000);
});
await check('Zurück: Unterseite, Einstellungen, Gruppe', async () => { await expect('group+fenster'); await back(); await until('Einstellungen', () => js(`document.querySelector('#sheet h1')?.textContent === 'Einstellungen'`), 5000); await back(); await expect('group'); });
await check('Strecke mit Karte', async () => { await js(`import('/js/state.js').then((m) => m.update((s) => { s.ui.screen = 'route'; }))`); await expect('route'); const n = await until('Kartenbilder', () => js(`document.querySelectorAll('#map canvas.leaflet-tile-loaded').length`), 20_000); await sleep(1500); await shot('7-strecke'); return `${n} Kartenbilder`; });
await check('Zurück: Strecke, Gruppe, Fahrt', async () => { await back(); await expect('group'); await back(); await expect('rides'); });
await check('Woche', async () => { await tab('Woche'); await expect('week'); await sleep(500); await shot('8-woche'); });
await check('Kasse', async () => { await tab('Kasse'); await expect('money'); await sleep(500); await shot('8-kasse'); });
// Farbe ganz oben und unten auf dem Bildschirm mit der Seite vergleichen (auch bei alter WebView, die an den Leisten endet)
const edges = () => { const b = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 64e6 }); const w = b.readUInt32LE(0); const n = b.readUInt32LE(4); const start = b.length - w * n * 4; const at = (x, y) => [...b.subarray(start + (y * w + x) * 4, start + (y * w + x) * 4 + 3)]; return { top: at(Math.round(w * 0.38), 3), bottom: at(Math.round(w * 0.1), n - 4) }; };
await check('Status- und Navigationsleiste in der Farbe der Seite', async () => {
  const out = [];
  for (const t of ['Fahrt', 'Woche', 'Kasse', 'Gruppe']) {
    await tab(t); await sleep(700);
    // Das virtuelle Handy zeichnet mit Verzögerung, deshalb mehrmals nachsehen. In „Gruppe“ liegt oben die Karte mit vielen Farben.
    out.push(await until(t, async () => {
      const page = await js(`import('/js/look.js').then((m) => ({ top: m.colorAt(innerWidth / 2, 1), bottom: m.colorAt(innerWidth / 2, innerHeight - 2) }))`);
      const seen = edges();
      for (const at of t === 'Gruppe' ? ['bottom'] : ['top', 'bottom']) if (page[at].some((v, i) => Math.abs(v - seen[at][i]) > 6)) throw new Error(`${at}: Seite ${page[at]}, Bildschirm ${seen[at]}`);
      return `${t} ${seen.top}`;
    }, 15_000));
  }
  return out.join(' · ');
});
await check('Kopieren', () => js(`navigator.clipboard.writeText('12,34').then(() => true)`));
await check('Teilen und abbrechen', async () => { await js(`window.__s = null; navigator.share({ title: 'Spritfair', text: 'Test', url: 'https://example.org' }).then(() => { window.__s = 'geteilt'; }, (e) => { window.__s = e.name; })`, false); await until('Teilen-Fenster', () => !focus().includes(`${PKG}/`), 15_000); await sleep(1200); await shot('9-teilen'); const f = focus(); await back(); await until('Ergebnis', () => js('window.__s'), 10_000); return `${f.split(' ').pop()} → ${await js('window.__s')}`; });
await check('PayPal-Link öffnet außerhalb', async () => { await tab('Kasse'); await js(`void window.open('https://paypal.me/beispiel/1.00EUR', '_blank')`, false); await until('andere App', () => !focus().includes(PKG), 15_000); await sleep(2000); const f = focus(); sh(`am start -n ${PKG}/.MainActivity`); await until('App wieder vorn', () => focus().includes(PKG), 15_000); await expect('money'); return f.split(' ').pop(); });
await check('Standort fragt nach Erlaubnis', async () => { await js(`navigator.geolocation.getCurrentPosition(() => {}, () => {})`, false); await until('Abfrage', () => /permission/i.test(focus()), 15_000); await sleep(500); await shot('10-standort'); await back(); });
await check('Einladungslink zeigt auf die Website', () => js(`import('/js/platform.js').then((m) => m.publicUrl())`));
await check('Kontoserver erreichbar', () => js(`import('/js/cloud.js').then(async (c) => { try { await c.signIn('nobody@example.org', 'falsch-123'); return 'angemeldet?'; } catch (e) { return e.message; } })`));
await check('Zurück auf „Fahrt“ legt die App in den Hintergrund', async () => { await tab('Fahrt'); await expect('rides'); await back(); await until('Startbildschirm', () => !focus().includes(PKG), 8000); sh(`pidof ${PKG}`); });
await check('Icon in der App-Übersicht', async () => { sh('input keyevent 3'); await sleep(1500); const [w, h] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number); sh(`input swipe ${w / 2} ${h * 0.85} ${w / 2} ${h * 0.2} 200`); await sleep(2500); await shot('11-icons'); });
await check('Dunkel', async () => { sh('cmd uimode night yes'); sh(`am start -n ${PKG}/.MainActivity`); try { await until('dunkle Farben', () => js(`document.documentElement.dataset.theme === 'dark'`), 10_000); await sleep(4000); await shot('12-dunkel'); } finally { sh('cmd uimode night no'); } await until('helle Farben', () => js(`document.documentElement.dataset.theme === 'light'`), 10_000); return `WebView selbst: ${await js(`matchMedia('(prefers-color-scheme: dark)').matches`) ? 'noch dunkel' : 'hell'}`; });
await check('Neustart ohne Internet', async () => { sh('cmd connectivity airplane-mode enable'); sh(`am force-stop ${PKG}`); sh(`am start -W -n ${PKG}/.MainActivity`); await connect(); await expect('rides'); const t = await painted(); await sleep(1500); await shot('13-offline'); await expect(false, () => js('navigator.onLine')).finally(() => sh('cmd connectivity airplane-mode disable')); return `Daten sind noch da, offline erkannt, ${t}`; });
await check('Tablet', async () => { sh('wm size 1600x2560'); sh('wm density 320'); await sleep(4000); await shot('14-tablet'); sh('wm size reset'); sh('wm density reset'); });
await check('kein Absturz', () => { const l = adb('logcat', '-b', 'crash', '-d').split('\n').filter((x) => x.includes(PKG)); if (l.length) throw new Error(l.slice(0, 3).join(' | ')); });
writeFileSync(`${out}/konsole.txt`, adb('logcat', '-d', '-s', 'Capacitor/Console:V', 'Capacitor:W', 'AndroidRuntime:E'));
console.log(failed ? `${failed} Prüfungen fehlgeschlagen` : 'Alles in Ordnung');
process.exit(failed ? 1 : 0);
