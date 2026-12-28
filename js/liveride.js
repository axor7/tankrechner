// Standort beim Fahren: Wer fährt, tippt auf „Losfahren“, ab da läuft alles von selbst. Die Mitfahrer erfahren, dass es
// losgeht, und sehen das Auto in den 10 Minuten vor ihrer Abholung auf der Karte. Wer wann was bekommt, rechnet js/live.js
// auf dem Handy der Person am Steuer aus. Gespeichert wird davon nichts, auch nicht auf dem Gerät.
import { state, update, personById, todayIso } from './state.js';
import { inGroup, groupId, claims } from './account.js';
import { sendRide, watchRide, freshSession } from './cloud.js';
import { addDays } from './calc.js';
import { dayTrip } from './dayroute.js';
import { me } from './actions.js';
import { nameOf } from './plan.js';
import { initials, personColor } from './kit.js';
import { liveNative, glance } from './platform.js';
import { ride as plannedRide, moment } from './glance.js';
import { createTracker, eventText, driverText, simulate, STOP_MIN } from './live.js';
import { toast } from './ui.js';

/** Der Schalter. Erst einschalten, wenn supabase/live.sql eingespielt und die Datenschutzerklärung ergänzt ist (README, „Standort beim Fahren“). */
const ON = false;
/** Testfahrt: auf der Website mit ?live=test, in der App nur, wenn sie mit LIVE=1 gebaut ist. Dabei verlässt nichts das Gerät. */
const TEST = !ON && (new URLSearchParams(globalThis.location?.search).get('live') === 'test' || !!liveNative()?.test);
export const liveOn = () => ON || TEST;
export const liveTest = () => TEST;

const MIN = 60_000;
const HOUR = 60 * MIN;
const QUIET = 10 * MIN; // so lange nichts gehört: wieder den normalen Plan zeigen
const DEMO_SPEED = 20;

let drive = null; // eigene Fahrt: { ride, tracker, shown, pace, missed }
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
  onChange();
}

// ---------- Die Fahrt ----------

/** Hinfahrt eines Tages für js/live.js. startAt: so tun, als wäre die Abfahrt dann (nur für Tests). */
export function rideOf(date, startAt = null) {
  const dt = dayTrip(date, 'hin');
  const stops = dt?.stops || [];
  if (!stops.some((s) => s.kind === 'pickup') || stops.some((s) => !Number.isFinite(s.lat) || !Number.isFinite(s.lng) || s.time == null)) return null;
  const at = (min) => moment(date, min);
  const shift = startAt == null ? 0 : startAt - at(stops[0].time);
  const legs = dt.geom?.legs || dt.legs;
  return {
    rideId: `${date}/hin/${dt.driver}`, date, dir: 'hin', driver: dt.driver, driverName: nameOf(dt.driver), exact: !!dt.geom?.coords,
    coords: dt.geom?.coords || stops.map((s) => [s.lat, s.lng]),
    legs: legs.map((l) => ({ km: l.km, min: l.min || 0 })),
    stops: stops.map((s) => ({
      lat: s.lat, lng: s.lng, pickup: s.kind === 'pickup', personIds: s.people || [], place: s.town || s.place,
      mark: initials(nameOf(s.people?.[0])), color: personColor(s.people?.[0]), plannedAt: at(s.time) - (s.kind === 'pickup' ? STOP_MIN * MIN : 0) + shift, // Uhrzeiten im Plan zählen das Einsteigen mit
    })),
  };
}

/** Von einer Stunde vor der geplanten Abfahrt bis eine Stunde nach der letzten Abholung. */
function due(ride, now = Date.now()) {
  const last = Math.max(...ride.stops.filter((s) => s.pickup).map((s) => s.plannedAt));
  return now > ride.stops[0].plannedAt - HOUR && now < last + HOUR;
}

// ---------- Am Steuer ----------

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

/** Teilen starten. true: läuft. Klappt es nicht, sagt ein Hinweis warum, und „Losfahren“ öffnet danach einfach die Navigation. */
export async function startSharing(date) {
  const ride = rideOf(date, TEST ? Date.now() : null);
  if (!ride) return false;
  begin(ride);
  try {
    if (ON) await freshSession();
    await liveNative().start(notice(drive, liveNow()));
    glance()?.depart(`${date}|hin`); // danach übernimmt wieder die Mitteilung aus dem Plan
    onChange();
    return true;
  } catch (e) {
    drive = null;
    noShare = true;
    toast(`${PROBLEM[e.code] || 'Der Standort lässt sich gerade nicht teilen.'} Tipp noch einmal auf „Losfahren“, dann geht es ohne los.`, 'error');
    onChange();
    return false;
  }
}

/** Inhalt der einen Mitteilung am Steuer (RideNotice.java): die geplante Fahrt mit den echten Uhrzeiten, und wer gerade zusieht. */
function notice(d, now) {
  const own = d.tracker.driverState(now);
  const plan = plannedRide(d.ride.date, 'hin', d.ride.driver);
  const shift = d.ride.stops[0].plannedAt - (plan.stops[0].at ?? 0);
  const late = d.ride.stops.filter((s) => s.pickup).at(-1);
  const delay = own.stops.at(-1).etaAt - late.plannedAt;
  const stops = plan.stops.map((s, i, all) => ({ ...s, at: i && i < all.length - 1 ? own.stops[i - 1]?.etaAt ?? s.at : s.at + shift + (i ? delay : 0) }));
  const { title, text } = driverText(own, nameOf);
  return JSON.stringify({ ride: { ...plan, stops, start: stops[0].at, end: stops.at(-1).at }, next: 1 + (own.myStop ?? own.stops.length), sharing: own.phase === 'waiting' ? text : `${title}.` });
}

function begin(ride) { drive = { ride, tracker: createTracker(ride, liveNow()), shown: '', pace: '', missed: new Map() }; }

export function stopSharing() {
  if (!drive) return;
  drive.tracker.stop();
  step();
}

/** Neuer Standort (oder nur Zeit vergangen): ausrechnen, verschicken, eigene Mitteilung anpassen. */
function step(pos = null) {
  const d = drive;
  if (!d) return;
  const now = liveNow();
  if (pos) d.tracker.update(pos);
  else d.tracker.tick(now);
  const list = d.tracker.outbox(now);
  if (list.length) deliver(d, list);
  if (d.tracker.phase === 'ended') {
    drive = null;
    if (!demo) { liveNative()?.update(notice(d, now)); liveNative()?.stop(); } // die Mitteilung zeigt danach weiter den Plan, ab diesem Halt
    if (!demo || demo.viewer === d.ride.driver) toast(d.tracker.reason === 'done' ? 'Alle sind eingestiegen. Dein Standort ist wieder aus.' : 'Dein Standort wird nicht mehr geteilt.', 'ok');
    if (demo && demo.viewer === d.ride.driver) stopDemo();
    onChange();
    return;
  }
  const text = driverText(d.tracker.driverState(now), nameOf);
  const { pace } = d.tracker;
  if (text.title + text.text === d.shown && pace === d.pace) return;
  Object.assign(d, { shown: text.title + text.text, pace });
  if (!demo) liveNative()?.update(notice(d, now), pace);
  onChange();
}

async function deliver(d, list) {
  if (!ON) { for (const x of list) if (x.to === watch?.mine) receive(x); return; } // Testfahrt: bleibt auf dem Gerät
  const seats = claims();
  const out = list.filter((x) => seats.has(x.to)).map((x) => ({ ...x, event: x.event || d.missed.get(x.to) || null }));
  if (!out.length) return;
  try {
    await sendRide(groupId(), d.ride.driver, out);
    for (const x of out) d.missed.delete(x.to);
  } catch { // Funkloch: der nächste Stand kommt ohnehin gleich, nur „losgefahren“ und „gleich da“ müssen nachgeholt werden
    for (const x of out) if (x.event) d.missed.set(x.to, x.event);
  }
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
 * am Steuer { role: 'driver', title, text, stops } · als Mitfahrer { role: 'rider', phase, minutes, etaAt, visibleAt, delay, place, done, pos, age, ride }
 */
export function liveView(date, dir, mine) {
  if (dir !== 'hin') return null;
  const now = liveNow();
  if (drive && drive.ride.date === date && drive.ride.driver === mine) {
    const own = drive.tracker.driverState(now);
    return { role: 'driver', ...driverText(own, nameOf), stops: own.phase === 'waiting' ? null : own.stops };
  }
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
  if (!date) { toast('Dafür braucht es eine geplante Hinfahrt mit Adressen und Uhrzeit.', 'error'); return; }
  for (let i = 0; i < 40 && !rideOf(date).exact; i++) await new Promise((r) => { setTimeout(r, 200); }); // Strecke wird gerade geladen
  const ride = rideOf(date);
  const where = simulate(ride);
  const base = ride.stops[0].plannedAt - MIN;
  const viewer = role === 'driver' ? ride.driver : ride.stops.find((s) => s.pickup).personIds[0];
  demo = { viewer, date, start: Date.now(), base };
  unwatch();
  if (role !== 'driver') watch = { key: 'demo', ride, mine: viewer, off: null, st: null, pos: null, at: 0 };
  begin(ride);
  demo.timer = setInterval(() => {
    const now = liveNow();
    step({ ...where((now - base) / MIN - 1), accuracy: 8, at: now });
    if (!drive && now - base > 3 * HOUR) stopDemo();
  }, 200);
  update((s) => { s.ui.rideDir = { key: date, dir: 'hin' }; });
}

export function stopDemo() {
  if (!demo) return;
  clearInterval(demo.timer);
  demo = null;
  drive = null;
  watch = null;
  onChange();
}

// ---------- Start ----------

let allowed = null;
let tickKey = '';
/** Zeit vergeht: Minuten zählen herunter, und wer lange nichts geschickt hat, verschwindet wieder. */
function tick() {
  listen();
  const yes = !!me() && consent(me()) === true;
  if (yes !== allowed) { allowed = yes; liveNative()?.allow(yes); }
  if (drive && !demo) step();
  const v = watch ? liveView(watch.ride.date, 'hin', watch.mine) : null;
  const key = v ? [v.phase, v.minutes, !!v.pos, Math.floor((v.age || 0) / 45_000)].join() : '';
  if (key === tickKey) return;
  tickKey = key;
  onChange();
}

export function startLive() {
  if (!liveOn()) return;
  const live = liveNative();
  live?.on('location', (p) => { if (!demo) step(p); });
  live?.on('stopped', ({ reason }) => { if (reason !== 'page') stopSharing(); });
  document.addEventListener('group-switched', () => { stopSharing(); unwatch(); });
  let away = 0;
  document.addEventListener('visibilitychange', () => {
    clearTimeout(away);
    asleep = false;
    if (document.hidden) away = setTimeout(() => { asleep = true; disconnect(); }, 20_000);
    else tick();
  });
  setInterval(tick, 1000);
}
