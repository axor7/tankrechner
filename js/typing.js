// Solange in einem Fenster getippt wird oder eine Auswahl offen ist, darf es nicht neu gezeichnet werden: Kommt im Hintergrund
// eine Änderung an, wäre sonst das halb ausgefüllte Feld wieder leer und auf dem Handy die Tastatur zu.
// Gewartet wird höchstens, bis die Eingabe fertig ist (anderes Feld, Tipp daneben, Eingabetaste).
const TEXT = 'input:not([type=checkbox]):not([type=radio]):not([type=color]), textarea';
const PICKER = 'select, input[type=date], input[type=time]';

let field = null;
let waiting = false;

/** Wird im Fenster gerade eine Eingabe gemacht? Dann holt onIdle das Zeichnen später nach. */
export function isTyping(root) {
  if (field && !(root.contains(field) && document.activeElement === field)) field = null;
  if (field) waiting = true;
  return !!field;
}

export function watchTyping(root, onIdle) {
  const done = () => {
    field = null;
    if (waiting) setTimeout(() => { if (field) return; waiting = false; onIdle(); }, 0);
  };
  // Erst nach den Feldern selbst (Bubble-Phase): Zeichnet ein Feld bei jeder Taste neu, soll das weiter gehen
  root.addEventListener('input', (e) => { if (e.target.matches(TEXT)) field = e.target; });
  root.addEventListener('focusin', (e) => { if (e.target.matches(PICKER)) field = e.target; });
  root.addEventListener('change', done, true);
  root.addEventListener('focusout', done, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); }, true);
  document.addEventListener('pointerdown', (e) => { if (e.target !== field) done(); }, true);
}
