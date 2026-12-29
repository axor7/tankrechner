// Bereich „Fahrt“: die nächste Fahrt als Straße. Wann geht es los, wer steigt wo ein, was kostet mich das –
// und mit einem Tipp absagen, doch mitfahren, losfahren oder Bescheid geben.
import { state, update, model, personById, todayIso } from '../state.js';
import { addDays, fmtTime, parseTime, weekdayIndex } from '../calc.js';
import { planOn, absenceOn, activeDetours, isActive } from '../model.js';
import { dayTrip } from '../dayroute.js';
import { isAdmin, groupName, isLoggedIn, refreshGroups } from '../account.js';
import { me, setDay, volunteerDrive } from '../actions.js';
import { dirsNow, tripResult } from '../derived.js';
import { relevantClosures, getTraffic, refreshTraffic } from '../engine.js';
import { cleanTitle, trafficStamp } from '../traffic.js';
import { navigationLink } from '../navigate.js';
import { glance } from '../platform.js';
import { h, icon, btn, banner, avatar, dot, openSheet, attempt, toast, shareText } from '../kit.js';
import { road, ring, landscape } from '../road.js';
import { nameOf, nextRideDate, longDay, driverGaps, datesText, REASONS, shortLabel } from '../plan.js';
import { fmtDate, fmtEuro, joinNames } from '../ui.js';
import { canShare, consent, demoView, goesAlone, liveView, stopSharing } from '../liveride.js';
import { clockOf } from '../live.js';
import { leave, liveScreen, demoBanner } from './live.js';

export const DIR = { hin: 'Hinfahrt', rueck: 'Rückfahrt' };
const DIR_SHORT = { hin: 'Hin', rueck: 'Zurück' };
const COUNT = ['niemand', 'eine Person', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun'];

// ---------- Die Straße: Halte einer Fahrt ----------

/** Halte als Punkte auf der Straße – aus der abgerechneten Strecke, ohne Adressen aus den Leuten des Tages. */
function roadStops(date, dir, mine) {
  const info = model().dayInfo(date);
  const riders = info.riders[dir] || [];
  const driver = info.driver[dir];
  const goal = (time, text) => ({ kind: 'goal', mark: ring(52), time, text });
  const person = (pid, time, text) => ({ kind: pid === mine ? 'me' : '', mark: avatar(pid, pid === mine ? 60 : 52), time, text });
  const clock = (t) => (t != null ? fmtTime(t) : '');
  const dt = driver ? dayTrip(date, dir) : null;

  if (dt && dt.stops.length > 1) {
    return dt.stops.map((s, i) => {
      const last = i === dt.stops.length - 1;
      const time = clock(s.time);
      if (s.kind === 'via') return { kind: 'small', mark: dot(s.wp ? 'map-pin' : 'signpost', 36), time: '', text: `über ${s.place}` };
      if (s.kind === 'dest') return last ? goal(time, s.place) : { mark: h('span', { class: 'av start', 'aria-hidden': 'true', style: { '--s': '52px', '--fs': '21px' } }, (s.place[0] || 'Z').toUpperCase()), time, text: s.place };
      if (s.kind === 'end') return goal(time, driver === mine ? `${s.town}, zu Hause` : `${nameOf(driver)}, ${s.town}`);
      if (s.kind === 'start') {
        const guests = s.people.filter((p) => p !== driver);
        const text = driver === mine ? `${s.town}, du startest` : `${nameOf(driver)}, ${s.town}`;
        return person(driver, time, guests.length ? `${text.replace(', du startest', '')} mit ${joinNames(guests.map((p) => (p === mine ? 'dir' : nameOf(p))))}` : text);
      }
      // Abholen bzw. Absetzen – mehrere an derselben Adresse sind ein Halt
      const who = s.people.includes(mine) ? mine : s.people[0];
      const names = s.people.map(nameOf);
      const text = who === mine ? (dir === 'hin' ? `Du steigst in ${s.town} ein` : `Du steigst in ${s.town} aus`) : `${joinNames(names)}, ${s.town}`;
      return person(who, time, text);
    });
  }

  // Keine Route: ohne Adressen (oder ohne Fahrer) nur, wer dabei ist
  const others = riders.filter((p) => p !== driver);
  const place = shortLabel(state.destination?.label) || 'Ziel';
  const first = driver ? person(driver, '', driver === mine ? 'Du fährst' : `${nameOf(driver)} fährt`)
    : { mark: h('span', { class: 'av nobody', 'aria-hidden': 'true', style: { '--s': '52px', '--fs': '24px' } }, '?'), time: '', text: 'Noch kein Fahrer' };
  return [first, ...others.map((p) => person(p, '', p === mine ? 'Du' : nameOf(p))), goal('', dir === 'hin' ? place : 'Zu Hause')];
}

/** Meine Uhrzeit: hin die Abfahrt bzw. Abholung, zurück die Abfahrt am Ziel. */
function myTime(date, dir, mine, driver) {
  const dt = driver ? dayTrip(date, dir) : null;
  if (dt?.stops.length > 1) {
    const s = dir === 'hin' && driver !== mine ? dt.stops.find((x) => x.people.includes(mine)) || dt.stops[0] : dt.stops[0];
    if (s?.time != null) return fmtTime(s.time);
  }
  return dir === 'rueck' && state.times?.leave ? state.times.leave : '';
}

// ---------- Lage: was ist am nächsten Fahrtag los? ----------

/** Welche Richtung zuerst? Nach der Ankunft interessiert die Rückfahrt. */
function startDir(date, dirs) {
  if (!dirs.includes('rueck') || date !== todayIso()) return dirs[0];
  const now = new Date();
  const arrive = parseTime(state.times?.arrive);
  return now.getHours() * 60 + now.getMinutes() > (arrive ?? 12 * 60) ? 'rueck' : dirs[0];
}

function dayText(date) {
  const t0 = todayIso();
  const weekday = longDay(date).split(',')[0];
  if (date === t0) return `Heute, ${weekday}`;
  if (date === addDays(t0, 1)) return `Morgen, ${weekday}`;
  return longDay(date);
}

const when = (date) => (date === todayIso() ? 'Heute' : date === addDays(todayIso(), 1) ? 'Morgen' : `Am ${longDay(date).split(',')[0]}`);

/** Ein Satz, der sagt, was für mich gilt. */
function sentence({ date, dir, dirs, mine, info, driver, inDay, inDir }) {
  const riders = (info.riders[dir] || []).filter((p) => p !== driver);
  if (!inDay) {
    const abs = absenceOn(personById(mine), date);
    if (abs) return `${REASONS[abs.reason] || 'Abwesend'} bis ${fmtDate(abs.until || abs.from)}`; // der Punkt am Datum schließt auch den Satz
    return info.regular === mine ? `${when(date)} fährst du nicht.` : `${when(date)} fährst du nicht mit.`;
  }
  if (!driver) return riders.length || inDir ? `${nameOf(info.regular)} fährt nicht. Wer übernimmt?` : `Die ${DIR[dir]} fällt aus.`;
  if (driver === mine) {
    const planned = model().persons.filter((p) => isActive(p) && p.id !== mine && !info.free && planOn(p, date)[dir][weekdayIndex(date)] && !riders.includes(p.id));
    const missing = planned.length ? ` ${joinNames(planned.map((p) => p.name))} ${planned.length > 1 ? 'fehlen' : 'fehlt'}.` : '';
    if (!riders.length) return `Du fährst allein.${missing}`;
    const n = riders.length;
    if (dir === 'rueck') return `Du bringst ${n === 1 ? nameOf(riders[0]) : `${COUNT[n] || n} Mitfahrer`} nach Hause.${missing}`;
    return `Du fährst und ${n === 1 ? `${nameOf(riders[0])} steigt` : `${COUNT[n] || n} Mitfahrer steigen`} ein.${missing}`;
  }
  const sub = driver !== info.regular ? `${nameOf(driver)} springt ein. ` : '';
  if (!inDir) return dir === 'rueck' ? `${sub}Auf der Rückfahrt fährst du nicht mit.` : `${sub}Auf der Hinfahrt fährst du nicht mit.`;
  if (dir === 'rueck') return `${sub || ''}${sub ? 'Du wirst nach Hause gebracht.' : `${nameOf(driver)} fährt dich nach Hause.`}`;
  const town = dayTrip(date, 'hin')?.stops.find((s) => s.kind === 'pickup' && s.people.includes(mine))?.town;
  if (!town) return `${sub}Du steigst bei ${nameOf(driver)} ein.`;
  return sub ? `${sub}Du wirst in ${town} abgeholt.` : `${nameOf(driver)} holt dich in ${town} ab.`;
}

// ---------- Hinweise (nur wenn man etwas tun kann oder es die nächsten Fahrten betrifft) ----------

function alerts(mine) {
  const out = [];
  const m = model();
  const p = personById(mine);
  // Fahrer fällt aus → wer fahren kann, wird gefragt
  if (p && m.canDrive(p)) {
    const dismissed = new Set(state.ui.dismissedGaps || []);
    for (const g of driverGaps()) {
      const key = `${g.regular}|${g.dates.join()}`;
      if (g.regular === mine || dismissed.has(key) || g.dates.some((d) => absenceOn(p, d))) continue;
      const abs = absenceOn(personById(g.regular), g.dates[0]);
      out.push(banner({
        lead: avatar(g.regular, 44), title: `${nameOf(g.regular)} fällt aus. Fährst du?`,
        text: `${datesText(g.dates)}${abs ? `, ${REASONS[abs.reason] || 'Abwesend'}` : ''}`,
        buttons: [
          btn('Nein', { small: true, onClick: () => update((s) => { s.ui.dismissedGaps = [...(s.ui.dismissedGaps || []), key]; }) }),
          btn('Ja, ich fahre', { kind: 'primary', small: true, onClick: () => attempt(() => { volunteerDrive(mine, g.dates, true); toast('Danke! Du fährst an diesen Tagen.', 'ok'); }) }),
        ],
      }));
    }
  }
  // Umleitung (gilt gerade) – oder für Admins: Sperrung ohne Umleitung
  const det = activeDetours(state.detours, todayIso()).filter((d) => d.kind !== 'via')[0];
  const toRoute = (dir) => () => update((s) => { s.ui.screen = 'route'; s.ui.routeDir = dir === 'hin' ? 'hin' : 'rueck'; });
  if (det) {
    out.push(banner({ ic: 'construction', title: `${DIR[det.dir] || 'Strecke'} mit Umleitung`, text: `Über ${det.place}${det.until ? `, bis ${fmtDate(det.until)}` : ''}`, onClick: toRoute(det.dir) }));
  } else if (isAdmin()) {
    const t = getTraffic();
    const stamp = trafficStamp(t.at);
    if (t.error && navigator.onLine !== false) { // ohne Netz lädt es von selbst neu, sobald wieder Netz da ist
      // Nicht still „keine Sperrung“ zeigen, wenn gar nicht geprüft werden konnte
      out.push(banner({ tone: 'warn', ic: 'circle-alert', title: 'Sperrungen konnten nicht geprüft werden', text: `Tippe hier, um es noch einmal zu versuchen.${stamp ? ` Stand: ${stamp.text} Uhr.` : ''}`, onClick: () => refreshTraffic() }));
    }
    // Nur Sperrungen, durch die eure Route wirklich führt (gleiche Prüfung wie auf „Strecke“)
    for (const dir of dirsNow()) {
      const c = relevantClosures(dir).find((x) => x.passes);
      if (!c) continue;
      const what = c.upcoming && c.it.times.start ? `Sperrung ab ${fmtDate(c.zone.from, { weekday: true })}` : 'Strecke gesperrt';
      out.push(banner({ tone: 'bad', ic: 'octagon-x', title: `${DIR[dir]}: ${what}`, text: `${cleanTitle(c.it)}. Tippe hier, um eine Umleitung zu wählen.`, onClick: toRoute(dir) }));
      break;
    }
  }
  return out;
}

// ---------- Kopf ----------

/** Name der Gruppe (zum Wechseln) und das eigene Profil. */
function top(mine) {
  return h('header', { class: 'ride-top' },
    h('button', { type: 'button', class: 'group-btn', 'aria-haspopup': 'dialog', onclick: () => { refreshGroups(); openSheet('groups'); } },
      h('span', {}, groupName() || (isLoggedIn() ? 'Auf diesem Gerät' : 'Meine Fahrten')), icon('chevron-down', { size: 20 })),
    mine ? h('button', { type: 'button', class: 'me-btn', 'aria-label': 'Dein Profil', onclick: () => openSheet('me') }, avatar(mine, 40, { cls: 'white-ring' })) : null);
}

// ---------- Bildschirm ----------

/** Breite der Straße: auf dem Handy die ganze Breite, sonst wie im Handy-Format. */
const roadWidth = () => Math.max(300, Math.min(window.innerWidth, 440));

function clocks(date, dirs, dir, mine, info, pick) {
  const times = Object.fromEntries(dirs.map((d) => [d, myTime(date, d, mine, info.driver[d])]));
  const known = !!times[dir]; // ohne Fahrer oder Adressen gibt es keine Uhrzeit, dann stehen dort nur die Richtungen
  return h('div', { class: `clocks ${known ? '' : 'words'}`, role: 'group', 'aria-label': 'Richtung' }, dirs.map((d) => h('button', {
    type: 'button', class: d === dir ? 'on' : '', 'aria-pressed': String(d === dir), onclick: () => pick(d),
  }, known ? [h('span', { class: 'clock-name' }, DIR_SHORT[d]), h('span', { class: 'clock-time' }, times[d] || '–')] : h('span', { class: 'clock-time' }, DIR_SHORT[d]))));
}

/** „Losfahren“ öffnet die Navigation. Wer dem Teilen zustimmt, startet damit auch den eigenen Standort für die Mitfahrer. */
function leaveBtn(date, dir, mine, go) {
  if (!canShare(date, dir) || consent(mine) === false) return btn('Losfahren', { kind: 'yellow', ic: 'navigation', href: go, onClick: () => glance()?.depart(`${date}|${dir}`) });
  return btn(h('span', { class: 'btn-lines' }, 'Losfahren', h('small', {}, goesAlone() ? 'auch von selbst' : 'mit Standort')), { kind: 'yellow', ic: 'navigation', onClick: () => (consent(mine) ? leave(date, go) : openSheet('live-consent', { date, go })) });
}

/** Unterwegs: echte statt geplanter Zeiten an die Halte schreiben. Gibt die Nummer des Halts zurück, zu dem das Auto gerade fährt. */
function liveTimes(date, now, stops) {
  let next = null;
  dayTrip(date, 'hin').stops.forEach((s, i) => {
    const real = s.kind === 'pickup' ? now.find((x) => x.personIds.includes(s.people[0])) : null;
    if (!real) return;
    stops[i].time = clockOf(real.etaAt);
    if (!real.done) next ??= i;
  });
  return next;
}

/** wide: neben der Woche und der Kasse (Tablet, Computer) – dann ohne Kopfzeile. */
export function renderRide(el, { wide = false, upright = false } = {}) {
  const demo = demoView(); // Testfahrt „Standort beim Fahren“: aus Sicht einer anderen Person
  const mine = demo?.viewer || me();
  const date = demo?.date || nextRideDate(mine);
  const head = wide && !upright ? null : top(mine);
  const notes = h('div', { class: 'ride-notes' }, demoBanner(), demo ? null : alerts(mine));
  if (!date) {
    el.append(h('section', { class: 'ride is-empty' }, landscape(), head, notes,
      h('div', { class: 'ride-text' },
        h('h1', {}, 'Keine Fahrt geplant'),
        h('p', {}, 'In den nächsten Wochen steht nichts an. Leg fest, an welchen Tagen du fährst.')),
      h('div', { class: 'ride-actions' },
        btn('Extrafahrt', { kind: 'glass', onClick: () => openSheet('extra') }),
        btn('Meine Tage', { kind: 'yellow', onClick: () => openSheet('rhythm', { pid: mine }) }))));
    return;
  }
  const info = model().dayInfo(date);
  const dirs = dirsNow();
  const mineIn = dirs.filter((d) => info.riders[d]?.includes(mine));
  const inDay = mineIn.length > 0;
  const key = `${date}`;
  const dir = state.ui.rideDir?.key === key && dirs.includes(state.ui.rideDir.dir) ? state.ui.rideDir.dir : inDay && mineIn.length < dirs.length ? mineIn[0] : startDir(date, dirs);
  const pick = (d) => update((s) => { s.ui.rideDir = { key, dir: d }; });
  const driver = info.driver[dir];
  const inDir = mineIn.includes(dir);
  const share = tripResult(date, dir)?.result.shares[mine] || 0;
  const total = tripResult(date, dir)?.result.total || 0;
  const text = sentence({ date, dir, dirs, mine, info, driver, inDay, inDir });
  const live = liveView(date, dir, mine);
  const stops = roadStops(date, dir, mine);
  const car = live?.stops ? liveTimes(date, live.stops, stops) : null;
  const width = roadWidth();
  // Freie Höhe für die Straße: Bildschirm minus Kopf, Uhrzeiten, Satz, Knöpfe und Leiste
  const free = window.innerHeight - (wide ? (upright ? window.innerHeight - 380 : 392) : 494);

  const me1 = personById(mine);
  const canTake = !driver && me1 && model().canDrive(me1) && !absenceOn(me1, date) && (info.riders[dir] || []).length > 0;
  const join = () => attempt(() => setDay(mine, date, Object.fromEntries(dirs.map((d) => [d, true]))));
  const go = driver === mine && inDir ? navigationLink(dayTrip(date, dir)?.stops) : '';
  const place = dayTrip(date, dir)?.stops.find((s) => s.people?.includes(mine))?.place;
  const actions = live?.role === 'driver'
    ? [btn('Standort beenden', { kind: 'glass', onClick: stopSharing }), btn('Navigation', { kind: 'yellow', ic: 'navigation', href: go })]
    : !inDay ? [canTake && info.regular !== mine ? btn('Ich fahre', { kind: 'glass', ic: 'steering-wheel', onClick: () => attempt(() => volunteerDrive(mine, [date], true)) }) : null,
      btn(info.regular === mine ? 'Doch fahren' : 'Doch mitfahren', { kind: 'yellow', onClick: join })]
    : [btn('Ich kann nicht', { kind: 'glass', onClick: () => openSheet('cancel', { date }) }),
      canTake ? btn('Ich fahre', { kind: 'yellow', ic: 'steering-wheel', onClick: () => attempt(() => volunteerDrive(mine, [date], true)) })
        : go ? leaveBtn(date, dir, mine, go)
          : driver && driver !== mine && inDir ? btn('Bin da', { kind: 'yellow', ic: 'map-pin', onClick: () => shareText({ title: 'Spritfair', text: `Ich bin da und warte${place ? ` (${place})` : ''}.` }) }) : null];

  if (live?.pos) { el.append(liveScreen({ ...live, mine }, { actions, cls: wide ? 'is-wide' : '' })); return; }
  el.append(h('section', { class: `ride is-${dir} ${wide ? 'is-wide' : ''}` }, landscape({ trees: !upright }), head, notes,
    h('div', { class: 'ride-main' },
      h('div', { class: 'ride-info' },
        h('button', { type: 'button', class: 'ride-day', onclick: () => openSheet('day', { date, dir }) }, h('h1', {}, live?.role === 'rider' ? `${nameOf(driver)} ist losgefahren` : dayText(date)), icon('chevron-right', { size: 20 })),
        live?.role === 'rider'
          ? h('p', { class: 'clocks single' }, h('span', { class: 'clock-name' }, 'Bei dir um'), h('span', { class: 'on' }, h('span', { class: 'clock-time' }, clockOf(live.etaAt))))
          : clocks(date, dirs, dir, mine, info, pick),
        live ? h('p', { class: 'ride-line live-line' }, live.role === 'driver' ? [h('strong', {}, live.title), h('span', {}, live.text)] : `Ab ${clockOf(live.visibleAt)} Uhr auf der Karte zu sehen`)
        : total > 0.004
          ? h('button', { type: 'button', class: 'ride-line', onclick: () => openSheet('costs', { date, dir }) }, h('span', {}, text), h('span', { class: 'ride-share' }, share > 0.004 ? fmtEuro(share) : 'Kosten', icon('chevron-right', { size: 20 })))
          : h('p', { class: 'ride-line' }, text)),
      road(stops, { width: upright ? 396 : width, free, car })),
    h('div', { class: 'ride-actions' }, actions)));
}
