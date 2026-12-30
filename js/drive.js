// Begleitet eine Fahrt am Steuer: Standort hinein, Nachrichten an die Mitfahrer und die eigene Mitteilung hinaus. Läuft in der
// unsichtbaren Seite der App (js/fahrt.js) und, ohne etwas zu verschicken, in der Testfahrt (js/liveride.js).
import { moment, ride as plannedRide } from './glance.js';
import { dayTrip } from './dayroute.js';
import { nameOf } from './plan.js';
import { initials, personColor } from './kit.js';
import { createTracker, driverText, STOP_MIN } from './live.js';

/** Der Schalter. Erst einschalten, wenn alle Schritte im README („Standort beim Fahren“, Einschalten) erledigt sind. */
export const ON = false;

/** Hinfahrt eines Tages für js/live.js. startAt: so tun, als wäre die Abfahrt dann (nur für Tests). */
export function rideOf(date, startAt = null) {
  const dt = dayTrip(date, 'hin');
  const stops = dt?.stops || [];
  if (!stops.some((s) => s.kind === 'pickup') || stops.some((s) => !Number.isFinite(s.lat) || !Number.isFinite(s.lng) || s.time == null)) return null;
  const at = (min) => moment(date, min);
  const shift = startAt == null ? 0 : startAt - at(stops[0].time);
  const legs = dt.geom?.legs || dt.legs;
  return {
    rideId: `${date}/hin/${dt.driver}`, date, dir: 'hin', driver: dt.driver, driverName: nameOf(dt.driver), exact: !!dt.geom?.coords,
    coords: dt.geom?.coords || stops.map((s) => [s.lat, s.lng]),
    legs: legs.map((l) => ({ km: l.km, min: l.min || 0 })),
    stops: stops.map((s) => ({
      lat: s.lat, lng: s.lng, pickup: s.kind === 'pickup', personIds: s.people || [], place: s.town || s.place,
      mark: initials(nameOf(s.people?.[0])), color: personColor(s.people?.[0]), plannedAt: at(s.time) - (s.kind === 'pickup' ? STOP_MIN * 60_000 : 0) + shift, // Uhrzeiten im Plan zählen das Einsteigen mit
    })),
  };
}

/** Inhalt der einen Mitteilung am Steuer (RideNotice.java): die geplante Fahrt mit den echten Uhrzeiten, und wer gerade zusieht. */
function notice(ride, own) {
  const plan = plannedRide(ride.date, 'hin', ride.driver);
  const shift = ride.stops[0].plannedAt - (plan.stops[0].at ?? 0);
  const delay = own.stops.at(-1).etaAt - ride.stops.filter((s) => s.pickup).at(-1).plannedAt;
  const stops = plan.stops.map((s, i, all) => ({ ...s, at: i && i < all.length - 1 ? own.stops[i - 1]?.etaAt ?? s.at : s.at + shift + (i ? delay : 0) }));
  const { title, text } = driverText(own, nameOf);
  return { ride: { ...plan, stops, start: stops[0].at, end: stops.at(-1).at }, next: 1 + (own.myStop ?? own.stops.length), sharing: own.phase === 'waiting' ? text : `${title}.` };
}

/**
 * now(): Uhrzeit · deliver(liste): an die Mitfahrer, siehe outbox in js/live.js
 * show({ view, notice, pace }): Anzeige geändert. view: { date, driver, title, text, stops } für die App, notice für RideNotice.java
 * end(grund): vorbei, danach passiert nichts mehr
 */
export function createDrive(ride, { now = Date.now, deliver, show, end }) {
  const tracker = createTracker(ride, now());
  let shown = '';
  const drive = {
    /** Neuer Standort oder nur Zeit vergangen. */
    step(pos = null) {
      if (shown === null) return;
      const t = now();
      if (pos) tracker.update(pos);
      else tracker.tick(t);
      const list = tracker.outbox(t);
      if (list.length) deliver(list);
      const own = tracker.driverState(t);
      const text = driverText(own, nameOf);
      const over = tracker.phase === 'ended';
      const key = [text.title, text.text, tracker.pace].join('|');
      if (!over && key === shown) return;
      shown = over ? null : key;
      show({ view: { date: ride.date, driver: ride.driver, ...text, stops: own.phase === 'waiting' ? null : own.stops }, notice: notice(ride, own), pace: tracker.pace });
      if (over) end(tracker.reason);
    },
    stop() { tracker.stop(); drive.step(); },
  };
  return drive;
}
