// Klein halten, was gespeichert und verschickt wird (reine Logik, wird getestet): Jede Änderung an der Gruppe geht an
// alle Mitglieder, und der größte Teil davon waren Kartenpunkte.

const M_PER_DEG = 111_000;

/** Weniger Punkte, gleicher Weg: Kein weggelassener Punkt liegt weiter als `tol` Meter neben der neuen Linie. → behaltene Indizes */
function keepIndices(coords, from, to, tol) {
  const kx = M_PER_DEG * Math.cos((coords[from][0] * Math.PI) / 180);
  const keep = new Set([from, to]);
  const todo = [[from, to]];
  while (todo.length) {
    const [a, b] = todo.pop();
    const [ay, ax] = coords[a];
    const dx = (coords[b][1] - ax) * kx;
    const dy = (coords[b][0] - ay) * M_PER_DEG;
    const len2 = dx * dx + dy * dy;
    let far = tol;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = (coords[i][1] - ax) * kx;
      const y = (coords[i][0] - ay) * M_PER_DEG;
      const t = len2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / len2)) : 0;
      const d = Math.hypot(x - t * dx, y - t * dy);
      if (d > far) { far = d; at = i; }
    }
    if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return [...keep].sort((x, y) => x - y);
}

const round5 = (v) => Math.round(v * 1e5) / 1e5; // etwa 1 m

/** Route mit weniger Kartenpunkten. Halte (wpIdx) bleiben erhalten, Länge, Fahrzeit und Teilstrecken unverändert. */
export function slimRoute(r, tol = 5) {
  if (!(r?.coords?.length > 2)) return r;
  const last = r.coords.length - 1;
  const stops = r.wpIdx?.length ? r.wpIdx : [0, last];
  const cuts = [...new Set([0, ...stops, last])].sort((a, b) => a - b);
  const kept = [...new Set(cuts.slice(1).flatMap((to, k) => keepIndices(r.coords, cuts[k], to, tol)))];
  const at = new Map(kept.map((i, k) => [i, k]));
  return { ...r, coords: kept.map((i) => r.coords[i].map(round5)), ...(r.wpIdx ? { wpIdx: r.wpIdx.map((i) => at.get(i)) } : {}) };
}

/** Teilstrecken für die Abrechnung: km auf 100 m, Minuten auf eine Nachkommastelle. */
export const billedLegs = (legs) => legs.map((l) => ({ km: Math.round(l.distance / 100) / 10, min: Math.round(l.duration / 6) / 10 }));

/** Zu groß gespeicherte Routen aus älteren Versionen (einmal verkleinern reicht). */
export const isBulky = (r) => !!r?.coords?.some((c) => c.some((v) => round5(v) !== v));
