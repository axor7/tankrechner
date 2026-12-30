import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fetchRoute, fetchRouteInfo, fetchOptions, forgetRoutes, optimizeOrder, reverseGeocode, roadsAlong, searchPlaces, stateAt } from '../js/api.js';
import { SUPABASE_KEY } from '../js/cloud.js';
import { createHandler } from '../supabase/functions/wege/handler.js';
import { fakeOrs } from './fake-ors.js';

// App → echte Zwischenstelle → nachgestellter Anbieter
const stops = [{ lat: 48.9, lng: 8.4 }, { lat: 49, lng: 8.5 }];
let asked = [];
let answer = null;

beforeEach(async () => {
  const store = new Map();
  globalThis.caches = {
    open: async () => ({
      match: async (url) => store.get(url)?.clone(), put: async (url, res) => { store.set(url, res); }, keys: async () => [...store.keys()], delete: async (url) => store.delete(url),
    }),
    delete: async () => { store.clear(); return true; },
  };
  await forgetRoutes();
  answer = null;
  const ors = fakeOrs({ answer: (path) => answer?.(path) });
  asked = ors.asked;
  const handle = createHandler({ key: 'geheim', appKeys: [SUPABASE_KEY], fetch: ors.fetch });
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /\/functions\/v1\/wege$/);
    return handle(new Request(url, options));
  };
});
const saved = () => new Promise((r) => setTimeout(r, 5));

test('Eine Strecke: wird nur einmal berechnet und bleibt klein auf dem Gerät', async () => {
  const [[a], info] = await Promise.all([fetchRoute(stops), fetchRouteInfo(stops)]);
  await saved();
  const [b] = await fetchRoute(stops);
  await fetchRouteInfo(stops);
  assert.deepEqual(asked.map((q) => q.path.split('/')[2]), ['directions', 'snap']); // Karte und Länge gemeinsam, dazu einmal die Straßen
  assert.deepEqual(b, a);
  assert.deepEqual(Object.keys(a).sort(), ['coords', 'distance', 'duration', 'legs', 'wpIdx']); // mehr wird nicht mit der Gruppe geteilt
  assert.deepEqual(a.coords, [[48.9, 8.4], [49, 8.5]]); // gerade Linie: Anfang und Ende reichen
  assert.deepEqual(info, { distance: 1000.4, duration: 60, refs: ['A 8'] });
  await forgetRoutes();
  await fetchRoute(stops);
  assert.equal(asked.length, 3);
});

test('Straßen entlang der Strecke: gleichmäßig verteilt, höchstens 100 Punkte', async () => {
  const km = (n) => [[48, 8], [48 + n / 222.39, 8], [48 + n / 111.195, 8]]; // n km nach Norden
  const short = await roadsAlong(km(4));
  assert.deepEqual(asked[0].body.locations.map(([, lat]) => Math.round((lat - 48) * 111195)), [250, 750, 1250, 1750, 2250, 2750, 3250, 3750]);
  assert.deepEqual(short, { Hauptstraße: 1000, Waldautobahn: 2000, 'A 8': 2000 });
  await roadsAlong(km(300));
  assert.equal(asked[1].body.locations.length, 99);
  await roadsAlong(km(0.1));
  assert.equal(asked[2].body.locations.length, 1);
  assert.deepEqual(await roadsAlong([[48, 8], [48, 8]]), {});
  assert.equal(asked.length, 3);
});

test('Eigener Wegpunkt: nur auf diesem Teilstück ohne Wenden, der Rest bleibt eine Anfrage', async () => {
  const P = (lat, extra) => ({ lat, lng: 8.4, ...extra });
  const [r] = await fetchRoute([P(48.1), P(48.2), P(48.3), P(48.35, { wp: true, bearing: 10 }), P(48.4), P(48.5)], { steps: true });
  assert.deepEqual(asked.map((q) => [q.body.coordinates.map(([, lat]) => lat), !!q.body.continue_straight]), [
    [[48.1, 48.2, 48.3], false], [[48.3, 48.35, 48.4], true], [[48.4, 48.5], false],
  ]);
  assert.deepEqual(asked[1].body.bearings, [[], [10, 60], []]);
  assert.equal(r.legs.length, 5);
  assert.deepEqual(r.wpIdx.map((i) => r.coords[i][0]), [48.1, 48.2, 48.3, 48.35, 48.4, 48.5]);
  assert.equal(r.wpIdx.at(-1), r.coords.length - 1);
  assert.equal(Math.round(r.distance), 5002);
  // Anderer Wegpunkt auf demselben Teilstück: Die Abschnitte davor und danach sind schon berechnet
  await fetchRoute([P(48.1), P(48.2), P(48.3), P(48.36, { wp: true }), P(48.4), P(48.5)], { steps: true });
  assert.equal(asked.length, 4);
});

test('Ausfall: Fehler, und beim nächsten Mal wird neu gefragt', async () => {
  answer = () => ({ status: 500 });
  await assert.rejects(fetchRoute(stops));
  assert.match(await reverseGeocode(48.9, 8.4), /^48\.90000, 8\.40000$/);
  await assert.rejects(stateAt(48.9, 8.4));
  answer = null;
  assert.equal((await fetchRoute(stops)).length, 1);
});

test('Kontingent kurz erschöpft: einmal warten und noch einmal versuchen, bei langer Pause nicht', async () => {
  let n = 0;
  answer = () => (n++ ? null : { status: 429, headers: { 'retry-after': '1' } });
  assert.equal((await fetchRoute(stops)).length, 1);
  await forgetRoutes();
  answer = () => ({ status: 429, headers: { 'retry-after': '3000' } });
  await assert.rejects(fetchRoute(stops), /Kontingent/);
});

test('Ohne Speicher im Browser wird einfach geladen', async () => {
  delete globalThis.caches;
  assert.equal((await fetchRoute(stops)).length, 1);
  assert.equal((await fetchRouteInfo(stops)).distance, 1000.4);
});

test('Umwege, Reihenfolge, Ort', async () => {
  const list = await fetchOptions(stops, { alternatives: 3 });
  assert.equal(list.length, 3);
  assert.equal(list[0].coords.length, 21);
  assert.deepEqual(await optimizeOrder([stops[0], stops[1], stops[0]]), [0]); // nur ein Halt: nichts zu fragen
  assert.equal(asked.length, 1);
  assert.deepEqual(await optimizeOrder([stops[0], stops[1], stops[0], stops[1]]), [1, 0]);
  assert.equal(await stateAt(48.9, 8.4), 'DE-BW');
  assert.equal(await reverseGeocode(48.9, 8.4), 'Hauptstraße 5, 76137 Musterstadt');
});

test('Adresssuche: dasselbe noch einmal getippt fragt nicht erneut', async () => {
  const [a] = await searchPlaces('Hauptstr. 5', { near: stops[0] });
  assert.deepEqual(a, { label: 'Hauptstraße 5, 76137 Musterstadt', lat: 48.9, lng: 8.4 });
  await searchPlaces('Hauptstr. 5 ', { near: stops[0] });
  assert.equal(asked.length, 1);
  await searchPlaces('Karlsruhe Hbf');
  assert.equal(asked[1].query.q, 'Karlsruhe Hauptbahnhof');
  await searchPlaces('Hbfstr. 1');
  assert.equal(asked[2].query.q, 'Hbfstr. 1');
});
