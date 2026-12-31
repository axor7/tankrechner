// Standort beim Fahren, wie ihn die App zeigt: Zustimmung und Anzeige am Steuer, das Auto auf der Karte für die Mitfahrer, Testfahrt.
// Geteilt wird in einer eigenen, unsichtbaren Seite (js/fahrt.js), damit es auch bei geschlossener App läuft. Wer wann was
// bekommt, rechnet js/live.js auf dem Handy der Person am Steuer aus. Gespeichert wird davon nichts, auch nicht auf dem Gerät.
import { update, todayIso } from './state.js';
import { inGroup, groupId, accountReady } from './account.js';
import { watchRide } from './cloud.js';
import { addDays } from './calc.js';
import { me } from './actions.js';
import { liveNative } from './platform.js';
import { createDrive, rideOf, ON } from './drive.js';
import { eventText, driverText, simulate } from './live.js';
import { toast } from './ui.js';

/** Testfahrt: auf der Website mit ?live=test, in der App nur, wenn sie mit LIVE=1 gebaut ist. Dabei verlässt nichts das Gerät. */
const TEST = !ON && (new URLSearchParams(globalThis.location?.search).get('live') === 'test' || !!liveNative()?.test);
export const liveOn = () => ON || TEST;
export const liveTest = () => TEST;

const MIN = 60_000;
const HOUR = 60 * MIN;
const QUIET = 10 * MIN; // so lange nichts gehört: wieder den normalen Plan zeigen
const DEMO_SPEED = 20;

let own = null; // was ich gerade teile: { date, driver, title, text, stops }
let phone = { problem: null, auto: false, always: 'Immer zulassen' }; // was das Handy erlaubt (LiveRidePlugin.state)
let watch = null; // Fahrt, bei der ich zusteige: { key, ride, mine, off, st, pos, at }, on = null: gerade nicht verbunden
let asleep = false; // App weggelegt: nicht verbunden bleiben, wie in js/account.js
let demo = null; // Testfahrt: { viewer, date, dir, start, base, timer }
let noShare = false; // Erlaubnis fehlt: „Losfahren“ geht bis zum Neustart ohne Standort

/** Uhrzeit – in der Testfahrt läuft sie schneller. */
export const liveNow = () => (demo ? demo.base + (Date.now() - demo.start) * DEMO_SPEED : Date.now());

let onChange = () => {};
let onMove = () => {};
/** render: neu zeichnen · move(pos): nur das Auto auf der Karte bewegen */
export function setLiveHooks({ render, move }) { if (render) onChange = render; if (move) onMove = move; }

// ---------- Zustimmung (je Person, nur auf diesem Gerät) ----------

const CONSENT = 'tankrechner:standort';
const consents = () => { try { return JSON.parse(localStorage.getItem(CONSENT)) || {}; } catch { return {}; } };
/** true, false oder undefined (noch nicht gefragt) */
export const consent = (pid) => consents()[pid];
export function setConsent(pid, yes) {
  try { localStorage.setItem(CONSENT, JSON.stringify({ ...consents(), [pid]: yes })); } catch { /* dann wird beim nächsten Mal wieder gefragt */ }
  if (yes) noShare = false;
  else stopSharing();
  tellPhone();
  onChange();
}

/** Teilt dieses Handy von selbst, sobald ich an einem Fahrtag zu Hause wegfahre? */
export const goesAlone = () => phone.auto && consent(me()) === true;
/** So heißt „Immer zulassen“ in den Einstellungen dieses Handys. null: Ohne Google-Play-Dienste geht es nur mit Tippen. */
export const alwaysLabel = () => phone.always;

const took = (next) => { phone = next; if (next.view) own = next.view; onChange(); return next; };
const refresh = async () => took(await liveNative().state());
/** Nach Standort und Mitteilungen fragen, mit always nach „Immer zulassen“. true: ist jetzt erlaubt */
export async function askPhone({ always = false } = {}) {
  const next = took(await liveNative().ask(always));
  return always ? next.auto : !next.problem;
}

// ---------- Am Steuer ----------

/** Von einer Stunde vor der geplanten Abfahrt bis eine Stunde nach der letzten Abholung. */
function due(ride, now = Date.now()) {
  const last = Math.max(...ride.stops.filter((s) => s.pickup).map((s) => s.plannedAt));
  return now > ride.stops[0].plannedAt - HOUR && now < last + HOUR;
}

/** Kann ich diese Fahrt teilen? (nur in der App, nur die Hinfahrt, nur kurz vor der Abfahrt) */
export function canShare(date, dir) {
  if (!liveOn() || noShare || demo || dir !== 'hin' || !liveNative()) return false;
  if (TEST) return !!rideOf(date);
  const ride = inGroup() && date === todayIso() ? rideOf(date) : null;
  return !!ride && due(ride);
}

const PROBLEM = {
  LOCATION: 'Die App darf deinen Standort nicht sehen.',
  PRECISE: 'Dafür braucht die App deinen genauen Standort.',
  NOTIFICATIONS: 'Dafür braucht die App Mitteilungen, damit du immer siehst, dass geteilt wird.',
  OFF: 'Der Standort ist an deinem Handy ausgeschaltet.',
};

/** Mit „Losfahren“ teilen. true: läuft. Klappt es nicht, sagt ein Hinweis warum, und „Losfahren“ öffnet danach einfach die Navigation. */
export async function startSharing(date) {
  try {
    if (!await askPhone()) throw Object.assign(new Error(), { code: phone.problem });
    await liveNative().start(date);
    own ||= { date, driver: me(), ...driverText({ phase: 'waiting' }), stops: null };
    onChange();
    return true;
  } catch (e) {
    noShare = true;
    toast(`${PROBLEM[e.code] || 'Der Standort lässt sich gerade nicht teilen.'} Tippe noch einmal auf „Losfahren“, dann startest du ohne Standort.`, 'error');
    onChange();
    return false;
  }
}

export function stopSharing() {
  if (demo) demo.drive.stop();
  else if (own) liveNative()?.stop();
}

function ended(reason) {
  own = null;
  toast(reason === 'done' ? 'Alle sind eingestiegen. Dein Standort wird nicht mehr geteilt.' : 'Dein Standort wird nicht mehr geteilt.', 'ok');
  onChange();
}

// ---------- Als Mitfahrer ----------

/** Heute Mitfahrer und gleich dran? Dann zuhören, sonst nicht. */
function listen() {
  if (demo || asleep) return;
  const mine = ON && inGroup() ? me() : null;
  const ride = mine ? rideOf(todayIso()) : null;
  const on = ride && ride.driver !== mine && due(ride) && ride.stops.some((s) => s.pickup && s.personIds.includes(mine));
  const key = on ? [groupId(), ride.rideId, mine].join('|') : '';
  if (key === (watch?.key || '')) { if (watch) { watch.ride = ride; if (!watch.on && Date.now() - watch.tried > 15_000) connect(watch); } return; }
  unwatch();
  if (!on) return;
  watch = { key, ride, mine, on: null, off: null, st: null, pos: null, at: 0 };
  connect(watch);
}

function connect(w) {
  w.tried = Date.now();
  const on = w.on = {}; // dieser Versuch gilt, bis ein anderer kommt
  watchRide(groupId(), w.ride.driver, w.mine, (x) => { if (watch === w && w.on === on) receive(x); })
    .then((off) => { if (watch === w && w.on === on) w.off = off; else off(); })
    .catch(() => { if (w.on === on) w.on = null; }); // ohne Netz: nächster Versuch beim nächsten Durchgang
}

/** Verbindung trennen, den letzten Stand aber behalten. */
function disconnect() {
  if (!watch) return;
  watch.off?.();
  Object.assign(watch, { on: null, off: null, tried: 0 });
}

function unwatch() {
  disconnect();
  watch = null;
}

function receive({ event, state: st, pos }) {
  if (st?.rideId !== watch.ride.rideId || !Array.isArray(st.stops)) return;
  const jump = watch.st?.phase !== st.phase || watch.st?.etaAt !== st.etaAt;
  Object.assign(watch, { st, at: liveNow(), pos: Number.isFinite(pos?.lat) && Number.isFinite(pos?.lng) ? pos : null });
  const note = eventText(event, st);
  if (note) toast(note.title);
  else if (st.phase === 'ended' && st.aborted) toast(`${st.driverName} teilt den Standort nicht mehr.`);
  if (watch.pos) onMove(watch.pos);
  if (jump) onChange();
}

/**
 * Was „Fahrt“ gerade zeigen soll, oder null (normaler Plan):
 * am Steuer { role: 'driver', title, text, stops } (stops: null, solange es noch nicht losging) · als Mitfahrer { role: 'rider', phase, minutes, etaAt, visibleAt, delay, place, done, pos, age, ride }
 */
export function liveView(date, dir, mine) {
  if (dir !== 'hin') return null;
  if (own?.date === date && own.driver === mine) return { role: 'driver', ...own };
  const now = liveNow();
  const { st, ride, pos, at } = watch || {};
  if (!st || ride.date !== date || watch.mine !== mine || st.phase === 'ended' || now - at > QUIET) return null;
  return {
    role: 'rider', phase: st.phase, minutes: st.phase === 'arrived' ? 0 : Math.max(1, Math.round((st.etaAt - now) / MIN)), etaAt: st.etaAt, visibleAt: st.visibleAt,
    delay: st.delayMinutes, place: st.stops[st.myStop]?.place || '', stops: st.stops, pos, age: pos ? now - pos.at : null, ride,
  };
}

// ---------- Testfahrt ----------

export const demoView = () => demo;

/** Die nächste Hinfahrt im Zeitraffer, gesehen von der ersten Person, die zusteigt ('rider'), oder von der am Steuer ('driver'). */
export async function startDemo(role) {
  const date = Array.from({ length: 21 }, (_, k) => addDays(todayIso(), k)).find((d) => rideOf(d));
  if (!date) { toast('Dafür muss eine Hinfahrt mit Adressen und Uhrzeiten geplant sein.', 'error'); return; }
  for (let i = 0; i < 40 && !rideOf(date).exact; i++) await new Promise((r) => { setTimeout(r, 200); }); // Strecke wird gerade geladen
  const ride = rideOf(date);
  const where = simulate(ride);
  const base = ride.stops[0].plannedAt - MIN;
  const viewer = role === 'driver' ? ride.driver : ride.stops.find((s) => s.pickup).personIds[0];
  demo = { viewer, date, start: Date.now(), base };
  unwatch();
  if (role !== 'driver') watch = { key: 'demo', ride, mine: viewer, off: null, st: null, pos: null, at: 0 };
  demo.drive = createDrive(ride, {
    now: liveNow,
    deliver: (list) => { for (const x of list) if (x.to === watch?.mine) receive(x); },
    show: ({ view }) => { if (role === 'driver') { own = view; onChange(); } },
    end: (reason) => { if (role === 'driver') { stopDemo(); ended(reason); } },
  });
  demo.timer = setInterval(() => {
    const now = liveNow();
    demo.drive.step({ ...where((now - base) / MIN - 1), accuracy: 8, at: now });
    if (demo && now - base > 3 * HOUR) stopDemo();
  }, 200);
  update((s) => { s.ui.rideDir = { key: date, dir: 'hin' }; });
}

export function stopDemo() {
  if (!demo) return;
  clearInterval(demo.timer);
  demo = null;
  own = null;
  watch = null;
  onChange();
}

// ---------- Start ----------

let allowed = null;
/** Das Handy muss wissen, ob es achtgeben soll: Es merkt auch bei geschlossener App, dass ich wegfahre. */
function tellPhone() {
  if (!me() && !accountReady()) return; // Anmeldung wird noch geladen
  const yes = !!me() && consent(me()) === true;
  if (yes === allowed || !liveNative()) return;
  allowed = yes;
  liveNative().allow(yes).then(refresh);
}

let tickKey = '';
/** Zeit vergeht: Minuten zählen herunter, und wer lange nichts geschickt hat, verschwindet wieder. */
function tick() {
  listen();
  tellPhone();
  const v = watch ? liveView(watch.ride.date, 'hin', watch.mine) : null;
  const key = v ? [v.phase, v.minutes, !!v.pos, Math.floor((v.age || 0) / 45_000)].join() : '';
  if (key === tickKey) return;
  tickKey = key;
  onChange();
}

export function startLive() {
  if (!liveOn()) return;
  const live = liveNative();
  live?.on('view', (view) => { own = view; onChange(); });
  live?.on('stopped', ({ reason }) => { if (own) ended(reason); });
  if (live) refresh();
  document.addEventListener('group-switched', () => { stopSharing(); unwatch(); });
  let away = 0;
  document.addEventListener('visibilitychange', () => {
    clearTimeout(away);
    asleep = false;
    if (document.hidden) { away = setTimeout(() => { asleep = true; disconnect(); }, 20_000); return; }
    if (live) refresh(); // vielleicht zurück aus den Einstellungen des Handys
    tick();
  });
  setInterval(tick, 1000);
}
