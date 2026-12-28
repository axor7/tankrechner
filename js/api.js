import { haversine } from './calc.js';
import { stateCode } from './holidays.js';
import { nearestOnLine } from './detours.js';
import { slimRoute } from './slim.js';
// Externe Dienste: Photon (Adresssuche), OSRM (Routing), Valhalla (Umleitungen um Sperrungen), Tankerkönig (Spritpreise).

const PHOTON = 'https://photon.komoot.io';
const OSRM = 'https://router.project-osrm.org';
const VALHALLA = 'https://valhalla1.openstreetmap.de'; // FOSSGIS – kann gesperrte Stellen meiden
const TK = 'https://creativecommons.tankerkoenig.de/json';

/** Fahrtrichtung an Wegpunkten (Umleitungen): sonst landet der Routenplaner evtl. auf der Gegenfahrbahn und muss wenden. */
function bearingsParam(stops) {
  if (!stops.some((s) => s.bearing != null)) return '';
  return `bearings=${stops.map((s) => (s.bearing != null ? `${Math.round(((s.bearing % 360) + 360) % 360)},60` : '')).join(';')}&`;
}

async function getJSON(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function photonLabel(p) {
  const street = [p.street, p.housenumber].filter(Boolean).join(' ');
  const city = [p.postcode, p.city || p.town || p.village || p.county].filter(Boolean).join(' ');
  const name = p.name && p.name !== p.street ? p.name : '';
  return [name, street, city].filter(Boolean).join(', ') || p.name || 'Unbenannter Ort';
}

const searched = new Map(); // zuletzt Gesuchtes – beim Löschen und Neutippen nicht noch einmal fragen

export async function searchPlaces(q, { near, signal } = {}) {
  const params = new URLSearchParams({ q: q.trim(), limit: '6', lang: 'de' });
  if (near) { params.set('lat', near.lat); params.set('lon', near.lng); }
  const key = String(params);
  if (searched.has(key)) return searched.get(key);
  const data = await getJSON(`${PHOTON}/api/?${key}`, signal);
  const places = data.features.map((f) => ({
    label: photonLabel(f.properties),
    lat: f.geometry.coordinates[1],
    lng: f.geometry.coordinates[0],
  }));
  if (searched.size >= 50) searched.delete(searched.keys().next().value);
  searched.set(key, places);
  return places;
}

// ---------- Berechnete Strecken auf dem Gerät merken ----------

const STORE = 'spritfair-strecken';
const KEEP_MS = 30 * 864e5; // Straßen ändern sich selten
const KEEP_MAX = 80;

/** Antwort aus dem Speicher des Geräts, sonst laden und merken. Ohne Speicher (Tests, privates Fenster) wird einfach geladen. */
async function remembered(kind, stops, load) {
  const url = `https://strecken.invalid/${kind}?${encodeURIComponent(stops.map((s) => [s.lat.toFixed(6), s.lng.toFixed(6), s.wp ? 'w' : '', s.bearing ?? ''].join()).join(';'))}`;
  const store = await globalThis.caches?.open(STORE).catch(() => null);
  const hit = await store?.match(url).then((r) => r?.json()).catch(() => null);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.value;
  const note = { keep: true };
  const value = await load(note);
  if (!note.keep) return value;
  store?.put(url, new Response(JSON.stringify({ at: Date.now(), value })))
    .then(() => store.keys())
    .then((all) => Promise.all(all.slice(0, Math.max(0, all.length - KEEP_MAX)).map((old) => store.delete(old))))
    .catch(() => {}); // Speicher voll: beim nächsten Mal wieder laden
  return value;
}

/** Gemerkte Strecken löschen (Abmelden, alles löschen) – sie enthalten Adressen als Koordinaten. */
export const forgetRoutes = () => globalThis.caches?.delete(STORE).catch(() => {});

export async function reverseGeocode(lat, lng) {
  try {
    const data = await getJSON(`${PHOTON}/reverse?lat=${lat}&lon=${lng}&lang=de`);
    const f = data.features[0];
    if (f) return photonLabel(f.properties);
  } catch { /* ignorieren */ }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/** Bundesland eines Orts → 'DE-BY' oder null (z. B. außerhalb Deutschlands). */
export async function stateAt(lat, lng) {
  const data = await getJSON(`${PHOTON}/reverse?lat=${lat}&lon=${lng}&lang=de`);
  return stateCode(data.features[0]?.properties);
}

/** Index des Geometriepunkts, der p am nächsten ist (ab start). */
function nearestIndex(coords, p, start = 0) {
  let best = start;
  let bestD = Infinity;
  for (let i = start; i < coords.length; i++) {
    const d = (coords[i][0] - p[0]) ** 2 + (coords[i][1] - p[1]) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** Befahrene Straßen mit Metern: { 'A 71': 30500, 'Hersfelder Straße': 2200 } (Nummer und Name). */
function roadMeters(legs) {
  const out = {};
  for (const l of legs) {
    for (const st of l.steps || []) for (const k of new Set([st.ref, st.name].filter(Boolean))) out[k] = (out[k] || 0) + st.distance;
  }
  return out;
}

/** Meter auf Schleich-Abschnitten (Feld-/Waldwege u. ä., unter 20 km/h) – taugen nicht als Umleitung. */
function slowMeters(legs) {
  let m = 0;
  for (const l of legs) for (const st of l.steps || []) if (st.distance > 100 && st.duration > 0 && (st.distance / st.duration) * 3.6 < 20) m += st.distance;
  return m;
}

/**
 * Route über alle Stopps: [{distance (m), duration (s), coords: [[lat,lng]], legs: [{distance, duration}], wpIdx: []}]
 * steps: auch befahrene Straßen (refs) und Schleichwege (slow), mit allen Kartenpunkten.
 * Mit eigenen Wegpunkten (wp): Valhalla – OSRM lässt z. B. Straßen mit Gewichtsgrenze unter 2 t aus
 * und wendet dann kurz vor dem Wegpunkt. Klappt Valhalla nicht, rechnet OSRM.
 */
export function fetchRoute(stops, opts = {}) {
  if (opts.steps) return computeRoute(stops, opts); // Suche nach Ausweichrouten: viele Versuche, die niemand noch einmal braucht
  return remembered('route', stops, async (note) => (await computeRoute(stops, opts, note)).map((r) => slimRoute(r)));
}

/** note.keep = false: nur Ersatz, beim nächsten Mal wieder versuchen */
async function computeRoute(stops, opts, note = {}) {
  if (stops.some((s) => s.wp)) {
    try { return [await valhallaStops(stops)]; } catch { note.keep = false; /* weiter mit OSRM */ }
  }
  return osrmRoute(stops, opts);
}

const STREETS_ONLY = { min_road_class: 'residential' }; // keine Einfahrten, Parkplätze, Feldwege

/** Valhalla-Route über Stopps: eigene Wegpunkte ohne Wenden (break_through) und nur auf richtigen Straßen. */
async function valhallaTrip(stops, directions = false) {
  const body = {
    locations: stops.map((s) => ({
      lat: s.lat, lon: s.lng, type: s.wp ? 'break_through' : 'break',
      ...(s.wp ? { search_filter: STREETS_ONLY } : {}),
      ...(s.bearing != null ? { heading: Math.round(s.bearing), heading_tolerance: 60 } : {}),
    })),
    costing: 'auto', units: 'kilometers', language: 'de-DE', directions_type: directions ? 'maneuvers' : 'none',
  };
  const res = await fetch(`${VALHALLA}/route`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!data.trip) throw new Error(data.error || `Valhalla: HTTP ${res.status}`);
  return data.trip;
}

/** Wie osrmRoute, nur mit Valhalla: { distance, duration, coords, legs: [{ distance, duration }], wpIdx } */
async function valhallaStops(stops) {
  const t = await valhallaTrip(stops);
  const coords = [];
  const wpIdx = [];
  for (const l of t.legs) {
    const line = decodePolyline6(l.shape);
    wpIdx.push(coords.length);
    coords.push(...(coords.length ? line.slice(1) : line));
  }
  wpIdx.push(coords.length - 1);
  return {
    distance: t.summary.length * 1000, duration: t.summary.time, coords, wpIdx,
    legs: t.legs.map((l) => ({ distance: l.summary.length * 1000, duration: l.summary.time })),
  };
}

/**
 * Nächste richtige Straße zu einem angetippten Punkt (Valhalla): { lat, lng, name } oder null.
 * So landet ein Wegpunkt auf der gemeinten Straße statt in einer Einfahrt daneben.
 */
export async function snapToStreet(lat, lng) {
  const res = await fetch(`${VALHALLA}/locate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locations: [{ lat, lon: lng, search_filter: STREETS_ONLY }], costing: 'auto', verbose: true }),
  });
  const data = await res.json();
  const e = data?.[0]?.edges?.find((x) => x.correlated_lat != null);
  if (!e || e.distance > 150) return null;
  return { lat: e.correlated_lat, lng: e.correlated_lon, name: (e.edge_info?.names || []).find((n) => !/^[A-Z]{1,2} ?\d/.test(n)) || e.edge_info?.names?.[0] || null };
}

async function osrmRoute(stops, { steps = false } = {}) {
  const coords = stops.map((s) => `${s.lng.toFixed(6)},${s.lat.toFixed(6)}`).join(';');
  const data = await getJSON(`${OSRM}/route/v1/driving/${coords}?${bearingsParam(stops)}overview=full&geometries=geojson&steps=${steps}&alternatives=false`);
  if (data.code !== 'Ok') throw new Error(data.message || data.code);
  const snapped = data.waypoints.map((w) => [w.location[1], w.location[0]]);
  return data.routes.slice(0, 1).map((r) => {
    const line = r.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
    const wpIdx = [];
    let from = 0;
    for (const p of snapped) { from = nearestIndex(line, p, from); wpIdx.push(from); }
    return {
      distance: r.distance,
      duration: r.duration,
      coords: line,
      legs: r.legs.map((l) => ({ distance: l.distance, duration: l.duration })),
      wpIdx,
      refs: steps ? roadMeters(r.legs) : undefined,
      slow: steps ? slowMeters(r.legs) : undefined,
    };
  });
}

/**
 * Länge, Fahrzeit und befahrene Straßen (z. B. „A 8“, „B 14“) einer Stoppfolge – ohne Geometrie, daher klein.
 * → { distance (m), duration (s), refs: [Straßennummern] }
 */
export const fetchRouteInfo = (stops) => remembered('info', stops, (note) => computeRouteInfo(stops, note));

async function computeRouteInfo(stops, note) {
  if (stops.some((s) => s.wp)) {
    try {
      const t = await valhallaTrip(stops, true);
      const refs = new Set();
      for (const l of t.legs) for (const m of l.maneuvers || []) for (const n of m.street_names || []) if (/^[ABLKS] ?\d/.test(n)) refs.add(n.replace(/^([A-Z]+)(\d)/, '$1 $2'));
      return { distance: t.summary.length * 1000, duration: t.summary.time, refs: [...refs] };
    } catch { note.keep = false; /* weiter mit OSRM */ }
  }
  const coords = stops.map((s) => `${s.lng.toFixed(6)},${s.lat.toFixed(6)}`).join(';');
  const data = await getJSON(`${OSRM}/route/v1/driving/${coords}?${bearingsParam(stops)}overview=false&steps=true&alternatives=false`);
  if (data.code !== 'Ok') throw new Error(data.message || data.code);
  const r = data.routes[0];
  const refs = new Set();
  for (const leg of r.legs) for (const st of leg.steps || []) if (st.ref) refs.add(st.ref);
  return { distance: r.distance, duration: r.duration, refs: [...refs] };
}

/** Polyline mit 6 Nachkommastellen (Valhalla) → [[lat, lng]] */
function decodePolyline6(str) {
  const out = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b;
      let shift = 0;
      let r = 0;
      do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const v = r & 1 ? ~(r >> 1) : r >> 1;
      if (k === 0) lat += v; else lng += v;
    }
    out.push([lat / 1e6, lng / 1e6]);
  }
  return out;
}

/**
 * Route mit Valhalla – kann gesperrte Stellen meiden und Alternativen liefern (nur bei 2 Punkten).
 * avoid: { polygons: [[[lng, lat], …]], locations: [{ lat, lng }] }
 * → [{ coords, distance (m), duration (s), refs: { Straße: Meter } }] (erste = beste)
 */
export async function valhallaRoute(stops, { alternates = 0, avoid = {} } = {}) {
  const body = {
    locations: stops.map((s) => ({ lat: s.lat, lon: s.lng, ...(s.bearing != null ? { heading: Math.round(s.bearing), heading_tolerance: 60 } : {}) })),
    costing: 'auto', units: 'kilometers', language: 'de-DE', directions_type: 'maneuvers',
    ...(alternates && stops.length === 2 ? { alternates } : {}),
    ...(avoid.polygons?.length ? { exclude_polygons: avoid.polygons } : {}),
    ...(avoid.locations?.length ? { exclude_locations: avoid.locations.map((p) => ({ lat: p.lat, lon: p.lng })) } : {}),
  };
  const res = await fetch(`${VALHALLA}/route`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!data.trip) throw new Error(data.error || `Valhalla: HTTP ${res.status}`);
  return [data.trip, ...(data.alternates || []).map((a) => a.trip)].map((t) => {
    const refs = {};
    for (const l of t.legs) for (const m of l.maneuvers || []) for (const n of m.street_names || []) refs[n] = (refs[n] || 0) + m.length * 1000;
    return { coords: t.legs.flatMap((l) => decodePolyline6(l.shape)), distance: t.summary.length * 1000, duration: t.summary.time, refs };
  });
}

/**
 * Beste Reihenfolge der Abholpunkte (Routenplaner löst das „Einsammel-Problem“).
 * points: [start, ...abholpunkte, ziel] als { lat, lng } → Reihenfolge der Abholpunkte (Indizes 0..n-1)
 */
export async function optimizeOrder(points) {
  if (points.length <= 3) return points.slice(1, -1).map((_, i) => i);
  const coords = points.map((s) => `${s.lng.toFixed(6)},${s.lat.toFixed(6)}`).join(';');
  const data = await getJSON(`${OSRM}/trip/v1/driving/${coords}?source=first&destination=last&roundtrip=false&overview=false`);
  if (data.code !== 'Ok') throw new Error(data.message || data.code);
  // waypoint_index = Position des Punkts in der besten Reihenfolge
  const pos = data.waypoints.map((w, i) => ({ i, at: w.waypoint_index }));
  return pos.slice(1, -1).sort((a, b) => a.at - b.at).map((x) => x.i - 1);
}

/** Schulferien eines Bundeslands (OpenHolidays API) → [{ start, end, name }] (Daten als JJJJ-MM-TT, beide einschließlich). */
export async function fetchSchoolHolidays(region, from, to) {
  const params = new URLSearchParams({ countryIsoCode: 'DE', subdivisionCode: region, languageIsoCode: 'DE', validFrom: from, validTo: to });
  const data = await getJSON(`https://openholidaysapi.org/SchoolHolidays?${params}`);
  return data.map((x) => ({ start: x.startDate, end: x.endDate, name: x.name?.find((n) => n.language === 'DE')?.text || x.name?.[0]?.text || 'Ferien' }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** Gesetzliche Feiertage eines Bundeslands (bundesweite + landesweite) → [{ start, end, name }] */
export async function fetchPublicHolidays(region, from, to) {
  const params = new URLSearchParams({ countryIsoCode: 'DE', subdivisionCode: region, languageIsoCode: 'DE', validFrom: from, validTo: to });
  const data = await getJSON(`https://openholidaysapi.org/PublicHolidays?${params}`);
  return data.filter((x) => x.nationwide || (x.subdivisions || []).some((sd) => sd.code === region))
    .map((x) => ({ start: x.startDate, end: x.endDate, name: x.name?.find((n) => n.language === 'DE')?.text || x.name?.[0]?.text || 'Feiertag' }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** Tankstellen im Umkreis (max. 25 km). */
export async function fetchStations(lat, lng, rad, apiKey) {
  const params = new URLSearchParams({ lat, lng, rad: Math.min(25, rad), sort: 'dist', type: 'all', apikey: apiKey });
  const data = await getJSON(`${TK}/list.php?${params}`);
  if (!data.ok) throw new Error(data.message || 'Tankerkönig-Fehler');
  return data.stations.map((s) => ({
    id: s.id,
    name: s.name,
    brand: s.brand,
    address: `${s.street || ''} ${s.houseNumber || ''}`.trim() + `, ${s.postCode || ''} ${s.place || ''}`.trim(),
    lat: s.lat,
    lng: s.lng,
    isOpen: s.isOpen,
    e5: typeof s.e5 === 'number' ? s.e5 : null,
    e10: typeof s.e10 === 'number' ? s.e10 : null,
    diesel: typeof s.diesel === 'number' ? s.diesel : null,
  }));
}

/** Aktuelle Preise für bis zu 10 Tankstellen-IDs. */
export async function fetchPrices(ids, apiKey) {
  const params = new URLSearchParams({ ids: ids.slice(0, 10).join(','), apikey: apiKey });
  const data = await getJSON(`${TK}/prices.php?${params}`);
  if (!data.ok) throw new Error(data.message || 'Tankerkönig-Fehler');
  return data.prices;
}

/** Punkte entlang der Route, an denen nach Tankstellen gesucht wird. */
export function samplePoints(coords, stops, everyKm = 12, max = 12) {
  const pts = stops.map((s) => [s.lat, s.lng]);
  let acc = 0;
  for (let i = 1; i < coords.length; i++) {
    acc += haversine(coords[i - 1], coords[i]);
    if (acc >= everyKm) { pts.push(coords[i]); acc = 0; }
  }
  if (pts.length <= max) return pts;
  const step = pts.length / max;
  return Array.from({ length: max }, (_, i) => pts[Math.floor(i * step)]);
}


/** Abstand eines Punkts zur Route in km. */
export const distanceToRoute = (coords, p) => nearestOnLine(p, coords).d / 1000;
