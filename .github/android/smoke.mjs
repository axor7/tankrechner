// Tippt die Test-APK auf einem laufenden Emulator durch und legt Bildschirmfotos ab: node smoke.mjs <apk> <ordner> [widgets | standort]
// widgets: nur Widgets und Mitteilungen prüfen · standort: nur den Standort beim Fahren, braucht eine APK mit LIVE=1
// Ohne Hardware-Beschleunigung ist das virtuelle Handy viel langsamer. Dann wartet SLOW=6 sechsmal so lange auf jede Antwort.
// PICK='Zustimmen|Beenden' prüft nur, was so heißt.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const [apk, out, only] = process.argv.slice(2);
const SLOW = +process.env.SLOW || 1;
const PICK = process.env.PICK && new RegExp(process.env.PICK);
const PKG = 'io.github.axor7.spritfair';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 64e6 }).toString().trim();
const sh = (cmd) => adb('shell', cmd);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });
// Ein leeres Bild ist unter 25 kB groß: dann hat das virtuelle Handy noch nicht gezeichnet.
async function shot(name) {
  const start = Date.now();
  let png;
  do { png = execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }); writeFileSync(`${out}/${name}.png`, png); if (png.length > 28_000) break; await sleep(500); } while (Date.now() - start < 20_000 * SLOW);
  if (png.length <= 28_000) throw new Error(`${name}: Bild bleibt leer`);
  if (Date.now() - start > 1500) console.log(`      ${name}: erst nach ${Date.now() - start} ms gezeichnet`);
}
const focus = () => sh('dumpsys window').match(/mCurrentFocus=.*/)?.[0] || '';
async function until(label, fn, ms = 30_000) {
  const end = Date.now() + ms * SLOW;
  let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(400); }
  throw new Error(`${label}: Zeit abgelaufen (${last})`);
}

let ws; let seq = 0; const waiting = new Map();
/** driving: mit der unsichtbaren Seite reden, die eine Fahrt begleitet (app/fahrt.html), sonst mit der App. */
async function connect(driving = false) {
  ws?.close();
  await until('WebView', async () => {
    adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${sh(`pidof ${PKG}`)}`);
    const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((x) => x.type === 'page' && x.url.includes('/fahrt.html') === driving);
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; setTimeout(() => no(new Error('keine Verbindung')), 15_000); });
    ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); };
    return true;
  }, 60_000);
}
async function js(expression, wait = true) {
  const id = ++seq;
  const answer = new Promise((r) => { waiting.set(id, r); });
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: wait, returnByValue: true, userGesture: true } }));
  const { result } = await Promise.race([answer, sleep(20_000 * SLOW).then(() => ({ result: { exceptionDetails: { text: 'keine Antwort' } } }))]);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
const click = (text) => js(`(() => { const e = [...document.querySelectorAll('dialog[open] button, dialog[open] .row, #screen button')].find((x) => (x.textContent + (x.getAttribute('aria-label') || '')).includes(${JSON.stringify(text)})); if (!e) throw new Error('nicht gefunden: ' + ${JSON.stringify(text)}); e.click(); return true; })()`);
const tab = (text) => js(`[...document.querySelectorAll('#tabs button')].find((x) => x.querySelector('.nav-label')?.textContent === ${JSON.stringify(text)}).click()`);
const screen = () => js(`document.body.dataset.screen + (document.getElementById('sheet').open ? '+fenster' : '')`);
const painted = () => until('gezeichnet', async () => { const t = await js(`performance.getEntriesByName('first-contentful-paint')[0]?.startTime`); return t && `geladen nach ${await js(`Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd)`)} ms, sichtbar nach ${Math.round(t)} ms`; });
const back = async () => { sh('input keyevent 4'); await sleep(900); };
/** Mitte eines Knopfs außerhalb der App, oder null. */
const node = (re) => {
  for (let i = 0; ; i++) { try { sh('uiautomator dump /sdcard/ui.xml'); break; } catch (e) { if (i > 5) throw e; } } // solange sich etwas bewegt, gibt Android hier auf
  const found = sh('cat /sdcard/ui.xml').match(/<node [^>]*>/g).find((n) => re.test(n)); if (!found) return null;
  const [x1, y1, x2, y2] = found.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number); return `${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`;
};
const tapNode = (re) => { const at = node(re); if (at) sh(`input tap ${at}`); return !!at; };
/** Erst tippen, wenn sich nichts mehr bewegt, sonst landet der Finger beim Aufklappen daneben. */
const tapStill = async (re) => { const at = node(re); if (!at) return false; await sleep(300); if (node(re) !== at) return false; sh(`input tap ${at}`); return true; };

// Auf langsamen Testrechnern meldet Android gern „Pixel Launcher reagiert nicht“. Das Fenster verdeckt sonst die App.
async function closeForeignErrors() {
  for (let i = 0; i < 5 && /Application Not Responding/.test(focus()) && !focus().includes(PKG); i++) { tapNode(/text="(Wait|Close app)"/); await sleep(2000); }
}

let failed = 0;
let part = 'app';
async function check(name, fn, always = false) {
  if (!always && (part === 'aus' || (only && only !== part))) return;
  if (PICK && !PICK.test(name)) return;
  await closeForeignErrors();
  try { const r = await fn(); console.log(`ok    ${name}${r === undefined || r === true ? '' : `: ${r}`}`); } catch (e) { failed++; console.log(`FEHLT ${name}: ${e.message}`); try { await shot(`fehler-${failed}`); console.log(`      ${focus()}`); } catch { /* egal */ } }
}
const expect = async (want, fn = screen) => { let got; await until(`erwartet ${want}`, async () => { got = await fn(); if (got !== want) throw new Error(`ist ${got}`); return true; }, 8000); };

const webView = sh('dumpsys webviewupdate').match(/Current WebView package.*/)[0];
console.log(sh('getprop ro.build.version.release'), webView);
await until('Startbildschirm', async () => { await closeForeignErrors(); return /launcher/i.test(focus()) && !/Not Responding/.test(focus()); }, 90_000).catch((e) => console.log(e.message));
await check('installieren', () => { adb('install', '-r', apk); }, true);
if (+webView.match(/, (\d+)/)[1] < 98) { // minWebViewVersion in capacitor.config.json
  await check('Hinweis statt weißer Seite', async () => { sh(`am start -W -n ${PKG}/.MainActivity`); await connect(); const t = await until('Hinweis', () => js(`document.querySelector('h1')?.textContent`)); await shot('1-veraltet'); if (!/aktualisieren/.test(t)) throw new Error(t); return t; });
  process.exit(failed ? 1 : 0);
}
await check('starten', async () => { sh(`am start -W -n ${PKG}/.MainActivity`); await connect(); await until('Willkommen', () => js(`!!document.querySelector('.welcome')`)); const t = await painted(); await sleep(1500); await shot('1-willkommen'); return `${await js(`document.querySelector('.welcome h1').textContent || document.querySelector('.welcome h1 img').alt`)}, ${t}`; }, true);
await check('Sicherheitsabstände', () => js(`(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)'; document.body.append(d); const c = getComputedStyle(d); const r = 'oben ' + c.paddingTop + ', unten ' + c.paddingBottom + ', Fenster ' + innerWidth + 'x' + innerHeight + ', Bildschirm ' + window.screen.height; d.remove(); return r; })()`));
await check('Zurück aus Anmelden', async () => { await click('Anmelden'); await sleep(300); await shot('2-anmelden'); await back(); await until('Willkommen', () => js(`!!document.querySelector('.welcome')`), 5000); });
await check('Beispiel laden', async () => { await click('Beispiel'); await expect('rides'); await sleep(2500); await shot('3-fahrt'); }, true);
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
// ---------- Widgets und Mitteilungen ----------
part = 'widgets';
const home = async () => { sh('input keyevent 3'); await sleep(1500); };
const front = async () => { sh('cmd statusbar collapse'); sh(`am start -n ${PKG}/.MainActivity`); await until('App vorn', () => focus().includes(PKG), 15_000); };
/** Android beendet die App erst, wenn sie ganz im Hintergrund ist. */
const closeApp = async () => { await home(); await until('App zu', () => { sh(`am kill ${PKG}`); try { return !sh(`pidof ${PKG}`); } catch { return true; } }, 15_000); };
const swipe = (x1, x2) => { const [w, h] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number); sh(`input swipe ${w * x1} ${h / 2} ${w * x2} ${h / 2} 200`); };
/** Unsere Mitteilung, wie Android sie kennt, oder null. */
const notice = () => {
  const r = sh('dumpsys notification --noredact').split('NotificationRecord(').find((x) => x.includes(`pkg=${PKG}`) && x.includes('android.title='));
  const text = (key) => r.match(new RegExp(`android\\.${key}=(?:String|SpannableString) \\((.*)\\)`))?.[1] || '';
  return r ? { title: text('title'), text: text('text'), live: /PROMOTED_ONGOING/.test(r) } : null;
};
const titled = (re) => until(`Mitteilung ${re}`, () => { const n = notice(); if (!n || !re.test(n.title)) throw new Error(n ? n.title : 'keine'); return n; }, 20_000);
const shade = async (name) => { sh('cmd statusbar expand-notifications'); await sleep(2000 * Math.min(SLOW, 4)); if (name) await shot(name); };
/** Nur unsere Mitteilung aufklappen. Aufgeklappte andere schieben sie sonst aus dem Bild. */
const unfold = () => {
  sh('uiautomator dump /sdcard/ui.xml'); const box = (n) => n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number);
  const all = sh('cat /sdcard/ui.xml').match(/<node [^>]*>/g); const title = all.find((n) => /text="(Um \d\d:\d\d Uhr |Fährst du gerade los)/.test(n)); if (!title) return;
  const [, top, , bottom] = box(title); const at = all.filter((n) => /content-desc="Expand"/.test(n)).map(box).find(([, y1, , y2]) => y1 < bottom && y2 > top);
  if (at) sh(`input tap ${(at[0] + at[2]) >> 1} ${(at[1] + at[3]) >> 1}`);
};
const press = (text) => until(text, async () => { if (await tapStill(new RegExp(`text="${text}"`, 'i'))) return true; unfold(); await sleep(800); return false; }, 15_000);
const say = (n) => `${n.title} | ${n.text}${n.live ? ' | live' : ''}`;

await check('Widgets hinzufügen', async () => {
  await front(); await tab('Gruppe'); await expect('group'); await click('Einstellungen'); await expect('group+fenster'); await click('Für den Startbildschirm'); await sleep(500); await shot('15-widgets-seite');
  const placed = () => (sh('dumpsys appwidget').split(/^Hosts:/m)[0].split(/^Widgets:/m)[1] || '').split(PKG).length - 1;
  for (const [i, sub] of ['Klein: wann', 'Klein: was du', 'Breit: wer wann', 'Breit: wer an'].entries()) {
    const before = placed();
    await click(sub);
    await until('Fenster des Startbildschirms', () => tapNode(/text="(Add to home screen|Add automatically|Zum Startbildschirm hinzufügen)"/i), 20_000).catch(async (e) => { await shot(`15-anfrage-${i}`); throw e; });
    await until(`Widget ${i + 1}`, () => placed() > before, 15_000); await sleep(800);
    if (!focus().includes(PKG)) await front();
  }
  return `${placed()} Einträge`;
});
await check('Widgets auf dem Startbildschirm', async () => {
  await home(); await sleep(1500); await shot('16-widgets-1'); swipe(0.8, 0.2); await sleep(1500); await shot('16-widgets-2');
  sh('cmd uimode night yes'); try { await sleep(4000); await shot('17-widgets-dunkel-2'); await home(); await home(); await shot('17-widgets-dunkel-1'); } finally { sh('cmd uimode night no'); }
  // Je nach Platz liegen die Widgets auf der ersten oder zweiten Seite
  await sleep(2500); let seen = ''; for (const page of [1, 2]) { if (page > 1) { swipe(0.8, 0.2); await sleep(2500); } sh('uiautomator dump /sdcard/ui.xml'); seen += sh('cat /sdcard/ui.xml'); }
  const spoken = [...new Set([...seen.matchAll(/content-desc="([^"]*(?: um \d\d:\d\d Uhr|Kasse:|Woche,|Keine Fahrt)[^"]*)"/g)].map((m) => m[1]))];
  if (!spoken.length) throw new Error('kein Widget gefunden'); return spoken.join(' | ');
});
await check('Erinnerung einschalten', async () => {
  await front(); await js(`import('/js/kit.js').then((m) => m.openSheet('notices'))`); await sleep(500);
  await js(`document.querySelector('dialog[open] .switch').click()`);
  if (+sh('getprop ro.build.version.sdk') >= 33) await until('Erlaubnis', () => /permission/i.test(focus()) && tapNode(/text="(Allow|Zulassen)"/), 15_000);
  const s = await until('eingeschaltet', async () => { const x = await js('window.nativeApp.glance.state()'); return x.minutes === 30 && x; }, 8000);
  await sleep(500); await shot('18-mitteilungen'); return JSON.stringify(s);
});
// Uhr auf 20 Minuten vor die nächste Hinfahrt stellen. Die App bleibt zu, die Mitteilung muss von allein kommen.
await check('Countdown vor der Abfahrt', async () => {
  const at = await js(`import('/js/glance.js').then((m) => m.outlook().rides.find((r) => r.dir === 'hin' && r.start > Date.now() + 36e5).start)`);
  await home(); const wake = sh('dumpsys alarm').split('\n').filter((l) => l.includes(PKG) && /tag=/.test(l)).length;
  sh('settings put global auto_time 0'); try { adb('root'); await sleep(3000); adb('wait-for-device'); } catch { /* geht auch ohne */ }
  sh(`cmd alarm set-time ${at - 20 * 60_000}`); const off = Math.abs(+sh('date +%s') * 1000 - (at - 20 * 60_000)); if (off > 60_000) throw new Error(`Uhr lässt sich nicht stellen (${off} ms daneben)`);
  const n = await titled(/^Um \d\d:\d\d Uhr fährst du los$/); await shade('20-countdown'); sh('cmd statusbar collapse'); await sleep(2500); await shot('19-oben'); await shade(); return `${say(n)}, ${wake} Wecker`;
});
await check('Losfahren öffnet die Navigation, danach der nächste Halt', async () => {
  await press('Losfahren'); const n = await titled(/^Um \d\d:\d\d Uhr bei \p{L}+$/u);
  const f = await until('Navigation', () => { const x = focus(); return !/NotificationShade|launcher|=null/i.test(x) && !x.includes(PKG) && x; }, 20_000);
  await sleep(1500); await shot('21-navigation'); await home(); await shot('22-oben'); await shade('23-unterwegs'); return `${say(n)} → ${f.split(' ').pop()}`;
});
await check('Halt abhaken, dann beenden', async () => {
  await press('Anna ist da'); const n = await titled(/^Um \d\d:\d\d Uhr bei Ben$/); await sleep(800); await shot('24-halt'); await press('Beenden');
  await until('Mitteilung weg', () => !notice(), 10_000); sh('cmd statusbar collapse'); await front(); await sleep(2500); if (notice()) throw new Error('kam wieder'); return say(n);
});
await check('Mitfahrerin: Abholung, Bin da, Ich kann nicht', async () => {
  await js(`import('/js/state.js').then((m) => m.update((s) => { s.ui.me = s.persons.find((p) => p.name === 'Anna').id; }))`); await js(`window.nativeApp.glance.remind(30)`);
  const n = await titled(/^Um \d\d:\d\d Uhr holt Max dich ab$/); await home(); await shade('25-abholung'); await press('Bin da');
  await until('Teilen-Fenster', () => /chooser|resolver|intentresolver/i.test(focus()), 15_000); await sleep(1000); await shot('26-bin-da'); await back(); await shade(); await press('Ich kann nicht');
  await until('Absagen', () => js(`document.querySelector('#sheet[open] h1')?.textContent === 'Wann kannst du nicht?'`), 15_000); await sleep(800); await shot('27-absagen'); return say(n);
});
await check('Absagen nimmt die Mitteilung weg', async () => { await click('Absagen'); await until('Mitteilung weg', () => !notice(), 10_000); await home(); await shot('28-abgesagt'); });
if (!only || only === part) { sh('settings put global auto_time 1'); await front().catch(() => {}); }

// ---------- Standort beim Fahren ----------
// Fährt mit dem GPS des virtuellen Handys die Strecke ab, während eine andere App vorne ist. Verschickt wird dabei nichts.
part = await js('!!window.nativeApp.live?.test') ? 'standort' : 'aus';
if (only === 'standort' && part !== only) { console.log('FEHLT Die APK ist ohne LIVE=1 gebaut'); failed++; }
const sharing = () => { const s = sh(`dumpsys activity services ${PKG}`); return s.includes('LocationShareService') && s.includes('isForeground=true'); };
const outside = () => until('Navigation', () => { const x = focus(); return !/NotificationShade|launcher|permission|=null/i.test(x) && !x.includes(PKG) && x.split(' ').pop(); }, 20_000);
/** Uhr auf 20 Minuten vor die nächste Hinfahrt stellen, Auto vor die Haustür. Gibt die Strecke zurück: Minuten seit der Abfahrt → Ort. */
async function nextDrive() {
  sh('settings put global auto_time 0'); try { adb('root'); await sleep(3000); adb('wait-for-device'); } catch { /* geht auch ohne */ }
  const at = await js(`import('/js/glance.js').then((m) => m.outlook().rides.find((r) => r.dir === 'hin' && r.start > Date.now() + 36e5).start)`);
  sh(`cmd alarm set-time ${at - 20 * 60_000}`); if (Math.abs(+sh('date +%s') * 1000 - (at - 20 * 60_000)) > 60_000) throw new Error('Uhr lässt sich nicht stellen');
  sh('cmd location set-location-enabled true');
  const way = await until('Strecke', () => js(`Promise.all([import('/js/drive.js'), import('/js/live.js'), import('/js/state.js')]).then(([r, l, s]) => { const ride = r.rideOf(s.todayIso()); if (!ride?.exact) return null; const where = l.simulate(ride); return Array.from({ length: 1200 }, (_, i) => where(i / 10)).map((p) => [p.lat, p.lng]); })`), 30_000);
  const last = way.findIndex(([a, b]) => a === way.at(-1)[0] && b === way.at(-1)[1]) / 10;
  const car = (min) => { const [lat, lng] = way[Math.min(way.length - 1, Math.max(0, Math.round(min * 10)))]; adb('emu', 'geo', 'fix', lng.toFixed(6), lat.toFixed(6), '100', '8', min > 0 ? '35' : '0'); }; // zuletzt das Tempo in Knoten
  car(0); return { car, last };
}
let trip;
await check('Zustimmen, losfahren, Navigation kommt nach vorn', async () => {
  await front(); await connect();
  await js(`Promise.all([import('/js/state.js'), import('/js/example.js')]).then(([s, e]) => { localStorage.removeItem('tankrechner:standort'); s.replaceState(e.loadExample()); s.update((x) => { x.ui.screen = 'rides'; }); })`);
  trip = await nextDrive(); await js(`import('/js/state.js').then((m) => m.update((s) => { s.ui.rideDir = { key: m.todayIso(), dir: 'hin' }; }))`); await sleep(1500); await shot('30-fahrt');
  await click('mit Standort'); await sleep(700); await shot('31-zustimmen'); await click('Ja, teilen');
  await until('Noch ein Schritt', async () => { if (/permission/i.test(focus())) { await shot('32-erlaubnis'); tapNode(/text="(While using the app|Bei Nutzung der App|Allow|Zulassen)"/); await sleep(1200); } return js(`document.querySelector('#sheet[open] h1')?.textContent === 'Noch ein Schritt'`); }, 40_000);
  await shot('32-noch-ein-schritt'); await click('Weiter'); await until('Einstellungen', () => /permission/i.test(focus())); await sleep(1000);
  if (!tapNode(/text="(Allow all the time|Immer zulassen)"/)) throw new Error('„Immer zulassen“ steht nicht auf der Seite'); await sleep(800); await shot('32-immer-zulassen'); await back();
  await until('Dienst', sharing, 20_000);
  const f = await outside(); const n = await titled(/^Um \d\d:\d\d Uhr bei \p{L}+$/u); if (!/erst geteilt, wenn du unterwegs bist/.test(n.text)) throw new Error(n.text);
  await sleep(1500); await shot('33-navigation'); await shade('34-bereit'); sh('cmd statusbar collapse'); return `${say(n)} → ${f}`;
});
// Android hält die Seite nach 5 Minuten im Hintergrund an, deshalb länger
await check('Teilen läuft 8 Minuten im Hintergrund weiter, auch bei ausgeschaltetem Bildschirm', async () => {
  await connect(true); await until('Seite bereit', () => js('!!window.drive'));
  await js(`(() => { window.__pos = []; window.__tick = []; window.__net = []; document.addEventListener('freeze', () => { window.__still = Date.now(); }); const { step } = drive;
    drive.step = (p) => { const at = Date.now(); (p ? window.__pos : window.__tick).push(at); step(p); if (p && window.__pos.length % 3 === 0) fetch('https://axor7.github.io/tankrechner/', { cache: 'no-store' }).then((r) => window.__net.push([r.status, Date.now() - at]), (e) => window.__net.push([e.message, 0])); }; })()`);
  const start = Date.now(); let seen = null;
  const far = trip.last * 0.45; // so weit, dass noch jemand einsteigt
  for (let s = 0; s <= 480; s = (Date.now() - start) / 1000) {
    trip.car((s / 480) * far);
    const n = notice(); if (!seen && /sieht, wo du bist|sehen, wo du bist/.test(n?.text || '')) { seen = n; await shade('35-gesehen'); sh('cmd statusbar collapse'); }
    if (s > 390 && /Awake/.test(sh('dumpsys power').match(/mWakefulness=\w+/)?.[0])) sh('input keyevent 223');
    await sleep(5000);
  }
  sh('input keyevent 224'); sh('wm dismiss-keyguard'); await sleep(1000);
  if (!sharing()) throw new Error('Dienst ist weg');
  await connect(true); const { pos, tick, net, still } = await js('({ pos: window.__pos, tick: window.__tick, net: window.__net, still: window.__still })'); await connect();
  const hole = (list) => Math.max(...list.slice(1).map((t, i) => t - list[i])) / 1000; const gap = hole(pos); const pause = hole(tick); const bad = net.filter(([x]) => typeof x !== 'number');
  const r = `${pos.length} Orte, größte Lücke ${Math.round(gap)} s, Zeitgeber höchstens ${pause.toFixed(1)} s still, ${net.length} Anfragen (Antwort ${net[0]?.[0]}, längste ${Math.max(0, ...net.map((x) => x[1]))} ms), Seite ${still ? '' : 'nie '}angehalten${seen ? `, ${say(seen)}` : ''}`;
  if (gap > 45 || pause > 10 || still || bad.length || !net.length || !seen) throw new Error(`${r} ${bad.length ? bad[0][0] : ''}`); return r;
});
await check('„Beenden“ in der Mitteilung hört sofort auf', async () => {
  await home(); await shade('36-unterwegs'); await press('Beenden'); await until('Dienst beendet', () => !sharing(), 15_000); await until('Mitteilung weg', () => !notice(), 10_000);
  sh('cmd statusbar collapse'); await front(); const v = await js(`Promise.all([import('/js/liveride.js'), import('/js/state.js'), import('/js/actions.js')]).then(([r, s, a]) => r.liveView(s.todayIso(), 'hin', a.me()))`); if (v) throw new Error(`Seite teilt noch: ${v.title}`);
});
await check('App zu, „Losfahren“ in der Mitteilung teilt auch, nach der letzten Abholung ist Schluss', async () => {
  await js('window.nativeApp.glance.remind(30)'); trip = await nextDrive(); await sleep(1500); await closeApp();
  await titled(/^Um \d\d:\d\d Uhr fährst du los$/); await shade('37-countdown'); await press('Losfahren'); await until('Dienst', sharing, 40_000); const f = await outside(); await sleep(1500); await shot('38-navigation');
  const start = Date.now(); let ended = 0;
  while (!ended && Date.now() - start < 240_000) { trip.car(((Date.now() - start) / 200_000) * trip.last); await sleep(3000); if (!sharing()) ended = Math.round((Date.now() - start) / 1000); }
  if (!ended) throw new Error('teilt immer noch'); const n = await titled(/^Um \d\d:\d\d Uhr am Ziel: /); await shade('39-ziel'); await press('Beenden'); await until('Mitteilung weg', () => !notice(), 10_000); return `${f}, nach ${ended} s von selbst aus, ${say(n)}`;
});
// Android prüft das Verlassen von zu Hause nur alle paar Minuten. Danach hat die App 20 Sekunden, um das Teilen zu starten: Auf Handys ohne
// Hardware-Beschleunigung ist die Test-App dafür zu langsam, dann ohne „debuggable“ bauen und mit „cmd package compile -m speed -f“ übersetzen. Ein virtuelles Handy kennt weder WLAN noch Funkzellen in der Nähe, Google hätte
// also gar keinen Ort. Deshalb läuft Maps nebenher, wie bei jemandem, der die Navigation schon selbst gestartet hat.
await check('App zu, zu Hause wegfahren: das Teilen geht von selbst los', async () => {
  await front(); await connect(); trip = await nextDrive(); await sleep(20_000); await closeApp();
  sh('pm grant com.google.android.apps.maps android.permission.ACCESS_FINE_LOCATION'); sh('am start -a android.intent.action.VIEW -d geo:0,0 -p com.google.android.apps.maps'); await until('Maps', () => /maps/.test(focus())); await sleep(5000 * Math.min(SLOW, 4)); tapNode(/text="(SKIP|ÜBERSPRINGEN)"/i);
  for (let i = 0; i < 15; i++) { trip.car(0); await sleep(5000); } if (sharing()) throw new Error('teilt schon vor der Haustür');
  const start = Date.now(); let on = 0;
  while (!on && Date.now() - start < 480_000) { trip.car(Math.min(trip.last * 0.3, 1 + (Date.now() - start) / 60_000)); await sleep(5000); if (sharing()) on = Math.round((Date.now() - start) / 1000); else if (/gerade los/.test(notice()?.title)) throw new Error('zu langsam gestartet, dafür kam „Fährst du gerade los?“'); }
  if (!on) throw new Error('nach 8 Minuten noch nicht losgegangen'); const n = await titled(/^Um \d\d:\d\d Uhr bei /); await shade('40-von-selbst'); await press('Beenden'); await until('Dienst beendet', () => !sharing(), 15_000); return `nach ${on} s, ${say(n)}`;
});
if (!only || only === part) { sh('settings put global auto_time 1'); sh('cmd statusbar collapse'); await front().catch(() => {}); }

part = 'app';
await check('kein Absturz', () => { const l = adb('logcat', '-b', 'crash', '-d').split('\n').filter((x) => x.includes(PKG)); if (l.length) throw new Error(l.slice(0, 3).join(' | ')); }, true);
writeFileSync(`${out}/konsole.txt`, adb('logcat', '-d', '-s', 'Capacitor/Console:V', 'Capacitor:W', 'AndroidRuntime:E'));
console.log(failed ? `${failed} Prüfungen fehlgeschlagen` : 'Alles in Ordnung');
process.exit(failed ? 1 : 0);
