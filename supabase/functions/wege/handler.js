// Anfrage der App prüfen, an openrouteservice weitergeben, Antwort klein zurückschicken.
// Hinaus gehen nur Koordinaten und Suchtext – kein Name, kein Konto, keine IP-Adresse. Nichts wird gespeichert oder protokolliert.
import { tasks, BadRequest } from './ors.js';

const API = 'https://api.heigit.org';
const PER_MINUTE = 60; // Anfragen je Absender; ein erster Schutz, gezählt wird nur im Speicher dieser Instanz
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, content-type',
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Max-Age': '86400',
};

class Busy extends Error {
  constructor(wait, message) { super(message); this.wait = wait; } // Sekunden
}

export function createHandler({ key, appKeys, fetch = globalThis.fetch, now = Date.now }) {
  let senders = new Map(); // Absender → Anfragen in dieser Minute
  let minute = 0;
  const pausedUntil = new Map(); // Dienst → erst danach wieder fragen (Kontingent aufgebraucht)

  const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { ...HEADERS, 'Content-Type': 'application/json' } });

  function tooMany(sender) {
    const m = Math.floor(now() / 60_000);
    if (m !== minute) { minute = m; senders = new Map(); }
    const n = (senders.get(sender) || 0) + 1;
    senders.set(sender, n);
    return n > PER_MINUTE;
  }

  /** Anfrage an openrouteservice. path ohne Adresse davor, body → POST, query → GET */
  async function ask(path, { body, query } = {}) {
    const service = path.split('/').slice(0, 3).join('/'); // jedes Kontingent zählt für sich
    const left = (pausedUntil.get(service) || 0) - now();
    if (left > 0) throw new Busy(Math.ceil(left / 1000), 'Pause nach zu vielen Anfragen');
    const res = await fetch(`${API}/${path}${query ? `?${new URLSearchParams(query)}` : ''}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: key, Accept: 'application/json', 'Accept-Language': 'de', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 429 || res.status === 403) {
      // 429: zu viele in dieser Minute, 403: Tag aufgebraucht oder Schlüssel falsch. Nicht weiterfragen, sonst sperrt der Anbieter den Schlüssel.
      const day = res.headers.get('x-ratelimit-remaining') === '0' || /quota/i.test(await res.text());
      const wait = Math.min(3600, Number(res.headers.get('retry-after')) || (day ? 600 : 20));
      pausedUntil.set(service, now() + wait * 1000);
      throw new Busy(wait, day || res.status === 429 ? 'Kontingent aufgebraucht' : 'Schlüssel abgelehnt');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(`openrouteservice: HTTP ${res.status}`);
    return data;
  }

  return async function handle(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
    if (req.method !== 'POST') return reply(405, { error: 'Nur POST' });
    if (!appKeys.includes(req.headers.get('apikey'))) return reply(401, { error: 'Schlüssel der App fehlt' });
    if (tooMany(req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '')) return reply(429, { error: 'Zu viele Anfragen' });
    if (!key) return reply(503, { error: 'ORS_KEY fehlt' });
    try {
      const text = await req.text();
      if (text.length > 20_000) throw new BadRequest('Anfrage zu groß');
      const { task, ...input } = parse(text);
      if (!Object.hasOwn(tasks, task)) throw new BadRequest('Unbekannte Aufgabe');
      return reply(200, { result: await tasks[task](input, ask) });
    } catch (e) {
      if (e instanceof BadRequest) return reply(400, { error: e.message });
      if (e instanceof Busy) return reply(429, { error: e.message, wait: e.wait });
      return reply(502, { error: 'Routenplaner nicht erreichbar' });
    }
  };
}

function parse(text) {
  try { return JSON.parse(text) || {}; } catch { throw new BadRequest('Kein JSON'); }
}
