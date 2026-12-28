// Aussehen: Alle Farben stehen als Variablen in css/app.css (hell und dunkel). Was der Browser nicht selbst einfärben kann –
// Karte, Linien, Statusleiste –, holt sie sich hier. Ein weiteres Aussehen braucht deshalb nur einen eigenen Block Variablen.

const root = document.documentElement;
const KEY = 'tankrechner:theme'; // gelesen in js/theme.js
export const isDark = () => root.dataset.theme === 'dark';

/** Eigene Wahl auf diesem Gerät: 'light' | 'dark' | 'auto' (wie das Gerät) */
export function theme() {
  try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; }
}
export function setTheme(wish) {
  try { if (wish === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, wish); } catch { /* gilt dann nur bis zum Schließen */ }
  window.applyTheme();
}

/** Farbe aus css/app.css, z. B. color('blue') */
export const color = (name) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();

/** Wird aufgerufen, wenn sich die Farben ändern (eigene Wahl oder das Gerät wechselt zwischen hell und dunkel). */
export function onLookChange(fn) { new MutationObserver(fn).observe(root, { attributes: true, attributeFilter: ['data-theme'] }); }

/** Hintergrundfarbe der Fläche, die an dieser Stelle zu sehen ist: [r, g, b] – oder null (abgedunkelt oder durchsichtig). */
export function colorAt(x, y) {
  for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
    if (el.tagName === 'DIALOG' && (y < el.getBoundingClientRect().top || y > el.getBoundingClientRect().bottom)) return null;
    const c = getComputedStyle(el).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
    if (c) return c.slice(1).map(Number);
  }
  return null;
}
