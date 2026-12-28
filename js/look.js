// Aussehen: Alle Farben stehen als Variablen in css/app.css (hell und dunkel). Was der Browser nicht selbst einfärben kann –
// Karte, Linien, Statusleiste –, holt sie sich hier. Ein weiteres Aussehen braucht deshalb nur einen eigenen Block Variablen.

const dark = window.matchMedia('(prefers-color-scheme: dark)');
export const isDark = () => dark.matches;

/** Farbe aus css/app.css, z. B. color('blue') */
export const color = (name) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();

/** Wird aufgerufen, wenn sich die Farben ändern (das Gerät wechselt zwischen hell und dunkel). */
export function onLookChange(fn) { dark.addEventListener('change', fn); }

/** Hintergrundfarbe der Fläche, die an dieser Stelle zu sehen ist: [r, g, b] – oder null (abgedunkelt oder durchsichtig). */
export function colorAt(x, y) {
  for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
    if (el.tagName === 'DIALOG' && (y < el.getBoundingClientRect().top || y > el.getBoundingClientRect().bottom)) return null;
    const c = getComputedStyle(el).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
    if (c) return c.slice(1).map(Number);
  }
  return null;
}
