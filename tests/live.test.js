import test from 'node:test';
import assert from 'node:assert/strict';
import { createTracker, makeLine, locate, pointAt, meters, eventText, driverText, simulate, VISIBLE_MIN } from '../js/live.js';

const MIN = 60_000;
const T0 = Date.UTC(2027, 0, 12, 5, 11); // geplante Abfahrt
// Gerade Strecke nach Osten auf 49° Nord: 1° Länge sind rund 73 km
const LNG = (km) => 8 + km / (111.32 * Math.cos((49 * Math.PI) / 180));
const at = (km) => ({ lat: 49, lng: LNG(km) });
const coords = Array.from({ length: 401 }, (_, i) => [49, LNG(i / 10)]); // 40 km
// Anna nach 20 km (20 min), Ben nach 30 km (weitere 10 min + 1 min Einsteigen), Ziel nach 40 km
const trip = (over = {}) => ({
  rideId: 'g/2027-01-12/hin', date: '2027-01-12', dir: 'hin', driver: 'max', driverName: 'Max', coords,
  legs: [{ km: 20, min: 20 }, { km: 10, min: 10 }, { km: 10, min: 10 }],
  stops: [
    { ...at(0), pickup: false, personIds: ['max'], place: 'Start' },
    { ...at(20), pickup: true, personIds: ['anna'], place: 'Ettlingen', mark: 'A', color: '#b8235a', plannedAt: T0 + 20 * MIN },
    { ...at(30), pickup: true, personIds: ['ben'], place: 'Pforzheim', mark: 'B', color: '#1b7a4b', plannedAt: T0 + 31 * MIN },
    { ...at(40), pickup: false, personIds: [], place: 'Ziel' },
  ], ...over,
});

/** Fährt mit 60 km/h und sammelt alles, was hinausgeht. km(min): wo das Auto nach so vielen Minuten ist. */
function drive(tracker, km, { from = 0, until = 60, step = 1 / 6 } = {}) {
  const log = [];
  for (let m = from; m <= until; m += step) {
    const now = T0 + m * MIN;
    tracker.update({ ...at(km(m)), accuracy: 10, at: now });
    for (const x of tracker.outbox(now)) log.push({ ...x, m });
  }
  return log;
}
const steady = (m) => (m < 20 ? m : m < 21 ? 20 : m < 31 ? m - 1 : m < 32 ? 30 : m - 2);

test('Strecke: Punkt finden und Punkt nach Metern sind Gegenstücke', () => {
  const line = makeLine(trip());
  const p = pointAt(line, 12_345);
  assert.ok(Math.abs(locate(line, p).d - 12_345) < 1);
  assert.ok(Math.abs(line.stopAt[1] - 20_000) < 50);
  assert.ok(meters(at(0), at(1)) > 995 && meters(at(0), at(1)) < 1005);
});

test('Vor dem Losfahren geht nichts hinaus, auch wenn der Standort wackelt', () => {
  const t = createTracker(trip(), T0);
  for (let i = 0; i < 20; i++) {
    t.update({ ...at((i % 2) * 0.08), accuracy: 30, at: T0 + i * 15_000 });
    assert.deepEqual(t.outbox(T0 + i * 15_000), []);
  }
  assert.equal(t.phase, 'waiting');
  assert.equal(t.pace, 'wait');
});

test('Zu Fuß um den Block ist nicht losgefahren, danach mit dem Auto schon', () => {
  const t = createTracker(trip(), T0);
  const walk = (i, speed) => t.update({ ...at(i * 0.02), accuracy: 10, at: T0 + i * 15_000, ...(speed == null ? {} : { speed }) }); // 20 m in 15 s
  for (let i = 0; i < 20; i++) walk(i);
  assert.equal(t.phase, 'waiting', 'ohne Tempo vom Gerät');
  for (let i = 20; i < 30; i++) walk(i, 1.3);
  assert.equal(t.phase, 'waiting', 'mit Tempo vom Gerät');
  t.update({ ...at(0.05), accuracy: 10, speed: 9, at: T0 + 10 * MIN });
  assert.equal(t.phase, 'waiting', 'noch vor der Haustür');
  t.update({ ...at(0.4), accuracy: 10, speed: 9, at: T0 + 11 * MIN });
  assert.equal(t.phase, 'driving');
});

test('Android meldet das Losfahren erst nach ein paar Minuten: Die Mitteilung kommt dann sofort', () => {
  const log = drive(createTracker(trip(), T0), steady, { from: 3 });
  assert.ok(log[0].event === 'started' && log[0].m < 3.5);
});

test('Standort geht nur an die Person, die in den nächsten 10 Minuten abgeholt wird', () => {
  const log = drive(createTracker(trip(), T0), steady);
  for (const x of log.filter((y) => y.pos)) assert.ok(x.state.minutes <= VISIBLE_MIN, `${x.to} sieht das Auto schon ${x.state.minutes} Minuten vorher`);
  const seen = (who) => log.filter((x) => x.to === who && x.pos).map((x) => x.m);
  assert.ok(Math.min(...seen('anna')) > 9.5 && Math.min(...seen('anna')) < 10.5);
  assert.ok(Math.max(...seen('anna')) < 21.5, 'Anna sieht das Auto nach dem Einsteigen nicht mehr');
  assert.ok(Math.min(...seen('ben')) > 20.5 && Math.min(...seen('ben')) < 21.5);
  assert.ok(!log.some((x) => x.to === 'max'));
});

test('Schwankt die Ankunft um die 10 Minuten, bleibt das Auto auf der Karte, erst nach langem Stau geht es wieder weg', () => {
  const wobble = (m) => (m < 10 ? m : m < 14 ? 10 + (Math.round(m * 6) % 2 ? 0.3 : -0.3) : m - 4);
  const log = drive(createTracker(trip(), T0), wobble, { until: 23 }).filter((x) => x.to === 'anna');
  const first = log.findIndex((x) => x.state.visible);
  assert.ok(first > 0 && log.slice(first).every((x) => x.state.visible && x.pos), 'verschwindet zwischendurch');
  assert.equal(log.filter((x) => x.event === 'soon').length, 1);

  const t = createTracker(trip(), T0);
  drive(t, (m) => m, { until: 10.5 });
  assert.deepEqual(t.driverState(T0 + 10.5 * MIN).seenBy, ['anna']);
  drive(t, () => 3, { from: 11, until: 11.5 }); // Umweg: noch 17 Minuten
  assert.deepEqual(t.driverState(T0 + 11.5 * MIN).seenBy, []);
});

test('Jede Mitteilung kommt genau einmal: losgefahren, dann in 10 Minuten da, zusammen mit der Karte', () => {
  const log = drive(createTracker(trip(), T0), steady);
  for (const who of ['anna', 'ben']) assert.deepEqual(log.filter((x) => x.to === who && x.event).map((x) => x.event), ['started', 'soon']);
  const soon = log.find((x) => x.to === 'anna' && x.event === 'soon');
  assert.ok(soon.m > 9.5 && soon.m < 10.5);
  assert.ok(soon.pos);
  assert.equal(eventText('soon', soon.state).title, 'Max ist in 10 Minuten da');
});

test('Beginnt die Fahrt kurz vor der Abholung, kommt nur „losgefahren“', () => {
  const t = trip();
  t.legs[0] = { km: 20, min: 4 };
  t.stops[1].plannedAt = T0 + 4 * MIN;
  const log = drive(createTracker(t, T0), (m) => Math.min(20, m * 5), { until: 4 });
  const told = log.filter((x) => x.to === 'anna' && x.event);
  assert.deepEqual(told.map((x) => x.event), ['started']);
  assert.match(eventText('started', told[0].state).text, /^In \d Minuten in Ettlingen\. Du siehst das Auto jetzt auf der Karte\.$/);
});

test('Nach dem letzten Halt ist Schluss: ein „ended“ je Person, danach nichts mehr', () => {
  const t = createTracker(trip(), T0);
  const log = drive(t, steady, { until: 50 });
  assert.equal(t.phase, 'ended');
  assert.equal(t.reason, 'done');
  for (const who of ['anna', 'ben']) {
    const mine = log.filter((x) => x.to === who);
    assert.equal(mine.filter((x) => x.state.phase === 'ended').length, 1);
    assert.equal(mine.at(-1).state.phase, 'ended');
    assert.equal(mine.at(-1).pos, null);
  }
});

test('Beenden durch den Fahrer: alle bekommen Bescheid, kein Standort mehr', () => {
  const t = createTracker(trip(), T0);
  drive(t, steady, { until: 12 });
  t.stop();
  const out = t.outbox(T0 + 13 * MIN);
  assert.deepEqual(out.map((x) => [x.to, x.state.phase, x.state.aborted, x.pos]), [['anna', 'ended', true, null], ['ben', 'ended', true, null]]);
  t.update({ ...at(14), accuracy: 5, at: T0 + 14 * MIN });
  assert.deepEqual(t.outbox(T0 + 14 * MIN), []);
});

test('Stau: die Uhrzeit verschiebt sich, die Verspätung stimmt', () => {
  const t = createTracker(trip(), T0);
  const log = drive(t, (m) => (m < 5 ? m : m < 12 ? 5 : m - 7), { until: 15 }); // 7 Minuten Stillstand
  const last = log.filter((x) => x.to === 'anna').at(-1).state;
  assert.equal(last.delayMinutes, 7);
  assert.ok(Math.abs(last.etaAt - (T0 + 27 * MIN)) < MIN / 2);
});

test('Anderer Weg als geplant: Ankunft wird geschätzt, nichts bricht ab', () => {
  const t = createTracker(trip(), T0);
  t.update({ ...at(0), accuracy: 10, at: T0 });
  t.update({ lat: 49.03, lng: LNG(5), accuracy: 10, at: T0 + 6 * MIN }); // gut 3 km neben der Strecke
  const st = t.outbox(T0 + 6 * MIN).find((x) => x.to === 'anna').state;
  assert.ok(st.minutes > 14 && st.minutes < 25, `${st.minutes}`);
});

test('Halt ausgelassen oder andere Reihenfolge: es geht mit dem nächsten weiter', () => {
  const t = createTracker(trip(), T0);
  drive(t, (m) => m, { until: 21 }); // bei Anna vorbeigefahren
  assert.equal(t.driverState(T0 + 21 * MIN).stops[0].done, true);
  assert.equal(t.driverState(T0 + 21 * MIN).myStop, 1);
});

test('Nicht losgefahren oder viel zu spät: beendet sich von selbst', () => {
  const a = createTracker(trip(), T0);
  a.update({ ...at(0), accuracy: 10, at: T0 });
  a.tick(T0 + 46 * MIN);
  assert.equal(a.reason, 'waited');
  assert.deepEqual(a.outbox(T0 + 46 * MIN), []);
  const b = createTracker(trip(), T0);
  drive(b, (m) => Math.min(m, 5), { until: 10 });
  b.tick(T0 + 92 * MIN);
  assert.equal(b.reason, 'late');
});

test('Sparsam: wenige Nachrichten je Fahrt, Stand unter 4 KB und ohne Koordinaten', () => {
  const log = drive(createTracker(trip(), T0), steady, { step: 1 / 30 });
  assert.ok(log.length < 135, `${log.length} Nachrichten`); // zwei Mitfahrer, je 10 Minuten sichtbar
  for (const x of log) {
    const json = JSON.stringify(x.state);
    assert.ok(json.length < 4000);
    assert.ok(!/"lat"|"lng"/.test(json));
  }
});

test('An der Ampel: Standort nur noch alle 40 Sekunden, bleibt also „Live“', () => {
  const t = createTracker(trip(), T0);
  const log = drive(t, (m) => Math.min(m, 14), { until: 18, step: 1 / 30 }).filter((x) => x.to === 'anna' && x.m > 14.5);
  assert.ok(log.length >= 5 && log.length <= 7, `${log.length} Nachrichten in 3,5 Minuten`);
});

test('Testfahrt fährt nach Plan und hält an jedem Halt eine Minute', () => {
  const where = simulate(trip());
  const km = (m) => meters(at(0), where(m)) / 1000;
  for (const [m, want] of [[0, 0], [10, 10], [20.5, 20], [26, 25], [31.5, 30], [42, 40], [99, 40]]) assert.ok(Math.abs(km(m) - want) < 0.1, `nach ${m} min bei ${km(m)} km`);
});

test('Mitteilung beim Fahren sagt, wer gerade zusieht', () => {
  const t = createTracker(trip(), T0);
  const name = (p) => ({ anna: 'Anna', ben: 'Ben' })[p];
  assert.match(driverText(t.driverState(T0), name).text, /erst geteilt, wenn du unterwegs bist/);
  drive(t, steady, { until: 5 });
  assert.equal(driverText(t.driverState(T0 + 5 * MIN), name).title, 'Noch sieht dich niemand');
  drive(t, steady, { from: 5, until: 12 });
  assert.equal(driverText(t.driverState(T0 + 12 * MIN), name).title, 'Anna sieht, wo du bist');
});

test('Vereinfachte Linie: Der Halt liegt dort, wo er wirklich ist, nicht nach km', () => {
  const legs = [{ km: 22, min: 20 }, { km: 10, min: 10 }, { km: 10, min: 10 }]; // laut Router 2 km Kurven mehr als die Linie
  const line = makeLine(trip({ legs }));
  assert.ok(Math.abs(line.stopAt[1] - 20_000) < 30, `${line.stopAt[1]} m`);
  const log = drive(createTracker(trip({ legs }), T0), steady, { until: 22 });
  assert.ok(log.some((x) => x.to === 'anna' && x.state.phase === 'arrived'));
});

test('Niemand steigt zu: es wird nichts geteilt', () => {
  const t = createTracker(trip({ stops: trip().stops.map((s) => ({ ...s, pickup: false })) }), T0);
  assert.equal(t.phase, 'ended');
  t.update({ ...at(5), accuracy: 10, at: T0 + MIN });
  assert.deepEqual(t.outbox(T0 + MIN), []);
});
