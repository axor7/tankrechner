import test from 'node:test';
import assert from 'node:assert/strict';
import { swipeStep } from '../js/swipe.js';

test('Wischen: kurzer schneller Wisch blättert', () => {
  assert.equal(swipeStep(-60, -0.8, 400), 1); // nach links: nächste
  assert.equal(swipeStep(60, 0.8, 400), -1);
});

test('Wischen: langsam gezogen zählt der Weg', () => {
  assert.equal(swipeStep(-200, -0.05, 400), 1);
  assert.equal(swipeStep(200, 0, 400), -1);
  assert.equal(swipeStep(-120, 0, 400), 0);
});

test('Wischen: umkehren oder kaum bewegen bleibt auf der Seite', () => {
  assert.equal(swipeStep(-220, 0.6, 400), 0); // weit nach links, dann zurückgeschnippt
  assert.equal(swipeStep(-15, -0.9, 400), 0);
  assert.equal(swipeStep(0, 0, 400), 0);
});
