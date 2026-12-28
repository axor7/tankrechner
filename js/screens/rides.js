// Bildschirm „Fahrten“: Wann fahre ich, wer holt mich ab, bin ich dabei?
// Oben die nächste Fahrt, darunter die nächsten Tage – jeder Tag mit einem Tipp an- oder abzusagen.
import { state, update, model, personById, activePersons, todayIso } from '../state.js';
import { FUELS } from '../calc.js';
import { dayTrip, usualTrip, weekSummary, weekMondays, placeName, snapPoint } from '../dayroute.js';
import { miniMap } from '../minimap.js';
import { addDays, mondayOf, weekDates, isoWeek, fmtTime, weekdayIndex } from '../calc.js';
import { planOn, absenceOn, activeDetours, isActive } from '../model.js';
import { isAdmin, inGroup } from '../account.js';
import { me, setDay, setDriver, setDayOff, volunteerDrive, stopDriving, setPlan, addAbsence, removeAbsence, addWaypoint, moveWaypoint, skipWaypointOn, deleteDetour } from '../actions.js';
import { dirsNow, dirsOn, tripResult, debtItems } from '../derived.js';
import { relevantClosures, getTraffic, refreshTraffic } from '../engine.js';
import { openTripCalc } from './tripcalc.js';
import { cleanTitle, trafficStamp } from '../traffic.js';
import { planFor, weekInRhythm } from '../model.js';
import { h, icon, header, section, list, card, row, switchRow, seg, btn, note, banner, field, avatar, noApp, registerSheet, openSheet, closeSheet, sheet, attempt, toast } from '../kit.js';
import { relDay, longDay, span, weekdayShort, nameOf, shortLabel, rhythmText, absenceText, absencesOf, REASONS, nextRideDate, timedStops, personTime, driverGaps, datesText } from '../plan.js';
import { fmtDate, fmtEuro, fmtPrice } from '../ui.js';

const DIR = { hin: 'Hinfahrt', rueck: 'Rückfahrt' };

// ---------- Nächste Fahrt ----------

function nextRide(mine) {
  const date = nextRideDate(mine);
  if (!date) {
    return card(h('div', { class: 'hero-label' }, 'Nächste Fahrt'), h('div', { class: 'hero-big' }, 'Keine geplant'));
  }
  const m = model();
  const info = m.dayInfo(date);
  const dirs = dirsNow();
  const hin = dirs.includes('hin') ? timedStops(date, 'hin') : null;
  const back = dirs.includes('rueck') ? timedStops(date, 'rueck') : null;
  const driver = info.driver.hin || info.driver.rueck || null;
  const iDrive = dirs.some((dir) => info.driver[dir] === mine);
  const myDirs = dirs.filter((dir) => info.riders[dir]?.includes(mine));
  const noDriver = dirs.every((dir) => !info.riders[dir]?.length || !info.driver[dir]);
  const backTime = back?.stops?.[0]?.time;
  const open = () => openSheet('day', { date });

  if (iDrive) {
    const stops = hin?.stops || [];
    const wd = weekdayIndex(date);
    // Mitfahrer ohne Adresse haben keinen eigenen Halt – sie steigen beim Fahrer zu
    const atMine = (info.riders.hin || []).filter((pid) => pid !== mine && !personById(pid)?.address?.lat);
    const missing = activePersons().filter((p) => p.id !== mine && !info.free && dirs.some((dir) => planOn(p, date)[dir][wd]) && !dirs.some((dir) => info.riders[dir]?.includes(p.id)));
    return h('div', { class: 'card hero' },
      h('div', { class: 'hero-label' }, relDay(date)),
      h('div', { class: 'hero-big' }, stops[0]?.time != null ? `Abfahrt ${fmtTime(stops[0].time)}` : 'Du fährst'),
      stops.length > 1 ? h('ol', { class: 'stops' }, stops.slice(1).map((s) => h('li', {},
        h('span', { class: 'stop-time' }, s.time != null ? fmtTime(s.time) : ''),
        h('span', { class: `stop-dot ${s.via ? 'via' : ''}` }),
        h('span', {}, s.via ? 'Umleitung' : s.owners?.length ? s.owners.map(nameOf).join(', ') : shortLabel(s.name))))) : null,
      atMine.length ? h('div', { class: 'hero-note' }, `${atMine.map(nameOf).join(', ')} ${atMine.length > 1 ? 'steigen' : 'steigt'} bei dir zu`) : null,
      missing.length ? h('div', { class: 'hero-note' }, `${missing.map((p) => p.name).join(', ')} ${missing.length > 1 ? 'fahren' : 'fährt'} nicht mit`) : null,
      backTime != null ? h('div', { class: 'hero-sub' }, `Zurück ab ${fmtTime(backTime)}`) : null,
      routeRow(date, mine) || btn('Tag ansehen', { kind: 'plain', small: true, onClick: open }));
  }

  const inNow = myDirs.length > 0;
  const pick = personTime(hin, mine);
  const home = personTime(back, mine);
  const abs = absenceOn(personById(mine), date);
  let big; let sub;
  if (!inNow) {
    big = 'Nicht dabei';
    sub = abs ? `${REASONS[abs.reason] || 'Abwesend'} bis ${fmtDate(abs.until || abs.from)}` : m.ridesWhy(mine, date, dirs[0]).why === 'day' ? 'Du hast abgesagt.' : 'Laut Plan nicht dabei.';
  } else if (noDriver) {
    big = 'Kein Fahrer';
    sub = `${nameOf(info.regular)} fährt an dem Tag nicht.`;
  } else {
    big = pick != null && myDirs.includes('hin') ? `Abholung ${fmtTime(pick)}` : `${nameOf(driver)} fährt`;
    sub = [
      `${driver === info.regular ? '' : 'Vertretung: '}${nameOf(driver)}`,
      myDirs.includes('rueck') && backTime != null ? `zurück ab ${fmtTime(backTime)}${home != null ? `, zu Hause ca. ${fmtTime(home)}` : ''}` : null,
      !myDirs.includes('rueck') && dirs.includes('rueck') ? 'nur hin' : !myDirs.includes('hin') ? 'nur zurück' : null,
    ].filter(Boolean).join(' · ');
  }
  const set = (v) => attempt(() => setDay(mine, date, Object.fromEntries(dirs.map((dir) => [dir, v]))));
  const rr = inNow && !noDriver ? routeRow(date, mine) : null;
  return h('div', { class: `card hero ${!inNow ? 'is-out' : noDriver ? 'is-warn' : ''}` },
    h('div', { class: 'hero-label' }, relDay(date)),
    h('div', { class: 'hero-big' }, big),
    h('div', { class: 'hero-sub' }, sub),
    rr,
    mine ? seg([['in', 'Dabei'], ['out', 'Nicht dabei']], inNow ? 'in' : 'out', (v) => set(v === 'in')) : null,
    rr ? null : btn('Tag ansehen', { kind: 'plain', small: true, onClick: open }));
}

const km = (v) => `${Math.round(v || 0).toLocaleString('de-DE')}\u00a0km`;
const dec = (v, d = 1) => Number(v || 0).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
/** „Skoda Octavia von Benni“, „dein Opel Corsa“, „Auto der Gruppe“ */
function carLabel(car, driver, mine) {
  if (!car.own) return driver === mine ? 'Auto der Gruppe' : `Auto der Gruppe (${nameOf(driver)})`;
  if (!car.name) return driver === mine ? 'dein Auto' : `Auto von ${nameOf(driver)}`;
  return driver === mine ? `dein ${car.name}` : `${car.name} von ${nameOf(driver)}`;
}

/** Strecke eines Tages als antippbare Zeile: „Bretten → Weingarten → Karlsruhe“ · km · Auto · dein Anteil. */
function routeRow(date, mine) {
  const dir = dirsNow().find((d) => tripResult(date, d));
  const dt = dir ? dayTrip(date, dir) : null;
  if (!dt || dt.places.length < 2) return null;
  const share = dirsNow().reduce((a, d) => a + (tripResult(date, d)?.result.shares[mine] || 0), 0);
  return h('button', { type: 'button', class: 'route-row', onclick: () => openSheet('day', { date }) },
    h('span', { class: 'route-row-ic' }, icon('route', { size: 18 })),
    h('span', { class: 'row-main' },
      h('span', { class: 'route-row-title' }, dt.places.join(' → ')),
      h('span', { class: 'row-sub' }, [km(dt.km), carLabel(dt.car, dt.driver, mine), share > 0.004 ? `dein Anteil ${fmtEuro(share)}` : null].filter(Boolean).join(' · '))),
    h('span', { class: 'row-chev' }, icon('chevron-right', { size: 17 })));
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
        tone: 'warn', ic: 'car', title: `${nameOf(g.regular)} fällt aus · ${datesText(g.dates)}`,
        text: abs ? `${REASONS[abs.reason] || 'Abwesend'}. Übernimmst du?` : 'Übernimmst du?',
        buttons: [
          btn('Ich fahre', { kind: 'primary', small: true, onClick: () => attempt(() => { volunteerDrive(mine, g.dates, true); toast('Danke! Du fährst an diesen Tagen.', 'ok'); }) }),
          btn('Nein', { kind: 'plain', small: true, onClick: () => update((s) => { s.ui.dismissedGaps = [...(s.ui.dismissedGaps || []), key]; }) }),
        ],
      }));
    }
  }
  // Umleitung (gilt gerade) – oder für Admins: Sperrung ohne Umleitung
  const det = activeDetours(state.detours, todayIso()).filter((d) => d.kind !== 'via')[0];
  const go = () => update((s) => { s.ui.screen = 'route'; s.ui.routeDir = det?.dir === 'hin' ? 'hin' : 'rueck'; });
  if (det) {
    out.push(banner({ tone: 'info', ic: 'construction', title: `${DIR[det.dir] || 'Strecke'} mit Umleitung`, text: `über ${det.place}${det.until ? ` · bis ${fmtDate(det.until)}` : ''}`, onClick: go }));
  } else if (isAdmin()) {
    const t = getTraffic();
    const stamp = trafficStamp(t.at);
    if (t.error) {
      // Nicht still „keine Sperrung“ zeigen, wenn gar nicht geprüft werden konnte
      out.push(banner({ tone: 'warn', ic: 'circle-alert', title: 'Sperrungen nicht geprüft', text: `${t.error}${stamp ? ` (${stamp.text} Uhr)` : ''} · Erneut versuchen`, onClick: () => refreshTraffic() }));
    }
    // Nur Sperrungen, durch die eure Route wirklich führt (gleiche Prüfung wie auf „Strecke“)
    for (const dir of dirsNow()) {
      const c = relevantClosures(dir).find((x) => x.passes);
      if (!c) continue;
      const when = c.upcoming && c.it.times.start ? `ab ${fmtDate(c.zone.from, { weekday: true })}` : 'jetzt';
      out.push(banner({ tone: 'bad', ic: 'octagon-x', title: `${DIR[dir]}: Sperrung ${when}`, text: `${cleanTitle(c.it)} · Umleitung wählen${stamp ? ` · Stand ${stamp.text} Uhr` : ''}`, onClick: () => update((s) => { s.ui.screen = 'route'; s.ui.routeDir = dir; }) }));
      break;
    }
  }
  return out;
}

// ---------- Die nächsten Tage ----------

/** Mein Status an einem Tag als runder Knopf: dabei / nicht dabei / abwesend / Fahrer. */
function myStatus(date, info, mine) {
  const dirs = dirsOn(date);
  const p = personById(mine);
  if (!p) return null;
  if (dirs.some((dir) => info.driver[dir] === mine)) return h('span', { class: 'status drive', title: 'Du fährst' }, icon('car', { size: 16 }));
  const abs = absenceOn(p, date);
  const n = dirs.filter((dir) => info.riders[dir]?.includes(mine)).length;
  if (abs && !n) return h('span', { class: 'status away', title: REASONS[abs.reason] || 'Abwesend' }, icon('palm-tree', { size: 16 }));
  const on = n > 0;
  return h('button', {
    type: 'button', class: `status ${on ? 'on' : 'off'} ${on && n < dirs.length ? 'half' : ''}`, 'aria-pressed': String(on),
    'aria-label': on ? 'Dabei – antippen zum Absagen' : 'Nicht dabei – antippen zum Mitfahren',
    onclick: (e) => { e.stopPropagation(); attempt(() => setDay(mine, date, Object.fromEntries(dirs.map((dir) => [dir, !on])))); },
  }, on ? icon('check', { size: 16 }) : null);
}

/** Tage einer Woche als Zeilen: Wochenende ohne Fahrt fehlt, fahrfreie Tage am Stück werden eine Zeile. */
function weekItems(w) {
  const out = [];
  for (const d of w.days) {
    const { date, info } = d;
    const any = dirsOn(date).some((dir) => info.riders[dir]?.length);
    if (!any && weekdayIndex(date) >= 5) continue;
    if (!any && (info.free || info.off)) {
      const name = info.off ? 'Freier Tag' : info.free.name;
      const last = out[out.length - 1];
      if (last?.type === 'free' && last.name === name) { last.end = date; continue; }
      out.push({ type: 'free', name, start: date, end: date });
      continue;
    }
    out.push({ type: 'day', ...d, any });
  }
  return out;
}

function dayRow(item, mine) {
  const t0 = todayIso();
  if (item.type === 'free') {
    return row({
      lead: h('span', { class: 'date-box free' }, icon('sun', { size: 16 })),
      title: item.name, sub: span(item.start, item.end),
      cls: 'day-row is-free', onClick: () => openSheet('day', { date: item.start }), chevron: false,
    });
  }
  const { date, info, trips } = item;
  const dirs = dirsOn(date);
  const riders = [...new Set(dirs.flatMap((dir) => info.riders[dir] || []))];
  const driver = info.driver.hin || info.driver.rueck || null;
  const noDriver = item.any && dirs.some((dir) => info.riders[dir]?.length && !info.driver[dir]);
  const others = riders.filter((id) => id !== driver && id !== mine);
  const sub = !item.any || noDriver ? null : [
    personById(driver)?.address?.label ? `ab ${placeName(personById(driver).address.label)}` : null,
    (trips.hin || trips.rueck)?.result.km ? km((trips.hin || trips.rueck).result.km) : null,
    others.length ? `mit ${others.map(nameOf).join(', ')}` : riders.includes(mine) || driver === mine ? 'nur ihr' : 'ohne dich',
  ].filter(Boolean).join(' · ');
  const share = dirs.reduce((a, dir) => a + (trips[dir]?.result.shares[mine] || 0), 0);
  const sub2 = driver && driver !== info.regular && !noDriver ? h('span', { class: 'pill warn' }, 'Vertretung') : null;
  const title = !item.any ? 'Keine Fahrt' : noDriver ? 'Kein Fahrer' : driver === mine ? 'Du fährst' : `${nameOf(driver)} fährt`;
  return row({
    lead: h('span', { class: `date-box ${date === t0 ? 'today' : ''}` }, h('small', {}, weekdayShort(date)), date.slice(8, 10)),
    title: sub2 ? h('span', { class: 'row-inline' }, title, sub2) : title, sub, tone: noDriver ? 'warn' : null,
    cls: `day-row ${date < t0 ? 'past' : ''} ${date === t0 ? 'is-today' : ''}`,
    trail: h('span', { class: 'row-inline' }, share > 0.004 ? h('span', { class: 'day-amount' }, fmtEuro(share)) : null, myStatus(date, info, mine)),
    chevron: false,
    onClick: () => openSheet('day', { date }),
  });
}

const MONTHS_SHORT = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const dayMonth = (iso) => `${Number(iso.slice(8, 10))}. ${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1]}`;

/** Ist eine Woche aufgeklappt? Standard: diese Woche, am Wochenende auch die nächste. */
function weekOpen(monday) {
  const set = state.ui.openWeeks || {};
  if (set[monday] != null) return set[monday];
  const thisMonday = mondayOf(todayIso());
  return monday === thisMonday || (monday === addDays(thisMonday, 7) && weekdayIndex(todayIso()) >= 5);
}

/** Stand der Zahlungen einer vergangenen Woche aus meiner Sicht: 'paid' | 'open' | null */
function weekPaid(monday, mine, debts) {
  const items = (debts || []).filter((d) => d.week === monday && (d.from === mine || d.to === mine));
  if (!items.length) return null;
  return items.every((d) => d.open <= 0.004) ? 'paid' : 'open';
}

function weekCard(w, mine, debts) {
  const thisMonday = mondayOf(todayIso());
  const future = w.monday > thisMonday;
  const open = weekOpen(w.monday);
  const friday = addDays(w.monday, 4);
  const paid = w.monday < thisMonday ? weekPaid(w.monday, mine, debts) : null;
  const tag = w.monday === thisMonday ? h('span', { class: 'pill info' }, 'Diese Woche')
    : paid === 'paid' ? h('span', { class: 'pill good' }, 'bezahlt') : paid === 'open' ? h('span', { class: 'pill warn' }, 'offen') : null;
  const facts = w.free ? w.free : [`${dayMonth(w.monday)} – ${dayMonth(friday)}`, w.trips ? `${w.trips} ${w.trips === 1 ? 'Fahrt' : 'Fahrten'}` : 'keine Fahrten', w.km ? km(w.km) : null].filter(Boolean).join(' · ');
  const toggle = () => update((s) => { s.ui.openWeeks = { ...(s.ui.openWeeks || {}), [w.monday]: !open }; });
  const head = h('button', { type: 'button', class: 'week-head', 'aria-expanded': String(open), onclick: toggle },
    h('span', { class: 'row-main' },
      h('span', { class: 'week-title' }, h('strong', {}, `KW ${isoWeek(w.monday).week}`), tag),
      h('span', { class: 'row-sub' }, w.free ? `${dayMonth(w.monday)} – ${dayMonth(friday)} · ${facts}` : facts)),
    w.share > 0.004 ? h('span', { class: 'week-sum' }, h('strong', {}, `${future ? 'ca. ' : ''}${fmtEuro(w.share)}`), h('small', {}, future ? 'geplant' : 'dein Anteil')) : null,
    h('span', { class: 'row-chev' }, icon(open ? 'chevron-down' : 'chevron-right', { size: 17 })));
  if (!open) return h('div', { class: 'list week' }, head);
  const who = w.drivers.length ? h('div', { class: 'week-drivers' }, h('span', {}, w.monday < thisMonday ? 'Gefahren:' : 'Fahrer:'),
    ...w.drivers.map(([pid, n]) => h('span', { class: 'row-inline' }, avatar(pid, 's'), `${pid === mine ? 'du' : nameOf(pid)} ${n}×`))) : null;
  const items = weekItems(w);
  return h('div', { class: 'list week ind' },
    h('div', { class: 'week-top' }, head, who),
    ...(items.length ? items.map((it) => dayRow(it, mine)) : [row({ title: 'Keine Fahrten', sub: 'In dieser Woche ist nichts geplant' })]));
}

function weeks(mine) {
  const count = state.ui.ridesWeeks || 3;
  const past = state.ui.ridesPast ? 3 : 0;
  const debts = past ? debtItems() : null;
  const list2 = weekMondays(count, past).map((mon) => weekCard(weekSummary(mon, mine), mine, debts));
  return section('Wochen', h('div', { class: 'stack' },
    ...list2,
    h('button', { type: 'button', class: 'link-btn', onclick: () => update((s) => { s.ui.ridesWeeks = count + 2; }) }, 'Weitere Wochen')),
  { action: h('button', { type: 'button', class: 'link-btn', onclick: () => update((s) => { s.ui.ridesPast = !state.ui.ridesPast; }) }, past ? 'Ab dieser Woche' : 'Frühere') });
}

function myPlan(mine) {
  const p = personById(mine);
  if (!p) return null;
  return section('Mein Plan', list(
    row({ title: 'Rhythmus', value: rhythmText(p), onClick: () => openSheet('rhythm', { pid: mine }) }),
    row({ title: 'Abwesend', value: absenceText(p) || 'eintragen', onClick: () => openSheet('absence', { pid: mine }) }),
  ));
}

export function renderRides(el) {
  const mine = me();
  el.append(
    header({ title: 'Fahrten', sub: longDay(todayIso()), action: btn('Einzelfahrt', { kind: 'tinted', small: true, ic: 'route', onClick: openTripCalc }) }),
    ...alerts(mine),
    nextRide(mine),
    weeks(mine),
    myPlan(mine) || h('span'),
  );
}

// ---------- Fenster: ein Tag ----------

/** „Jonas hat Urlaub“, „Jonas ist nicht da“, „Jonas fährt nicht“ */
function absentText(pid, date) {
  const abs = absenceOn(personById(pid), date);
  const n = nameOf(pid);
  if (abs?.reason === 'vacation') return `${n} hat Urlaub`;
  if (abs) return `${n} ist nicht da`;
  return `${n} fährt nicht`;
}

const who = (pids, mine) => pids.map((pid) => (pid === mine ? 'du' : nameOf(pid)));
const joinNames = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} und ${xs.at(-1)}` : xs[0] || '');

/** Markierung eines Halts: Person (Kreis in ihrer Farbe), Ziel oder Umleitung. */
function stopPin(st) {
  if (st.kind === 'dest') return h('span', { class: 'tl-pin dest' }, icon('flag', { size: 13 }));
  if (st.kind === 'via') return h('span', { class: `tl-pin ${st.wp ? 'wp' : 'via'}` }, icon(st.wp ? 'map-pin' : 'signpost', { size: 13 }));
  return avatar(st.people[0], 's');
}

function stopSub(st, dt, mine) {
  const names = joinNames(who(st.people.filter((p) => p !== dt.driver), mine));
  const drv = dt.driver === mine ? 'dir' : nameOf(dt.driver);
  switch (st.kind) {
    case 'start': return `Start bei ${drv}${names ? ` · ${names} ${st.people.length > 2 ? 'steigen' : 'steigt'} zu` : ''}`;
    case 'end': return `Ende bei ${drv}`;
    case 'pickup': return `Abholung ${names}`;
    case 'drop': return `${names} ${st.people.length > 1 ? 'steigen' : 'steigt'} aus`;
    case 'dest': return dt.dir === 'rueck' ? 'Abfahrt am Ziel' : 'Ziel';
    default: return st.wp ? 'Wegpunkt – hier lang' : 'Umleitung';
  }
}

// Weg einer Fahrt ändern (Admin): welche Fahrt gerade bearbeitet wird
const wayUi = { key: null };
const detourById = (id) => (state.detours || []).find((d) => d.id === id);
const singleDay = (d, date) => d && d.from === date && d.until === date;

/** Wegpunkt per Antippen: nur für diese Fahrt (Datum + Richtung), auch rückwirkend. */
async function addTripWaypoint(dt, latlng) {
  const p = await snapPoint(latlng);
  attempt(() => { addWaypoint({ dir: dt.dir, lat: p.lat, lng: p.lng, place: p.place, from: dt.date, until: dt.date }); toast(`Diese Fahrt geht jetzt über ${p.place}`, 'ok'); });
}

async function moveTripWaypoint(id, latlng) {
  const p = await snapPoint(latlng);
  attempt(() => moveWaypoint(id, { lat: p.lat, lng: p.lng, place: p.place }));
}

/** Wegpunkte, über die diese Fahrt geht: nur für diese Fahrt (entfernen) oder allgemein (an diesem Tag aussetzen). */
function waypointList(dt, editing) {
  const wps = dt.stops.filter((st) => st.wp).map((st) => ({ st, d: detourById(st.detour) })).filter((x) => x.d);
  if (!wps.length) return null;
  return list(...wps.map(({ d }) => {
    const single = singleDay(d, dt.date);
    return row({
      lead: h('span', { class: 'tl-pin wp' }, icon('map-pin', { size: 13 })),
      title: `Über ${d.place}`,
      sub: single ? 'nur diese Fahrt' : `allgemein ${d.from ? `ab ${fmtDate(d.from)}` : ''}${d.until ? ` bis ${fmtDate(d.until)}` : ''}`.trim(),
      trail: editing ? (single
        ? h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': 'Wegpunkt entfernen', onclick: () => attempt(() => deleteDetour(d.id)) }, icon('trash-2', { size: 16 }))
        : btn('Hier nicht', { kind: 'plain', small: true, onClick: () => attempt(() => skipWaypointOn(d.id, dt.date)) })) : null,
    });
  }));
}

/** Karte + abgerechnete Strecke Halt für Halt (km je Stück, wer dort im Auto sitzt) + Vergleich mit der üblichen Route. */
function routeCard(dt, usual, mine) {
  const legs = dt.legs;
  const editKey = `${dt.date}|${dt.dir}`;
  const editing = isAdmin() && wayUi.key === editKey;
  const pinOf = (st) => (st.kind === 'dest' ? { cls: 'dest', text: '' }
    : st.wp ? { cls: 'wp', text: '', onMove: editing && singleDay(detourById(st.detour), dt.date) ? (ll) => moveTripWaypoint(st.detour, ll) : null }
      : st.kind === 'via' ? { cls: 'via', text: '' } : { color: personById(st.people[0])?.color, text: (nameOf(st.people[0])[0] || '?').toUpperCase() });
  const map = miniMap({
    key: [dt.dir, editing ? 'edit' : '', dt.stops.map((st) => `${st.lat},${st.lng}`).join(';'), dt.geom?.coords?.length || 0, usual?.geom?.coords?.length || 0].join('|'),
    viewKey: editKey,
    stops: dt.stops.map((st) => ({ lat: st.lat, lng: st.lng, ...pinOf(st) })),
    coords: dt.geom?.coords, usual: usual?.geom?.coords,
    color: dt.dir === 'rueck' ? '#f06a00' : '#0a7cff',
    onTap: editing ? (ll) => addTripWaypoint(dt, ll) : null,
    tapLabel: 'Hier lang fahren (nur diese Fahrt)',
  });
  const timeline = [];
  dt.stops.forEach((st, i) => {
    timeline.push(h('div', { class: 'tl-stop' },
      h('span', { class: 'tl-time' }, st.time != null ? fmtTime(st.time) : ''),
      stopPin(st),
      h('span', { class: 'row-main' }, h('span', { class: 'tl-place' }, st.place), h('span', { class: 'row-sub' }, stopSub(st, dt, mine)))));
    const leg = legs[i];
    if (leg && i < dt.stops.length - 1) {
      const riders = leg.riders || [];
      const txt = riders.length === 1 ? `nur ${riders[0] === mine ? 'du' : nameOf(riders[0])}` : joinNames(who(riders, mine));
      timeline.push(h('div', { class: 'tl-leg' }, h('span'), h('span', { class: 'tl-bar' }), h('span', { class: 'row-sub' }, `${dec(leg.km)}\u00a0km · ${txt}`)));
    }
  });
  const diff = usual && usual.km ? dt.km - usual.km : null;
  const usualStart = usual ? usual.stops.find((x) => x.kind === 'start' || x.kind === 'end')?.town : null;
  return h('div', { class: 'stack' },
    h('div', { class: 'card day-map-card' }, map,
      usual?.geom && !editing ? h('span', { class: 'map-legend' }, h('span', {}, h('i', { class: 'lg-now' }), 'heute'), h('span', {}, h('i', { class: 'lg-usual' }), 'sonst')) : null),
    isAdmin() ? h('div', { class: 'way-edit' },
      editing ? note('Tippe auf der Karte auf die Straße, über die ihr an diesem Tag fahrt, dann „Hier lang fahren“. Eigene Punkte lassen sich verschieben. Gilt nur für diese Fahrt – auch rückwirkend, die Kosten werden neu berechnet.') : null,
      btn(editing ? 'Fertig' : 'Weg für diese Fahrt ändern', { kind: editing ? 'primary' : 'tinted', small: true, ic: editing ? 'check' : 'map-pin', onClick: () => { wayUi.key = editing ? null : editKey; update(() => {}); } })) : null,
    waypointList(dt, editing),
    h('div', { class: 'card route-card' },
      h('div', { class: 'route-head' }, h('h3', {}, 'Abgerechnete Strecke'), h('span', { class: 'row-sub' }, `${dt.estimated ? 'ca. ' : ''}${dec(dt.km)} km${dt.minutes ? ` · ${Math.round(dt.minutes)} min` : ''}`)),
      orderInfo(dt),
      h('div', { class: 'timeline' }, ...timeline),
      isAdmin() && dt.stops.filter((st) => st.kind === 'pickup' || st.kind === 'drop').length > 1
        ? h('button', { type: 'button', class: 'link-btn', onclick: () => openSheet('order', { dir: dt.dir, driver: dt.driver }) },
          dt.driver !== state.defaultDriver ? `Reihenfolge für ${nameOf(dt.driver)} ändern` : dt.dir === 'rueck' ? 'Reihenfolge beim Absetzen ändern' : 'Abholreihenfolge ändern') : null,
      usual && diff != null ? h('div', { class: 'route-foot' },
        Math.abs(diff) >= 0.5 ? h('span', { class: `pill ${diff > 0 ? 'warn' : 'good'}` }, `${diff > 0 ? '+' : '−'}${dec(Math.abs(diff))} km`) : null,
        h('span', { class: 'row-sub' }, `Sonst fährt ${nameOf(usual.driver)}${usualStart ? ` ab ${usualStart}` : ''}: ${dec(usual.km)} km · ${fmtEuro(usual.result.total)}`)) : null));
}

/** Vertretung: Welche Reihenfolge gilt? (beste ab ihrem Startort, von Hand oder noch die normale) */
function orderInfo(dt) {
  if (dt.driver === state.defaultDriver || !dt.week.orders?.[dt.driver]) return null;
  if (dt.stops.filter((st) => st.kind === 'pickup' || st.kind === 'drop').length < 2) return null;
  const own = state.driverOrders?.[dt.driver];
  const from = placeName(personById(dt.driver)?.address?.label);
  const [tone, text] = own?.order?.length ? ['gray', `Reihenfolge für ${nameOf(dt.driver)} – von Hand festgelegt`]
    : own?.best?.length ? ['good', `Beste Reihenfolge ab ${from || nameOf(dt.driver)}`]
      : ['gray', 'Normale Reihenfolge – die beste für diese Vertretung wird noch berechnet'];
  return h('div', { class: 'order-info' }, h('span', { class: `pill ${tone}` }, icon(tone === 'good' ? 'sparkles' : 'route', { size: 12 }), text));
}

/** Auto des Fahrers (Kosten je km) und wer wie viel für diese Fahrt zahlt. */
function costList(dt, mine) {
  const c = dt.car;
  const ct = Number(c.consumption) * Number(c.price) + (state.split?.includeExtra !== false ? Number(c.extraPerKm) || 0 : 0);
  const order = [];
  for (const st of dt.stops) for (const p of st.people) if (!order.includes(p)) order.push(p);
  for (const p of Object.keys(dt.result.shares)) if (!order.includes(p)) order.push(p);
  const where = (pid) => {
    const st = dt.stops.find((x) => x.people.includes(pid) && x.kind !== 'start' && x.kind !== 'end');
    return st ? `${dt.dir === 'rueck' ? 'bis' : 'ab'} ${st.town}` : null;
  };
  return list(
    row({
      lead: h('span', { class: 'car-ic', style: { '--pc': personById(dt.driver)?.color } }, icon('car', { size: 19 })),
      title: c.own ? (c.name || `Auto von ${nameOf(dt.driver)}`) : 'Auto der Gruppe',
      sub: [dt.driver === mine ? 'du' : nameOf(dt.driver), `${FUELS[c.fuel]?.label || ''} ${fmtPrice(c.price)}/l${c.fixedPrice ? ' (fest)' : c.priceMissing ? ' (Preis fehlt, gerechnet mit dem der Gruppe)' : ''}`, `${dec(c.consumption)}\u00a0l/100\u00a0km`, Number(c.extraPerKm) > 0 && state.split?.includeExtra !== false ? `${dec(c.extraPerKm)}\u00a0ct/km Verschleiß` : null].filter(Boolean).join(' · '),
      value: `${dec(ct)}\u00a0ct/km`,
    }),
    ...order.map((pid) => row({
      lead: avatar(pid, 'm'),
      title: pid === mine ? 'Du' : nameOf(pid),
      sub: [pid === dt.driver ? 'Fahrer' : where(pid), dt.result.kmPerPerson[pid] ? `${dec(dt.result.kmPerPerson[pid])} km` : null].filter(Boolean).join(' · '),
      trail: h('span', { class: 'day-amount' }, dt.result.shares[pid] > 0.004 ? fmtEuro(dt.result.shares[pid]) : '–'),
    })),
    row({ title: h('strong', {}, `${DIR[dt.dir]} gesamt`), trail: h('span', { class: 'day-amount' }, fmtEuro(dt.result.total)) }),
  );
}

registerSheet('day', ({ date }) => {
  const m = model();
  const dirs = dirsOn(date);
  const info = m.dayInfo(date, dirs);
  const mine = me();
  const admin = isAdmin();
  const t0 = todayIso();
  const people = m.persons.filter((p) => isActive(p) || dirs.some((dir) => info.riders[dir]?.includes(p.id)));
  const myP = personById(mine);
  const canEdit = (pid) => admin || pid === mine;
  const dir = dirs.includes(state.ui.dayDir) ? state.ui.dayDir : dirs[0];
  const drvNow = info.driver[dir] || info.driver.hin || info.driver.rueck;
  const subbed = !info.off && drvNow && info.regular && drvNow !== info.regular ? `${absentText(info.regular, date)} · ${drvNow === mine ? 'du springst ein' : `${nameOf(drvNow)} springt ein`}` : null;
  const sub = info.off ? 'Freier Tag – niemand fährt' : [subbed, info.free ? `${info.free.name} – nach Plan fährt niemand` : null, date < t0 ? 'Vergangen – Änderungen ändern die Abrechnung' : null].filter(Boolean).join(' · ') || null;

  const block = (dir) => {
    const ts = timedStops(date, dir);
    const drv = info.driver[dir];
    const riders = info.riders[dir] || [];
    const times = ts?.stops?.length ? `${ts.stops[0].time != null ? fmtTime(ts.stops[0].time) : ''}${ts.stops.at(-1).time != null ? `–${fmtTime(ts.stops.at(-1).time)}` : ''}` : '';
    const iCan = myP && m.canDrive(myP) && !absenceOn(myP, date) && info.regular !== mine;
    const driverLine = drv
      ? row({ lead: avatar(drv, 'm', { ring: true }), title: drv === mine ? 'Du fährst' : `${nameOf(drv)} fährt`, sub: info.substitute[dir] ? 'springt ein' : null,
        trail: admin && riders.length > 1 ? h('select', { class: 'mini-select', 'aria-label': 'Fahrer', onchange: (e) => attempt(() => setDriver(date, dir, e.target.value)) },
          riders.map((pid) => h('option', { value: pid, selected: pid === drv }, nameOf(pid)))) : null })
      : riders.length ? row({ lead: h('span', { class: 'av av-m ph' }, '?'), title: 'Kein Fahrer', sub: `${nameOf(info.regular)} fährt nicht`, tone: 'warn',
        trail: iCan && date >= t0 ? btn('Ich fahre', { kind: 'primary', small: true, onClick: () => attempt(() => volunteerDrive(mine, [date], true)) }) : null }) : null;
    return section(dirs.length > 1 ? `Wer fährt mit · ${DIR[dir]}` : 'Wer fährt mit', list(
      driverLine,
      drv === mine && info.regular !== mine && date >= t0 ? row({ title: h('span', { class: 'link' }, 'Doch nicht fahren'), chevron: false, onClick: () => attempt(() => stopDriving(mine, date)) }) : null,
      ...people.filter((p) => p.id !== drv).map((p) => {
        const on = riders.includes(p.id);
        const t = on ? personTime(ts, p.id) : null;
        const why = m.ridesWhy(p.id, date, dir).why;
        return h('label', { class: `row switch-row ${canEdit(p.id) && !info.off ? '' : 'is-disabled'}` },
          avatar(p.id, 's'),
          h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, p.id === mine ? 'Du' : p.name, ' ', noApp(p.id)),
            h('span', { class: 'row-sub' }, on ? (t != null ? `${dir === 'hin' ? 'Abholung' : 'zu Hause'} ${fmtTime(t)}` : 'dabei') : why === 'absent' ? 'abwesend' : 'nicht dabei')),
          h('input', { type: 'checkbox', class: 'switch', checked: on, disabled: !canEdit(p.id) || info.off, onchange: (e) => attempt(() => setDay(p.id, date, { [dir]: e.target.checked })) }));
      }),
    ));
  };

  const costs = dirs.map((dir) => tripResult(date, dir)).filter(Boolean);
  const total = costs.reduce((a, r) => a + r.result.total, 0);
  const myShare = costs.reduce((a, r) => a + (r.result.shares[mine] || 0), 0);
  const dt = info.off ? null : dayTrip(date, dir);
  const usual = dt ? usualTrip(date, dir) : null;
  const firstTime = (d) => { const ts = timedStops(date, d); const t = ts?.stops?.[0]?.time; return t != null ? ` · ${fmtTime(t)}` : ''; };
  return sheet({
    title: longDay(date), sub,
    body: [
      dirs.length > 1 && !info.off ? seg(dirs.map((d) => [d, `${DIR[d]}${firstTime(d)}`]), dir, (v) => update((st) => { st.ui.dayDir = v; })) : null,
      dt && dt.stops.length > 1 ? routeCard(dt, usual, mine) : null,
      dt ? costList(dt, mine) : null,
      info.off ? null : block(dir),
      costs.length ? note(`Kosten an diesem Tag ${fmtEuro(total)}${myShare ? ` · dein Anteil ${fmtEuro(myShare)}` : ''}`) : null,
      admin ? list(switchRow({ title: 'Freier Tag', sub: 'Niemand fährt, es fallen keine Kosten an', checked: info.off, onChange: (v) => attempt(() => setDayOff(date, v)) })) : null,
    ],
  });
});

// ---------- Rhythmus ----------

const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const draft = { pid: null };

function loadDraft(pid) {
  if (draft.pid === pid) return draft;
  const p = personById(pid);
  const v = planFor(p, todayIso());
  const has = v.hin.some(Boolean) || v.rueck.some(Boolean);
  const mofr = [true, true, true, true, true, false, false];
  Object.assign(draft, {
    pid, mode: p?.plan?.length ? v.mode : 'always',
    hin: has ? [...v.hin] : [...mofr], rueck: has ? [...v.rueck] : [...mofr],
    wopt: v.weeks?.length ? 'pick' : 'every', startNext: v.mode === 'weeks' && !v.weeks?.length && !weekInRhythm(v, mondayOf(todayIso())), weeks: new Set(v.weeks || []),
    weekend: (v.hin[5] || v.hin[6] || v.rueck[5] || v.rueck[6]) || false,
  });
  return draft;
}

/** Rhythmus bearbeiten (für Fenster und eingebettet). onSaved nach dem Speichern. */
export function rhythmEditor(pid, { onSaved, saveLabel = 'Speichern' } = {}) {
  const d = loadDraft(pid);
  const redraw = () => update(() => {});
  const dirs = dirsNow();
  const n = d.weekend ? 7 : 5;
  const m = model();
  const thisWeek = mondayOf(todayIso());
  const save = () => {
    const rhythm = d.mode === 'weeks'
      ? (d.wopt === 'pick' ? { mode: 'weeks', weeks: [...d.weeks].filter((w) => w >= thisWeek) } : { mode: 'weeks', every: 2, anchor: d.startNext ? addDays(thisWeek, 7) : thisWeek })
      : { mode: d.mode };
    if (rhythm.weeks && !rhythm.weeks.length) { toast('Bitte mindestens eine Woche antippen', 'error'); return; }
    const hin = d.weekend ? d.hin : [...d.hin.slice(0, 5), false, false];
    const rueck = d.weekend ? d.rueck : [...d.rueck.slice(0, 5), false, false];
    attempt(() => setPlan(pid, hin, rueck, rhythm)).then((ok) => { if (ok) { draft.pid = null; toast('Gespeichert – gilt ab heute', 'ok'); onSaved?.(); } });
  };
  const grid = h('div', { class: `days days-${n}` },
    h('span', {}), WD.slice(0, n).map((x) => h('span', { class: 'days-head' }, x)),
    dirs.map((dir) => [
      h('span', { class: 'days-label' }, dir === 'hin' ? 'Hin' : 'Zurück'),
      WD.slice(0, n).map((x, i) => h('button', {
        type: 'button', class: `day-btn ${d[dir][i] ? 'on' : ''}`, 'aria-pressed': String(d[dir][i]), 'aria-label': `${x} ${dir === 'hin' ? 'hin' : 'zurück'}`,
        onclick: () => { d[dir][i] = !d[dir][i]; redraw(); },
      }, d[dir][i] ? icon('check', { size: 15 }) : '')),
    ]));
  const weekPicker = () => h('div', { class: 'week-chips' }, Array.from({ length: 20 }, (_, k) => addDays(thisWeek, k * 7)).map((mon) => {
    const free = weekDates(mon).slice(0, 5).every((date) => m.holiday(date));
    const on = d.weeks.has(mon);
    return h('button', { type: 'button', class: `week-chip ${on ? 'on' : ''} ${free ? 'free' : ''}`, onclick: () => { on ? d.weeks.delete(mon) : d.weeks.add(mon); redraw(); } },
      h('strong', {}, `KW ${isoWeek(mon).week}`), h('small', {}, free ? 'frei' : fmtDate(mon)));
  }));
  return h('div', { class: 'stack' },
    seg([['always', 'Jede Woche'], ['weeks', 'Bestimmte Wochen'], ['flex', 'Nach Absprache']], d.mode, (v) => { d.mode = v; redraw(); }),
    d.mode === 'flex' ? note('Kein fester Plan – jede Fahrt wird einzeln eingetragen.') : [
      d.mode === 'weeks' ? [
        seg([['every', 'Jede 2. Woche'], ['pick', 'Wochen wählen']], d.wopt, (v) => { d.wopt = v; redraw(); }),
        d.wopt === 'every'
          ? seg([['this', `ab dieser Woche`], ['next', 'ab nächster']], d.startNext ? 'next' : 'this', (v) => { d.startNext = v === 'next'; redraw(); })
          : weekPicker(),
      ] : null,
      grid,
      list(switchRow({ title: 'Auch am Wochenende', checked: d.weekend, onChange: (v) => { d.weekend = v; redraw(); } })),
    ],
    btn(saveLabel, { kind: 'primary', full: true, onClick: save }));
}

registerSheet('rhythm', ({ pid }) => {
  const p = personById(pid);
  if (!p) return null;
  return sheet({ title: pid === me() ? 'Mein Rhythmus' : `Rhythmus von ${p.name}`, sub: 'Gilt ab heute. In Ferien und an Feiertagen fährt nach Plan niemand.', body: rhythmEditor(pid, { onSaved: closeSheet }) });
});

// ---------- Abwesend ----------

const abs = { pid: null, reason: 'vacation', from: '', until: '' };
// Fenster ohne Speichern geschlossen: beim nächsten Öffnen wieder der echte Stand
document.addEventListener('sheet-closed', () => { draft.pid = null; abs.pid = null; });

/** Abwesenheiten ansehen und eintragen (für Fenster und eingebettet). */
export function absenceEditor(pid, { onSaved } = {}) {
  if (abs.pid !== pid) Object.assign(abs, { pid, reason: 'vacation', from: todayIso(), until: '' });
  const p = personById(pid);
  const mine = pid === me();
  const redraw = () => update(() => {});
  const existing = absencesOf(p);
  const isDriver = model().dayInfo(abs.from || todayIso()).regular === pid;
  return h('div', { class: 'stack' },
    existing.length ? list(...existing.map((a) => row({
      title: REASONS[a.reason] || 'Abwesend', sub: span(a.from, a.until),
      trail: (a.src === 'profile' && mine && inGroup()) || (a.src !== 'profile' && isAdmin())
        ? h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': 'Löschen', onclick: () => attempt(() => removeAbsence(pid, a.id)) }, icon('trash-2', { size: 16 })) : null,
    }))) : null,
    seg([['vacation', 'Urlaub'], ['other', 'Anderer Grund']], abs.reason, (v) => { abs.reason = v; redraw(); }),
    h('div', { class: 'two' },
      field('Von', h('input', { type: 'date', value: abs.from, onchange: (e) => { abs.from = e.target.value; if (abs.until && abs.until < abs.from) abs.until = abs.from; redraw(); } })),
      field('Bis', h('input', { type: 'date', value: abs.until, min: abs.from, onchange: (e) => { abs.until = e.target.value; redraw(); } }))),
    note(isDriver ? 'Als Fahrer: An diesen Tagen fallen die Fahrten aus – wer fahren kann, wird gefragt.' : `An diesen Tagen ${mine ? 'wirst du' : `wird ${p?.name}`} nicht abgeholt und ${mine ? 'zahlst' : 'zahlt'} nichts.`),
    btn('Eintragen', { kind: 'primary', full: true, onClick: () => attempt(() => addAbsence(pid, { from: abs.from, until: abs.until || abs.from, reason: abs.reason })).then((ok) => { if (ok) { abs.pid = null; toast('Eingetragen', 'ok'); onSaved?.(); } }) }));
}

registerSheet('absence', ({ pid }) => {
  const p = personById(pid);
  if (!p) return null;
  return sheet({ title: pid === me() ? 'Abwesend' : `${p.name} abwesend`, sub: 'Urlaub, Praktikum oder etwas anderes', body: absenceEditor(pid, { onSaved: closeSheet }) });
});

