import { test } from 'node:test';
import assert from 'node:assert/strict';
import { same, merge3 } from '../js/merge.js';

test('same: Reihenfolge der Schlüssel und undefined sind egal', () => {
  assert.ok(same({ a: 1, b: { c: [1, 2], d: undefined } }, { b: { c: [1, 2] }, a: 1 }));
  assert.ok(!same({ a: [1, 2] }, { a: [2, 1] }));
  assert.ok(!same({ a: null }, { a: {} }));
});

test('Zwei Geräte ändern verschiedene Tage: beides bleibt', () => {
  const base = { days: { mo: { hin: true, at: 1 } } };
  const mine = { days: { mo: { hin: true, at: 1 }, di: { hin: false, rueck: false, at: 5 } } };
  const theirs = { days: { mo: { hin: false, at: 4 } }, paypal: { name: 'anna', at: 3 } };
  assert.deepEqual(merge3(base, mine, theirs), { days: { mo: { hin: false, at: 4 }, di: { hin: false, rueck: false, at: 5 } }, paypal: { name: 'anna', at: 3 } });
});

test('Derselbe Tag: Hin und Zurück einzeln, bei Widerspruch gewinnt die jüngere Angabe', () => {
  assert.deepEqual(merge3(undefined, { hin: false, at: 5 }, { rueck: false, at: 7 }), { hin: false, rueck: false, at: 7 });
  assert.deepEqual(merge3({ hin: true, at: 1 }, { hin: false, at: 9 }, { hin: true, rueck: true, at: 7 }), { hin: false, rueck: true, at: 9 });
});

test('Orte und Zahlungen werden nie halb gemischt', () => {
  const a = { label: 'A', lat: 1, lng: 1, at: 1 };
  const b = { label: 'B', lat: 2, lng: 1, at: 5 };
  const c = { label: 'C', lat: 1, lng: 3, at: 9 };
  assert.deepEqual(merge3(a, b, c), c);
  assert.deepEqual(merge3({ amount: 1, at: 1 }, { revoked: true, at: 6 }, { amount: 2, at: 5 }), { revoked: true, at: 6 });
});

test('Listen: neue Einträge beider Seiten, Gelöschtes bleibt gelöscht, nichts doppelt', () => {
  const p = (id, name = id) => ({ id, name });
  assert.deepEqual(merge3([p('a'), p('b')], [p('a'), p('b'), p('c')], [p('a', 'Anna'), p('b'), p('d')]), [p('a', 'Anna'), p('b'), p('d'), p('c')]);
  assert.deepEqual(merge3([p('a'), p('b')], [p('a')], [p('a'), p('b'), p('c')]), [p('a'), p('c')]);
  assert.deepEqual(merge3([p('a')], [p('a'), p('c'), p('x')], [p('a'), p('c'), p('y')]), [p('a'), p('c'), p('y'), p('x')]);
  // Pläne erkennt man am Startdatum
  assert.deepEqual(merge3([{ from: '2026-01-01', at: 1 }], [{ from: '2026-01-01', at: 1 }, { from: '2026-02-01', at: 2 }], [{ from: '2026-01-01', at: 3 }]), [{ from: '2026-01-01', at: 3 }, { from: '2026-02-01', at: 2 }]);
});
