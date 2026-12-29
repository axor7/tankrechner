// Aufgaben der App in Anfragen an openrouteservice übersetzen (ohne Netz und ohne Deno, wird mit node getestet).
// Jede Aufgabe: (Eingaben der App, ask) → kleine Antwort. ask(path, { body | query }) → JSON des Anbieters.

export class BadRequest extends Error {}

const CAR = 'driving-car';
const MAX_STOPS = 30;
const MAX_AVOID_KM = 150; // Grenzen von openrouteservice (Hosted API Restrictions)
const MAX_ALTERNATIVES_KM = 100;
const EUROPE = { 'boundary.rect.min_lon': '-11', 'boundary.rect.min_lat': '35', 'boundary.rect.max_lon': '32', 'boundary.rect.max_lat': '71' };

// ---------- Eingaben prüfen ----------

function point(p) {
  const { lat, lng } = p || {};
  if (typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) throw new BadRequest('Ungültiger Punkt');
  return { lat, lng, bearing: Number.isFinite(p.bearing) ? Math.round(((p.bearing % 360) + 360) % 360) % 360 : null };
}

function points(list, min = 2) {
  if (!Array.isArray(list) || list.length < min || list.length > MAX_STOPS) throw new BadRequest('Ungültige Halte');
  return list.map(point);
}

const lngLat = (p) => [round(p.lng), round(p.lat)];
const round = (x) => Math.round(x * 1e6) / 1e6;

function km(list) {
  const rad = Math.PI / 180;
  return list.slice(1).reduce((sum, b, i) => {
    const a = list[i];
    const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
    return sum + 12742 * Math.asin(Math.sqrt(h));
  }, 0);
}

// ---------- Strecken ----------

/** Straßen eines Fahrschritts: „Hauptstraße, B 10“ → ['Hauptstraße', 'B 10'] */
const names = (step) => String(step.name || '').split(/[,;/]/).map((x) => x.trim()).filter((x) => x && x !== '-');

/** Befahrene Straßen mit Metern: { 'A 71': 30500, 'Hersfelder Straße': 2200 } */
function roadMeters(steps) {
  const out = {};
  for (const st of steps) for (const k of new Set(names(st))) out[k] = Math.round((out[k] || 0) + st.distance);
  return out;
}

/** Meter auf Schleich-Abschnitten (Feld- und Waldwege u. Ä., unter 20 km/h) – taugen nicht als Umleitung. */
const slowMeters = (steps) => Math.round(steps.filter((st) => st.distance > 100 && st.duration > 0 && (st.distance / st.duration) * 3.6 < 20).reduce((m, st) => m + st.distance, 0));

/** Sperrfläche: geschlossener Ring aus [lng, lat] */
function ring(list) {
  if (!Array.isArray(list) || list.length < 4 || list.length > 20) throw new BadRequest('Ungültige Sperrfläche');
  return list.map((c) => lngLat(point({ lng: c?.[0], lat: c?.[1] })));
}

/**
 * Strecke über alle Halte → [{ distance (m), duration (s), legs, roads, slow, line, at }], die erste ist die beste.
 * line: Kartenpunkte als Polyline mit 5 Nachkommastellen, at: Stellen der Halte darin.
 * through: an Zwischenpunkten nicht wenden (eigene Wegpunkte)
 * alternatives: bei zwei Punkten bis zu so viele Wege (höchstens 3) · avoid: Sperrflächen
 */
async function route({ stops, through = false, alternatives = 0, avoid = [] }, ask) {
  const list = points(stops);
  if (!Array.isArray(avoid) || avoid.length > 10) throw new BadRequest('Ungültige Sperrflächen');
  const far = km(list);
  if (avoid.length && far > MAX_AVOID_KM) throw new BadRequest('Strecke zu lang für eine Umfahrung');
  const count = list.length === 2 && far < MAX_ALTERNATIVES_KM ? Math.min(3, Math.floor(alternatives) || 0) : 0;
  const { routes } = await ask(`openrouteservice/v2/directions/${CAR}/json`, {
    body: {
      coordinates: list.map(lngLat),
      preference: 'fastest',
      ...(through ? { continue_straight: true } : {}),
      ...(list.some((s) => s.bearing != null) ? { bearings: list.map((s) => (s.bearing != null ? [s.bearing, 60] : [])) } : {}),
      ...(count > 1 ? { alternative_routes: { target_count: count, share_factor: 0.6, weight_factor: 1.6 } } : {}),
      ...(avoid.length ? { options: { avoid_polygons: { type: 'MultiPolygon', coordinates: avoid.map((r) => [ring(r)]) } } } : {}),
    },
  });
  if (!routes?.length) throw new Error('Keine Strecke');
  return routes.map((r) => {
    const steps = r.segments.flatMap((s) => s.steps || []);
    return {
      distance: r.summary.distance || 0, // fehlt, wenn Start und Ziel gleich sind
      duration: r.summary.duration || 0,
      legs: r.segments.map((s) => ({ distance: s.distance || 0, duration: s.duration || 0 })),
      roads: roadMeters(steps),
      slow: slowMeters(steps),
      line: r.geometry,
      at: r.way_points,
    };
  });
}

/** Beste Reihenfolge der Punkte zwischen Start und Ziel → Indizes 0..n-1 */
async function order({ stops }, ask) {
  const list = points(stops, 3);
  const data = await ask('vroom/v0', {
    body: {
      jobs: list.slice(1, -1).map((p, i) => ({ id: i + 1, location: lngLat(p) })),
      vehicles: [{ id: 1, profile: CAR, start: lngLat(list[0]), end: lngLat(list.at(-1)) }],
    },
  });
  const ids = (data.routes?.[0]?.steps || []).filter((s) => s.type === 'job').map((s) => (s.id ?? s.job) - 1);
  if (ids.length !== list.length - 2) throw new Error('Keine Reihenfolge');
  return ids;
}

/**
 * Nächste Straße zu einem angetippten Punkt → { lat, lng, name } oder null (weiter als 150 m).
 * Einfahrten haben keinen Namen: Deshalb wird rundherum mitgefragt und eine benannte Straße in der Nähe vorgezogen.
 */
async function snap({ lat, lng }, ask) {
  const p = point({ lat, lng });
  const dLat = 25 / 110_540;
  const dLng = 25 / (111_320 * Math.cos((p.lat * Math.PI) / 180));
  const around = [[0, 0], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const data = await ask(`openrouteservice/v2/snap/${CAR}/json`, {
    body: { locations: around.map(([a, b]) => lngLat({ lat: p.lat + a * dLat, lng: p.lng + b * dLng })), radius: 150 },
  });
  const found = (data.locations || []).filter((x) => x?.location).map((x) => {
    const at = { lat: x.location[1], lng: x.location[0] };
    return { ...at, names: names(x), far: km([p, at]) * 1000 };
  }).filter((x) => x.far <= 150).sort((a, b) => a.far - b.far);
  const near = found.find((x) => x.names.length && x.far <= (found[0].far + 40)) || found[0];
  if (!near) return null;
  return { lat: near.lat, lng: near.lng, name: near.names.find((n) => !/^[A-Z]{1,2} ?\d/.test(n)) || near.names[0] || null };
}

// ---------- Adressen ----------

/** „Hauptbahnhof, Bahnhofplatz 1, 76137 Karlsruhe“ */
export function label(p) {
  const street = [p.street, p.housenumber].filter(Boolean).join(' ');
  const town = p.locality || p.localadmin || p.county || '';
  const name = p.name && ![street, p.street, town].includes(p.name) && !(p.layer === 'address' && street) ? p.name : '';
  return [name, street, [p.postalcode, town].filter(Boolean).join(' ')].filter(Boolean).join(', ') || p.label || 'Unbenannter Ort';
}

async function search({ q, near }, ask) {
  const text = String(q || '').trim().slice(0, 120);
  if (text.length < 2) throw new BadRequest('Suchtext fehlt');
  const focus = near?.lat != null ? point(near) : null; // auf etwa 1 km genau reicht zum Sortieren
  const data = await ask('pelias/v1/autocomplete', {
    query: { text, ...EUROPE, ...(focus ? { 'focus.point.lat': focus.lat.toFixed(2), 'focus.point.lon': focus.lng.toFixed(2) } : {}) },
  });
  const seen = new Set();
  return (data.features || []).map((f) => ({ label: label(f.properties), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }))
    .filter((x) => !seen.has(x.label) && seen.add(x.label)).slice(0, 6);
}

/** Was liegt an diesem Punkt? → { label, country: 'DEU', state: 'Bayern', stateCode: 'BY', city } oder null */
async function place({ lat, lng }, ask) {
  const p = point({ lat, lng });
  const near = async (layers) => {
    const data = await ask('pelias/v1/reverse', { query: { 'point.lat': round(p.lat), 'point.lon': round(p.lng), size: '1', layers } });
    return data.features?.[0]?.properties;
  };
  const x = await near('address,street') || await near('locality,localadmin,county,region'); // mitten im Wald: wenigstens der Ort
  return x ? { label: label(x), country: x.country_a || null, state: x.region || null, stateCode: x.region_a || null, city: x.locality || null } : null;
}

export const tasks = { route, order, snap, search, place };
