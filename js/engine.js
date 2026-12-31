// Arbeit im Hintergrund (ohne Oberfläche): Route und beste Abholreihenfolge, Teilstrecken für die Abrechnung,
// Sperrungen & Baustellen, Ausweichrouten, Schulferien/Feiertage, Wochen einfrieren, Daten sichern.
import { state, update, model, personById, allRoutes, todayIso, replaceState, defaultState, dataGen } from './state.js';
import { forgetRoutes, reverseGeocode, fetchRoute, fetchRouteInfo, fetchOptions, roadsAlong, optimizeOrder, stateAt, fetchSchoolHolidays, fetchPublicHolidays } from './api.js';
import { regionKey, regionOpen, withRegion, mergePeriods, stateName } from './holidays.js';
import { plannedStops, pointKey, routeKey, mondayOf, addDays, toISODate, hasOwners, insertDetours } from './calc.js';
import { searchAlternatives, usesClosure } from './detours.js';
import { effectiveOrder, isActive, activeDetours } from './model.js';
import { debounce, toast } from './ui.js';
import { autobahnRefs, roadEvents, alongRoute, isCurrent, isClosure, timeStatus, cleanTitle } from './traffic.js';
import { isAdmin, inGroup, claims } from './account.js';
import { me, adminSet, freezePastWeeks } from './actions.js';
import { weeks as deriveRange, firstMonday, dirsNow } from './derived.js';
import { shortLabel } from './plan.js';
import { loadExample } from './example.js';
import { parseBackup, backupQuestion } from './backup.js';
import { slimRoute, billedLegs, isBulky } from './slim.js';
import { saveFile } from './platform.js';

let hooks = { render: () => {}, routeReady: () => {} };
export function setHooks(h) { hooks = { ...hooks, ...h }; }
const rerender = () => hooks.render();

// ---------- Ganze Route (alle Abholpunkte) ----------

/** Welche Richtung zeigt die Karte? */
export const routeDir = () => (state.roundTrip !== false && state.ui.routeDir === 'rueck' ? 'rueck' : 'hin');

/**
 * Stopps der ganzen Route (alle fahren mit) in Fahrtrichtung, mit den heute gefahrenen Umleitungen
 * (oder den übergebenen – z. B. [] für die normale Strecke).
 * Hin: Fahrer → Abholpunkte → Ziel · Zurück: Ziel → Absetz-Reihenfolge → Fahrer
 */
export function fullStops(dir = 'hin', detours = activeDetours(state.detours, todayIso())) {
  const persons = model().persons;
  const driver = personById(state.defaultDriver);
  if (!driver?.address?.lat || !state.destination?.lat) return [];
  const byId = new Map(persons.map((p) => [p.id, p]));
  const order = effectiveOrder(state, persons.filter(isActive));
  const admin = isAdmin();
  const mine = me();
  const stops = [{ id: `p:${driver.id}`, label: `${driver.name} (Start)`, lat: driver.address.lat, lng: driver.address.lng, color: driver.color, pids: [driver.id], draggable: admin || driver.id === mine }];
  for (const pid of order) {
    const p = byId.get(pid);
    const same = stops.find((s) => Math.abs(s.lat - p.address.lat) < 1e-5 && Math.abs(s.lng - p.address.lng) < 1e-5);
    if (same) { same.pids.push(pid); same.label += `, ${p.name}`; same.draggable = admin; continue; }
    stops.push({ id: `p:${pid}`, label: p.name, lat: p.address.lat, lng: p.address.lng, color: p.color, pids: [pid], draggable: admin || pid === mine });
  }
  stops.push({ id: 'dest', label: shortLabel(state.destination.label) || 'Ziel', lat: state.destination.lat, lng: state.destination.lng, draggable: admin });
  let seq = stops;
  if (dir === 'rueck') {
    const pick = stops.slice(1, -1);
    const byPid = new Map(pick.flatMap((st) => st.pids.map((pid) => [pid, st])));
    const mid = [];
    for (const pid of state.returnOrder || []) { const st = byPid.get(pid); if (st && !mid.includes(st)) mid.push(st); }
    seq = [stops[stops.length - 1], ...mid, ...pick.filter((st) => !mid.includes(st)).reverse(), { ...stops[0], label: `${driver.name} (Ende)` }];
  }
  return insertDetours(seq, detours, dir).map((st) => (st.via ? { ...st, label: st.name, draggable: !!st.wp && admin } : st));
}

let routeBusy = false;
let routeFailed = null; // { key, at }: hat gerade nicht geklappt, dann nicht bei jeder Änderung neu versuchen und melden
const wholeRoute = () => dirsNow().map((dir) => routeKey(fullStops(dir))).join('|');
/** Beste Abholreihenfolge berechnen (wenn keine von Hand festgelegt ist) und die ganze Route holen. Nur Admin. */
export const refreshRoute = debounce(async (force = false) => {
  if (!isAdmin() || routeBusy) return;
  const persons = model().persons.filter(isActive);
  const driver = personById(state.defaultDriver);
  if (!driver?.address?.lat || !state.destination?.lat) return;
  const again = routeFailed?.key === wholeRoute();
  if (again && !force && Math.abs(Date.now() - routeFailed.at) < 60_000) return;
  routeBusy = true;
  const gen = dataGen(); // nach einem Gruppenwechsel nichts mehr schreiben
  document.body.classList.add('loading-route');
  try {
    const pickups = persons.filter((p) => p.id !== driver.id && p.address?.lat != null);
    const tokens = [`start@${pointKey(driver.address)}`, `ziel@${pointKey(state.destination)}`, ...pickups.map((p) => `${p.id}@${pointKey(p.address)}`)];
    const optKey = tokens.join(';');
    // Nur jemand entfernt? Dann bleibt die bisherige Reihenfolge (sonst änderte sich die laufende Woche rückwirkend).
    const onlyRemoved = state.optimizedFor && tokens.every((t) => state.optimizedFor.split(';').includes(t));
    if (!state.order?.length && pickups.length > 1 && (force || (state.optimizedFor !== optKey && !onlyRemoved))) {
      const idx = await optimizeOrder([driver.address, ...pickups.map((p) => p.address), state.destination]);
      if (gen !== dataGen()) return;
      const order = idx.map((i) => pickups[i].id);
      const old = state.optimizedOrder || [];
      for (const [k, id] of old.entries()) if (personById(id)?.archived && !order.includes(id)) order.splice(Math.min(k, order.length), 0, id);
      adminSet((s) => { s.optimizedOrder = order; s.optimizedFor = optKey; }, `Beste Abholreihenfolge: ${order.filter((id) => !personById(id)?.archived).map((id) => personById(id)?.name).join(' → ')}`);
    } else if (onlyRemoved && state.optimizedFor !== optKey) update((s) => { s.optimizedFor = optKey; });
    for (const dir of dirsNow()) {
      const stops = fullStops(dir);
      if (stops.length < 2) continue;
      const key = routeKey(stops);
      const field = dir === 'rueck' ? 'returnRoute' : 'route';
      if (!force && state[field]?.key === key) continue;
      const [r] = await fetchRoute(stops);
      if (gen !== dataGen()) return;
      update((s) => {
        s[field] = { key, distance: r.distance, duration: r.duration, coords: r.coords, legs: r.legs, wpIdx: r.wpIdx };
        s.routeCache = { ...(s.routeCache || {}), [key]: billedLegs(r.legs) };
      });
      hooks.routeReady(dir);
    }
    if (state.roundTrip === false && state.returnRoute) update((s) => { s.returnRoute = null; });
    // Aus älteren Versionen: Routen mit zu vielen Kartenpunkten einmal verkleinern
    if (isBulky(state.route) || isBulky(state.returnRoute)) update((s) => { s.route = slimRoute(s.route); s.returnRoute = slimRoute(s.returnRoute); });
    routeFailed = null;
  } catch (e) {
    if (gen !== dataGen()) return;
    console.warn('Route:', e);
    routeFailed = { key: wholeRoute(), at: Date.now() };
    if (force || !again) toast('Die Strecke konnte gerade nicht berechnet werden.', 'error'); // je Strecke einmal, nicht jede Minute
  } finally {
    routeBusy = false;
    document.body.classList.remove('loading-route');
  }
}, 400);

// ---------- Beste Reihenfolge für Vertretungen ----------

const orderBusy = new Set();
const orderFailed = new Map(); // pid → Schlüssel, für den es nicht geklappt hat (nicht ständig neu versuchen)

/** Wer kann einspringen? (kann fahren, ist Fahrer im Fahrer-Plan oder an einem Tag als Fahrer eingetragen) */
export function substitutes() {
  const m = model();
  const t0 = todayIso();
  const fromDays = new Set();
  for (const [date, day] of Object.entries(state.days || {})) if (date >= addDays(t0, -7)) for (const id of Object.values(day?.driver || {})) if (id) fromDays.add(id);
  return m.persons.filter((p) => isActive(p) && p.id !== state.defaultDriver && p.address?.lat != null && (m.canDrive(p) || fromDays.has(p.id)));
}

/**
 * Admin: für jeden, der einspringen kann, die beste Abholreihenfolge ab seinem Startort berechnen
 * (alle anderen mit Adresse, auch der Hauptfahrer) und in den gemeinsamen Daten merken.
 */
export const refreshDriverOrders = debounce(async () => {
  if (!isAdmin() || !state.destination?.lat) return;
  const gen = dataGen();
  for (const sub of substitutes()) {
    const others = model().persons.filter((p) => isActive(p) && p.id !== sub.id && p.address?.lat != null);
    const key = [`start@${pointKey(sub.address)}`, `ziel@${pointKey(state.destination)}`, ...others.map((p) => `${p.id}@${pointKey(p.address)}`)].join(';');
    const cur = state.driverOrders?.[sub.id];
    if (cur?.bestFor === key || orderBusy.has(sub.id) || orderFailed.get(sub.id) === key) continue;
    orderBusy.add(sub.id);
    try {
      const idx = others.length > 1 ? await optimizeOrder([sub.address, ...others.map((p) => p.address), state.destination]) : others.map((_, i) => i);
      if (gen !== dataGen()) return;
      const best = idx.map((i) => others[i].id);
      adminSet((s) => { s.driverOrders = { ...(s.driverOrders || {}), [sub.id]: { ...(s.driverOrders?.[sub.id] || {}), best, bestFor: key } }; },
        `Beste Reihenfolge, wenn ${sub.name} fährt: ${best.map((id) => personById(id)?.name).join(' → ')}`);
    } catch { orderFailed.set(sub.id, key); } finally { orderBusy.delete(sub.id); }
  }
}, 1200);

// ---------- Route für die Anzeige (auch für Mitfahrer) ----------

const localRoutes = new Map();
const loadingRoutes = new Set();

/** Route einer Richtung für die Karte: die gemeinsame des Admins, sonst selbst berechnet. detours: [] = normale Strecke. */
export function displayRoute(dir, detours) {
  const stops = detours ? fullStops(dir, detours) : fullStops(dir);
  if (stops.length < 2) return null;
  const key = routeKey(stops);
  const shared = dir === 'rueck' ? state.returnRoute : state.route;
  if (shared?.key === key) return shared;
  if (localRoutes.has(key)) return localRoutes.get(key);
  if ((!isAdmin() || detours) && !loadingRoutes.has(key)) {
    loadingRoutes.add(key);
    fetchRoute(stops)
      .then(([r]) => { localRoutes.set(key, { key, ...r }); rerender(); })
      .catch(() => {})
      .finally(() => setTimeout(() => loadingRoutes.delete(key), 30_000));
  }
  return dir === 'rueck' && state.roundTrip === false ? null : shared || null;
}

const infos = new Map();
/** Länge, Fahrzeit und befahrene Straßen einer Stoppfolge (zwischengespeichert). */
function infoFor(stops) {
  const key = routeKey(stops);
  let e = infos.get(key);
  if (!e) {
    e = { loading: true };
    infos.set(key, e);
    fetchRouteInfo(stops)
      .then((r) => Object.assign(e, r))
      .catch(() => { e.error = true; setTimeout(() => infos.delete(key), 60_000); })
      .finally(() => { e.loading = false; rerender(); loadTraffic(); });
  }
  return e;
}

/** Befahrene Straßen und Länge (mit Umleitung). */
export function routeInfo(dir) {
  const stops = fullStops(dir);
  if (stops.length < 2) return null;
  const e = infoFor(stops);
  const hasDetour = stops.some((st) => st.via);
  const base = hasDetour ? infoFor(fullStops(dir, [])) : null;
  return { ...e, hasDetour, baseDistance: base?.distance, baseDuration: base?.duration, loading: e.loading || !!base?.loading, error: e.error || base?.error };
}

/** Normale Strecke einer Richtung oder eine Umleitungs-Variante: km, Minuten, Mehr-km und Mehr-Minuten (oder null, solange gerechnet wird). */
export function variantInfo(dir, detour = null) {
  const baseStops = fullStops(dir, []);
  if (baseStops.length < 2) return null;
  const base = infoFor(baseStops);
  if (!detour) return base.loading || base.error ? null : { km: base.distance / 1000, min: base.duration / 60 };
  const w = infoFor(fullStops(dir, [{ ...detour, dir, use: true }]));
  if (base.loading || w.loading || base.error || w.error) return null;
  return { km: w.distance / 1000, min: w.duration / 60, extraKm: (w.distance - base.distance) / 1000, extraMin: (w.duration - base.duration) / 60 };
}

// ---------- Ausweichrouten ----------

let suggestions = null; // { dir, closure, loading, done, total, list, base, error }
export const getSuggestions = () => suggestions;
const cityOf = (label = '') => (String(label).split(',').map((x) => x.trim()).filter(Boolean).pop() || '').replace(/^\d{4,5}\s*/, '');
export const shortPlace = (label = '') => {
  const parts = String(label).split(',').map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return parts[0] || 'Umleitung';
  return `${parts[0]}, ${parts[parts.length - 1].replace(/^\d{4,5}\s*/, '')}`;
};

/** Ausweichrouten um eine Sperrung suchen (wie bei Google/Apple Karten). closure: { coords, title, from, until } */
export async function findDetours(dir, closure = null) {
  if (!isAdmin()) return;
  const gen = dataGen();
  suggestions = { dir, closure, loading: true, done: 0, total: 0, list: [] };
  update((s) => { s.ui.routeDir = dir; });
  try {
    const stops = fullStops(dir, []);
    if (stops.length < 2) throw new Error('Start und Ziel fehlen');
    const res = await searchAlternatives(stops, {
      dir, closure, fetchRoute, fetchOptions, roadsAlong,
      onProgress: (done, total) => { if (gen === dataGen() && suggestions) { suggestions.done = done; suggestions.total = total; rerender(); } },
    });
    if (gen !== dataGen()) return;
    await Promise.all(res.list.map(async (x) => {
      x.label = await reverseGeocode(x.lat, x.lng);
      x.city = cityOf(x.label);
      x.place = x.roads.length ? x.roads.join(', ') : x.city || shortPlace(x.label);
    }));
    if (gen !== dataGen()) return;
    suggestions = { ...suggestions, loading: false, list: res.list, base: res.base };
  } catch (e) {
    if (gen !== dataGen()) return;
    suggestions = { ...suggestions, loading: false, list: [], error: true };
  }
  rerender();
}

export function clearSuggestions() { suggestions = null; rerender(); }

/** Nach einem Gruppenwechsel: Zwischenstände der vorigen Gruppe verwerfen. */
export function resetGroupCaches() {
  suggestions = null;
  routeFailed = null;
  traffic = { hin: [], rueck: [], roads: [], at: 0, key: '', loading: false, ready: false, error: '' };
}

// ---------- Sperrungen & Baustellen ----------

let traffic = { hin: [], rueck: [], roads: [], at: 0, key: '', loading: false, ready: false, error: '' };
export const getTraffic = () => traffic;

async function loadTrafficNow(force = false) {
  const dirs = dirsNow();
  const info = dirs.map((d) => routeInfo(d));
  const routes = Object.fromEntries(dirs.map((d) => [d, displayRoute(d)]));
  const normals = Object.fromEntries(dirs.map((d) => [d, displayRoute(d, [])]));
  if (info.some((i) => !i || i.loading) || traffic.loading) return;
  if (info.some((i) => i.error)) {
    // Ohne Route keine Prüfung – das soll man sehen, statt „keine Sperrung“ zu glauben
    if (!traffic.error) { traffic = { ...traffic, at: Date.now(), loading: false, ready: true, error: 'Die Strecke konnte nicht berechnet werden.' }; rerender(); }
    return;
  }
  if (dirs.some((d) => !routes[d]?.coords || !normals[d]?.coords)) return;
  const roads = autobahnRefs(info.flatMap((i) => i.refs || []));
  const key = `${dirs.map((d) => `${routes[d].key}/${normals[d].key}`).join('|')}|${roads.join()}`;
  // Neu laden nach 15 Minuten – nach einem Fehler schon nach 2 Minuten
  if (!force && traffic.key === key && Date.now() - traffic.at < (traffic.error ? 2 : 15) * 60e3) return;
  traffic = { ...traffic, loading: true };
  if (force) rerender();
  const gen = dataGen();
  try {
    const now = new Date();
    const items = (await Promise.all(roads.map((r) => roadEvents(r, { force })))).flat().filter((i) => isCurrent(i.times, now));
    if (gen !== dataGen()) return;
    const along = (d) => {
      const list = alongRoute(items, routes[d].coords);
      for (const it of alongRoute(items, normals[d].coords)) if (isClosure(it) && !list.some((x) => x.id === it.id)) list.push(it);
      return list;
    };
    traffic = { hin: along('hin'), rueck: routes.rueck ? along('rueck') : [], roads, at: Date.now(), key, loading: false, ready: true, error: '' };
  } catch (e) {
    if (gen !== dataGen()) return;
    traffic = { ...traffic, roads, at: Date.now(), key, loading: false, ready: true, error: 'Die Autobahn-Daten sind gerade nicht erreichbar.' };
  }
  rerender();
}
export const loadTraffic = debounce(loadTrafficNow, 300);
/** „Aktualisieren“: sofort neu laden, ohne die 15 Minuten abzuwarten. */
export const refreshTraffic = () => loadTrafficNow(true);

/** Bei offener App von selbst nachladen: jede Minute nachsehen (neu geladen wird nach 15 Minuten)
 *  und sofort, wenn man in die App zurückkehrt. wanted(): soll dieses Gerät gerade mitprüfen? */
export function startTrafficRefresh(wanted) {
  const tick = () => { if (!document.hidden && wanted()) loadTraffic(); };
  setInterval(tick, 60e3);
  document.addEventListener('visibilitychange', tick);
  // Wieder Netz: was ohne Netz fehlgeschlagen ist, gleich noch einmal versuchen
  window.addEventListener('online', () => {
    for (const [key, e] of infos) if (e.error) infos.delete(key);
    if (traffic.error) traffic = { ...traffic, key: '', error: '' };
    if (routeFailed) { routeFailed = { ...routeFailed, at: 0 }; refreshRoute(); }
    if (orderFailed.size) { orderFailed.clear(); refreshDriverOrders(); }
    tick();
  });
}

const isoDay = (d) => (d ? toISODate(d) : null);

/** Sperrungen, die unsere Strecke wirklich betreffen (jetzt oder in den nächsten 3 Tagen).
 *  passes: die aktuelle Route (ggf. mit Umleitung) führt hindurch. */
export function relevantClosures(dir) {
  const soon = Date.now() + 3 * 864e5;
  const route = displayRoute(dir);
  const normal = displayRoute(dir, []);
  return (traffic[dir] || []).filter((it) => {
    if (!isClosure(it)) return false;
    const st = timeStatus(it.times);
    return st.state !== 'ended' && (st.state !== 'upcoming' || (st.from && st.from.getTime() < soon));
  }).map((it) => {
    const zone = { coords: it.shown || it.coords, title: cleanTitle(it), from: isoDay(it.times.start), until: isoDay(it.times.end || it.times.overallEnd) };
    const passes = !!route?.coords && usesClosure(route.coords, zone);
    const normalPasses = !!normal?.coords && usesClosure(normal.coords, zone);
    return { it, zone, passes, relevant: passes || normalPasses, upcoming: timeStatus(it.times).state === 'upcoming' };
  }).filter((x) => x.relevant);
}

/** Was auf der Karte erscheint: Baustellen plus nur die Sperrungen, die uns betreffen. */
export const mapIncidents = (dir) => [...(traffic[dir] || []).filter((it) => !isClosure(it)), ...relevantClosures(dir).map((x) => x.it)];

// ---------- Teilstrecken für einzelne Fahrten nachladen ----------

const RETRY_MS = 10 * 60e3;
const failed = new Map(); // Stoppfolge → wann es nicht geklappt hat
let missingBusy = false;
/** Strecken aller Wochen laden, für die es nur geschätzte Kilometer gibt – kommende und jüngste zuerst. */
export const ensureRoutes = debounce(async () => {
  if (missingBusy) return; // am Ende wird noch einmal nachgesehen
  const t0 = todayIso();
  const ws = deriveRange(firstMonday(), addDays(mondayOf(t0), 35));
  const missing = new Map();
  const known = allRoutes();
  for (const [, w] of Object.entries(ws).sort(([a], [b]) => b.localeCompare(a))) {
    for (const d of Object.values(w.days)) {
      for (const dir of ['hin', 'rueck']) {
        const t = d[dir];
        if (!t || !hasOwners(t.snap)) continue;
        const stops = plannedStops(t, t.snap, dir);
        if (stops.length < 2) continue;
        const k = routeKey(stops);
        if (!known[k] && !(t.snap.routes || {})[k] && Date.now() - (failed.get(k) || 0) > RETRY_MS) missing.set(k, stops);
      }
    }
  }
  if (!missing.size) return;
  const gen = dataGen();
  missingBusy = true;
  try {
    for (const [k, stops] of missing) {
      try {
        const [r] = await fetchRoute(stops);
        if (gen !== dataGen()) return;
        const legs = billedLegs(r.legs);
        update((s) => {
          s.localRoutes = { ...(s.localRoutes || {}), [k]: legs };
          if (isAdmin()) s.routeCache = { ...(s.routeCache || {}), [k]: legs };
        });
      } catch { if (gen !== dataGen()) return; failed.set(k, Date.now()); }
    }
  } finally {
    missingBusy = false;
    ensureRoutes();
  }
}, 600);

// ---------- Schulferien und Feiertage ----------

let holidaysLoading = false;
let regionRetryAt = 0;

/** Bundesland aus dem Ziel bestimmen – es entscheidet über Ferien und Feiertage. */
async function findRegion(dest) {
  holidaysLoading = true;
  const gen = dataGen();
  const key = regionKey(dest);
  try {
    const region = await stateAt(dest.lat, dest.lng);
    if (gen === dataGen() && key === regionKey(state.destination)) {
      const before = state.holidays.region;
      const next = region || before; // nicht erkannt (z. B. Ziel im Ausland): lassen, wie es ist
      const changed = next !== before;
      const set = (s) => { s.holidays = withRegion(s.holidays, next, todayIso(), { regionFor: key }); };
      if (!state.setupDone) update(set, { render: false }); // beim Einrichten nicht neu zeichnen: Es wird gerade getippt
      else adminSet(set, changed ? `Bundesland: ${stateName(next)} (am Ziel erkannt)` : null);
      if (changed && before) toast(`Neues Bundesland für Ferien und Feiertage: ${stateName(next)}. Das gilt ab heute.`);
    }
  } catch { regionRetryAt = Date.now() + 60000; } finally { holidaysLoading = false; }
  ensureHolidays();
}

export async function ensureHolidays() {
  const hol = state.holidays;
  if (!isAdmin() || !hol || holidaysLoading) return;
  const t0 = todayIso();
  if (!hol.public) { update((s) => { s.holidays = { ...s.holidays, public: { enabled: s.kind !== 'other', from: t0, periods: [], fetchedAt: 0 } }; }); return; }
  if (!hol.enabled && !hol.public.enabled) return;
  if (regionOpen(hol, state.destination) && Date.now() > regionRetryAt) { findRegion(state.destination); return; }
  if (!hol.region) return;
  const stale = (x) => x.enabled && (x.fetchedFor !== hol.region || Date.now() - (x.fetchedAt || 0) > 14 * 864e5);
  const school = stale(hol);
  const pub = stale(hol.public);
  if (!school && !pub) return;
  holidaysLoading = true;
  const gen = dataGen();
  // Zurück bis zum Einschalten, aber höchstens 500 Tage: Der Dienst liefert nur knapp drei Jahre am Stück
  const start = (x) => [addDays(x.from && x.from < t0 ? x.from : t0, -60), addDays(t0, -500)].sort()[1];
  const until = addDays(t0, 540);
  const load = async (x, fetchPeriods) => {
    const from = start(x);
    const fetched = await fetchPeriods(hol.region, from, until);
    const since = hol.regionSince > (x.from || '') ? hol.regionSince : '';
    return (now) => ({ periods: mergePeriods(now.periods, fetched, from, since), fetchedAt: Date.now(), fetchedFor: hol.region });
  };
  try {
    const [schoolDays, publicDays] = await Promise.all([school ? load(hol, fetchSchoolHolidays) : null, pub ? load(hol.public, fetchPublicHolidays) : null]);
    if (gen !== dataGen() || state.holidays.region !== hol.region) return;
    update((s) => {
      const next = { ...s.holidays };
      if (schoolDays) Object.assign(next, schoolDays(next));
      if (publicDays) next.public = { ...next.public, ...publicDays(next.public) };
      s.holidays = next;
    }, { render: !!state.setupDone });
  } catch { /* später noch einmal */ } finally { holidaysLoading = false; }
  if (state.holidays?.region !== hol.region) ensureHolidays(); // inzwischen umgestellt
}

export const freezeLater = debounce(freezePastWeeks, 1500);

/** Nach jeder Änderung: was im Hintergrund nachzuholen ist. */
export function background() {
  ensureRoutes();
  if (isAdmin()) { refreshRoute(); refreshDriverOrders(); freezeLater(); ensureHolidays(); }
}

// ---------- Daten ----------

/** Alle Daten ersetzen. In einer Fahrgemeinschaft bleiben die Profile der Mitglieder und was nur zu diesem Gerät gehört. */
const replaceData = (next) => replaceState(inGroup() ? { ...next, profiles: state.profiles, apiKey: state.apiKey } : next);

export const data = {
  exportData() {
    const { apiKey, serverCopy, ...backup } = state; // der Tankerkönig-Key bleibt auf dem Gerät
    return saveFile(`spritfair-${todayIso()}.json`, JSON.stringify(backup, null, 2), 'application/json').catch((e) => toast(e.message, 'error'));
  },
  importData() {
    if (!isAdmin()) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      try {
        const backup = parseBackup(await f.text());
        const seats = Object.fromEntries([...claims()].map(([pid, c]) => [pid, c.name]));
        if (!confirm(backupQuestion(backup, { online: inGroup(), seats }))) return;
        replaceData({ ...backup, apiKey: state.apiKey, ui: { ...backup.ui, ...(inGroup() ? state.ui : {}) } });
        toast('Daten geladen', 'ok');
      } catch (e) { toast(e.message, 'error'); }
    };
    input.click();
  },
  example() {
    if (inGroup() && !isAdmin()) return;
    // Nur nachfragen, wenn es etwas zu ersetzen gibt (beim allerersten Start nicht)
    const hasData = inGroup() || state.setupDone || state.persons.length > 1 || state.persons.some((p) => p.address?.lat);
    if (hasData && !confirm(inGroup() ? 'Beispieldaten laden? Die Daten der ganzen Gruppe werden dann für alle ersetzt.' : 'Beispieldaten laden? Deine Daten auf diesem Gerät werden dann ersetzt.')) return;
    replaceData({ ...loadExample(), ui: { ...state.ui, screen: 'rides', welcomeDone: true } });
  },
  reset() {
    if (!confirm(inGroup() ? 'Wirklich alles löschen? Die Daten der ganzen Gruppe sind dann für alle weg.' : 'Wirklich alles löschen? Deine Daten auf diesem Gerät sind dann weg.')) return;
    forgetRoutes();
    replaceData({ ...defaultState(), ui: { ...defaultState().ui, welcomeDone: inGroup() } });
  },
};
