import test from 'node:test';
import assert from 'node:assert/strict';

// basemap.js holt sich Farben über look.js, das ein Dokument erwartet
globalThis.document = { documentElement: { dataset: {} } };
globalThis.MutationObserver = class { observe() {} };
const { hitsPoint } = await import('../js/basemap.js');

const box = { minX: 100, minY: 100, maxX: 180, maxY: 114 };

test('Ortsname: Halt mitten auf oder dicht am Namen zählt als verdeckt', () => {
  assert.equal(hitsPoint(box, [{ x: 140, y: 107 }], 30), true);
  assert.equal(hitsPoint(box, [{ x: 140, y: 140 }], 30), true); // 26 Pixel darunter
  assert.equal(hitsPoint(box, [{ x: 200, y: 120 }], 30), true); // schräg neben der Ecke
});

test('Ortsname: mit genug Abstand ist der Platz frei', () => {
  assert.equal(hitsPoint(box, [], 30), false);
  assert.equal(hitsPoint(box, [{ x: 140, y: 145 }, { x: 60, y: 107 }], 30), false);
  assert.equal(hitsPoint(box, [{ x: 204, y: 138 }], 30), false); // über die Ecke gemessen, nicht je Achse
});
