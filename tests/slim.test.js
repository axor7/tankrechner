import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slimRoute, billedLegs, isBulky } from '../js/slim.js';
import { nearestOnLine } from '../js/detours.js';

/** Kurvige Strecke mit 2000 Punkten über rund 40 km, zwei Zwischenhalte. */
const coords = Array.from({ length: 2000 }, (_, i) => [48.9 + i * 0.00015 + Math.sin(i / 60) * 0.004, 8.4 + i * 0.0002 + Math.cos(i / 90) * 0.003 + 0.0000004]);
const route = { distance: 41234.5, duration: 2345.6, coords, wpIdx: [0, 700, 1300, 1999], legs: [{ distance: 12349.6, duration: 700.4 }] };

test('Route verkleinern: weniger Punkte, aber nirgends weiter als ein paar Meter neben der alten', () => {
  const slim = slimRoute(route);
  assert.ok(slim.coords.length < coords.length / 5, `${slim.coords.length} Punkte`);
  assert.ok(coords.every((p) => nearestOnLine(p, slim.coords).d < 6.5));
});

test('Route verkleinern: Halte bleiben an ihrer Stelle, Länge und Teilstrecken unverändert', () => {
  const slim = slimRoute(route);
  slim.wpIdx.forEach((i, k) => assert.ok(nearestOnLine(coords[route.wpIdx[k]], [slim.coords[i]]).d < 1.5));
  assert.deepEqual([slim.distance, slim.duration, slim.legs], [route.distance, route.duration, route.legs]);
});

test('Route verkleinern: einmal reicht, Leeres und Kurzes bleibt', () => {
  assert.equal(isBulky(route), true);
  const slim = slimRoute(route);
  assert.equal(isBulky(slim), false);
  assert.equal(isBulky(null), false);
  assert.equal(slimRoute(null), null);
  assert.deepEqual(slimRoute({ coords: [[1, 2], [3, 4]] }), { coords: [[1, 2], [3, 4]] });
});

test('Route verkleinern: Hin und zurück auf derselben Straße fällt nicht zusammen', () => {
  const there = [[48.9, 8.4], [48.95, 8.45], [49, 8.5]];
  const slim = slimRoute({ coords: [...there, [48.95, 8.45], [48.9, 8.4]], wpIdx: [0, 4] });
  assert.ok(slim.coords.some(([lat]) => lat === 49));
});

test('Teilstrecken: gleiche Kilometer wie bisher, Minuten kurz', () => {
  assert.deepEqual(billedLegs([{ distance: 12349.6, duration: 700.4 }, { distance: 12350, duration: 60 }]), [{ km: 12.3, min: 11.7 }, { km: 12.4, min: 1 }]);
});
