import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../supabase/functions/wege/handler.js';
import { label } from '../supabase/functions/wege/ors.js';
import { fakeOrs, address } from './fake-ors.js';

const A = { lat: 48.9, lng: 8.4 };
const B = { lat: 49, lng: 8.5 };

function relay(options = {}) {
  const ors = fakeOrs(options);
  const handle = createHandler({ key: 'geheim', appKeys: ['app'], fetch: ors.fetch, ...options });
  const post = async (input, headers = { apikey: 'app', 'x-forwarded-for': '203.0.113.7' }) => {
    const res = await handle(new Request('https://x.invalid/wege', { method: 'POST', headers, body: typeof input === 'string' ? input : JSON.stringify(input) }));
    return { status: res.status, text: await res.clone().text(), ...(await res.json()) };
  };
  return { ...ors, handle, post };
}

test('Nur die App darf fragen, der Schlüssel bleibt auf dem Server', async () => {
  const { post, handle, asked } = relay();
  assert.equal((await post({ task: 'route', stops: [A, B] }, {})).status, 401);
  assert.equal((await post({ task: 'route', stops: [A, B] }, { apikey: 'falsch' })).status, 401);
  assert.equal(asked.length, 0);
  const ok = await post({ task: 'route', stops: [A, B] });
  assert.equal(ok.status, 200);
  assert.equal(asked[0].headers.Authorization, 'geheim');
  assert.ok(!ok.text.includes('geheim'));
  const pre = await handle(new Request('https://x.invalid/wege', { method: 'OPTIONS' }));
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal((await handle(new Request('https://x.invalid/wege'))).status, 405);
});

test('Weitergegeben werden nur Koordinaten und Suchtext', async () => {
  const { post, asked } = relay();
  await post({ task: 'route', user: 'Anna', stops: [{ ...A, name: 'Anna', label: 'Hauptstraße 5' }, B] });
  await post({ task: 'search', q: ' Hauptstr. 5 ', near: { lat: 48.98765, lng: 8.41234, label: 'Zuhause' } });
  const sent = JSON.stringify(asked);
  for (const secret of ['Anna', 'Hauptstraße 5', 'Zuhause', '203.0.113.7', '48.98765']) assert.ok(!sent.includes(secret), secret);
  assert.equal(asked[1].query.q, 'Hauptstr. 5');
  assert.equal(asked[1].query.lat, '48.99'); // auf etwa 1 km genau
});

test('Strecke: klein, mit Metern auf Feldwegen', async () => {
  const { post, asked } = relay({ answer: () => ({ data: { routes: [{
    summary: { distance: 5200, duration: 700 }, way_points: [0, 9], geometry: 'abc',
    segments: [{ distance: 5200, duration: 700, steps: [{ distance: 5200, duration: 700, name: 'Hauptstraße' }] }],
    extras: { waytypes: { summary: [{ value: 1, distance: 4000 }, { value: 3, distance: 800 }, { value: 5, distance: 200.2 }, { value: 9, distance: 200 }] } },
  }] } }) });
  const { result } = await post({ task: 'route', stops: [{ ...A, bearing: -90 }, B] });
  assert.deepEqual(result, [{ distance: 5200, duration: 700, legs: [{ distance: 5200, duration: 700 }], slow: 200, line: 'abc', at: [0, 9] }]);
  assert.deepEqual(asked[0].body.coordinates, [[8.4, 48.9], [8.5, 49]]); // erst Länge, dann Breite
  assert.deepEqual(asked[0].body.bearings, [[270, 60], []]);
  assert.ok(!('continue_straight' in asked[0].body));
});

test('Straßen an Punkten: Name und Nummer getrennt, ohne Treffer leer', async () => {
  const { post } = relay();
  assert.deepEqual((await post({ task: 'roads', points: [A, B, A, B] })).result, [['Hauptstraße'], ['Waldautobahn', 'A 8'], ['Waldautobahn', 'A 8'], []]);
  for (const points of [[], Array(101).fill(A), 'x']) assert.equal((await post({ task: 'roads', points })).status, 400);
});

test('Alternativen und Sperrflächen halten die Grenzen des Anbieters ein', async () => {
  const { post, asked } = relay();
  const avoid = [[[8.45, 48.95], [8.46, 48.95], [8.46, 48.96], [8.45, 48.95]]];
  await post({ task: 'route', stops: [A, B], alternatives: 9, avoid });
  assert.equal(asked[0].body.alternative_routes.target_count, 3);
  assert.deepEqual(asked[0].body.options.avoid_polygons, { type: 'MultiPolygon', coordinates: [avoid] });
  await post({ task: 'route', stops: [A, B, A], alternatives: 3, through: true });
  assert.ok(!('alternative_routes' in asked[1].body)); // nur bei zwei Punkten
  assert.equal(asked[1].body.continue_straight, true);
  const far = { lat: 51, lng: 8.4 };
  await post({ task: 'route', stops: [A, far], alternatives: 3 });
  assert.ok(!('alternative_routes' in asked[2].body));
  assert.equal((await post({ task: 'route', stops: [A, far], avoid })).status, 400);
  assert.equal(asked.length, 3);
});

test('Unsinnige Anfragen gehen gar nicht erst hinaus', async () => {
  const { post, asked } = relay();
  for (const bad of ['kein json', 'null', '[]', { task: 'toString' }, { task: 'route' }, { task: 'route', stops: [A] }, { task: 'route', stops: [A, { lat: '48.9', lng: 8 }] },
    { task: 'route', stops: [A, { lat: 99, lng: 8 }] }, { task: 'route', stops: Array(31).fill(A) }, { task: 'route', stops: [A, B], avoid: [[[1, 2]]] }, { task: 'route', stops: [A, B], avoid: 'x' },
    { task: 'search', q: ' a ' }, { task: 'place' }, { task: 'snap', lat: null, lng: 1 }, { task: 'order', stops: [A, B] }, { task: 'search', q: 'x'.repeat(30_000) }]) {
    assert.equal((await post(bad)).status, 400, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal(asked.length, 0);
});

test('Kontingent aufgebraucht: Pause statt weiterfragen, andere Dienste laufen weiter', async () => {
  let time = 1e12;
  let full = true;
  const { post, asked } = relay({ now: () => time, answer: (path) => (full && path.includes('/directions/') ? { status: 429 } : null) });
  const first = await post({ task: 'route', stops: [A, B] });
  assert.deepEqual([first.status, first.wait], [429, 20]);
  time += 5_000;
  assert.equal((await post({ task: 'route', stops: [A, B] })).wait, 15);
  assert.equal(asked.length, 1); // nicht noch einmal gefragt
  assert.equal((await post({ task: 'search', q: 'Musterstadt' })).status, 200);
  time += 16_000;
  full = false;
  assert.equal((await post({ task: 'route', stops: [A, B] })).status, 200);
});

test('Zu viele Anfragen von einem Absender werden gebremst', async () => {
  let time = 1e12;
  const { post } = relay({ now: () => time });
  const from = (ip) => post({ task: 'search', q: 'Musterstadt' }, { apikey: 'app', 'x-forwarded-for': ip });
  for (let i = 0; i < 60; i++) assert.equal((await from('203.0.113.7')).status, 200);
  assert.equal((await from('203.0.113.7')).status, 429);
  assert.equal((await from('203.0.113.8')).status, 200);
  time += 60_000;
  assert.equal((await from('203.0.113.7')).status, 200);
});

test('Störung beim Anbieter: Fehler ohne Einzelheiten', async () => {
  const { post } = relay({ answer: () => ({ status: 500, data: { error: 'intern 48.9,8.4' } }) });
  const r = await post({ task: 'route', stops: [A, B] });
  assert.equal(r.status, 502);
  assert.ok(!r.text.includes('48.9'));
  const rejected = async (error) => { const x = await relay({ answer: () => ({ status: 403, data: { error } }) }).post({ task: 'route', stops: [A, B] }); return [x.status, x.error, x.wait]; };
  assert.deepEqual(await rejected('Quota exceeded'), [429, 'Kontingent aufgebraucht', 600]);
  assert.deepEqual(await rejected('Access to this API has been disallowed'), [429, 'Schlüssel abgelehnt', 20]);
  assert.equal((await relay({ key: '' }).post({ task: 'route', stops: [A, B] })).status, 503);
});

test('Reihenfolge, Straße am Punkt, Ort am Punkt', async () => {
  const { post, asked } = relay();
  assert.deepEqual((await post({ task: 'order', stops: [A, B, A, B, A] })).result, [2, 1, 0]);
  const snap = (await post({ task: 'snap', ...A })).result;
  assert.equal(snap.name, 'Hauptstraße'); // benannte Straße nebenan statt namenloser Einfahrt, Name vor Nummer
  assert.ok(Math.abs(snap.lng - A.lng) < 0.0005);
  assert.deepEqual((await post({ task: 'place', ...A })).result, { label: 'Hauptstraße 5, 76137 Musterstadt', countrycode: 'DE', state: 'Baden-Württemberg', city: 'Musterstadt' });
  assert.equal(asked.at(-1).query.lat, '48.9');
  const nothing = relay({ answer: (path) => (path.includes('/snap/') ? { data: { locations: [null] } } : { data: { features: [] } }) });
  assert.equal((await nothing.post({ task: 'snap', ...A })).result, null);
  assert.equal((await nothing.post({ task: 'place', ...A })).result, null);
});

test('Bezeichnung einer Adresse, Doppelte nur einmal', async () => {
  assert.equal(label(address.properties), 'Hauptstraße 5, 76137 Musterstadt');
  assert.equal(label({ name: 'Hauptbahnhof', street: 'Bahnhofplatz', housenumber: '1', postcode: '76137', city: 'Musterstadt' }), 'Hauptbahnhof, Bahnhofplatz 1, 76137 Musterstadt');
  assert.equal(label({ name: 'Hauptstraße', street: 'Hauptstraße', city: 'Musterstadt' }), 'Hauptstraße, Musterstadt');
  assert.equal(label({ name: 'Musterdorf', county: 'Musterkreis' }), 'Musterdorf, Musterkreis');
  assert.equal(label({}), 'Unbenannter Ort');
  const { post } = relay({ answer: () => ({ data: { features: [address, address] } }) });
  assert.equal((await post({ task: 'search', q: 'Hauptstr. 5' })).result.length, 1);
});
