// Bausteine der Oberfläche: Bildschirm, Abschnitt, Liste, Zeile, Schalter, Knöpfe, Personen-Kreis, Fenster.
// Alles, was angezeigt wird, entsteht aus diesen wenigen Teilen – damit überall dieselbe Ordnung gilt.
import { personById } from './state.js';
import { inGroup, claims } from './account.js';
import { isTyping, watchTyping } from './typing.js';
import { h, toast } from './ui.js';
import { icon, appMark } from './icons.js';
import { tone } from './colors.js';

export { h, icon, appMark, toast };

/** Fehler als Hinweis zeigen statt still zu scheitern. Gibt true zurück, wenn es geklappt hat. */
export async function attempt(fn) {
  try { await fn(); return true; } catch (e) { toast(e.message, 'error'); return false; }
}

// ---------- Bildschirm & Abschnitte ----------

/** Runder Knopf nur mit Symbol (48 px). */
export const roundBtn = (ic, label, onClick, { cls = '', size = 24 } = {}) => h('button', { type: 'button', class: `round-btn ${cls}`, 'aria-label': label, title: label, onclick: onClick }, icon(ic, { size }));

/** Abschnitt mit Überschrift (optional mit kleiner Aktion rechts). */
export function section(title, content, { action, foot } = {}) {
  return h('section', { class: 'sec' },
    title || action ? h('div', { class: 'sec-head' }, title ? h('h2', {}, title) : h('span'), action || null) : null,
    content,
    foot ? h('p', { class: 'sec-foot' }, foot) : null);
}

/** Gruppierte Liste (Zeilen untereinander in einer Karte). */
export const list = (...rows) => h('div', { class: 'list' }, ...rows);

/** Karte für freie Inhalte. */
export const card = (...children) => h('div', { class: 'card' }, ...children);

/**
 * Eine Zeile: vorne Kreis/Symbol, Titel + Untertitel, hinten Wert oder Bedienelement.
 * onClick macht die ganze Zeile antippbar (mit Pfeil, außer chevron: false).
 */
export function row({ lead, title, sub, value, trail, onClick, chevron = true, tone, cls = '' }) {
  const tag = onClick ? 'button' : 'div';
  return h(tag, { type: onClick ? 'button' : null, class: `row ${tone ? `tone-${tone}` : ''} ${cls}`, onclick: onClick },
    lead || null,
    h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, title), sub ? h('span', { class: 'row-sub' }, sub) : null),
    value != null ? h('span', { class: 'row-value' }, value) : null,
    trail || null,
    onClick && chevron ? h('span', { class: 'row-chev' }, icon('chevron-right', { size: 20 })) : null);
}

/** Zeile mit Schalter. */
export function switchRow({ title, sub, checked, onChange, disabled = false }) {
  return h('label', { class: `row switch-row ${disabled ? 'is-disabled' : ''}` },
    h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, title), sub ? h('span', { class: 'row-sub' }, sub) : null),
    h('input', { type: 'checkbox', class: 'switch', checked: !!checked, disabled, onchange: (e) => onChange(e.target.checked) }));
}

/** Auswahl aus 2–4 Möglichkeiten nebeneinander. */
export function seg(options, value, onChange, { disabled = false } = {}) {
  return h('div', { class: 'seg', role: 'radiogroup' }, options.map(([v, label]) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(v === value), class: v === value ? 'on' : '', disabled,
    onclick: () => v !== value && onChange(v),
  }, label)));
}

/** Knopf. kind: 'primary' | 'tinted' | 'plain' | 'danger', auf Farbflächen 'yellow' | 'glass' | 'white' | 'ghost' */
export function btn(label, { kind = 'tinted', ic, onClick, href, small = false, full = false, disabled = false, cls = '' } = {}) {
  const props = { class: `btn ${kind} ${small ? 'small' : ''} ${full ? 'full' : ''} ${cls}`, disabled };
  const kids = [ic ? icon(ic, { size: small ? 20 : 22 }) : null, label];
  return href ? h('a', { ...props, href, target: '_blank', rel: 'noopener' }, ...kids) : h('button', { ...props, type: 'button', onclick: onClick }, ...kids);
}

/** Knöpfe nebeneinander. */
export const actions = (...btns) => h('div', { class: 'actions' }, ...btns.filter(Boolean));

/** Kleiner, grauer Text. */
export const note = (text) => h('p', { class: 'note' }, text);

/** Hinweis-Karte: tone 'warn' | 'info' | 'good' | 'bad'. lead: z. B. die Person, um die es geht (statt eines Symbols). */
export function banner({ tone = 'info', ic, lead, title, text, onClick, buttons }) {
  const tag = onClick ? 'button' : 'div';
  return h(tag, { type: onClick ? 'button' : null, class: `banner ${tone}`, onclick: onClick },
    lead || null,
    ic ? h('span', { class: 'banner-ic' }, icon(ic, { size: 24 })) : null,
    h('span', { class: 'banner-main' }, h('strong', {}, title), text ? h('span', {}, text) : null),
    buttons ? h('span', { class: 'banner-actions' }, ...buttons.filter(Boolean)) : null,
    onClick ? h('span', { class: 'row-chev' }, icon('chevron-right', { size: 20 })) : null);
}

/** Beschriftetes Eingabefeld. */
export const field = (label, control, hint) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);

/** Plus/Minus-Zähler. */
export function stepper(value, { min = 1, max = 9, onChange, format = String }) {
  return h('div', { class: 'stepper' },
    h('button', { type: 'button', 'aria-label': 'Weniger', disabled: value <= min, onclick: () => onChange(value - 1) }, '−'),
    h('span', {}, format(value)),
    h('button', { type: 'button', 'aria-label': 'Mehr', disabled: value >= max, onclick: () => onChange(value + 1) }, '+'));
}

// ---------- Personen ----------

export const initials = (name) => (name || '?').trim().split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
/** Platzhalter: in der Fahrgemeinschaft, aber (noch) ohne App. */
export const isPlaceholder = (pid) => inGroup() && !claims().has(pid);

/** Anzeigefarbe einer Person (weiße Schrift ist darauf immer lesbar). */
export const personColor = (pid) => tone(personById(pid)?.color);

const SIZES = { s: 32, m: 44, l: 76 };
/** Kreis mit Initialen in der Farbe der Person. size: 's' | 'm' | 'l' oder Pixel. markApp: Wer keine App hat, bekommt einen gestrichelten Rand. */
export function avatar(pid, size = 'm', { cls = '', markApp = false } = {}) {
  const p = personById(pid);
  const px = SIZES[size] || size;
  const text = initials(p?.name);
  return h('span', { class: `av ${markApp && isPlaceholder(pid) ? 'ph' : ''} ${cls}`, style: { '--pc': personColor(pid), '--s': `${px}px`, '--fs': `${Math.round(px * (text.length > 1 ? 0.36 : 0.42))}px` }, title: p?.name || '', 'aria-hidden': 'true' }, text);
}

/** Runder Kreis mit Symbol, z. B. vorne in einer Zeile. */
export const dot = (ic, size = 44, cls = '') => h('span', { class: `av dot ${cls}`, 'aria-hidden': 'true', style: { '--s': `${size}px` } }, icon(ic, { size: Math.round(size * 0.52) }));

/** Mehrere Kreise in einer Reihe. */
export const faces = (pids, size = 's') => h('span', { class: 'faces' }, pids.map((id) => avatar(id, size)));

/** „ohne App“ (nur in einer Fahrgemeinschaft) bzw. „nicht mehr dabei“. */
export const noApp = (pid) => (personById(pid)?.archived ? h('span', { class: 'tag' }, 'nicht mehr dabei') : isPlaceholder(pid) ? h('span', { class: 'tag' }, 'ohne App') : null);

// ---------- Seiten und Fenster ----------
// Alles, was sich über die Bereiche legt, liegt in einem Dialog: auf dem Handy eine ganze Seite mit Zurück-Pfeil
// oder ein Fenster von unten (kind: 'bottom'), auf Tablet und Computer ein Fenster in der Mitte.
// Von einer Seite kann es auf die nächste gehen; „Zurück“ führt immer dorthin, wo man herkam.

const renderers = new Map();
let current = null; // { kind, args, top }
let trail = []; // Seiten darunter
const dialog = () => document.getElementById('sheet');
const scroller = () => dialog()?.querySelector('.sh-scroll');

export function registerSheet(kind, fn) { renderers.set(kind, fn); }

const leavers = [];
/** Wird aufgerufen, wenn eine dieser Seiten verlassen wird: Nicht Gespeichertes vergessen, beim nächsten Öffnen gilt der echte Stand. */
export function onLeave(kinds, fn) { leavers.push([kinds, fn]); }
const leave = (kind) => { for (const [kinds, fn] of leavers) if (kinds.includes(kind)) fn(); };
function leaveAll() {
  const open = [...trail, current].filter(Boolean);
  current = null;
  trail = [];
  for (const x of open) leave(x.kind);
}

/** Seite öffnen. Ist schon eine offen, kommt sie darüber (dieselbe Seite mit anderen Angaben ersetzt sich). */
export function openSheet(kind, args = {}) {
  const d = dialog();
  if (current && d?.open) {
    if (current.kind !== kind) trail.push({ ...current, top: scroller()?.scrollTop || 0 });
  } else trail = [];
  const same = current?.kind === kind && d?.open;
  current = { kind, args };
  renderSheet({ keepScroll: same, force: true });
  if (d && !d.open && current) d.showModal();
  if (!same) d?.querySelector('[data-autofocus]')?.focus();
}

/** Eine Seite zurück; war es die letzte, schließt sich alles. */
export function backSheet() {
  const prev = trail.pop();
  if (!prev) { closeSheet(); return; }
  const left = current;
  current = { kind: prev.kind, args: prev.args };
  if (left) leave(left.kind);
  renderSheet({ keepScroll: false, scrollTo: prev.top, force: true });
}

/** Alles schließen und zurück zum Bereich. */
export function closeSheet() {
  leaveAll();
  const d = dialog();
  if (d?.open) d.close();
}

export const sheetIsOpen = () => !!current && !!dialog()?.open;
export const sheetIs = (kind) => sheetIsOpen() && current.kind === kind;

/**
 * Inhalt einer Seite: Titel (+ Untertitel), Inhalt, unten optional der Hauptknopf.
 * kind: 'page' | 'bottom' | 'full' (ohne Kopf, z. B. „Quitt!“) · tone: 'blue' | 'yellow' | 'sky' (Farbe der ganzen Seite bzw. des Kopfes)
 * hero: Inhalt der farbigen Fläche oben · action: Knopf rechts oben
 */
export function sheet({ title, sub, body, foot, hero, action, kind = 'page', tone: color = '' }) {
  const kids = [body].flat().filter(Boolean);
  const titles = title ? h('div', { class: 'sh-titles' }, h('h1', {}, title), sub ? h('p', { class: 'sh-sub' }, sub) : null) : null;
  const nodes = kind === 'full' ? kids : [
    kind === 'bottom'
      ? h('div', { class: 'sh-grip', 'aria-hidden': 'true' })
      : h('div', { class: 'sh-head' }, roundBtn('arrow-left', trail.length ? 'Zurück' : 'Schließen', backSheet, { cls: 'sh-back' }), action || null),
    h('div', { class: 'sh-scroll' },
      hero ? h('div', { class: 'sh-hero' }, titles, ...[hero].flat().filter(Boolean)) : null,
      h('div', { class: 'sh-body' }, hero ? null : titles, ...kids)),
    foot ? h('div', { class: 'sh-foot' }, ...[foot].flat().filter(Boolean)) : null,
  ];
  return { cls: `sheet ${kind} ${color ? `tone-${color}` : ''} ${hero ? 'has-hero' : ''}`, nodes };
}

/** Offene Seite neu zeichnen. Ohne force wartet das, solange darin getippt wird. */
export function renderSheet({ keepScroll = true, scrollTo = 0, force = false } = {}) {
  const d = dialog();
  if (!d || !current || (!force && isTyping(d))) return;
  const fn = renderers.get(current.kind);
  const content = fn ? fn(current.args) : null;
  if (!content) { backSheet(); return; }
  const top = keepScroll && d.open ? scroller()?.scrollTop || 0 : scrollTo;
  const focusKey = document.activeElement?.dataset?.focusKey;
  if (d.className !== content.cls) d.className = content.cls;
  d.replaceChildren(...content.nodes.filter(Boolean));
  const next = scroller();
  if (next) next.scrollTop = top;
  if (focusKey) {
    const f = d.querySelector(`[data-focus-key="${focusKey}"]`);
    f?.focus();
    try { if (f?.type === 'text') f.setSelectionRange(f.value.length, f.value.length); } catch { /* egal */ }
  }
}

/** onIdle: neu zeichnen, wenn eine Eingabe im Fenster fertig ist. */
export function initSheets(onIdle) {
  const d = dialog();
  watchTyping(d, onIdle);
  d.addEventListener('close', () => { if (!d.open) leaveAll(); }); // nicht, wenn inzwischen wieder etwas offen ist
  d.addEventListener('cancel', (e) => { if (trail.length) { e.preventDefault(); backSheet(); } }); // Esc: eine Seite zurück
  d.addEventListener('click', (e) => { if (e.target === d) closeSheet(); });
}

// ---------- Teilen & Kopieren ----------

export async function copyText(text, msg = 'Kopiert') {
  try { await navigator.clipboard.writeText(text); toast(msg, 'ok'); } catch { prompt('Kopieren:', text); }
}

export async function shareText({ title, text, url }) {
  if (navigator.share) { try { await navigator.share({ title, text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  copyText([text, url].filter(Boolean).join('\n'), 'Kopiert – jetzt z. B. in WhatsApp einfügen');
}
