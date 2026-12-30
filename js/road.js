// Die Straße: das eine Motiv der App. Fahrten sind eine geschwungene Straße mit Halten, Geld läuft auf Spuren
// zu einer Person, der gelbe Ring aus dem Logo ist immer das Ziel. Hier stehen nur Formen, keine Daten.
import { h } from './ui.js';
import { icon } from './icons.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, props = {}, ...children) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(props)) if (v != null) el.setAttribute(k, v);
  el.append(...children);
  return el;
};

/**
 * Punkte und Pfad der Straße: n Halte abwechselnd links und rechts, dazwischen weite Bögen.
 * left/right: Mitte der Straße links und rechts · top: erster Halt · step: Abstand der Halte nach unten
 */
export function roadPath(n, { left, right, top, step }) {
  const bend = step * 0.97; // fast waagerechte Bögen – so bleibt neben jedem Halt Platz für die Beschriftung
  const points = Array.from({ length: n }, (_, i) => ({ x: i % 2 ? right : left, y: top + i * step }));
  const path = points.map((p, i) => {
    if (!i) return `M${p.x} ${p.y}`;
    const a = points[i - 1];
    return `C${a.x} ${a.y + bend} ${p.x} ${p.y - bend} ${p.x} ${p.y}`;
  }).join(' ');
  return { points, path };
}

/** Abstand der Halte: füllt die freie Höhe, bleibt aber immer lesbar (bei wenigen Halten darf er größer sein). */
export const roadStep = (n, free) => (n > 1 ? Math.max(76, Math.min(n < 4 ? 190 : 124, Math.floor(free / (n - 1)))) : 0);

/** Der gelbe Ring aus dem Logo: immer das Ziel. */
export const ring = (size = 48) => h('span', { class: 'ring-mark', 'aria-hidden': 'true', style: { width: `${size}px`, height: `${size}px`, borderWidth: `${Math.round(size * 0.3)}px` } });

/**
 * Straße mit Halten. stops: [{ mark, time, text, kind: 'me' | 'goal' | 'small' | undefined }]
 * mark: Element (Person, Ring, Symbol) · width: Breite der Fläche · free: Höhe, die gefüllt werden soll
 * car: Nummer des nächsten Halts – dann fährt das Auto gerade dorthin
 */
export function road(stops, { width, free, car = null }) {
  const step = roadStep(stops.length, free);
  const left = Math.round(width * 0.19);
  const right = width - left;
  const top = 34;
  const { points, path } = roadPath(stops.length, { left, right, top, step });
  const height = top + step * (stops.length - 1) + 36;
  const labelWidth = width - left - 62 - 12;
  return h('div', { class: 'road', style: { width: `${width}px`, height: `${height}px` } },
    svg('svg', { 'aria-hidden': 'true', width, height },
      svg('path', { d: path, class: 'road-shadow', transform: 'translate(0 7)' }),
      svg('path', { d: path, class: 'road-lane' }),
      svg('path', { d: path, class: 'road-dash' })),
    points[car - 1] ? h('span', { class: 'road-car', 'aria-hidden': 'true', style: { left: `${(points[car - 1].x + points[car].x) / 2}px`, top: `${(points[car - 1].y + points[car].y) / 2}px` } }, icon('car', { size: 24 })) : null,
    h('ol', {}, stops.map((s, i) => {
      const { x, y } = points[i];
      const onRight = i % 2 === 1;
      return h('li', { class: `stop ${s.kind ? `is-${s.kind}` : ''}` },
        h('span', { class: 'stop-mark', style: { left: `${x}px`, top: `${y}px` } }, s.mark),
        h('span', { class: `stop-label ${onRight ? 'right' : ''}`, style: { top: `${y}px`, width: `${labelWidth}px`, left: onRight ? `${right - 62 - labelWidth}px` : `${left + 62}px` } },
          s.time ? h('span', { class: 'stop-time' }, s.time) : null,
          h('span', { class: 'stop-text' }, s.text)));
    })));
}

/** Angedeutete Landschaft hinter der Straße: wenige große Flächen, funktioniert auf jedem Blau. */
export function landscape({ trees = true } = {}) {
  const tree = ([x, y, r]) => [svg('circle', { cx: x, cy: y, r }), svg('path', { d: `M${x - 1.5} ${y}h3v${Math.round(r * 1.7)}h-3Z` })];
  return svg('svg', { class: 'landscape', 'aria-hidden': 'true', viewBox: '0 0 412 915', preserveAspectRatio: 'xMidYMid slice' },
    svg('path', { class: 'hill-light', d: 'M-20 330C60 270 150 300 210 360S360 420 440 350V640C350 700 270 640 200 600S40 560 -20 610Z' }),
    svg('path', { class: 'hill-dark', d: 'M250 250C310 220 390 240 440 280V470C380 500 330 470 300 420S210 290 250 250Z' }),
    svg('path', { class: 'hill-dark', d: 'M-20 520C50 500 110 540 120 600S70 720 -20 730Z' }),
    svg('path', { class: 'hill-light', d: 'M230 700C290 640 380 650 440 690V930H180C170 850 180 750 230 700Z' }),
    svg('g', { class: 'trees' }, ...(trees ? [[392, 452, 13], [372, 462, 10], [24, 352, 12], [44, 364, 9], [16, 560, 13], [386, 660, 14], [364, 672, 10], [300, 712, 9]] : []).flatMap(tree)));
}

/**
 * Geld-Spuren: links je Person eine Spur, alle laufen zu einer Person rechts.
 * lanes: [{ mark, name, amount, onClick, label }], target: Element der Person rechts
 */
export function moneyLanes(lanes, target, { width, step = 88 }) {
  const n = lanes.length;
  const mx = width - (width < 350 ? 48 : 66);
  const y = (i) => 34 + i * step;
  const my = n === 1 ? y(0) : (y(0) + y(n - 1)) / 2;
  const height = y(n - 1) + 44;
  const bend = Math.max(164, mx - 150); // davor steht der Betrag
  const lane = (i) => `M48 ${y(i)}H${bend}C${mx - 50} ${y(i)} ${mx - 80} ${my} ${mx} ${my}`;
  const dash = (i) => `M${bend + 4} ${y(i)}C${mx - 50} ${y(i)} ${mx - 80} ${my} ${mx - 40} ${my}`;
  return h('div', { class: 'lanes', style: { width: `${width}px`, height: `${height}px` } },
    svg('svg', { 'aria-hidden': 'true', width, height },
      ...lanes.map((_, i) => svg('path', { d: lane(i), class: 'lane' })),
      ...lanes.map((_, i) => svg('path', { d: dash(i), class: 'lane-dash' }))),
    lanes.map((l, i) => h('button', { type: 'button', class: 'lane-btn', 'aria-label': l.label, onclick: l.onClick, style: { top: `${y(i) - 30}px`, width: `${bend - 10}px` } },
      l.mark, h('span', { class: 'lane-text' }, h('span', { class: 'lane-name' }, l.name), h('strong', {}, l.amount)))),
    h('span', { class: 'lane-target', style: { left: `${mx}px`, top: `${my}px` } }, target));
}

/** Kurze Spur zwischen zwei Personen: wer gibt wem. */
export const pairLane = (from, to) => h('div', { class: 'pair-lane', 'aria-hidden': 'true' }, from, h('span', { class: 'pair-dash' }), to);

/** Fortschritt beim Einrichten: die Straße bis zum Ziel. step: 0 … steps - 1 */
export function progressRoad(step, steps) {
  const at = (i) => `${(i / steps) * 100}%`;
  return h('div', { class: 'progress-road', role: 'img', 'aria-label': `Schritt ${step + 1} von ${steps}` },
    h('span', { class: 'pr-lane' }), h('span', { class: 'pr-done', style: { width: at(step) } }),
    Array.from({ length: steps }, (_, i) => h('span', { class: `pr-stop ${i < step ? 'done' : i === step ? 'now' : ''}`, style: { left: `calc(7px + ${at(i)})` } })),
    h('span', { class: 'pr-goal' }, ring(36)));
}

/** Straße hinter einer großen Person („Bist du Anna?“). */
export const crossRoad = (mark) => h('div', { class: 'cross-road' },
  svg('svg', { 'aria-hidden': 'true', viewBox: '0 0 412 210', preserveAspectRatio: 'none' },
    svg('path', { class: 'cr-lane', d: 'M-20 40C120 40 90 105 206 105S290 170 432 170' }),
    svg('path', { class: 'cr-dash', d: 'M-20 40C120 40 90 105 206 105S290 170 432 170' })),
  mark);

/**
 * Kosten einer Fahrt als Fläche: Breite = Kosten des Streckenstücks, Höhe = Anteil der Person.
 * legs: [{ cost, payers: [{ id, color }] }] → SVG in width × height
 */
export function costArea(legs, { width, height, label }) {
  const total = legs.reduce((a, l) => a + l.cost, 0) || 1;
  const rects = [];
  const lines = [];
  let x = 0;
  legs.forEach((l, i) => {
    const w = (l.cost / total) * width;
    const part = height / (l.payers.length || 1);
    l.payers.forEach((p, k) => {
      rects.push(svg('rect', { x: x.toFixed(1), y: (k * part).toFixed(1), width: (w + 0.6).toFixed(1), height: (part + 0.6).toFixed(1), fill: p.color }));
      if (k) lines.push(svg('path', { d: `M${x.toFixed(1)} ${(k * part).toFixed(1)}h${w.toFixed(1)}` }));
    });
    if (i) lines.push(svg('path', { d: `M${x.toFixed(1)} 0V${height}` }));
    x += w;
  });
  return svg('svg', { class: 'cost-area', role: 'img', 'aria-label': label, viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none' }, ...rects, svg('g', { class: 'cost-lines' }, ...lines));
}
