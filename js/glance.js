// Ausblick: was Widgets und Mitteilungen auf dem Handy zeigen. Die App legt ihn bei jeder Änderung auf dem Gerät ab
// (android/…/Outlook.java). Danach rechnet das Gerät allein weiter, auch wenn die App zu ist, ohne den Server zu fragen.
// Was andere danach ändern, kommt deshalb erst beim nächsten Öffnen der App an.
import { state, model, personById, todayIso } from './state.js';
import { addDays, mondayOf, parseTime } from './calc.js';
import { me } from './actions.js';
import { dirsNow, openPairs, tripResult } from './derived.js';
import { tripStops, weekSummary } from './dayroute.js';
import { navigationLink } from './navigate.js';
import { nameOf } from './plan.js';
import { initials, personColor } from './kit.js';
import { fmtEuro, joinNames } from './ui.js';
import { inGroup, syncState } from './account.js';
import { glance } from './platform.js';

const DAYS = 14; // so weit reichen die Fahrten, wenn man die App nicht öffnet
const WEEKS = 3;

/**
 * Was später zu Pro gehören soll. Solange es Pro nicht gibt, ist alles frei. Hier steht die ganze Aufteilung:
 * 'ride' (Fahrt, klein) · 'rideWide' (Fahrt, breit) · 'week' · 'money' · 'live' (Mitteilung vor und während der Fahrt)
 */
export const PRO_PARTS = ['rideWide', 'week', 'money', 'live'];
const hasPro = () => true;

const mark = (pid) => ({ mark: initials(personById(pid)?.name), color: personColor(pid) });
const placeMark = (place) => ({ mark: (place?.[0] || 'Z').toUpperCase(), color: '#0f1a2b' }); // Start der Rückfahrt, wie auf „Fahrt“ (--ink)

/** Zeitpunkt aus Tag und Minuten seit Mitternacht (in der Zeitzone des Geräts), ohne Uhrzeit null. */
export function moment(date, minutes) {
  if (minutes == null) return null;
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 0, Math.round(minutes)).getTime();
}

/** Eine Fahrt, bei der ich dabei bin, sonst null. */
export function ride(date, dir, mine) {
  const info = model().dayInfo(date);
  const driver = info.driver[dir];
  const riders = info.riders[dir] || [];
  if (!riders.includes(mine)) return null;
  if (!driver) { // jemand muss noch einspringen: ohne Uhrzeit und ohne Erinnerung, aber sichtbar
    const over = parseTime(dir === 'hin' ? state.times?.arrive : state.times?.leave);
    return { id: `${date}|${dir}`, date, dir, role: 'rider', start: null, end: moment(date, over), stops: [], lines: ['Noch kein', 'Fahrer'], short: 'Noch kein Fahrer' };
  }
  const raw = tripStops(date, dir);
  const stops = raw.filter((s) => s.kind !== 'via').map((s, i, all) => {
    const goal = i === all.length - 1;
    const who = s.people.includes(mine) ? mine : s.people[0];
    return {
      ...(goal ? { mark: '', color: '' } : who ? mark(who) : placeMark(s.place)), goal, me: !goal && who === mine,
      name: goal || !who ? s.place : joinNames(s.people.map((p) => (p === mine ? 'Du' : nameOf(p)))),
      place: s.town || '', at: moment(date, s.time),
      done: goal || !who || dir === 'rueck' ? 'Weiter' : s.people.length > 1 ? 'Alle da' : `${nameOf(who)} ist da`, // Knopf in der Mitteilung des Fahrers
    };
  });
  const drives = driver === mine;
  const others = riders.filter((p) => p !== driver);
  const at = drives || dir === 'rueck' ? 0 : Math.max(0, stops.findIndex((s) => s.me));
  const start = stops[at]?.at ?? null;
  const town = stops[at]?.place;
  const n = others.length;
  const guests = n ? `${joinNames(others.map(nameOf))} ${n > 1 ? 'steigen' : 'steigt'} ein.` : 'Du fährst allein.';
  const back = dir === 'rueck';
  const lines = drives ? (back ? ['Du fährst', 'zurück'] : n ? ['Du fährst,', n > 1 ? `${n} steigen ein` : `${nameOf(others[0])} steigt ein`] : ['Du fährst', 'allein']) : [nameOf(driver), back ? 'fährt zurück' : 'holt dich ab'];
  return {
    id: `${date}|${dir}`, date, dir, role: drives ? 'driver' : 'rider', start, end: stops.at(-1)?.at ?? null, stops,
    lines, short: drives && !back && n ? lines[1] : lines.join(' '), // breites und kleines Widget
    // Mitteilung: die Uhrzeit setzt das Gerät für {zeit} ein. Sie steht vorn, weil zugeklappt nur der Anfang zu sehen ist
    title: `Um {zeit} Uhr ${drives ? `fährst du ${back ? 'zurück' : 'los'}` : back ? `fährt ${nameOf(driver)} zurück` : `holt ${nameOf(driver)} dich ab`}`,
    text: drives ? (back ? '' : guests) : back ? `Treffpunkt ${stops[0]?.name || 'am Ziel'}` : town || '',
    nav: drives ? navigationLink(raw) : '',
    home: drives && !back && raw[0]?.lat != null ? { lat: raw[0].lat, lng: raw[0].lng } : null, // hier merkt Departure.java, dass es losgeht
    here: drives ? '' : `Ich bin da und warte${back || !town ? '' : ` in ${town}`}.`,
  };
}

/** Kommende Fahrten ab heute, die Rückfahrt zählt einzeln. */
function rides(mine) {
  const out = [];
  for (let k = 0; k < DAYS; k++) {
    const date = addDays(todayIso(), k);
    for (const dir of dirsNow()) { const r = ride(date, dir, mine); if (r) out.push(r); }
  }
  return out;
}

/** Eine Woche: alle, die mitfahren (ich zuerst), und je Tag, wer davon im Auto sitzt. */
function week(monday, mine) {
  const w = weekSummary(monday, mine);
  const on = w.days.map((d) => new Set(dirsNow().flatMap((dir) => (tripResult(d.date, dir) ? d.info.riders[dir] || [] : []))));
  const crew = [...new Set([mine, ...on.flatMap((x) => [...x])])];
  const days = w.days.map((d, i) => ({ date: d.date, on: crew.flatMap((p, k) => (on[i].has(p) ? [k] : [])) }));
  return { monday, share: fmtEuro(w.share), crew: crew.map(mark), days: days.slice(5).some((d) => d.on.length) ? days : days.slice(0, 5) };
}

const COUNT = ['', '', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun'];

/** Wie oben in „Kasse“: der größere der beiden Beträge. */
function money(mine) {
  const owe = openPairs().filter((p) => p.from === mine);
  const get = openPairs().filter((p) => p.to === mine);
  const sum = (xs) => Math.round(xs.reduce((a, p) => a + p.total, 0) * 100) / 100;
  const about = (xs) => (xs.some((p) => p.items.some((d) => d.estimated)) ? ' etwa' : ''); // Kilometer noch geschätzt
  if (!owe.length && !get.length) return { label: 'Kasse', amount: 'Alles quitt', sub: '', from: [], to: null };
  if (sum(owe) > sum(get)) return { label: `Du gibst ${nameOf(owe[0].to)}${about([owe[0]])}`, amount: fmtEuro(owe[0].total), sub: '', from: [mark(mine)], to: mark(owe[0].to) };
  return {
    label: `Du bekommst${about(get)}`, amount: fmtEuro(sum(get)), sub: get.length > 1 ? `von ${COUNT[get.length] || get.length} Leuten` : `von ${nameOf(get[0].from)}`,
    from: get.map((p) => mark(p.from)), to: mark(mine),
  };
}

/** Der ganze Ausblick als reines JSON. Ohne eigenen Platz in der Gruppe ist er leer. */
export function outlook() {
  const mine = me();
  const ready = !!(state.setupDone && mine && personById(mine));
  return {
    v: 1, day: todayIso(), fresh: !(inGroup() && syncState() === 'offline'), // ohne Netz bleibt der alte Zeitstempel stehen
    locked: hasPro() ? [] : PRO_PARTS,
    rides: ready ? rides(mine) : [],
    weeks: ready ? Array.from({ length: WEEKS }, (_, k) => week(addDays(mondayOf(todayIso()), 7 * k), mine)) : [],
    money: ready ? money(mine) : null,
  };
}

// ---------- Ablegen ----------

let sent = '';
let timer = 0;
function pass() {
  clearTimeout(timer);
  timer = 0;
  const next = JSON.stringify(outlook());
  if (next === sent) return;
  sent = next;
  glance().set(next);
}
/** Nach jeder Änderung aufrufen: Der neue Stand geht kurz danach an Widgets und Mitteilungen (nur in der App). */
export function passOutlook() {
  if (!glance()) return;
  clearTimeout(timer);
  timer = setTimeout(pass, 1000);
}

/** open({ screen, date }): Jemand hat ein Widget oder eine Mitteilung angetippt. date: für diesen Tag absagen. */
export function initGlance(open) {
  if (!glance()) return;
  glance().onOpen(open);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (timer) pass(); } // sonst ginge eine Änderung kurz vor dem Schließen verloren
    else { sent = ''; passOutlook(); } // neuer Zeitstempel, auch wenn sich nichts geändert hat
  });
}
