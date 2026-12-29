import { test } from 'node:test';
import assert from 'node:assert/strict';
import { state, replaceState, update, todayIso } from '../js/state.js';
import { addDays, mondayOf } from '../js/calc.js';
import { loadExample } from '../js/example.js';
import { outlook, moment, PRO_PARTS } from '../js/glance.js';

const as = (name) => { replaceState(loadExample()); const id = state.persons.find((p) => p.name === name).id; update((s) => { s.ui.me = id; }); return outlook(); };

test('Ausblick des Fahrers: Uhrzeit, Halte, wer einsteigt, Navigation', () => {
  const o = as('Max');
  const r = o.rides.find((x) => x.dir === 'hin' && x.stops.length === 4);
  assert.equal(r.role, 'driver');
  assert.equal(r.start, r.stops[0].at);
  assert.equal(r.end, r.stops.at(-1).at);
  assert.deepEqual(r.stops.map((s) => [s.mark, s.me, s.goal]), [['M', true, false], ['A', false, false], ['B', false, false], ['', false, true]]);
  assert.equal(r.title, 'Um {zeit} Uhr fährst du los');
  assert.equal(r.text, 'Anna und Ben steigen ein.');
  assert.equal(r.stops[1].done, 'Anna ist da');
  assert.match(r.nav, /^https:\/\/www\.google\.com\/maps\/dir\//);
  assert.equal(r.here, '');
});

test('Ausblick beim Mitfahren: meine Abholung zählt, keine Adresse und keine Navigation', () => {
  const o = as('Anna');
  const r = o.rides.find((x) => x.dir === 'hin');
  assert.equal(r.role, 'rider');
  assert.equal(r.start, r.stops.find((s) => s.me).at);
  assert.equal(r.title, 'Um {zeit} Uhr holt Max dich ab');
  assert.equal(r.nav, '');
  assert.match(r.here, /^Ich bin da und warte in .+\.$/);
  assert.match(o.money.label, /^Du gibst Max/);
});

test('Rückfahrt: beginnt am Ziel, dort steht der Buchstabe des Orts', () => {
  const r = as('Max').rides.find((x) => x.dir === 'rueck');
  assert.equal(r.short, 'Du fährst zurück');
  assert.match(r.stops[0].mark, /^[A-ZÄÖÜ]$/);
  assert.equal(r.stops[0].goal, false);
});

test('Ohne Fahrer: die Fahrt steht trotzdem da, aber ohne Uhrzeit', () => {
  as('Anna');
  const max = state.persons.find((p) => p.name === 'Max').id;
  const date = outlook().rides[0].date;
  update((s) => { s.days[date] = { people: { [max]: { hin: false, rueck: false, at: 1 } } }; });
  const r = outlook().rides[0];
  assert.deepEqual([r.date, r.start, r.short, r.stops], [date, null, 'Noch kein Fahrer', []]);
});

test('Drei Wochen, jeder mit festem Platz, ich zuerst; Beträge als Text', () => {
  const o = as('Ben');
  assert.equal(o.weeks.length, 3);
  assert.equal(o.weeks[0].monday, mondayOf(todayIso()));
  assert.equal(o.weeks[1].monday, addDays(o.weeks[0].monday, 7));
  assert.equal(o.weeks[0].crew[0].mark, 'B');
  for (const w of o.weeks) for (const d of w.days) assert.ok(d.on.every((k) => w.crew[k]));
  assert.match(o.weeks[0].share, /€$/);
});

test('Ohne eigenen Platz ist der Ausblick leer, und solange es Pro nicht gibt, ist nichts gesperrt', () => {
  replaceState(loadExample());
  update((s) => { s.ui.me = null; s.defaultDriver = null; });
  const o = outlook();
  assert.deepEqual([o.rides, o.weeks, o.money, o.locked], [[], [], null, []]);
  assert.ok(!PRO_PARTS.includes('ride'), 'das kleine Widget bleibt gratis');
});

test('Zeitpunkt: Minuten nach Mitternacht am Ort des Geräts, auch über Mitternacht hinaus', () => {
  assert.equal(moment('2027-01-12', 371), new Date(2027, 0, 12, 6, 11).getTime());
  assert.equal(moment('2027-01-12', -10), new Date(2027, 0, 11, 23, 50).getTime());
  assert.equal(moment('2027-01-12', null), null);
});
