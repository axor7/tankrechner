import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { publicUrl, appVersion, onBackButton, saveFile } from '../js/platform.js';

afterEach(() => { delete globalThis.nativeApp; delete globalThis.location; });

test('Website: Links zeigen auf die eigene Adresse, keine App-Version', () => {
  globalThis.location = { origin: 'https://example.org', pathname: '/tank/' };
  assert.equal(publicUrl(), 'https://example.org/tank/');
  assert.equal(appVersion(), null);
  assert.equal(onBackButton(() => assert.fail('gibt es auf der Website nicht')), false);
});

test('App: Links zeigen auf die Website, nicht auf localhost', () => {
  globalThis.location = { origin: 'https://localhost', pathname: '/' };
  globalThis.nativeApp = { version: '1.2.3' };
  assert.equal(publicUrl(), 'https://axor7.github.io/tankrechner/');
  assert.equal(appVersion(), '1.2.3');
});

test('App: Datei speichern läuft über das Gerät, Fehler kommen an', async () => {
  const calls = [];
  globalThis.nativeApp = { saveFile: async (...a) => { calls.push(a); } };
  await saveFile('a.json', '{}', 'application/json');
  assert.deepEqual(calls, [['a.json', '{}', 'application/json']]);
  globalThis.nativeApp = { saveFile: async () => { throw new Error('kein Platz'); } };
  await assert.rejects(saveFile('a.json', '{}', 'application/json'), /kein Platz/);
});
