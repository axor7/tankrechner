// Vergangene Wochen dürfen sich nicht ändern: Austritt, Wiedereintritt, neue Adressen, umgeschaltete Einstellungen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, deriveWeeks, liveWeekSnap, mergePersons, rejoined, withBefore, carFor, rotationFrom, holidayOn, publicHolidayOn, isActive } from '../js/model.js';
import { switched } from '../js/holidays.js';

const MOFR = [true, true, true, true, true, false, false];
const DI = '2026-09-29'; const MI = '2026-09-30'; const DO = '2026-10-01';
const noon = (iso) => new Date(`${iso}T12:00:00`).getTime();

const shared = () => ({
  defaultDriver: 'max', roundTrip: true, days: {},
  persons: [
    { id: 'max', name: 'Max', plan: [{ from: '2026-09-01', hin: MOFR, rueck: MOFR, at: 1 }], address: { label: 'A', lat: 49, lng: 8, at: 1 } },
    { id: 'anna', name: 'Anna', plan: [] },
  ],
  car: { consumption: 10 }, destination: { label: 'Ziel', lat: 49.5, lng: 8 },
});
const plan = [{ from: '2026-09-01', hin: MOFR, rueck: MOFR, at: 2 }];
const left = (person, date) => ({ person, at: noon(date) });

test('Austritt: Fahrten bis zu diesem Tag bleiben, danach zählt niemand mehr mit', () => {
  const data = { plan, days: { [DO]: { hin: true, at: 3 } }, paid: { x: 1 }, left: left('anna', DI) };
  const m = buildModel(shared(), [{ userId: 'u1', personId: null, data }]);
  assert.equal(m.rides('anna', DI, 'hin'), true);
  assert.equal(m.rides('anna', MI, 'hin'), false);
  assert.equal(m.rides('anna', DO, 'hin'), false); // auch kein vorab eingetragener Tag
  assert.equal(m.byId.get('anna').userId, undefined); // der Platz ist wieder frei
});

test('Austritt mit selbst angelegtem Platz: Person bleibt in der Abrechnung, ist aber nicht mehr dabei', () => {
  const m = buildModel(shared(), [{ userId: 'u1', personId: null, data: { name: 'Ben', plan, left: left('u:u1', DI) } }]);
  assert.equal(m.byId.get('u:u1').name, 'Ben');
  assert.equal(isActive(m.byId.get('u:u1')), false);
  assert.equal(m.rides('u:u1', DI, 'hin'), true);
  assert.equal(m.rides('u:u1', MI, 'hin'), false);
});

test('Neues Konto auf einem frei gewordenen Platz: Die Fahrten der ersten Person bleiben', () => {
  const m = buildModel(shared(), [
    { userId: 'u2', personId: 'anna', data: { days: { [DO]: { hin: true, at: 9 } } } },
    { userId: 'u1', personId: null, data: { plan, left: left('anna', DI) } },
  ]);
  assert.equal(m.rides('anna', DI, 'hin'), true);
  assert.equal(m.rides('anna', MI, 'hin'), false);
  assert.equal(m.rides('anna', DO, 'hin'), true);
  assert.equal(m.byId.get('anna').userId, 'u2');
});

test('Wieder beigetreten: Die Tage dazwischen zählen nicht nachträglich, danach gilt der alte Rhythmus', () => {
  const today = '2026-10-08';
  const back = rejoined({ plan, left: left('anna', DI) }, 'anna', shared().persons[1], today);
  assert.equal(back.left, undefined);
  const m = buildModel(shared(), [{ userId: 'u1', personId: 'anna', data: back }]);
  assert.deepEqual([DI, MI, '2026-10-07', today].map((date) => m.rides('anna', date, 'hin')), [true, false, false, true]);
  // anderer Platz: nur persönliche Angaben gehen mit
  assert.deepEqual(rejoined({ plan, paypal: { name: 'x' }, left: left('anna', DI) }, 'u:u1', null, today), { paypal: { name: 'x' } });
  // am selben Tag zurück: nichts verloren
  assert.deepEqual(rejoined({ plan, left: left('anna', DI) }, 'anna', null, DI), { plan });
});

test('Neue Adresse im eigenen Profil: Die offene Vorwoche rechnet mit der alten', () => {
  const monday = new Date('2026-09-28T00:00:00').getTime();
  const old = { label: 'alt', lat: 49.1, lng: 8, at: noon('2026-09-10') };
  const now = withBefore(old, { label: 'neu', lat: 49.3, lng: 8, at: noon(DI) }, monday);
  assert.deepEqual(now.before, { lat: 49.1, lng: 8, at: old.at }); // ohne den Text der alten Adresse
  const again = withBefore(now, { label: 'neu 2', lat: 49.4, lng: 8, at: noon(MI) }, monday);
  assert.equal(again.before.lat, 49.1); // zweite Änderung in derselben Woche: Es zählt weiter die von vorher
  const people = mergePersons(shared().persons, [{ userId: 'u1', personId: 'anna', data: { address: again } }]);
  assert.equal(liveWeekSnap(shared(), people, 2, monday).addresses.anna.lat, 49.1);
  assert.equal(liveWeekSnap(shared(), people, 2).addresses.anna.lat, 49.4);
});

test('„Mit Rückfahrt“ ausschalten ändert festgehaltene Wochen nicht', () => {
  const s = shared();
  const frozen = { '2026-09-21': liveWeekSnap(s, mergePersons(s.persons), 2) };
  s.roundTrip = false;
  const m = buildModel(s);
  const w = deriveWeeks(m, '2026-09-21', '2026-09-28', { frozen, live: () => liveWeekSnap(s, m.persons, 2) });
  assert.deepEqual(Object.keys(w['2026-09-21'].days['2026-09-21']), ['hin', 'rueck']);
  assert.deepEqual(Object.keys(w['2026-09-28'].days['2026-09-28']), ['hin']);
});

test('Ferien und Feiertage aus- und wieder einschalten: gilt immer erst ab diesem Tag', () => {
  const periods = [{ start: '2026-10-01', end: '2026-10-31', name: 'Ferien' }];
  let hol = { enabled: true, from: '2026-09-01', periods };
  hol = switched(hol, false, '2026-10-10');
  assert.deepEqual(['2026-10-09', '2026-10-10'].map((date) => !!holidayOn(hol, date)), [true, false]);
  hol = switched(hol, true, '2026-10-20');
  assert.deepEqual(['2026-10-09', '2026-10-10', '2026-10-19', '2026-10-20'].map((date) => !!holidayOn(hol, date)), [true, false, false, true]);
  // am selben Tag hin und her: als wäre nichts gewesen
  const same = switched(switched(hol, false, '2026-10-25'), true, '2026-10-25');
  assert.deepEqual(same.off, hol.off);
  assert.equal(!!holidayOn(same, '2026-10-25'), true);
  // war nie eingeschaltet: gilt ab heute
  const pub = switched({ enabled: false, periods }, true, '2026-10-05');
  assert.deepEqual(['2026-10-04', '2026-10-05'].map((date) => !!publicHolidayOn({ public: pub }, date)), [false, true]);
});

test('Autogas ohne eigenen Preis wird erkannt, statt still mit Benzin zu rechnen', () => {
  const week = { consumption: 7, price: 1.7, extraPerKm: 0, fuel: 'e10', prices: {}, cars: { a: { consumption: 9, fuel: 'lpg' }, b: { consumption: 9, fuel: 'lpg', price: 1.05 }, c: { consumption: 6, fuel: 'diesel' } } };
  assert.equal(carFor(week, 'a').priceMissing, true);
  assert.equal(carFor(week, 'b').priceMissing, undefined);
  assert.equal(carFor(week, 'c').priceMissing, undefined);
});

test('Abwechselnd fahren: Die Reihenfolge beginnt mit der angezeigten Woche', () => {
  const v = { ids: ['max', 'anna', 'ben'], anchor: '2026-09-28', from: '2026-09-28' };
  assert.deepEqual(rotationFrom(v, '2026-09-28'), ['max', 'anna', 'ben']);
  assert.deepEqual(rotationFrom(v, '2026-10-05'), ['anna', 'ben', 'max']);
  assert.deepEqual(rotationFrom(v, '2026-09-21'), ['ben', 'max', 'anna']);
});
