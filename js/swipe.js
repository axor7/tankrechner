// Seitlich blättern: Der Inhalt folgt dem Finger, und daneben kommt schon der nächste zum Vorschein.
// Nur für Finger und Stift. Mit der Maus und der Tastatur gibt es die Pfeile.
const EDGE = 24; // ganz am Bildschirmrand gehört das Wischen dem Gerät („Zurück“)
const START = 10; // erst ab so vielen Pixeln ist es ein Wischen und kein Tippen
const QUICK = 0.3; // Pixel je Millisekunde: ein kurzer Wisch genügt
const GLIDE = 240; // ms

/** Wohin nach dem Loslassen? 1 = nächste, -1 = vorige, 0 = zurück an den Platz. dx (Weg des Fingers) und speed sind nach links negativ. */
export function swipeStep(dx, speed, width) {
  const quick = Math.abs(speed) > QUICK;
  const same = Math.sign(speed) === Math.sign(dx);
  if (quick ? same && Math.abs(dx) > EDGE : Math.abs(dx) > width / 3) return dx < 0 ? 1 : -1;
  return 0;
}

/**
 * Seiten nebeneinander. `first` ist die gezeigte, `build(k)` baut die k-te daneben (negativ: davor), sobald sie zu sehen ist.
 * Gewischt wird irgendwo auf `area`, bewegt werden aber nur die Seiten, mit `gap` Pixeln dazwischen.
 * `choose(k)` meldet die Wahl gleich beim Loslassen, `done()` erst nach dem Ausrollen: dann darf neu gezeichnet werden.
 * Wer schneller wischt, als die Seite ausrollt, blättert einfach weiter. → { el, go(schritt) } für die Pfeile
 */
export function swipePages(first, build, { area, gap = 0, choose, done }) {
  const track = document.createElement('div');
  track.className = 'pages';
  track.append(first);
  const view = document.createElement('div');
  view.className = 'pages-view';
  view.append(track);
  const pages = new Map([[0, first]]);
  let index = 0;
  let offset = 0;
  let timer = 0;
  let touch = null;
  let moved = false;

  const width = () => track.clientWidth + gap;
  const place = (x, ms = 0) => {
    offset = x;
    track.style.transition = ms ? `transform ${ms}ms cubic-bezier(.22, .8, .3, 1)` : 'none';
    track.style.transform = x ? `translateX(${x}px)` : '';
  };
  const need = (k) => {
    view.classList.add('moving');
    if (pages.has(k)) return;
    const page = build(k);
    page.classList.add('beside');
    page.style.left = `calc(${k * 100}% + ${k * gap}px)`;
    pages.set(k, page);
    track.append(page);
  };
  const settle = () => {
    timer = 0;
    moved = false;
    if (index) { if (track.isConnected) done(); return; }
    view.classList.remove('moving');
    for (const [k, page] of pages) if (k) { page.remove(); pages.delete(k); }
  };
  const rest = (ms) => { clearTimeout(timer); timer = setTimeout(settle, ms); };

  /** Zur Seite `step` weiter (0: zurück an den Platz). */
  const go = (step) => {
    const ms = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : GLIDE;
    index += step;
    need(index);
    track.getBoundingClientRect(); // die neue Seite liegt an ihrem Platz, bevor es losrollt
    place(-index * width(), ms);
    if (step) choose(index);
    rest(ms + 20);
  };

  area.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.pointerType === 'mouse' || e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
    moved = false;
    touch = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, marks: [] };
    clearTimeout(timer); // rollt noch aus: erst abwarten, was dieser Finger will
  });
  area.addEventListener('pointermove', (e) => {
    if (touch?.id !== e.pointerId) return;
    if (!touch.on) {
      const dx = Math.abs(e.clientX - touch.x);
      const dy = Math.abs(e.clientY - touch.y);
      if (Math.max(dx, dy) < START) return;
      if (dx <= dy) { touch = null; rest(GLIDE); return; } // nach oben oder unten: normales Scrollen
      moved = true;
      Object.assign(touch, { on: true, x: e.clientX, width: width(), base: timer ? new DOMMatrix(getComputedStyle(track).transform).m41 : offset });
    }
    const x = touch.base + e.clientX - touch.x;
    need(Math.floor(-x / touch.width));
    need(Math.ceil(-x / touch.width));
    place(x);
    touch.marks = [...touch.marks.filter((m) => e.timeStamp - m.t < 100), { t: e.timeStamp, x: e.clientX }];
  });
  const end = (e) => {
    if (touch?.id !== e.pointerId) return;
    const { on, x, width: w, marks } = touch;
    touch = null;
    if (!on) { if (timer) rest(GLIDE); return; }
    const from = marks.find((m) => e.timeStamp - m.t < 100);
    const speed = from && e.timeStamp > from.t ? (e.clientX - from.x) / (e.timeStamp - from.t) : 0;
    go(e.type === 'pointerup' ? swipeStep(e.clientX - x, speed, w) : 0);
  };
  area.addEventListener('pointerup', end);
  area.addEventListener('pointercancel', end);
  // Wer über einen Kreis wischt, will niemanden ein- oder austragen
  area.addEventListener('click', (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); } }, true);
  return { el: view, go };
}
