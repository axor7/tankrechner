// Der Plus-Knopf: „Was gibt’s?“ mit den vier Dingen, die man im Alltag einträgt.
// Dazu die Seiten „Ich kann nicht“ (absagen) und „Extrafahrt“ (ein Tag außer der Reihe).
import { update, rerender, model, personById, activePersons, todayIso } from '../state.js';
import { addDays, fmtTime, weekdayIndex } from '../calc.js';
import { absenceOn } from '../model.js';
import { isAdmin, inGroup } from '../account.js';
import { me, setDay, setDriver, volunteerDrive } from '../actions.js';
import { dirsNow, myBalance } from '../derived.js';
import { h, icon, btn, seg, note, field, avatar, registerSheet, onLeave, openSheet, closeSheet, sheet, attempt, toast } from '../kit.js';
import { landscape } from '../road.js';
import { nameOf, nextRideDate, longDay, timedStops } from '../plan.js';
import { joinNames } from '../ui.js';
import { openTripCalc } from './tripcalc.js';

const relWhen = (date) => (date === todayIso() ? 'heute' : date === addDays(todayIso(), 1) ? 'morgen' : `am ${longDay(date).split(',')[0]}`);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** Zu einem der Bereiche wechseln (und alles schließen). */
export function goTo(screen) {
  closeSheet();
  update((s) => { s.ui.screen = screen; });
}

// ---------- Was gibt’s? ----------

const tile = (ic, title, sub, cls, onClick) => h('button', { type: 'button', class: `tile-btn ${cls}`, onclick: onClick },
  icon(ic, { size: 34 }), h('span', {}, h('strong', {}, title), h('span', {}, sub)));

registerSheet('add', () => {
  const mine = me();
  const next = nextRideDate(mine);
  const bal = mine ? myBalance(mine) : { oweTotal: 0, getTotal: 0 };
  const pays = bal.oweTotal > bal.getTotal;
  return sheet({
    kind: 'bottom', title: 'Was gibt’s?',
    body: h('div', { class: 'tile-grid' },
      tile('calendar-x', 'Ich kann nicht', 'Ein Tag oder länger', 'blue', () => (next ? openSheet('cancel', { date: next }) : openSheet('absence', { pid: mine }))),
      tile('car', 'Extrafahrt', 'Außer der Reihe', '', () => openSheet('extra')),
      tile('calculator', 'Kosten ausrechnen', 'Für jede Fahrt', 'yellow', openTripCalc),
      tile('hand-coins', pays ? 'Bezahlen' : 'Geld bekommen', pays ? 'Deinen Teil abgeben' : 'Zahlung abhaken', '', () => goTo('money'))),
  });
});

// ---------- Ich kann nicht ----------

const off = { date: null, pick: 'all', done: false, before: null };

/** Was passiert, wenn ich absage? Ehrlich und konkret, je nachdem ob ich fahre oder mitfahre. */
function consequence(date, dirs, mine) {
  const m = model();
  const info = m.dayInfo(date);
  if (off.pick === 'longer') return { text: 'Im nächsten Schritt wählst du die Tage. In dieser Zeit wirst du nicht eingeplant und zahlst nichts.', who: [] };
  const drives = dirs.filter((d) => info.driver[d] === mine);
  const oneWay = dirs.length === 1 && dirsNow().length > 1;
  const ride = !oneWay ? 'Fahrt' : dirs[0] === 'hin' ? 'Hinfahrt' : 'Rückfahrt';
  const time = oneWay ? `${relWhen(date)} auf der ${ride}` : relWhen(date);
  if (!drives.length) {
    const driver = info.driver[dirs[0]] || info.regular;
    return { text: `${driver && driver !== mine && inGroup() ? `${nameOf(driver)} sieht das sofort in der App. ` : ''}Du wirst ${time} nicht eingeplant und zahlst dafür nichts.`, who: driver && driver !== mine ? [driver] : [] };
  }
  const others = [...new Set(drives.flatMap((d) => info.riders[d] || []))].filter((p) => p !== mine);
  if (!others.length) return { text: `Außer dir fährt ${time} niemand mit. Die ${ride} fällt dann aus.`, who: [] };
  const can = activePersons().filter((p) => p.id !== mine && m.canDrive(p) && !absenceOn(p, date)).map((p) => p.id);
  if (can.length && inGroup()) return { text: `${joinNames(can.map(nameOf))} ${can.length > 1 ? 'werden' : 'wird'} in der App gebeten, ${time} einzuspringen.`, who: can };
  return { text: `Wenn niemand anders übernimmt, fällt die ${ride} ${relWhen(date)} aus. Sag ${joinNames(others.map(nameOf))} am besten Bescheid.`, who: others };
}

registerSheet('cancel', ({ date }) => {
  const mine = me();
  if (!mine || !date) return null;
  if (off.date !== date) Object.assign(off, { date, pick: 'all', done: false, before: null });
  const all = dirsNow();
  const info = model().dayInfo(date);
  const mineDirs = all.filter((d) => info.riders[d]?.includes(mine));

  if (off.done) {
    return sheet({
      kind: 'full', tone: 'night',
      body: h('div', { class: 'done-page' }, landscape(),
        h('div', { class: 'done-main' },
          h('h1', {}, 'Alles klar,', h('br'), off.pick === 'all' ? 'du bist raus.' : 'das ist eingetragen.'),
          h('p', {}, off.pick === 'hin' ? `${cap(relWhen(date))} fährst du nur auf der Rückfahrt mit.` : off.pick === 'rueck' ? `${cap(relWhen(date))} fährst du nur auf der Hinfahrt mit.` : `Am ${longDay(date).replace(', ', ', dem ')}, bist du nicht dabei.`)),
        h('div', { class: 'done-actions' },
          btn('Fertig', { kind: 'yellow', full: true, onClick: closeSheet }),
          btn('Rückgängig', { kind: 'ghost', full: true, onClick: () => attempt(() => { setDay(mine, date, off.before); off.done = false; rerender(); }) }))),
    });
  }

  const start = (d) => { const t = timedStops(date, d)?.stops?.find((s) => s.owners?.includes(mine) || d === 'rueck')?.time; return t != null ? ` um ${fmtTime(t)} Uhr` : ''; };
  const options = [
    ['all', `${cap(relWhen(date))} den ganzen Tag`, longDay(date)],
    ...(mineDirs.length > 1 ? [['hin', 'Nur die Hinfahrt', `Auf der Rückfahrt${start('rueck')} bist du dabei`], ['rueck', 'Nur die Rückfahrt', `Auf der Hinfahrt${start('hin')} bist du dabei`]] : []),
    ['longer', 'Länger weg', 'Urlaub, Praktikum oder etwas anderes'],
  ];
  if (!options.some(([k]) => k === off.pick)) off.pick = 'all';
  const dirs = off.pick === 'hin' || off.pick === 'rueck' ? [off.pick] : all;
  const then = consequence(date, dirs, mine);
  const save = () => {
    if (off.pick === 'longer') { openSheet('absence', { pid: mine }); return; }
    off.before = Object.fromEntries(all.map((d) => [d, mineDirs.includes(d)]));
    attempt(() => setDay(mine, date, Object.fromEntries(dirs.map((d) => [d, false])))).then((ok) => { if (ok) { off.done = true; rerender(); } });
  };
  return sheet({
    title: 'Wann kannst du nicht?',
    body: [
      h('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'Zeitraum' }, options.map(([k, title, sub]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(k === off.pick), class: `choice ${k === off.pick ? 'on' : ''}`, onclick: () => { off.pick = k; rerender(); },
      }, h('span', { class: 'choice-ring', 'aria-hidden': 'true' }), h('span', {}, h('strong', {}, title), h('span', {}, sub))))),
      h('div', { class: 'then', 'aria-live': 'polite' }, h('h2', {}, 'Was dann passiert'), h('p', {}, then.text),
        then.who.length ? h('span', { class: 'faces' }, then.who.slice(0, 6).map((p) => avatar(p, 44))) : null),
    ],
    foot: btn(off.pick === 'longer' ? 'Tage wählen' : 'Absagen', { kind: 'primary', full: true, onClick: save }),
  });
});
onLeave(['cancel'], () => { off.date = null; });

// ---------- Extrafahrt ----------

const ex = { date: null, way: 'both', who: new Set() };
onLeave(['extra'], () => { ex.date = null; });

/** Der nächste Tag, an dem nach Plan niemand fährt. */
function nextFreeDay() {
  const m = model();
  for (let k = 0; k < 21; k++) {
    const date = addDays(todayIso(), k);
    if (!dirsNow().some((d) => m.dayInfo(date).riders[d]?.length)) return date;
  }
  return addDays(todayIso(), 1);
}

registerSheet('extra', () => {
  const mine = me();
  const admin = isAdmin();
  const m = model();
  if (!ex.date) Object.assign(ex, { date: nextFreeDay(), way: 'both', who: new Set([mine].filter(Boolean)) });
  const all = dirsNow();
  const dirs = all.length < 2 || ex.way === 'both' ? all : [ex.way];
  const info = m.dayInfo(ex.date);
  const people = activePersons().filter((p) => admin || p.id === mine);
  // Am Steuer: wer normalerweise fährt, sonst jemand aus der Runde, der fahren kann
  const drives = ex.who.has(info.regular) ? info.regular : [...ex.who].find((p) => m.canDrive(personById(p))) || null;
  const already = info.driver[dirs[0]];
  const wheel = already || drives;
  const save = () => attempt(() => {
    if (info.off) throw new Error('Dieser Tag ist als freier Tag markiert.');
    for (const p of ex.who) setDay(p, ex.date, Object.fromEntries(dirs.map((d) => [d, true])));
    if (!already && drives && drives !== info.regular) {
      if (drives === mine) volunteerDrive(mine, [ex.date], true);
      else if (admin) for (const d of dirs) setDriver(ex.date, d, drives);
    }
  }).then((ok) => { if (ok) { const date = ex.date; ex.date = null; toast('Eingetragen', 'ok'); closeSheet(); openSheet('day', { date }); } });
  return sheet({
    title: 'Extrafahrt', sub: 'Die gleiche Strecke wie immer, nur an einem Tag außer der Reihe.',
    body: [
      field('Wann?', h('input', { type: 'date', value: ex.date, min: todayIso(), onchange: (e) => { if (e.target.value) { ex.date = e.target.value; rerender(); } } }), longDay(ex.date)),
      all.length > 1 ? seg([['both', 'Hin und zurück'], ['hin', 'Nur hin'], ['rueck', 'Nur zurück']], ex.way, (v) => { ex.way = v; rerender(); }) : null,
      people.length > 1 ? h('section', { class: 'sec' }, h('h2', {}, 'Wer fährt mit?'),
        h('div', { class: 'people-pick' }, people.map((p) => h('button', {
          type: 'button', class: ex.who.has(p.id) ? 'on' : '', 'aria-pressed': String(ex.who.has(p.id)), onclick: () => { ex.who.has(p.id) ? ex.who.delete(p.id) : ex.who.add(p.id); rerender(); },
        }, avatar(p.id, 60), h('span', {}, p.id === mine ? 'Du' : p.name))))) : null,
      note(wheel ? `${wheel === mine ? 'Du fährst' : `${nameOf(wheel)} fährt`}.${weekdayIndex(ex.date) > 4 ? ' Das Wochenende erscheint danach auch unter „Woche“.' : ''}` : 'Es fehlt noch ein Fahrer. Wer fahren kann, wird in der App gefragt.'),
    ],
    foot: btn('Eintragen', { kind: 'primary', full: true, disabled: !ex.who.size, onClick: save }),
  });
});
