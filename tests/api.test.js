import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fetchRoute, fetchRouteInfo, forgetRoutes, searchPlaces } from '../js/api.js';

const stops = [{ lat: 48.9, lng: 8.4 }, { lat: 49, lng: 8.5 }];
const line = Array.from({ length: 200 }, (_, i) => [8.4 + i * 0.0005, 48.9 + i * 0.0005]);
const osrm = { code: 'Ok', waypoints: [{ location: line[0] }, { location: line.at(-1) }], routes: [{ distance: 1000, duration: 60, geometry: { coordinates: line }, legs: [{ distance: 1000, duration: 60, steps: [{ ref: 'A 8', distance: 900, duration: 40 }] }] }] };
let asked = [];

beforeEach(() => {
  asked = [];
  const store = new Map();
  globalThis.caches = {
    open: async () => ({
      match: async (url) => store.get(url)?.clone(), put: async (url, res) => { store.set(url, res); }, keys: async () => [...store.keys()], delete: async (url) => store.delete(url),
    }),
    delete: async () => { store.clear(); return true; },
  };
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    if (/valhalla/.test(url)) return { ok: false, status: 503, json: async () => ({ error: 'überlastet' }) };
    return { ok: true, json: async () => (/photon/.test(url) ? { features: [] } : structuredClone(osrm)) };
  };
});

test('Dieselbe Strecke wird nur einmal berechnet und klein gemerkt', async () => {
  const [a] = await fetchRoute(stops);
  await new Promise((r) => setTimeout(r, 5));
  const [b] = await fetchRoute(stops);
  assert.equal(asked.length, 1);
  assert.deepEqual(b, JSON.parse(JSON.stringify(a)));
  assert.ok(a.coords.length < 10);
  assert.deepEqual((await fetchRouteInfo(stops)).refs, ['A 8']); // eigene Anfrage, nicht verwechselt
  assert.equal(asked.length, 2);
  await forgetRoutes();
  await fetchRoute(stops);
  assert.equal(asked.length, 3);
});

test('Ersatz-Route (Valhalla nicht erreichbar) wird nicht gemerkt', async () => {
  const own = [stops[0], { lat: 48.95, lng: 8.45, wp: true }, stops[1]];
  await fetchRoute(own);
  await new Promise((r) => setTimeout(r, 5));
  await fetchRoute(own);
  assert.equal(asked.filter((u) => /valhalla/.test(u)).length, 2);
});

test('Ohne Speicher im Browser wird einfach geladen', async () => {
  delete globalThis.caches;
  await fetchRoute(stops);
  await fetchRoute(stops);
  assert.equal(asked.length, 2);
});

test('Adresssuche: dasselbe noch einmal getippt fragt nicht erneut', async () => {
  await searchPlaces('Hauptstr. 5');
  await searchPlaces('Hauptstr. 5 ');
  assert.equal(asked.length, 1);
});
