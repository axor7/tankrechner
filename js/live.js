// Fahrt live verfolgen: Wo ist das Auto auf der Strecke, wann ist es bei wem, wer darf es gerade sehen?
// Reine Rechnung auf dem Handy des Fahrers, ohne Karte, Netz und DOM (getestet). Die Ankunftszeit kommt aus der ohnehin
// geladenen Strecke, es wird unterwegs nichts neu berechnet oder abgefragt.
//
// Datenschutz: Koordinaten bekommt nur, wer in den nächsten 10 Minuten abgeholt wird. Alle anderen Mitfahrer dieser
// Fahrt bekommen nur „losgefahren“ und die Uhrzeit. Vor dem Losfahren und nach dem letzten Halt geht gar nichts hinaus.

import { joinNames } from './ui.js';

export const VISIBLE_MIN = 10; // so lange vor der Abholung ist das Auto auf der Karte zu sehen, und es kommt „in 10 Minuten da“
const KEEP_MIN = 15; // im Stau: Wer das Auto schon sieht, verliert es erst wieder, wenn es noch länger als das dauert

const MIN = 60_000;
const LEFT_HOME = 150; // m von der Haustür und …
const DRIVING = 4; // … m/s, etwa 15 km/h: erst dann gilt „losgefahren“, nicht schon beim Gassigehen
const AT_STOP = 120; // m: angekommen
const LEFT_STOP = 200; // m: wieder losgefahren
const PASSED = 400; // m hinter dem Halt auf der Strecke: vorbeigefahren
const OFF_ROUTE = 250; // m neben der Strecke: anderer Weg, dann nach Luftlinie schätzen
export const STOP_MIN = 1; // Einsteigen, wie in stopTimes (calc.js)
// Jede Nachricht zählt beim Server. Deshalb nur schicken, was sich lohnt (die Minuten zählt jedes Handy selbst herunter):
const POS_EVERY = 12_000; // Standort höchstens so oft, und nur, wenn sich das Auto bewegt hat
const POS_STILL = 40_000; // an der Ampel reicht das
const MOVED = 25; // m
const ETA_EVERY = 30_000; // neue Uhrzeit höchstens so oft, und nur ab einer Minute Unterschied
const HEARTBEAT = 120_000; // sonst alle zwei Minuten, damit später geöffnete Apps den Stand bekommen
const WAIT_MAX = 45 * MIN; // nicht losgefahren: von selbst beenden
const LATE_MAX = 60 * MIN; // so lange nach der geplanten letzten Abholung ist sicher Schluss

/** Entfernung in Metern (für kurze Strecken genau genug). */
export function meters(a, b) {
  const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * k);
}

/** Strecke zum Nachschlagen: Meter ab Start je Punkt und je Halt, geplante Minuten je Halt. */
export function makeLine({ coords, legs, stops = [] }) {
  const pts = coords.map(([lat, lng]) => ({ lat, lng }));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + meters(pts[i - 1], pts[i]));
  const total = cum.at(-1);
  const km = legs.reduce((a, l) => a + (l.km || 0), 0) || 1;
  const stopAt = [0];
  const stopMin = [0];
  const line = { pts, cum, total, stopAt, stopMin };
  let share = 0;
  legs.forEach((l, i) => {
    // Die gezeichnete Linie ist vereinfacht, nach km läge der Halt bis zu 2 km daneben. Deshalb rund um diese Stelle den echten Ort suchen.
    share += (l.km || 0) / km;
    const near = share * total;
    const hit = stops[i + 1] ? locate(line, stops[i + 1], Math.max(stopAt[i], near - 0.05 * total - 1000), near + 0.05 * total + 1000) : { off: Infinity };
    stopAt.push(hit.off <= OFF_ROUTE * 2 ? hit.d : Math.max(stopAt[i], near));
    stopMin.push(stopMin[i] + (l.min || 0));
  });
  return line;
}

/** Nächster Punkt der Strecke zwischen from und to (Meter ab Start): { d, off } */
export function locate(line, p, from = 0, to = Infinity) {
  let best = { d: from, off: Infinity };
  const k = Math.cos((p.lat * Math.PI) / 180);
  const xy = (q) => [(q.lng - p.lng) * 111_320 * k, (q.lat - p.lat) * 111_320];
  for (let i = 1; i < line.pts.length; i++) {
    if (line.cum[i] < from || line.cum[i - 1] > to) continue;
    const [ax, ay] = xy(line.pts[i - 1]);
    const [bx, by] = xy(line.pts[i]);
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len2)) : 0;
    const off = Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
    if (off < best.off) best = { d: line.cum[i - 1] + t * (line.cum[i] - line.cum[i - 1]), off };
  }
  return best;
}

/** Punkt der Strecke nach d Metern (für die Testfahrt und die Linie vor dem Auto): { lat, lng, i } */
export function pointAt(line, d) {
  let i = line.cum.findIndex((c) => c >= d);
  if (i < 0) i = line.pts.length - 1;
  if (!i) return { ...line.pts[0], i: 1 };
  const t = (d - line.cum[i - 1]) / (line.cum[i] - line.cum[i - 1] || 1);
  const [a, b] = [line.pts[i - 1], line.pts[i]];
  return { lat: a.lat + (b.lat - a.lat) * Math.min(1, t), lng: a.lng + (b.lng - a.lng) * Math.min(1, t), i };
}

/** Geplante Fahrminuten ab Start nach d Metern. */
function minutesAt(line, d) {
  const k = Math.max(1, line.stopAt.findIndex((s) => s >= d));
  const [a, b] = [line.stopAt[k - 1], line.stopAt[k]];
  return line.stopMin[k - 1] + (line.stopMin[k] - line.stopMin[k - 1]) * Math.max(0, Math.min(1, (d - a) / (b - a || 1)));
}

/**
 * Verfolgt eine Fahrt auf dem Handy des Fahrers.
 * trip: { rideId, date, dir, driver, driverName, coords, legs: [{ km, min }],
 *         stops: [{ lat, lng, pickup, personIds, place, mark, color, plannedAt }] } – Halte in Fahrtrichtung, der erste ist der Start
 */
export function createTracker(trip, startedAt) {
  const line = makeLine(trip);
  const pickups = trip.stops.map((s, i) => ({ ...s, i, etaAt: s.plannedAt, arrived: false, done: false })).filter((s) => s.pickup);
  const lastPlanned = Math.max(startedAt, ...pickups.map((s) => s.plannedAt || 0));
  const sent = new Map(); // Person → was sie zuletzt bekommen hat
  let before = null; // letzter Standort vor dem Losfahren
  let pos = null;
  let d = 0;
  let onRoute = true;
  let phase = pickups.length ? 'waiting' : 'ended';
  let reason = pickups.length ? null : 'nobody';

  const next = () => pickups.find((s) => !s.done) || null;

  function follow(p) {
    const dt = pos ? Math.max(0, p.at - pos.at) / 1000 : 0;
    // Erst in der Nähe suchen, damit das Auto bei doppelt befahrenen Straßen nicht springt
    let hit = locate(line, p, d - 300, d + 1000 + dt * 50);
    if (hit.off > OFF_ROUTE) hit = locate(line, p, d);
    onRoute = hit.off <= OFF_ROUTE;
    if (onRoute) d = Math.max(d - 300, hit.d);
  }

  function passStops(p) {
    for (const s of pickups) {
      if (s.done) continue;
      const near = meters(p, s);
      const behind = onRoute ? d - line.stopAt[s.i] : 0;
      if (near <= AT_STOP) {
        for (const x of pickups) { if (x === s) break; x.done = true; } // andere Reihenfolge gefahren: die davor sind vorbei
        s.arrived = true;
        s.etaAt = p.at;
      } else if (s.arrived ? near > LEFT_STOP : behind > PASSED) s.done = true;
      if (!s.done) break;
    }
  }

  /** Ist die Person zu Hause weg und sitzt im Auto? Ohne Tempo vom Gerät zählt der Weg seit dem letzten Standort, abzüglich der Ungenauigkeit. */
  function leaves(p) {
    const far = (a) => meters(a, p) - (a.accuracy || 0) - (p.accuracy || 0);
    const speed = p.speed ?? (before ? (Math.max(0, far(before)) / Math.max(1, p.at - before.at)) * 1000 : 0);
    before = p;
    return far(trip.stops[0]) >= LEFT_HOME && speed >= DRIVING;
  }

  /** Ankunft je Halt: Zeit bis zum Halt laut Strecke ab hier, je Halt davor eine Minute zum Einsteigen. */
  function predict(p) {
    const list = pickups.filter((s) => !s.done);
    if (!list.length) return;
    const first = list[0];
    let at = p.at;
    if (first.arrived) at = first.etaAt = p.at;
    else if (onRoute) at += Math.max(0, line.stopMin[first.i] - minutesAt(line, d)) * MIN;
    else {
      const leg = trip.legs[first.i - 1] || {};
      const speed = Math.max(25, Math.min(90, ((leg.km || 0) / (leg.min || 1)) * 60)); // km/h
      at += ((meters(p, first) * 1.3) / 1000 / speed) * 60 * MIN;
    }
    first.etaAt = at;
    list.slice(1).forEach((s, k) => { at += (STOP_MIN + line.stopMin[s.i] - line.stopMin[list[k].i]) * MIN; s.etaAt = at; });
  }

  // Merkt sich, wer schon zusieht: Schwankt die Ankunft um die 10 Minuten, würde das Auto sonst auf der Karte kommen und gehen
  const sees = (s, now) => { s.seen = phase === 'driving' && !s.done && (s.arrived || s.etaAt - now <= (s.seen ? KEEP_MIN : VISIBLE_MIN) * MIN); return s.seen; };

  const api = {
    get phase() { return phase; },
    get reason() { return reason; },
    /** Wie oft wird der Standort gerade gebraucht? 'wait' (nur: fährt es los?) · 'slow' · 'fast' (jemand sieht zu) */
    get pace() { return phase === 'waiting' ? 'wait' : pickups.some((s) => sees(s, pos?.at)) ? 'fast' : 'slow'; },

    /** Neuer Standort { lat, lng, accuracy, speed, at }, speed in m/s, falls das Gerät es weiß */
    update(p) {
      if (phase === 'ended' || !(p.accuracy == null || p.accuracy <= 200)) return;
      if (phase === 'waiting') {
        if (!leaves(p)) { api.tick(p.at); return; }
        phase = 'driving';
      }
      follow(p);
      pos = p;
      passStops(p);
      predict(p);
      if (!next()) { phase = 'ended'; reason = 'done'; }
      api.tick(p.at);
    },
    /** Auch ohne neuen Standort: nach zu langer Zeit von selbst aufhören. */
    tick(now) {
      if (phase === 'waiting' && now - startedAt > WAIT_MAX) { phase = 'ended'; reason = 'waited'; }
      if (phase === 'driving' && now > lastPlanned + LATE_MAX) { phase = 'ended'; reason = 'late'; }
    },
    stop() { if (phase !== 'ended') { phase = 'ended'; reason = 'stopped'; } },

    /** Stand für das eigene Handy (Anzeige und Mitteilung). */
    driverState(now) {
      const n = next();
      return describe(now, { role: 'driver', phase: phase === 'driving' ? 'started' : phase, stop: n, seenBy: pickups.filter((s) => sees(s, now)).flatMap((s) => s.personIds) });
    },

    /**
     * Was jetzt hinaus muss: [{ to: Person, event: 'started' | 'soon' | null, state, pos: { lat, lng, at } | null }].
     * Gibt jede Nachricht nur einmal heraus. Ist die Fahrt vorbei, bekommt jeder, der noch zusieht, genau ein „ended“.
     */
    outbox(now) {
      const out = [];
      if (phase === 'waiting') return out;
      for (const s of pickups) for (const to of s.personIds) {
        const was = sent.get(to);
        if (phase === 'ended' || s.done) {
          if (!was || was.over) continue;
          sent.set(to, { ...was, over: true });
          out.push({ to, event: null, pos: null, state: describe(now, { role: 'rider', phase: 'ended', stop: s, aborted: !s.done }) });
          continue;
        }
        const visible = sees(s, now);
        const st = describe(now, { role: 'rider', phase: s.arrived ? 'arrived' : visible ? 'near' : 'started', stop: s, visible });
        const event = !was ? 'started' : !was.soon && visible && !s.arrived ? 'soon' : null;
        const age = was ? now - was.at : Infinity;
        const moved = was?.pos && pos ? meters(was.pos, pos) > MOVED : true;
        const later = was ? Math.abs(s.etaAt - was.etaAt) >= MIN : true;
        const wait = visible ? (moved ? POS_EVERY : POS_STILL) : later ? ETA_EVERY : HEARTBEAT;
        if (!event && was.phase === st.phase && age < wait) continue;
        // Beginnt die Fahrt weniger als 10 Minuten vor der Abholung, reicht „losgefahren“
        sent.set(to, { at: now, phase: st.phase, etaAt: s.etaAt, pos: visible ? pos : null, soon: was?.soon || event === 'soon' || (event === 'started' && visible) });
        out.push({ to, event, state: st, pos: visible && pos ? { lat: round5(pos.lat), lng: round5(pos.lng), at: pos.at } : null });
      }
      return out;
    },
  };

  /** Der Fahrtstand als reines JSON (unter 4 KB, ohne Koordinaten): Grundlage für Anzeige, Mitteilung und Live-Mitteilung. */
  function describe(now, { role, phase: ph, stop, visible = false, seenBy, aborted }) {
    const minutes = !stop || stop.arrived || stop.done ? 0 : Math.max(1, Math.round((stop.etaAt - now) / MIN));
    return {
      v: 1, rideId: trip.rideId, date: trip.date, dir: trip.dir, source: 'live', role, phase: ph, driver: trip.driver, driverName: trip.driverName, at: now,
      etaAt: stop ? Math.round(stop.etaAt) : null, minutes, delayMinutes: stop?.plannedAt ? Math.round((stop.etaAt - stop.plannedAt) / MIN) : 0,
      visible, visibleAt: stop ? Math.round(stop.etaAt - VISIBLE_MIN * MIN) : null, myStop: stop ? pickups.indexOf(stop) : null,
      ...(seenBy ? { seenBy } : {}), ...(aborted ? { aborted } : {}),
      stops: pickups.map((s) => ({ personIds: s.personIds, place: s.place, mark: s.mark, color: s.color, etaAt: Math.round(s.etaAt), done: s.done })),
    };
  }
  return api;
}

const round5 = (v) => Math.round(v * 1e5) / 1e5; // etwa 1 m

/** „06:24“ zu einem Zeitpunkt */
export const clockOf = (ms) => new Date(Math.round(ms / MIN) * MIN).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

const SEE = 'Du siehst das Auto jetzt auf der Karte.';

/** Texte der Mitteilungen – in der App, als Push und in der Live-Mitteilung gleich. */
export function eventText(event, st) {
  const stop = st.stops[st.myStop];
  const inMin = `in ${st.minutes} ${st.minutes === 1 ? 'Minute' : 'Minuten'}`;
  if (event === 'soon') return { title: `${st.driverName} ist ${inMin} da`, text: `Um ${clockOf(st.etaAt)} Uhr in ${stop.place}. ${SEE}` };
  if (event === 'started') return { title: `${st.driverName} ist losgefahren`, text: st.visible ? `${inMin.replace('in', 'In')} in ${stop.place}. ${SEE}` : `Etwa um ${clockOf(st.etaAt)} Uhr in ${stop.place}.` };
  return null;
}

export const WAITING = 'Dein Standort wird erst geteilt, wenn du unterwegs bist.'; // so auch in LocationShareService.java

/** Was beim Fahren in der Mitteilung und in der App steht: Wer sieht mich gerade? */
export function driverText(st, nameOf) {
  if (st.phase === 'waiting') return { title: 'Bereit zum Losfahren', text: WAITING };
  const stop = st.stops[st.myStop];
  if (st.phase === 'ended' || !stop) return { title: 'Dein Standort ist aus', text: 'Niemand sieht dich mehr.' };
  const next = `Nächster Halt: ${stop.place}, ${clockOf(stop.etaAt)}`;
  const who = st.seenBy.map(nameOf);
  if (who.length) return { title: `${joinNames(who)} ${who.length > 1 ? 'sehen' : 'sieht'}, wo du bist`, text: next };
  return { title: 'Noch sieht dich niemand', text: `${next}. Auf der Karte ab ${clockOf(st.visibleAt)} Uhr.` };
}

/** Testfahrt: fährt die Strecke genau nach Plan ab, mit einer Minute je Halt. Gibt eine Funktion zurück: Minuten seit der Abfahrt → Ort. */
export function simulate(trip) {
  const { legs } = trip;
  const line = makeLine(trip);
  return (min) => {
    let t = Math.max(0, min);
    for (let i = 0; i < legs.length; i++) {
      const take = line.stopMin[i + 1] - line.stopMin[i];
      if (t < take) return pointAt(line, line.stopAt[i] + (line.stopAt[i + 1] - line.stopAt[i]) * (t / take));
      t -= take;
      if (t < STOP_MIN) return pointAt(line, line.stopAt[i + 1]);
      t -= STOP_MIN;
    }
    return pointAt(line, line.total);
  };
}
