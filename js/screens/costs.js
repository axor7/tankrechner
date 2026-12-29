// Seite „Wer zahlt was?“: die Kosten einer Fahrt als Fläche. Jedes Streckenstück wird unter denen geteilt, die dort
// im Auto sitzen – je mehr mitfahren, desto dünner der Streifen.
import { state, personById, todayIso } from '../state.js';
import { FUELS } from '../calc.js';
import { dayTrip } from '../dayroute.js';
import { me } from '../actions.js';
import { dirsOn, tripResult } from '../derived.js';
import { h, row, seg, note, avatar, personColor, registerSheet, openSheet, sheet } from '../kit.js';
import { costArea, ring } from '../road.js';
import { nameOf, longDay } from '../plan.js';
import { fmtEuro, fmtPrice } from '../ui.js';

const dec = (v, d = 1) => Number(v || 0).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: d });

/** Personen über der Fläche: jede dort, wo sie ein- bzw. aussteigt (mit Mindestabstand, damit nichts überlappt). */
function strip(marks, width) {
  const size = 32;
  let last = -Infinity;
  const xs = marks.map(({ x }) => { last = Math.max(x * width - size / 2, last + size + 2, 0); return last; });
  // Von rechts zurückschieben, falls es am Ziel eng wird
  let limit = width - 40 - size;
  for (let i = xs.length - 1; i >= 0; i--) { xs[i] = Math.min(xs[i], limit); limit = xs[i] - size - 2; }
  return h('div', { class: 'cost-strip', 'aria-hidden': 'true' }, h('span', { class: 'cost-lane' }),
    marks.map((m, i) => h('span', { style: { left: `${(Math.max(0, xs[i]) / width) * 100}%` } }, avatar(m.pid, size, { cls: 'white-ring' }))),
    h('span', { class: 'cost-goal' }, ring(36)));
}

registerSheet('costs', ({ date, dir: wanted }) => {
  const mine = me();
  const dirs = dirsOn(date).filter((d) => tripResult(date, d));
  if (!dirs.length) return null;
  const dir = dirs.includes(wanted) ? wanted : dirs[0];
  const { trip, result } = tripResult(date, dir);
  const dt = dayTrip(date, dir);
  const split = trip.snap.split || state.split;
  const equal = split.mode === 'equal';
  const rider = (pid) => ({ id: pid, color: personColor(pid) });

  // Reihenfolge der Streifen: Fahrer zuerst, dann in der Reihenfolge des Ein- bzw. Aussteigens
  const order = [trip.driver];
  for (const s of dt.stops) for (const p of s.people || []) if (!order.includes(p)) order.push(p);
  for (const p of Object.keys(result.shares)) if (!order.includes(p)) order.push(p);
  if (dir === 'rueck') order.splice(1, order.length, ...order.slice(1).reverse());
  const sorted = (ids) => order.filter((p) => ids.includes(p));

  const legs = equal || !result.legs.some((l) => l.cost > 0)
    ? [{ cost: result.total || 1, payers: sorted(Object.keys(result.shares)).map(rider) }]
    : result.legs.filter((l) => l.cost > 0).map((l) => ({ cost: l.cost, payers: sorted(l.payers).map(rider) }));
  const people = sorted(Object.keys(result.shares));

  // Wo steht wer auf der Straße? Anteil der Strecke bis zu seinem Halt
  const marks = [];
  let done = 0;
  const all = result.legs.reduce((a, l) => a + l.km, 0) || 1;
  dt.stops.forEach((s, i) => {
    for (const p of s.people || []) if (!marks.some((m) => m.pid === p)) marks.push({ pid: p, x: done / all });
    done += result.legs[i]?.km || 0;
  });
  const townOf = (pid) => dt.stops.find((s) => s.people?.includes(pid))?.town;
  const car = dt.car;
  const width = Math.min(window.innerWidth, 560) - 40;
  return sheet({
    title: equal ? 'Alle zahlen gleich viel' : dir === 'hin' ? 'Jeder zahlt ab seinem Halt' : 'Jeder zahlt bis zu seinem Halt',
    sub: longDay(date),
    body: [
      dirs.length > 1 ? seg([['hin', 'Hinfahrt'], ['rueck', 'Rückfahrt']], dir, (v) => openSheet('costs', { date, dir: v })) : null,
      h('div', { class: 'cost-picture' }, dir === 'hin' && marks.length && !equal ? strip(marks, width) : null,
        costArea(legs, { width, height: 180, label: `Kosten der ${dir === 'hin' ? 'Hinfahrt' : 'Rückfahrt'}: ${people.map((p) => `${nameOf(p)} ${fmtEuro(result.shares[p])}`).join(', ')}` }),
        equal ? null : note(people.length > 1 ? 'Je mehr Leute im Auto sitzen, desto dünner wird jeder Streifen.' : 'Auf dieser Fahrt sitzt nur eine Person im Auto.')),
      h('div', { class: 'list' }, people.map((pid) => row({
        lead: avatar(pid, 44),
        title: `${pid === mine ? 'Du' : nameOf(pid)}${townOf(pid) ? `, ${pid === trip.driver || dir === 'hin' ? 'ab' : 'bis'} ${pid === trip.driver && dir === 'rueck' ? dt.stops[0].town : townOf(pid)}` : ''}`,
        sub: pid === trip.driver ? 'am Steuer' : null,
        value: h('strong', { class: 'amount' }, fmtEuro(result.shares[pid])),
      }))),
      h('div', { class: 'total-line' }, h('span', {}, dir === 'hin' ? 'Hinfahrt insgesamt' : 'Rückfahrt insgesamt'), h('strong', {}, fmtEuro(result.total))),
      note(`${dt.estimated ? 'Ungefähr ' : ''}${dec(result.km, 0)} km ${car.own && car.name ? `mit „${car.name}“ (${dec(car.consumption)} l auf 100 km)` : `bei ${dec(car.consumption)} l auf 100 km`}, ${FUELS[car.fuel]?.label || 'Sprit'} für ${fmtPrice(car.price)} pro Liter${result.extraCost > 0.004 ? `, dazu ${dec(car.extraPerKm)} ct/km Verschleiß` : ''}.`),
      h('div', { class: 'list' },
        row({ title: 'Karte und Ablauf', sub: date < todayIso() ? 'Wer dabei war und welche Strecke ihr gefahren seid' : 'Wer mitfährt und welche Strecke ihr fahrt', onClick: () => openSheet('day', { date, dir }) })),
      personById(trip.driver) && split.driverPays === false ? note(`${nameOf(trip.driver)} fährt und zahlt deshalb nichts.`) : null,
    ],
  });
});

