import { test } from 'node:test';
import assert from 'node:assert/strict';

// Die App mit Testschalter (LIVE=1) nachstellen: Der Dienst ist hier nur eine Liste der Aufrufe.
const calls = [];
const on = {};
let refuse = null;
globalThis.nativeApp = {
  live: {
    test: true,
    allow: (yes) => calls.push(['allow', yes]),
    start: async (notice) => { if (refuse) throw Object.assign(new Error(), { code: refuse }); calls.push(['start', JSON.parse(notice)]); },
    update: (notice, pace) => calls.push(['update', JSON.parse(notice), pace]),
    stop: () => calls.push(['stop']),
    on: (event, fn) => { on[event] = fn; },
  },
  glance: { depart: (id) => calls.push(['depart', id]) },
};
const node = () => new Proxy({ classList: { add() {}, remove() {} }, style: {}, append() {}, addEventListener() {}, setAttribute() {}, showPopover() {}, hidePopover() {} }, { get: (o, k) => o[k] ?? null, set: (o, k, v) => { o[k] = v; return true; } });
const toasts = [];
const toastEl = node();
Object.defineProperty(toastEl, 'textContent', { set: (v) => toasts.push(v), get: () => '' });
globalThis.document = { hidden: false, getElementById: () => toastEl, createElement: node, addEventListener() {}, body: node() };

const store = await import('../js/state.js');
const { addDays } = await import('../js/calc.js');
const { loadExample } = await import('../js/example.js');
const { canShare, startSharing, stopSharing, rideOf, liveView, startLive } = await import('../js/liveride.js');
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

test('Losfahren: Mitteilung zeigt die geplante Fahrt mit echten Zeiten, danach läuft alles von selbst', async () => {
  assert.equal(canShare(date, 'hin'), true);
  assert.equal(canShare(date, 'rueck'), false);
  const t0 = Date.now();
  assert.equal(await startSharing(date), true);
  const [, first] = calls.find(([c]) => c === 'start');
  assert.equal(first.ride.id, `${date}|hin`);
  assert.equal(first.ride.role, 'driver');
  assert.equal(first.next, 1);
  assert.equal(first.sharing, 'Dein Standort wird erst geteilt, wenn du unterwegs bist.');
  assert.ok(first.ride.stops.every((s, i, all) => !i || s.at > all[i - 1].at), 'Zeiten steigen');
  assert.ok(Math.abs(first.ride.start - t0) < MIN);
  assert.equal(first.ride.end, first.ride.stops.at(-1).at);
  assert.deepEqual(calls.at(-1), ['depart', `${date}|hin`]);

  // 10 Minuten zu spät los, dann die Strecke nach Plan
  calls.length = 0;
  const where = simulate(rideOf(date, t0));
  const seen = [];
  for (let m = 0; m < 180 && calls.at(-1)?.[0] !== 'stop'; m += 0.25) {
    on.location({ ...where(m - 10), accuracy: 10, at: t0 + m * MIN });
    const v = liveView(date, 'hin', max);
    if (v && seen.at(-1) !== v.title) seen.push(v.title);
  }
  const updates = calls.filter(([c]) => c === 'update');
  assert.deepEqual(calls.at(-1), ['stop']);
  assert.ok(updates.find(([, , pace]) => pace !== 'wait')[1].ride.stops[1].at - first.ride.stops[1].at > 9 * MIN, 'die Verspätung kommt an');
  const last = updates.at(-1)[1];
  assert.equal(last.next, last.ride.stops.length - 1, 'am Ende bleibt nur das Ziel');
  assert.ok(updates.some(([, n]) => n.sharing === 'Anna sieht, wo du bist.'));
  assert.ok(updates.some(([, , pace]) => pace === 'fast'));
  assert.equal(liveView(date, 'hin', max), null);
  assert.match(toasts.at(-1), /^Alle sind eingestiegen/);
});

test('In der Mitteilung beendet: Die Seite hört auch auf', async () => {
  await startSharing(date);
  assert.ok(liveView(date, 'hin', max));
  on.stopped({ reason: 'user' });
  assert.equal(liveView(date, 'hin', max), null);
  assert.equal(toasts.at(-1), 'Dein Standort wird nicht mehr geteilt.');
  stopSharing(); // schadet nicht
});

test('Ohne Erlaubnis: ein Hinweis, danach fährt man ohne Standort los', async () => {
  refuse = 'LOCATION';
  assert.equal(await startSharing(date), false);
  assert.match(toasts.at(-1), /darf deinen Standort nicht sehen.*ohne los/);
  assert.equal(canShare(date, 'hin'), false);
});
