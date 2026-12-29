// Seite „Was kostet die Fahrt?“ (Plus-Knopf und Startbild): eine Fahrt außer der Reihe – Ausflug, Ikea, Flughafen.
// Nur zum Ausrechnen, an der Abrechnung ändert sich nichts. Eingaben bleiben auf diesem Gerät.
import { state, update, rerender, personById, priceForFuel } from '../state.js';
import { carOf } from '../model.js';
import { FUELS, singleTripCost } from '../calc.js';
import { fetchRoute } from '../api.js';
import { me } from '../actions.js';
import { addressInput } from '../address.js';
import { h, icon, row, list, field, btn, section, registerSheet, openSheet, sheet, shareText } from '../kit.js';
import { ring } from '../road.js';
import { shortLabel } from '../plan.js';
import { fmtEuro, fmtKm, fmtL, fmtDuration, fmtPrice } from '../ui.js';

// extra: Nebenkosten einrechnen (null = wie in der Gruppe) · extraPerKm: eigener Wert in ct/km (null = Wert des Autos)
// recent: zuletzt ausgerechnete Ziele (zum schnellen Wiederholen)
const blank = () => ({ start: null, dest: null, stops: [], roundTrip: false, people: 1, consumption: null, price: null, extra: null, extraPerKm: null, edit: false, recent: [] });
const get = () => ({ ...blank(), ...(state.ui.single || {}) });
const set = (fn) => update((s) => { s.ui.single = { ...blank(), ...(s.ui.single || {}) }; fn(s.ui.single); });

/** Mein Auto (sonst das der Gruppe) – damit rechnet die Einzelfahrt. */
const myCar = () => carOf(personById(me()), state) || { ...state.car, consumption: Number(state.car?.consumption) || 0 };

const myAddress = () => {
  const p = personById(me()) || personById(state.defaultDriver);
  return p?.address?.lat != null ? p.address : null;
};
const startPoint = (sg) => (sg.start?.lat != null ? sg.start : myAddress());
const points = (sg) => [startPoint(sg), ...sg.stops.filter((x) => x?.lat != null), sg.dest].filter((x) => x?.lat != null);
const keyOf = (pts) => pts.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';');
const place = (a) => shortLabel(a?.label) || 'Ziel';

let result = null; // { key, loading, error, distance, duration }
async function ensureRoute(sg) {
  const pts = points(sg);
  if (!sg.dest?.lat || pts.length < 2) { result = null; return; }
  const key = keyOf(pts);
  if (result?.key === key) return;
  result = { key, loading: true };
  try {
    const [r] = await fetchRoute(pts);
    if (result?.key === key) result = { key, ...r };
    // Ziel merken (höchstens 4, neuestes zuerst)
    set((s) => {
      const d = { label: sg.dest.label, lat: sg.dest.lat, lng: sg.dest.lng };
      s.recent = [d, ...(s.recent || []).filter((x) => keyOf([x]) !== keyOf([d]))].slice(0, 4);
    });
  } catch (e) {
    if (result?.key === key) result = { key, error: true };
    rerender();
  }
}

/** Seite öffnen. */
export const openTripCalc = () => openSheet('calc');

/** Strecke als Straße: Von, Zwischenhalte, Nach. */
function routeInputs(sg) {
  const start = startPoint(sg);
  const point = (kind, label, input, extra) => h('div', { class: `tp-row ${kind}` },
    h('span', { class: 'tp-mark' }, kind === 'to' ? ring(52) : h('i')), h('div', { class: 'tp-field' }, h('span', { class: 'field-label' }, label), input), extra || null);
  const removeStop = (k) => h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Zwischenhalt ${k + 1} entfernen`, onclick: () => set((s) => { s.stops.splice(k, 1); }) }, icon('x', { size: 22 }));
  return h('div', { class: 'tp' },
    point('from', 'Von', addressInput({ value: start, placeholder: 'Wo geht es los?', allowLocate: true, focusKey: 'calc-start', onSelect: (a) => a && set((s) => { s.start = a; }) })),
    ...sg.stops.map((stop, k) => point('via', sg.stops.length > 1 ? `Zwischenhalt ${k + 1}` : 'Zwischenhalt', addressInput({ value: stop, placeholder: 'Wo wollt ihr halten?', near: start, focusKey: `calc-stop-${k}`, onSelect: (a) => a && set((s) => { s.stops[k] = a; }) }), removeStop(k))),
    sg.stops.length < 3 ? h('button', { type: 'button', class: 'tp-row add', onclick: () => set((s) => { s.stops.push(null); }) }, h('span', { class: 'tp-mark' }, icon('plus', { size: 22 })), h('span', {}, 'Zwischenhalt')) : null,
    point('to', 'Nach', addressInput({ value: sg.dest, placeholder: 'z. B. Flughafen Frankfurt', near: start, focusKey: 'calc-dest', onSelect: (a) => a && set((s) => { s.dest = a; }) }),
      sg.dest ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Start und Ziel tauschen', title: 'Tauschen', onclick: () => set((s) => { const a = startPoint(s); s.start = s.dest; s.dest = a; s.stops.reverse(); }) }, icon('arrow-up-down', { size: 22 })) : null));
}

/** Zuletzt benutzte Ziele als Chips (nur solange noch kein Ziel gewählt ist). */
function recentChips(sg) {
  const from = startPoint(sg);
  const list2 = (sg.recent || []).filter((r) => r?.lat != null && !(from && keyOf([r]) === keyOf([from]))); // nicht dahin, wo man schon ist
  if (sg.dest || !list2.length) return null;
  return h('div', { class: 'chips' },
    h('span', { class: 'field-label' }, 'Zuletzt'),
    ...list2.map((r) => h('button', { type: 'button', class: 'chip', onclick: () => set((s) => { s.dest = r; }) }, place(r))));
}

/** Blaues Feld unten: der Betrag je Person und „Teilen“. */
function resultBox(sg, r, start) {
  const fuel = FUELS[myCar().fuel]?.label || '';
  const via = sg.stops.filter((x) => x?.lat != null).length;
  const shareMsg = [
    `🚗 ${place(start)} → ${place(sg.dest)}${via ? ` (mit ${via} ${via > 1 ? 'Zwischenhalten' : 'Zwischenhalt'})` : ''}${sg.roundTrip ? ' und zurück' : ''}`,
    `${fmtKm(r.km)} · ${fmtDuration(r.minutes * 60)} · ${fmtL(r.liters)} ${fuel}`,
    r.extra > 0 ? `Sprit ${fmtEuro(r.fuel)} + Verschleiß ${fmtEuro(r.extra)} = *${fmtEuro(r.total)}*` : `Sprit: *${fmtEuro(r.total)}*`,
    r.people > 1 ? `Pro Person (${r.people}): *${fmtEuro(r.perPerson)}*` : null,
  ].filter(Boolean).join('\n');
  const facts = [r.people > 1 ? `${fmtEuro(r.total)} insgesamt` : null, r.extra > 0 ? `davon ${fmtEuro(r.extra)} Verschleiß` : null, `${Math.round(r.km)} km`, fmtDuration(r.minutes * 60), `${String(Math.round(r.liters * 10) / 10).replace('.', ',')} Liter ${fuel}`].filter(Boolean);
  return h('div', { class: 'calc-result' },
    h('p', { class: 'cr-label' }, r.people > 1 ? 'Für jeden' : sg.roundTrip ? 'Hin und zurück' : 'Die ganze Fahrt'),
    h('p', { class: 'cr-amount' }, fmtEuro(r.people > 1 ? r.perPerson : r.total)),
    h('p', { class: 'cr-facts' }, facts.join(', ')),
    btn('Teilen', { kind: 'yellow', full: true, ic: 'share', onClick: () => shareText({ title: 'Fahrtkosten', text: shareMsg }) }));
}

registerSheet('calc', () => {
  const sg = get();
  ensureRoute(sg);
  const start = startPoint(sg);
  const car = myCar();
  const consumption = sg.consumption ?? (Number(car.consumption) || 0);
  const price = sg.price ?? (Number(car.price) > 0 ? Number(car.price) : priceForFuel(car.fuel));
  const extraPerKm = sg.extraPerKm ?? (Number(car.extraPerKm) || 0);
  const withExtra = extraPerKm > 0 && (sg.extra ?? state.split?.includeExtra !== false);
  const r = result && !result.loading && !result.error ? singleTripCost({
    km: result.distance / 1000, minutes: result.duration / 60, consumption, price,
    extraPerKm, includeExtra: withExtra, roundTrip: sg.roundTrip, people: sg.people,
  }) : null;
  const num = (v, step, onChange) => h('input', { type: 'number', min: 0, step, inputmode: 'decimal', value: v, onchange: (e) => e.target.value !== '' && onChange(Number(e.target.value.replace(',', '.'))) });
  const pill = (label, on, onClick) => h('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), onclick: onClick }, label);
  const dec = (v) => String(v).replace('.', ',');
  const maxPeople = Math.max(6, sg.people);
  const box = !sg.dest ? null
    : !result || result.loading ? h('div', { class: 'calc-result is-wait' }, h('p', { class: 'cr-label' }, 'Strecke wird berechnet …'))
      : result.error ? h('div', { class: 'calc-result is-wait' }, h('p', { class: 'cr-label' }, 'Strecke nicht gefunden'), h('p', { class: 'cr-facts' }, 'Bitte prüfe Start und Ziel.'))
        : resultBox(sg, r, start);
  return sheet({
    tone: 'sky', title: 'Was kostet die Fahrt?',
    body: [
      routeInputs(sg),
      recentChips(sg),
      section('Wie viele sitzen im Auto?', h('div', { class: 'count-pills', role: 'radiogroup', 'aria-label': 'Personen im Auto' },
        Array.from({ length: maxPeople }, (_, i) => i + 1).map((n) => h('button', { type: 'button', role: 'radio', class: n <= sg.people ? 'on' : '', 'aria-checked': String(n === sg.people), 'aria-label': `${n} ${n === 1 ? 'Person' : 'Personen'}`, onclick: () => set((s) => { s.people = n; }) }, String(n))),
        maxPeople < 9 ? h('button', { type: 'button', 'aria-label': 'Mehr Personen', onclick: () => set((s) => { s.people = maxPeople + 1; }) }, '+') : null)),
      h('div', { class: 'pills light' },
        pill('Hin und zurück', sg.roundTrip, () => set((s) => { s.roundTrip = !s.roundTrip; })),
        extraPerKm > 0 ? pill('Mit Verschleiß', withExtra, () => set((s) => { s.extra = !withExtra; })) : null),
      list(row({ title: 'Verbrauch und Preis', sub: `${dec(consumption)} l auf 100 km, ${fmtPrice(price)} pro Liter${withExtra ? `, ${dec(extraPerKm)} ct/km Verschleiß` : ''}`, chevron: false,
        trail: icon(sg.edit ? 'chevron-down' : 'chevron-right', { size: 20 }), onClick: () => set((s) => { s.edit = !s.edit; }) })),
      sg.edit ? h('div', { class: 'stack' },
        h('div', { class: 'two' },
          field('Liter auf 100 km', num(consumption, 0.1, (v) => set((s) => { s.consumption = v; }))),
          field('Euro pro Liter', num(Math.round(price * 1000) / 1000, 0.001, (v) => set((s) => { s.price = v; })))),
        field('Verschleiß in Cent pro km', num(extraPerKm, 0.5, (v) => set((s) => { s.extraPerKm = v; if (v > 0 && s.extra == null) s.extra = true; })), 'Gilt nur für diese Rechnung.')) : null,
      sg.dest ? btn('Neue Fahrt', { kind: 'plain', full: true, onClick: () => set((s) => { s.dest = null; s.stops = []; s.start = null; }) }) : null,
    ],
    foot: box,
  });
});
