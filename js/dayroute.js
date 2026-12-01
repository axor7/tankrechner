// Strecke einzelner Tage: Welche Route wird an einem Tag abgerechnet (Halte, Uhrzeiten, km je Stück,
// wer wo im Auto sitzt, Auto des Fahrers) – und wie sähe sie mit dem normalen Fahrer aus?
// Dazu die Wochen für „Fahrten“: Summen je Woche (dein Anteil, Fahrten, km, wer gefahren ist).
import { state, update, model, personById, liveSnap, allRoutes, frozenWeeks, todayIso } from './state.js';
import { calcTrip, resolveLegs, stopTimes, routeKey, mondayOf, weekDates, addDays, weekdayIndex } from './calc.js';
import { tripSnap, planOn } from './model.js';
import { tripResult, dirsNow } from './derived.js';
import { fetchRoute, reverseGeocode, snapToStreet } from './api.js';
import { isAdmin } from './account.js';

/** Ort aus einer Adresse: „Hauptstr. 5, 75015 Bretten“ → „Bretten“. */
export function placeName(label) {
  if (!label) return '';
  const parts = String(label).split(',').map((x) => x.trim()).filter(Boolean);
  const last = parts[parts.length - 1] || '';
  return last.replace(/^\d{4,5}\s+/, '') || parts[0];
}

const names = () => Object.fromEntries(model().persons.map((p) => [p.id, p.name]));

// ---------- Geometrie für die Karte (und echte km für den Vergleich) ----------

const geo = new Map(); // routeKey → { loading } | { coords, distance, duration, legs } | { error }

/** Kurzer Name für einen Punkt auf der Karte: „Hauptstraße (Weingarten)“. */
export async function pointName(lat, lng) {
  const label = await reverseGeocode(lat, lng);
  const first = String(label).split(',')[0].trim().replace(/\s+\d+\s*[a-zA-Z]?$/, ''); // ohne Hausnummer
  const town = placeName(label);
  return town && town !== first && !/^\d/.test(first) ? `${first} (${town})` : first || town || 'Wegpunkt';
}

/**
 * Angetippten Punkt auf die gemeinte Straße setzen (nicht in eine Einfahrt daneben) und benennen:
 * → { lat, lng, place } – z. B. „Am Fridolin (Ilmenau)“. Ohne Straße in der Nähe: der Punkt selbst.
 */
export async function snapPoint(latlng) {
  const street = await snapToStreet(latlng.lat, latlng.lng).catch(() => null);
  const at = street || { lat: latlng.lat, lng: latlng.lng };
  let place = await pointName(at.lat, at.lng).catch(() => 'Wegpunkt');
  if (street?.name) {
    const town = place.match(/\(([^)]+)\)$/)?.[1];
    place = town && town !== street.name ? `${street.name} (${town})` : street.name;
  }
  return { lat: at.lat, lng: at.lng, place };
}

/**
 * Route einer Stoppfolge für die Karte; lädt beim ersten Aufruf nach und zeichnet dann neu.
 * save: die Teilstrecken auch für die Abrechnung merken (echte km statt Schätzung, z. B. nach einem neuen Wegpunkt).
 */
export function routeGeometry(stops, { save = false } = {}) {
  if (!stops || stops.length < 2) return null;
  const key = routeKey(stops);
  const e = geo.get(key);
  if (e) return e.coords ? e : null;
  geo.set(key, { loading: true });
  fetchRoute(stops, { alternatives: false })
    .then(([r]) => {
      const legs = r.legs.map((l) => ({ km: Math.round(l.distance / 100) / 10, min: l.duration / 60 }));
      geo.set(key, { coords: r.coords, distance: r.distance, duration: r.duration, legs });
      update((s) => {
        if (!save || allRoutes()[key]) return;
        s.localRoutes = { ...(s.localRoutes || {}), [key]: legs };
        if (isAdmin()) s.routeCache = { ...(s.routeCache || {}), [key]: legs };
      });
    })
    .catch(() => { geo.set(key, { error: true }); setTimeout(() => geo.delete(key), 60_000); });
  return null;
}

/** Teilstrecken, die nur für die Anzeige geladen wurden (z. B. die übliche Route zum Vergleich). */
const loadedLegs = () => Object.fromEntries([...geo.entries()].filter(([, e]) => e.legs).map(([k, e]) => [k, e.legs]));

// ---------- Eine Fahrt im Detail ----------

/**
 * Stopps einer Fahrt mit Ort, Personen, Uhrzeit und Art:
 * kind: 'start' (Fahrer fährt los) · 'pickup' (Abholung) · 'drop' (Aussteigen) · 'dest' (Ziel) · 'end' (Fahrer zu Hause) · 'via' (Umleitung)
 */
function describeStops(res, dir, driver) {
  const times = res.stops?.length ? stopTimes(res.legs, dir, state.times || {}) : null;
  const dest = state.destination;
  return (res.stops || []).map((s, i) => {
    const pid = s.id?.startsWith('p:') ? s.id.slice(2) : null;
    const others = (s.owners || []).filter((o) => o !== driver);
    let kind = 'via';
    if (s.via) kind = 'via';
    else if (s.id === 'dest') kind = 'dest';
    else if (pid === driver) kind = dir === 'rueck' ? 'end' : 'start';
    else kind = dir === 'rueck' ? 'drop' : 'pickup';
    const label = s.id === 'dest' ? dest?.label : pid ? personById(pid)?.address?.label : null;
    return {
      ...s, kind, time: times ? times[i] : null, people: kind === 'start' || kind === 'end' ? [driver, ...others] : others,
      place: s.via ? (s.name || 'Umleitung') : s.id === 'dest' ? (String(dest?.label || '').split(',')[0] || 'Ziel') : placeName(label) || s.name,
      town: s.id === 'dest' ? placeName(dest?.label) : placeName(label) || s.name,
    };
  });
}

function detail(trip, result, dir, week, date, save = false) {
  const res = resolveLegs(trip, trip.snap, dir);
  const stops = describeStops(res, dir, trip.driver);
  const geom = routeGeometry(res.stops, { save });
  return {
    trip, result, dir, week, date, driver: trip.driver,
    car: { name: trip.snap.name, consumption: trip.snap.consumption, fuel: trip.snap.fuel, price: trip.snap.price, extraPerKm: trip.snap.extraPerKm, fixedPrice: !!trip.snap.fixedPrice, own: !!week.cars?.[trip.driver] },
    stops, legs: result.legs, km: result.km, minutes: result.legs.reduce((a, l) => a + (l.min || 0), 0),
    estimated: result.estimated, geom,
    // Ortsfolge ohne doppelte Orte hintereinander: „Bretten → Weingarten → Stutensee → Karlsruhe“
    places: stops.filter((s) => !s.via).map((s) => s.town).filter((x, i, a) => x && x !== a[i - 1]),
  };
}

/** Eine Fahrt (Tag + Richtung) im Detail oder null. */
export function dayTrip(date, dir) {
  const r = tripResult(date, dir);
  if (!r) return null;
  const week = frozenWeeks()[mondayOf(date)] || liveSnap();
  return detail(r.trip, r.result, dir, week, date, true);
}

/**
 * Dieselbe Fahrt mit dem normalen Fahrer (zum Vergleich, wenn jemand einspringt) oder null.
 * Der Einspringende sitzt dann nur im Auto, wenn er laut Plan ohnehin mitgefahren wäre.
 */
export function usualTrip(date, dir) {
  const m = model();
  const info = m.dayInfo(date);
  const t = m.trip(date, dir);
  const regular = info.regular;
  if (!t || !regular || t.driver === regular || !personById(regular)?.address?.lat) return null;
  const riders = new Set(t.legs[0] || []);
  const sub = personById(t.driver);
  if (!planOn(sub, date)?.[dir]?.[weekdayIndex(date)]) riders.delete(t.driver);
  riders.add(regular);
  const week = frozenWeeks()[mondayOf(date)] || liveSnap();
  const trip = { driver: regular, legs: [[...riders]] };
  trip.snap = tripSnap(week, trip, { ...allRoutes(), ...loadedLegs() }, names(), date);
  const result = calcTrip(trip, trip.snap, trip.snap.split || state.split, dir);
  return detail(trip, result, dir, week, date);
}

// ---------- Wochen für „Fahrten“ ----------

/**
 * Eine Woche aus Sicht von mine:
 * { monday, days: [{ date, info, trips: { hin, rueck } }], share, trips, km, drivers: [[pid, Tage]], free }
 */
export function weekSummary(monday, mine) {
  const m = model();
  const dirs = dirsNow();
  const days = [];
  let share = 0;
  let trips = 0;
  let km = 0;
  const drivers = new Map();
  for (const date of weekDates(monday)) {
    const info = m.dayInfo(date);
    const res = {};
    for (const dir of dirs) {
      const r = tripResult(date, dir);
      if (!r) continue;
      res[dir] = r;
      trips++;
      km += r.result.km || 0;
      share += r.result.shares[mine] || 0;
    }
    const drv = res.hin?.trip.driver || res.rueck?.trip.driver;
    if (drv) drivers.set(drv, (drivers.get(drv) || 0) + 1);
    days.push({ date, info, trips: res });
  }
  const workdays = days.slice(0, 5);
  return {
    monday, days, share, trips, km,
    drivers: [...drivers.entries()].sort((a, b) => b[1] - a[1]),
    free: !trips && workdays.every((d) => d.info.free || d.info.off) ? (workdays.find((d) => d.info.free)?.info.free?.name || 'Fahrfrei') : null,
  };
}

/** Montage der angezeigten Wochen: ab dieser (oder früher) Woche, count Stück. */
export function weekMondays(count, past = 0) {
  const start = addDays(mondayOf(todayIso()), -7 * past);
  return Array.from({ length: count + past }, (_, k) => addDays(start, 7 * k));
}
