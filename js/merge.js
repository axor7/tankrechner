// Zwei Stände derselben Daten zusammenführen (reine Logik, wird getestet).
// Gebraucht, wenn auf diesem Gerät noch Änderungen liegen, die der Server nicht hat, und dort inzwischen
// etwas anderes gespeichert wurde.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const keysOf = (...objs) => new Set(objs.filter(isObj).flatMap((o) => Object.keys(o)));

/** Gleicher Inhalt? Reihenfolge der Schlüssel egal (Postgres sortiert sie um), undefined zählt wie „fehlt“. */
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v ?? null, b[i] ?? null));
  if (!isObj(a) || !isObj(b)) return false;
  for (const k of keysOf(a, b)) if (!same(a[k], b[k])) return false;
  return true;
}

/** Einträge, die nur als Ganzes Sinn ergeben: Orte und alles mit Zeitstempel – außer Tage (hin/zurück einzeln änderbar). */
const isUnit = (v) => v.lat !== undefined || (v.at !== undefined && v.hin === undefined && v.rueck === undefined);

/** Woran erkennt man denselben Listeneintrag wieder? Pläne am Startdatum, alles andere an der id. */
const itemKey = (x) => (isObj(x) ? (x.from !== undefined && x.until === undefined ? x.from : x.id) : undefined);

function byKey(list) {
  const map = new Map();
  for (const x of list) {
    const k = itemKey(x);
    if (k === undefined || map.has(k)) return null; // nicht eindeutig: Liste nur als Ganzes vergleichen
    map.set(k, x);
  }
  return map;
}

/**
 * base: Stand, von dem beide ausgegangen sind · mine: Stand auf diesem Gerät · theirs: Stand auf dem Server.
 * Was nur eine Seite geändert hat, wird übernommen. Haben beide dasselbe geändert, gewinnt der jüngere Zeitstempel
 * (`at`), sonst dieses Gerät.
 */
export function merge3(base, mine, theirs, preferMine = true) {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs)) return mine;
  if (isObj(mine) && isObj(theirs)) {
    const prefer = typeof mine.at === 'number' && typeof theirs.at === 'number' ? mine.at >= theirs.at : preferMine;
    if (isUnit(mine) || isUnit(theirs)) return prefer ? mine : theirs;
    const out = {};
    for (const k of keysOf(mine, theirs)) {
      const v = merge3(isObj(base) ? base[k] : undefined, mine[k], theirs[k], prefer);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const [b, m, t] = [byKey(Array.isArray(base) ? base : []), byKey(mine), byKey(theirs)];
    if (b && m && t) {
      return [...new Set([...t.keys(), ...m.keys()])].map((k) => merge3(b.get(k), m.get(k), t.get(k), preferMine)).filter((x) => x !== undefined);
    }
  }
  return preferMine ? mine : theirs;
}
