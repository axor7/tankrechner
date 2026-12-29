// Bereich „Woche“: jeder Tag eine Straße, jede Person ein Kreis darauf. Tippen trägt ein oder aus,
// darunter steht, was jeder Tag kostet. Durch die Wochen geht es mit den Pfeilen oder durch Wischen.
import { state, update, rerender, model, personById, activePersons, todayIso } from '../state.js';
import { addDays, mondayOf, weekdayIndex, isoWeek } from '../calc.js';
import { absenceOn } from '../model.js';
import { weekSummary } from '../dayroute.js';
import { isAdmin } from '../account.js';
import { me, setDay } from '../actions.js';
import { dirsNow, dirsOn, debtItems } from '../derived.js';
import { h, icon, row, note, roundBtn, initials, personColor, openSheet, attempt } from '../kit.js';
import { rhythmText, absenceText, longDay, weekdayShort, nextRideDate, REASONS } from '../plan.js';
import { fmtEuro } from '../ui.js';
import { swipePages } from '../swipe.js';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const day = (iso) => Number(iso.slice(8, 10));
const month = (iso) => MONTHS[Number(iso.slice(5, 7)) - 1];
/** „11. bis 15. Januar“, „28. Dezember bis 3. Januar“ */
export const rangeText = (from, to) => `${day(from)}.${month(from) === month(to) ? '' : ` ${month(from)}`} bis ${day(to)}. ${month(to)}`;

/** „Diese Woche“, „Nächste Woche“, „Letzte Woche“ oder die Tage der Woche */
export function weekName(monday, last = addDays(monday, 6)) {
  const t = mondayOf(todayIso());
  if (monday === t) return 'Diese Woche';
  if (monday === addDays(t, 7)) return 'Nächste Woche';
  if (monday === addDays(t, -7)) return 'Letzte Woche';
  return rangeText(monday, last);
}

/** Welche Woche wird gezeigt? Am Wochenende beginnt man mit der nächsten. */
function shownWeek() {
  const t = todayIso();
  const base = mondayOf(t);
  const sel = state.ui.week;
  if (sel?.on === t) return sel.monday; // Auswahl gilt nur für heute, morgen zeigt sich wieder die laufende Woche
  return weekdayIndex(t) >= 5 ? addDays(base, 7) : base;
}

/** Ein Kreis auf der Straße des Tages. */
function cell(p, d, today, mine, admin) {
  const dirs = dirsOn(d.date);
  const on = dirs.map((dir) => !!d.info.riders[dir]?.includes(p.id));
  const n = on.filter(Boolean).length;
  const wheel = dirs.some((dir) => d.info.driver[dir] === p.id);
  const away = !n && absenceOn(personById(p.id), d.date);
  const can = (admin || p.id === mine) && !d.info.off;
  const past = d.date < today;
  const status = n === dirs.length ? (wheel ? 'fährt' : 'dabei') : n ? (on[0] ? 'nur hin' : 'nur zurück') : away ? REASONS[away.reason] || 'abwesend' : 'nicht dabei';
  const cls = n === dirs.length ? 'full' : n ? (on[0] ? 'half' : 'half back') : away ? 'away' : 'none';
  const content = wheel ? icon('steering-wheel', { size: 28 }) : n === dirs.length ? initials(p.name) : away ? icon('palm-tree', { size: 20 }) : '';
  const toggle = () => attempt(() => setDay(p.id, d.date, Object.fromEntries(dirs.map((dir) => [dir, !n]))));
  return h('button', {
    type: 'button', class: 'wk-cell', 'aria-label': `${p.id === mine ? 'Du' : p.name}, ${longDay(d.date)}: ${status}`, 'aria-pressed': String(n > 0), disabled: !can && !past,
    // Vergangenes ändert die Abrechnung: nicht mit einem Tipp, sondern auf der Seite des Tages
    onclick: () => (past || !can ? openSheet('day', { date: d.date }) : toggle()),
  }, h('span', { class: `wk-dot ${cls}`, style: { '--pc': personColor(p.id) } }, content));
}

function column(d, people, { today, now, mine, admin }) {
  const dirs = dirsOn(d.date);
  const any = dirs.some((dir) => d.info.riders[dir]?.length);
  const share = dirs.reduce((a, dir) => a + (d.trips[dir]?.result.shares[mine] || 0), 0);
  const noDriver = any && d.date >= today && dirs.some((dir) => d.info.riders[dir]?.length && !d.info.driver[dir]);
  const free = !any && (d.info.off || d.info.free);
  const foot = noDriver ? 'Fahrer?' : share > 0.004 ? share.toFixed(2).replace('.', ',') : free ? 'frei' : '–';
  return h('section', { class: `wk-day ${d.date === now ? 'is-now' : ''} ${d.date < today ? 'is-past' : ''} ${free ? 'is-free' : ''}` },
    h('button', { type: 'button', class: 'wk-head', 'aria-label': `${longDay(d.date)} öffnen`, onclick: () => openSheet('day', { date: d.date }) }, h('span', {}, weekdayShort(d.date)), h('strong', {}, String(day(d.date)))),
    h('div', { class: 'wk-lane' }, people.map((p) => cell(p, d, today, mine, admin))),
    h('button', { type: 'button', class: `wk-foot ${noDriver ? 'warn' : ''}`, title: free ? d.info.free?.name || 'Freier Tag' : null, tabindex: '-1', 'aria-hidden': noDriver ? null : 'true', onclick: () => openSheet(share > 0.004 && !noDriver ? 'costs' : 'day', { date: d.date }) }, foot));
}

/** Stand der Zahlungen einer vergangenen Woche aus meiner Sicht. */
function paidText(monday, mine) {
  const items = debtItems().filter((d) => d.week === monday && (d.from === mine || d.to === mine));
  if (!items.length) return null;
  const open = items.reduce((a, d) => a + d.open, 0);
  return open > 0.004 ? `${fmtEuro(open)} noch offen` : open < -0.004 ? `${fmtEuro(-open)} zu viel bezahlt` : 'alles bezahlt';
}

const showWeek = (monday, opts) => update((s) => { s.ui.week = { on: todayIso(), monday }; }, opts);

export function renderWeek(el) {
  const monday = shownWeek();
  const weekAt = (k) => addDays(monday, 7 * k);
  el.append(h('section', { class: 'week' }, swipePages(weekPage(monday), (k) => weekPage(weekAt(k)), {
    choose: (k) => showWeek(weekAt(k), { render: false }),
    done: rerender,
  })));
}

function weekPage(monday) {
  const mine = me();
  const admin = isAdmin();
  const today = todayIso();
  const w = weekSummary(monday, mine);
  const weekend = w.days.slice(5).some((d) => dirsOn(d.date).some((dir) => d.info.riders[dir]?.length));
  const days = weekend ? w.days : w.days.slice(0, 5);
  const riding = new Set(w.days.flatMap((d) => dirsOn(d.date).flatMap((dir) => d.info.riders[dir] || [])));
  // Ich zuerst, dann die anderen; Entfernte nur in Wochen, in denen sie noch mitgefahren sind
  const people = [...activePersons(), ...model().persons.filter((p) => p.archived && riding.has(p.id))].sort((a, b) => (b.id === mine) - (a.id === mine));
  const move = (n) => showWeek(addDays(monday, 7 * n));
  const now = mondayOf(today);
  const p = personById(mine);
  const paid = monday < now ? paidText(monday, mine) : null;
  const freeName = w.days.slice(0, 5).map((d) => d.info.free?.name).find(Boolean);
  const title = weekName(monday, days.at(-1).date);
  const named = title !== rangeText(monday, days.at(-1).date);

  return h('div', { class: 'week-page' },
    h('div', { class: 'week-head' },
      h('div', {}, h('h1', { class: named ? '' : 'long' }, title), h('p', {}, `${named ? `${rangeText(monday, days.at(-1).date)}, ` : ''}KW ${isoWeek(monday).week}`)),
      h('div', { class: 'week-move' }, roundBtn('chevron-left', 'Vorige Woche', () => move(-1)), roundBtn('chevron-right', 'Nächste Woche', () => move(1)))),
    h('div', { class: `wk-grid ${days.length > 5 ? 'seven' : ''}` },
      h('div', { class: 'wk-names', 'aria-hidden': 'true' }, people.map((x) => h('span', { class: 'wk-name' }, x.id === mine ? 'Du' : x.name)), h('span', { class: 'wk-foot-name' }, 'Dein Teil in €')),
      h('div', { class: 'wk-days' }, days.map((d) => column(d, people, { today, now: nextRideDate(mine) || today, mine, admin })))),
    freeName ? note(`${freeName}: Nach Plan fährt da niemand. Tippen trägt trotzdem jemanden ein.`)
      : note(`${admin ? 'Tippen trägt jemanden ein oder aus.' : 'Tippen in deiner Zeile trägt dich ein oder aus.'}${dirsNow().length > 1 ? ' Ein halber Kreis fährt nur hin oder nur zurück mit.' : ''}`),
    h('div', { class: 'week-sum' }, h('span', {}, h('span', {}, monday > now ? 'Dein Sprit, voraussichtlich' : monday === now ? 'Dein Sprit diese Woche' : 'Dein Sprit in der Woche'), paid ? h('small', {}, paid) : null), h('strong', {}, fmtEuro(w.share))),
    p ? h('div', { class: 'list week-list' },
      row({ lead: icon('palm-tree', { size: 24 }), title: 'Länger weg', sub: absenceText(p) || 'Tage auf einmal austragen', onClick: () => openSheet('absence', { pid: mine }) }),
      row({ lead: icon('repeat', { size: 24 }), title: 'Dein Rhythmus', sub: rhythmText(p), onClick: () => openSheet('rhythm', { pid: mine }) })) : null);
}
