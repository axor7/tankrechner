import { haversine } from './calc.js';
import { stateCode } from './holidays.js';
import { nearestOnLine } from './detours.js';
import { slimRoute } from './slim.js';
import { SUPABASE_URL, SUPABASE_KEY } from './cloud.js';
// Externe Dienste: openrouteservice (Strecken, Adressen) über unsere Zwischenstelle, Tankerkönig (Spritpreise), OpenHolidays (Ferien).

const WEGE = `${SUPABASE_URL}/functions/v1/wege`; // supabase/functions/wege: hält den Schlüssel für openrouteservice geheim
const TK = 'https://creativecommons.tankerkoenig.de/json';

/** Aufgabe an die Zwischenstelle: 'route' | 'roads' | 'order' | 'snap' | 'search' | 'place'. retry: kurz warten, wenn gerade zu viele fragen. */
async function ask(task, input, { signal, retry = false } = {}) {
  const res = await fetch(WEGE, { method: 'POST', signal, headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ task, ...input }) });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data.result;
  if (retry && res.status === 429 && data.wait <= 30) {
    await new Promise((r) => setTimeout(r, data.wait * 1000));
    return ask(task, input, { signal });
  }
  throw new Error(data.error || `HTTP ${res.status}`);
}

async function getJSON(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const searched = new Map(); // zuletzt Gesuchtes – beim Löschen und Neutippen nicht noch einmal fragen

/** Vorschläge zur Adresse → [{ label, lat, lng }], Orte in der Nähe von near zuerst */
export async function searchPlaces(q, { near, signal } = {}) {
  const text = q.trim().replace(/\bHbf\b\.?/gi, 'Hauptbahnhof'); // die Abkürzung kennt die Adresssuche kaum
  const input = { q: text, ...(near ? { near: { lat: near.lat, lng: near.lng } } : {}) };
  const key = JSON.stringify(input);
  if (searched.has(key)) return searched.get(key);
  const places = await ask('search', input, { signal });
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
  const value = await load();
  store?.put(url, new Response(JSON.stringify({ at: Date.now(), value })))
    .then(() => store.keys())
    .then((all) => Promise.all(all.slice(0, Math.max(0, all.length - KEEP_MAX)).map((old) => store.delete(old))))
    .catch(() => {}); // Speicher voll: beim nächsten Mal wieder laden
  return value;
}

/** Gemerkte Strecken löschen (Abmelden, alles löschen) – sie enthalten Adressen als Koordinaten. */
export const forgetRoutes = () => { parts.clear(); return globalThis.caches?.delete(STORE).catch(() => {}); };

export async function reverseGeocode(lat, lng) {
  const place = await ask('place', { lat, lng }).catch(() => null);
  return place?.label || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/** Bundesland eines Orts → 'DE-BY' oder null (z. B. außerhalb Deutschlands). */
export const stateAt = async (lat, lng) => stateCode(await ask('place', { lat, lng }) || {});

// ---------- Strecken ----------

const parts = new Map(); // berechnete Abschnitte: Die Suche nach Ausweichrouten braucht dieselben immer wieder

/** Strecke von der Zwischenstelle → [{ distance (m), duration (s), legs, slow (m) auf Feldwegen, coords: [[lat, lng]], wpIdx }] */
async function askRoute(stops, extra) {
  const list = await ask('route', { stops: stops.map(({ lat, lng, bearing }) => ({ lat, lng, ...(bearing != null ? { bearing } : {}) })), ...extra }, { retry: true });
  return list.map(({ line, at, ...r }) => ({ ...r, coords: decodePolyline(line), wpIdx: at }));
}

/**
 * Halte in Abschnitte teilen: Teilstücke mit eigenem Wegpunkt für sich, weil dort nicht gewendet werden darf –
 * beim Abholen schon. Alles andere bleibt eine Anfrage.
 */
function sections(stops) {
  const out = [];
  let leg = [stops[0]];
  stops.slice(1).forEach((s, i, rest) => {
    leg.push(s);
    if (s.wp && i < rest.length - 1) return;
    const through = leg.length > 2;
    if (!through && out.length && !out.at(-1).through) out.at(-1).stops.push(s);
    else out.push({ stops: leg, through });
    leg = [s];
  });
  return out;
}

function section({ stops, through }) {
  const key = JSON.stringify([through, stops.map((s) => [s.lat, s.lng, s.bearing])]);
  if (!parts.has(key)) {
    if (parts.size >= 60) parts.delete(parts.keys().next().value);
    const p = askRoute(stops, through ? { through } : {}).then(([r]) => r);
    p.catch(() => parts.delete(key));
    parts.set(key, p);
  }
  return parts.get(key);
}

/** Ganze Fahrt über alle Halte, mit allen Kartenpunkten */
async function computeRoute(stops) {
  const list = await Promise.all(sections(stops).map(section));
  const sum = (key) => list.reduce((n, r) => n + r[key], 0);
  const coords = [];
  const wpIdx = [0];
  for (const r of list) {
    const from = Math.max(0, coords.length - 1); // der Halt dazwischen steht in beiden Abschnitten
    coords.push(...(coords.length ? r.coords.slice(1) : r.coords));
    wpIdx.push(...r.wpIdx.slice(1).map((i) => i + from));
  }
  return { distance: sum('distance'), duration: sum('duration'), legs: list.flatMap((r) => r.legs), coords, wpIdx, slow: sum('slow') };
}

const routeOf = (stops) => remembered('strecke', stops, async () => slimRoute(await computeRoute(stops)));

/**
 * Route über alle Stopps: [{distance (m), duration (s), coords: [[lat,lng]], legs: [{distance, duration}], wpIdx: []}]
 * steps: auch Meter auf Feldwegen (slow), mit allen Kartenpunkten.
 */
export async function fetchRoute(stops, { steps = false } = {}) {
  if (steps) return [await computeRoute(stops)]; // Suche nach Ausweichrouten: viele Versuche, die niemand noch einmal braucht
  const { slow, ...r } = await routeOf(stops);
  return [r];
}

/** Befahrene Straßen mit ungefähren Metern: { 'A 71': 30500, 'Hersfelder Straße': 2000 } (Nummer und Name), alle 500 m nachgesehen, bei langen Strecken 100-mal */
export async function roadsAlong(coords) {
  const len = coords.slice(1).reduce((m, c, i) => m + haversine(coords[i], c) * 1000, 0);
  const every = Math.max(500, len / 99);
  const points = [];
  let next = Math.min(every, len) / 2;
  let at = 0;
  for (let i = 1; i < coords.length; i++) {
    const [a, b] = [coords[i - 1], coords[i]];
    const d = haversine(a, b) * 1000;
    for (; d && next <= at + d; next += every) points.push({ lat: a[0] + ((b[0] - a[0]) * (next - at)) / d, lng: a[1] + ((b[1] - a[1]) * (next - at)) / d });
    at += d;
  }
  const out = {};
  if (points.length) for (const names of await ask('roads', { points }, { retry: true })) for (const n of new Set(names)) out[n] = Math.round((out[n] || 0) + every);
  return out;
}

/** Länge, Fahrzeit und Straßennummern (z. B. „A 8“, „B 14“) einer Stoppfolge → { distance (m), duration (s), refs: [Straßennummern] } */
export async function fetchRouteInfo(stops) {
  const { distance, duration, coords } = await routeOf(stops);
  const roads = await remembered('strassen', stops, () => roadsAlong(coords));
  return { distance, duration, refs: Object.keys(roads).filter((r) => /^[ABLKS] ?\d/.test(r)) };
}

/** Strecken, die Sperrflächen meiden, dazu bis zu `alternatives` andere Wege (nur bei 2 Punkten). avoid: [Ring aus [lng, lat]] → wie askRoute, erste = beste */
export const fetchOptions = (stops, { alternatives = 0, avoid = [] } = {}) => askRoute(stops, { alternatives, avoid });

/** Nächste Straße zu einem angetippten Punkt → { lat, lng, name } oder null. So landet ein Wegpunkt nicht in einer Einfahrt daneben. */
export const snapToStreet = (lat, lng) => ask('snap', { lat, lng });

/** Polyline mit 5 Nachkommastellen → [[lat, lng]] */
function decodePolyline(str) {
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
    out.push([lat / 1e5, lng / 1e5]);
  }
  return out;
}

/**
 * Beste Reihenfolge der Abholpunkte (Routenplaner löst das „Einsammel-Problem“).
 * points: [start, ...abholpunkte, ziel] als { lat, lng } → Reihenfolge der Abholpunkte (Indizes 0..n-1)
 */
export async function optimizeOrder(points) {
  if (points.length <= 3) return points.slice(1, -1).map((_, i) => i);
  return ask('order', { stops: points.map(({ lat, lng }) => ({ lat, lng })) });
}

/** OpenHolidays API → [{ start, end, name }] (Daten als JJJJ-MM-TT, beide einschließlich). */
async function fetchHolidays(kind, fallbackName, region, from, to, keep = () => true) {
  const params = new URLSearchParams({ countryIsoCode: 'DE', subdivisionCode: region, languageIsoCode: 'DE', validFrom: from, validTo: to });
  const data = await getJSON(`https://openholidaysapi.org/${kind}?${params}`);
  return data.filter(keep)
    .map((x) => ({ start: x.startDate, end: x.endDate, name: x.name?.find((n) => n.language === 'DE')?.text || x.name?.[0]?.text || fallbackName }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** Schulferien eines Bundeslands */
export const fetchSchoolHolidays = (region, from, to) => fetchHolidays('SchoolHolidays', 'Ferien', region, from, to);

/** Gesetzliche Feiertage eines Bundeslands (bundesweite + landesweite) */
export const fetchPublicHolidays = (region, from, to) => fetchHolidays('PublicHolidays', 'Feiertag', region, from, to,
  (x) => x.nationwide || (x.subdivisions || []).some((sd) => sd.code === region));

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
