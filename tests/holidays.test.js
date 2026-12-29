import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATES, stateCode, stateName, regionKey, regionOpen, withRegion, mergePeriods } from '../js/holidays.js';
import { freeOn } from '../js/model.js';
import { span } from '../js/plan.js';

const MUC = { label: 'München', lat: 48.1402, lng: 11.56 };
const ERF = { label: 'Erfurt', lat: 50.9848, lng: 11.0299 };
const P = (start, end, name) => ({ start, end, name });

test('Bundesland aus der Adresssuche: Länder, Stadtstaaten, Ausland', () => {
  for (const [code, name] of STATES) {
    assert.equal(stateCode({ country: 'DEU', state: name, city: 'Irgendwo' }), code);
    assert.equal(stateCode({ country: 'DEU', state: 'Bavaria', stateCode: code.slice(3) }), code); // Name in anderer Sprache
  }
  assert.equal(stateCode({ country: 'DEU', city: 'Berlin' }), 'DE-BE'); // ohne „state“
  assert.equal(stateCode({ country: 'DEU', state: 'Freie Hansestadt Bremen', city: 'Bremerhaven' }), 'DE-HB');
  assert.equal(stateCode({ country: 'AUT', state: 'Salzburg', stateCode: 'SH', city: 'Salzburg' }), null);
  assert.equal(stateCode({ country: 'DEU', city: 'Musterstadt' }), null);
  assert.equal(stateCode(undefined), null);
  assert.equal(stateName(''), '');
});

test('Bundesland bestimmen: neu, bei neuem Ziel und einmal bei alten Gruppen – nie nach eigener Wahl', () => {
  assert.equal(regionOpen({ region: '' }, null), false); // noch kein Ziel
  assert.equal(regionOpen({ region: '' }, MUC), true);
  assert.equal(regionOpen({ region: 'DE-BY', regionFor: regionKey(MUC) }, MUC), false);
  assert.equal(regionOpen({ region: 'DE-BY', regionFor: regionKey(MUC) }, ERF), true);
  assert.equal(regionOpen({ region: 'DE-TH' }, MUC), true); // früher fest eingestellt
  assert.equal(regionOpen({ region: 'DE-HE' }, MUC), false); // früher von Hand gewählt
  assert.equal(regionOpen({ region: 'DE-TH', regionManual: true }, MUC), false);
});

test('Neues Bundesland gilt ab heute: vergangene Tage behalten ihre Ferien', () => {
  const th = [P('2026-10-12', '2026-10-24', 'Herbstferien'), P('2026-12-23', '2027-01-02', 'Weihnachtsferien')];
  const by = [P('2026-11-02', '2026-11-06', 'Herbstferien'), P('2026-12-24', '2027-01-08', 'Weihnachtsferien')];
  const hol = withRegion({ enabled: true, region: 'DE-TH', from: '2026-09-01', periods: th }, 'DE-BY', '2026-12-28', { regionFor: 'x' });
  assert.deepEqual([hol.region, hol.regionSince, hol.regionFor], ['DE-BY', '2026-12-28', 'x']);
  hol.periods = mergePeriods(hol.periods, by, '2026-07-03', hol.regionSince);
  const free = (date) => !!freeOn({ holidays: hol }, date);
  assert.equal(free('2026-10-13'), true); // damals galt Thüringen
  assert.equal(free('2026-11-03'), false); // bayerische Herbstferien liegen vor dem Wechsel
  assert.equal(free('2026-12-23'), true);
  assert.equal(free('2027-01-05'), true); // in Bayern noch Ferien
  // noch einmal laden ändert nichts
  assert.deepEqual(mergePeriods(hol.periods, by, '2026-07-03', hol.regionSince), hol.periods);
  // gleiches Bundesland: kein neuer Stichtag
  assert.equal(withRegion(hol, 'DE-BY', '2027-03-01', {}).regionSince, '2026-12-28');
});

test('Listen nachladen: ältere Feiertage bleiben erhalten, doppelte gibt es nicht', () => {
  const old = [P('2026-05-01', '2026-05-01', 'Tag der Arbeit'), P('2026-10-03', '2026-10-03', 'Tag der Deutschen Einheit')];
  const fetched = [P('2026-10-03', '2026-10-03', 'Tag der Deutschen Einheit'), P('2026-12-25', '2026-12-25', '1. Weihnachtsfeiertag')];
  assert.deepEqual(mergePeriods(old, fetched, '2026-06-01').map((p) => p.start), ['2026-05-01', '2026-10-03', '2026-12-25']);
  assert.deepEqual(mergePeriods(undefined, fetched, '2026-06-01'), fetched);
});

test('Datumsspannen: Tage immer zweistellig', () => {
  assert.equal(span('2027-02-01', '2027-02-06'), '01.–06.02.');
  assert.equal(span('2026-10-12', '2026-10-24'), '12.–24.10.');
  assert.equal(span('2026-12-28', '2027-01-03'), '28.12.–03.01.');
  assert.equal(span('2026-10-03', '2026-10-03'), '03.10.');
});
