// Versuch: Was macht der Startbildschirm, wenn das App-Icon auf Pro wechselt? node icon-versuch.mjs <ordner>
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const PKG = 'io.github.axor7.spritfair';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 64e6 }).toString().trim();
const sh = (c) => { try { return adb('shell', c); } catch (e) { return `FEHLER ${e.stdout || ''}${e.stderr || ''}`; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = []; const log = (...a) => { console.log(...a); lines.push(a.join(' ')); };
const shot = (n) => writeFileSync(`${out}/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64e6 }));
const focus = () => (sh('dumpsys window').match(/mCurrentFocus=.*/)?.[0] || '').replace(/.* u0 /, '').replace('}', '');
const pid = () => sh(`pidof ${PKG}`).replace(/^FEHLER\s*/, '') || 'keiner';
const nodes = () => { for (let i = 0; i < 4; i++) { sh('uiautomator dump /sdcard/ui.xml'); const x = sh('cat /sdcard/ui.xml'); if (x.includes('<node')) return x.match(/<node [^>]*>/g).map((n) => ({ text: n.match(/ text="([^"]*)"/)?.[1], desc: n.match(/content-desc="([^"]*)"/)?.[1], b: n.match(/bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/).slice(1).map(Number) })); } return []; };
const find = () => nodes().filter((n) => n.text === 'Spritfair' || n.desc === 'Spritfair');
const mid = (n) => [(n.b[0] + n.b[2]) >> 1, (n.b[1] + n.b[3]) >> 1];
const home = async () => { sh('input keyevent 3'); await sleep(1500); sh('input keyevent 3'); await sleep(1500); };
const [W, H] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);
const drawer = async () => { await home(); sh(`input swipe ${W / 2} ${H * 0.8} ${W / 2} ${H * 0.15} 250`); await sleep(2500); let f = find(); for (let i = 0; i < 4 && !f.length; i++) { sh(`input swipe ${W / 2} ${H * 0.75} ${W / 2} ${H * 0.35} 400`); await sleep(1500); f = find(); } return f; };
const place = async () => { const [n] = await drawer(); if (!n) { shot('kein-icon-in-liste'); throw new Error('nicht in der App-Liste'); } const [x, y] = mid(n); sh(`input draganddrop ${x} ${y - 40} ${W >> 1} ${(H * 0.45) | 0} 3000`); await sleep(2500); await home(); };
const onHome = async (label) => { await home(); const f = find(); log(`${label}: ${f.length} mal auf dem Startbildschirm${f.length ? ` bei ${f.map((n) => mid(n)).join(' / ')}` : ''}`); return f; };
const states = () => (sh(`dumpsys package ${PKG}`).match(/(enabled|disabled)Components:[\s\S]*?(?=\n\s*\w+Components:|\n\n|\n {4}\S)/g) || []).join(' ').replace(/\s+/g, ' ').slice(0, 300);
const step = async (name, fn) => { log(`\n## ${name}`); try { await fn(); } catch (e) { log(`FEHLT ${e.message}`); try { shot(`fehler-${name.replace(/\W+/g, '-')}`); } catch { /* egal */ } } };

log('Android', sh('getprop ro.build.version.release'), focus());
await step('A Update von alter Fassung (Icon an MainActivity) auf die Fassung mit zwei Einträgen', async () => {
  adb('install', '-r', 'alt.apk'); await sleep(2500); await place(); await onHome('vorher'); shot('a1-vorher');
  adb('install', '-r', 'neu.apk'); await sleep(6000); const f = await onHome('nach dem Update'); shot('a2-nach-update');
  if (f[0]) { sh(`input tap ${mid(f[0]).join(' ')}`); await sleep(5000); log('nach Tippen vorn:', focus()); shot('a3-getippt'); }
});
await step('B Wechsel im Hintergrund', async () => {
  adb('uninstall', PKG); await sleep(3000); adb('install', 'neu.apk'); await sleep(3000); await place(); const f = await onHome('vorher'); shot('b1-vorher');
  if (f[0]) sh(`input tap ${mid(f[0]).join(' ')}`); else sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  await sleep(8000); log('App vorn:', focus(), 'Prozess', pid());
  log(sh(`am start -n ${PKG}/.MainActivity --es icon pro --es when later`)); await sleep(1500); log('nach dem Kauf noch vorn:', focus());
  await onHome('gleich nach dem Verlassen'); shot('b2-gleich'); await sleep(8000); const g = await onHome('10 s später'); shot('b3-spaeter');
  log('Prozess', pid(), states());
  if (g[0]) { sh(`input tap ${mid(g[0]).join(' ')}`); for (let i = 0; i < 5; i++) { shot(`b4-start-${i}`); } await sleep(6000); log('nach Tippen vorn:', focus()); shot('b5-offen'); }
  await drawer(); shot('b6-app-liste'); log(`App-Liste: ${find().length} mal`);
  sh('input keyevent 187'); await sleep(2500); shot('b7-letzte-apps');
});
await step('C Update danach', async () => { adb('install', '-r', 'neu.apk'); await sleep(5000); await onHome('nach Update'); shot('c1'); log(states()); });
await step('D Neustart des Handys', async () => { adb('reboot'); await sleep(15000); adb('wait-for-device'); for (let i = 0; i < 90 && sh('getprop sys.boot_completed') !== '1'; i++) await sleep(2000); await sleep(15000); sh('input keyevent 82'); await onHome('nach Neustart'); shot('d1'); });
await step('E Wechsel im Vordergrund', async () => {
  const [n] = await onHome('vorher'); if (n) sh(`input tap ${mid(n).join(' ')}`); else sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  await sleep(8000); log('App vorn:', focus(), 'Prozess', pid());
  sh(`am start -n ${PKG}/.MainActivity --es icon normal --es when now`); await sleep(3000); log('3 s nach dem Wechsel vorn:', focus(), 'Prozess', pid()); shot('e1-nach-wechsel');
  await sleep(8000); log('11 s danach vorn:', focus()); await onHome('danach'); shot('e2');
});
await step('kein Absturz', () => { const l = adb('logcat', '-b', 'crash', '-d').split('\n').filter((x) => x.includes(PKG)); log(l.length ? l.slice(0, 5).join('\n') : 'keiner'); });
writeFileSync(`${out}/ergebnis.txt`, lines.join('\n'));
