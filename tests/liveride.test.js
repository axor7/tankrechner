import { test } from 'node:test';
import assert from 'node:assert/strict';

// Die App mit Testschalter (LIVE=1) nachstellen: Der Dienst ist hier nur eine Liste der Aufrufe.
const calls = [];
const on = {};
let refuse = null;
let auto = false;
const state = async () => ({ problem: refuse, auto, always: 'Immer zulassen', view: null });
globalThis.nativeApp = {
  live: {
    test: true,
    allow: async (yes) => { calls.push(['allow', yes]); },
    state,
    ask: (always) => { calls.push(['ask', always]); if (always) auto = true; return state(); },
    start: async (day) => { calls.push(['start', day]); },
    stop: () => calls.push(['stop']),
    on: (event, fn) => { on[event] = fn; },
  },
};
const node = () => new Proxy({ classList: { add() {}, remove() {} }, style: {}, append() {}, addEventListener() {}, setAttribute() {}, showPopover() {}, hidePopover() {} }, { get: (o, k) => o[k] ?? null, set: (o, k, v) => { o[k] = v; return true; } });
const toasts = [];
const toastEl = node();
Object.defineProperty(toastEl, 'textContent', { set: (v) => toasts.push(v), get: () => '' });
globalThis.localStorage = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = String(v); }, removeItem(k) { delete this.data[k]; } };
globalThis.document = { hidden: false, getElementById: () => toastEl, createElement: node, addEventListener() {}, body: node() };

const store = await import('../js/state.js');
const { addDays } = await import('../js/calc.js');
const { loadExample } = await import('../js/example.js');
const { canShare, startSharing, stopSharing, liveView, startLive, setConsent, goesAlone, askPhone } = await import('../js/liveride.js');
const { createDrive, rideOf } = await import('../js/drive.js');
const { simulate } = await import('../js/live.js');

store.replaceState(loadExample());
const { update, todayIso } = store;
const max = store.state.persons.find((p) => p.name === 'Max').id;
update((s) => { s.ui.me = max; });
const interval = globalThis.setInterval;
globalThis.setInterval = () => 0; // der Takt von startLive würde den Test offen halten
startLive();
globalThis.setInterval = interval;
const date = Array.from({ length: 14 }, (_, k) => addDays(todayIso(), k)).find((d) => rideOf(d)?.driver === max);
const MIN = 60_000;

const wait = () => new Promise((r) => { setImmediate(r); });

test('Die Fahrt: Mitteilung zeigt die geplanten Halte mit echten Zeiten, am Ende ist von selbst Schluss', () => {
  const t0 = Date.now();
  const ride = rideOf(date, t0);
  const shows = [];
  const sent = [];
  let now = t0;
  let over = null;
  const drive = createDrive(ride, { now: () => now, deliver: (list) => sent.push(...list), show: (x) => shows.push(structuredClone(x)), end: (reason) => { over = reason; } });
  drive.step();
  const first = shows[0].notice;
  assert.equal(first.ride.id, `${date}|hin`);
  assert.equal(first.ride.role, 'driver');
  assert.equal(first.next, 1);
  assert.equal(first.sharing, 'Dein Standort wird erst geteilt, wenn du unterwegs bist.');
  assert.ok(first.ride.stops.every((s, i, all) => !i || s.at > all[i - 1].at), 'Zeiten steigen');
  assert.ok(Math.abs(first.ride.start - t0) < MIN);
  assert.equal(first.ride.end, first.ride.stops.at(-1).at);
  assert.equal(shows[0].view.stops, null);

  // 10 Minuten zu spät los, dann die Strecke nach Plan
  const where = simulate(ride);
  for (let m = 0; m < 180 && !over; m += 0.25) { now = t0 + m * MIN; drive.step({ ...where(m - 10), accuracy: 10, at: now }); }
  assert.equal(over, 'done');
  assert.ok(sent.length);
  assert.ok(shows.find((x) => x.pace !== 'wait').notice.ride.stops[1].at - first.ride.stops[1].at > 9 * MIN, 'die Verspätung kommt an');
  const last = shows.at(-1).notice;
  assert.equal(last.next, last.ride.stops.length - 1, 'am Ende bleibt nur das Ziel');
  assert.ok(shows.some((x) => x.notice.sharing === 'Anna sieht, wo du bist.'));
  assert.ok(shows.some((x) => x.pace === 'fast'));
  const n = shows.length;
  drive.step({ ...where(0), at: now });
  drive.stop();
  assert.equal(shows.length, n, 'danach passiert nichts mehr');
});

test('Losfahren in der App: Der Dienst startet, die Seite zeigt, was er meldet', async () => {
  assert.equal(canShare(date, 'hin'), true);
  assert.equal(canShare(date, 'rueck'), false);
  assert.equal(await startSharing(date), true);
  assert.deepEqual(calls.slice(-2), [['ask', false], ['start', date]]);
  assert.equal(liveView(date, 'hin', max).title, 'Bereit zum Losfahren');
  on.view({ date, driver: max, title: 'Anna sieht, wo du bist', text: '', stops: [] });
  assert.equal(liveView(date, 'hin', max).title, 'Anna sieht, wo du bist');
  assert.equal(liveView(date, 'rueck', max), null);
  on.stopped({ reason: 'done' });
  assert.equal(liveView(date, 'hin', max), null);
  assert.match(toasts.at(-1), /^Alle sind eingestiegen/);
});

test('Beenden: Die Seite wartet, bis der Dienst fertig ist', async () => {
  await startSharing(date);
  stopSharing();
  assert.deepEqual(calls.at(-1), ['stop']);
  on.stopped({ reason: 'stopped' });
  assert.equal(liveView(date, 'hin', max), null);
  assert.equal(toasts.at(-1), 'Dein Standort wird nicht mehr geteilt.');
  calls.length = 0;
  stopSharing(); // schadet nicht
  assert.deepEqual(calls, []);
});

test('Von selbst geht es nur mit Zustimmung und „Immer zulassen“', async () => {
  assert.equal(goesAlone(), false);
  setConsent(max, true);
  await wait();
  assert.deepEqual(calls.filter(([c]) => c === 'allow').at(-1), ['allow', true]);
  assert.equal(goesAlone(), false);
  assert.equal(await askPhone({ always: true }), true);
  assert.equal(goesAlone(), true);
  setConsent(max, false);
  assert.equal(goesAlone(), false);
  assert.deepEqual(calls.filter(([c]) => c === 'allow').at(-1), ['allow', false]);
});

test('Ohne Erlaubnis: ein Hinweis, danach fährt man ohne Standort los', async () => {
  refuse = 'LOCATION';
  assert.equal(await startSharing(date), false);
  assert.match(toasts.at(-1), /darf deinen Standort nicht sehen.*startest du ohne Standort/);
  assert.equal(canShare(date, 'hin'), false);
});
