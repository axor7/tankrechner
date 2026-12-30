// Nachgestelltes openrouteservice: antwortet im Format von api.heigit.org, Strecken sind gerade Linien.

function encode(coords) {
  let out = '';
  let prev = [0, 0];
  for (const [lng, lat] of coords) {
    const cur = [Math.round(lat * 1e5), Math.round(lng * 1e5)];
    for (const k of [0, 1]) {
      let v = cur[k] - prev[k];
      v = v < 0 ? ~(v << 1) : v << 1;
      while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
      out += String.fromCharCode(v + 63);
    }
    prev = cur;
  }
  return out;
}

const N = 20; // Punkte je Teilstück
const between = (a, b) => Array.from({ length: N }, (_, i) => a.map((v, k) => v + ((b[k] - v) * (i + 1)) / N));

export function directions({ coordinates, alternative_routes: alt }) {
  const line = [coordinates[0]];
  const at = [0];
  for (let i = 1; i < coordinates.length; i++) { line.push(...between(coordinates[i - 1], coordinates[i])); at.push(line.length - 1); }
  const segments = coordinates.slice(1).map(() => ({
    distance: 1000.4, duration: 60, steps: [{ distance: 1000.4, duration: 60, name: '-' }],
  }));
  const route = { summary: { distance: 1000.4 * segments.length, duration: 60 * segments.length }, segments, way_points: at, geometry: encode(line), extras: { waytypes: { summary: [{ value: 1, distance: 900, amount: 90 }] } } };
  return { routes: Array.from({ length: alt?.target_count || 1 }, () => route) };
}

export const address = {
  type: 'Feature', geometry: { type: 'Point', coordinates: [8.4, 48.9] },
  properties: { type: 'house', street: 'Hauptstraße', housenumber: '5', postcode: '76137', city: 'Musterstadt', state: 'Baden-Württemberg', country: 'Deutschland', countrycode: 'DE' },
};

/** fetch-Ersatz. asked: alle Anfragen als { path, query, body, headers }. answer(path): eigene Antwort { status, headers, data } */
export function fakeOrs({ answer = () => null } = {}) {
  const asked = [];
  const fetch = async (url, { body, headers } = {}) => {
    const u = new URL(url);
    if (u.origin !== 'https://api.heigit.org') throw new Error(`Unerwartete Adresse: ${url}`);
    const q = { path: u.pathname.slice(1), query: Object.fromEntries(u.searchParams), body: body && JSON.parse(body), headers };
    asked.push(q);
    const own = answer(q.path, q);
    if (own) return new Response(JSON.stringify(own.data ?? {}), { status: own.status ?? 200, headers: own.headers });
    let data = { features: [address] };
    if (q.path.includes('/directions/')) data = directions(q.body);
    if (q.path.includes('/snap/') && q.body.radius === 20) data = { locations: q.body.locations.map((location, i) => (i % 4 === 3 ? null : { location, name: i % 4 ? 'Waldautobahn, A 8' : 'Hauptstraße, 12' })) };
    else if (q.path.includes('/snap/')) data = { locations: q.body.locations.map((location, i) => (i === 3 ? { location, name: 'Hauptstraße, K 12', snapped_distance: 0 } : i === 0 ? { location } : null)) };
    if (q.path.startsWith('vroom/')) data = { routes: [{ steps: [{ type: 'start' }, ...q.body.jobs.map((j) => ({ type: 'job', id: j.id })).reverse(), { type: 'end' }] }] };
    return new Response(JSON.stringify(data));
  };
  return { fetch, asked };
}
