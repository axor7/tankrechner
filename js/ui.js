// Kleine DOM- und Formatierungshelfer.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) el.style.setProperty(sk, sv);
        else el.style[sk] = sv;
      }
    }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Logo und Wortlaut nach den Vorgaben von Google (developers.google.com/identity/branding-guidelines)
export const googleMark = () => h('span', { class: 'g-mark', 'aria-hidden': 'true', html: '<svg viewBox="0 0 48 48" width="20" height="20"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>' });

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const num1 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export const fmtEuro = (v) => euro.format(v || 0);
export const fmtKm = (v) => `${num1.format(v || 0)} km`;
export const fmtL = (v) => `${num1.format(v || 0)} l`;
/** „Anna, Ben und Clara“ */
export const joinNames = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} und ${xs.at(-1)}` : xs[0] || '');
/** „1 ausgewählte Woche“, „3 ausgewählte Wochen“ */
export const pickedWeeks = (n) => `${n} ausgewählte ${n === 1 ? 'Woche' : 'Wochen'}`;
/** 6.5 → „6,5“, ohne zu runden */
export const comma = (v) => String(v).replace('.', ',');
/** Zahl mit fester Zahl von Nachkommastellen: 6 → „6,0“. min = 0: Nullen am Ende weglassen. */
export const dec = (v, max = 1, min = max) => Number(v || 0).toLocaleString('de-DE', { minimumFractionDigits: min, maximumFractionDigits: max });
export const fmtPrice = (v) => (v > 0 ? `${comma(v.toFixed(3))} €` : '–');
/** Erster Buchstabe groß */
export const cap = (s) => s[0].toUpperCase() + s.slice(1);

export const DIR = { hin: 'Hinfahrt', rueck: 'Rückfahrt' };
export const VIA_TEXT = { cash: 'bar', paypal: 'per PayPal', bank: 'per Überweisung' };

export function fmtDuration(sec) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

export const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WD_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function fmtDate(iso, { weekday = false, long = false } = {}) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  const date = `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.`;
  if (!weekday) return date;
  return `${long ? WD_LONG[wd] : WD[wd]}, ${date}`;
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

let toastTimer;
export function toast(msg, kind = 'info') {
  let el = document.getElementById('toast');
  if (!el) { el = h('div', { id: 'toast', role: 'status', popover: 'manual' }); document.body.append(el); }
  try { el.hidePopover(); } catch { /* war nicht offen */ }
  try { el.showPopover(); } catch { /* ältere Browser: liegt dann unter offenen Fenstern */ } // über offene Fenster legen
  el.textContent = msg;
  el.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 3500);
}
