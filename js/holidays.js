// Bundesland der Gruppe und ihre Ferien-/Feiertagslisten (ohne Netz, ohne Oberfläche).
import { addDays } from './calc.js';

export const STATES = [['DE-BW', 'Baden-Württemberg'], ['DE-BY', 'Bayern'], ['DE-BE', 'Berlin'], ['DE-BB', 'Brandenburg'], ['DE-HB', 'Bremen'], ['DE-HH', 'Hamburg'],
  ['DE-HE', 'Hessen'], ['DE-MV', 'Mecklenburg-Vorpommern'], ['DE-NI', 'Niedersachsen'], ['DE-NW', 'Nordrhein-Westfalen'], ['DE-RP', 'Rheinland-Pfalz'],
  ['DE-SL', 'Saarland'], ['DE-SN', 'Sachsen'], ['DE-ST', 'Sachsen-Anhalt'], ['DE-SH', 'Schleswig-Holstein'], ['DE-TH', 'Thüringen']];

export const stateName = (code) => STATES.find(([c]) => c === code)?.[1] || '';

/** Bundesland aus den Angaben der Adresssuche → 'DE-BY' oder null. Ohne Kürzel zählt der Name, bei Stadtstaaten notfalls die Stadt. */
export function stateCode({ country, state, stateCode: short, city } = {}) {
  if (country !== 'DEU') return null;
  const land = String(state || city || '').replace(/^(Freie und Hansestadt|Freie Hansestadt|Freistaat|Land) /, '');
  return STATES.find(([code, name]) => code === `DE-${short}` || name === land)?.[0] || null;
}

/** Kennung des Ziels, für das das Bundesland bestimmt wurde (auf etwa 100 m genau). */
export const regionKey = (dest) => (dest?.lat ? `${dest.lat.toFixed(3)},${dest.lng.toFixed(3)}` : '');

/**
 * Muss das Bundesland (neu) aus dem Ziel bestimmt werden? Von Hand gewählt bleibt es, wie es ist.
 * Ältere Gruppen haben keinen Vermerk: Dort war Thüringen fest eingestellt, alles andere wurde von Hand gewählt.
 */
export function regionOpen(hol, dest) {
  if (!dest?.lat || hol.regionManual) return false;
  if (hol.regionFor) return hol.regionFor !== regionKey(dest);
  return !hol.region || hol.region === 'DE-TH';
}

/** Bundesland setzen. Ein neues gilt ab heute, damit sich vergangene Wochen und ihre Beträge nicht ändern. */
export function withRegion(hol, region, today, mark) {
  return { ...hol, ...mark, ...(region === hol.region ? {} : { region, regionSince: today }) };
}

/** Schulferien bzw. Feiertage ein-/ausschalten – gilt ab heute. off merkt sich, wann sie ausgeschaltet waren: Davor bleibt alles, wie es war. */
export function switched(x, enabled, today) {
  if (!!x?.enabled === enabled) return { ...x, enabled };
  const off = (x?.off || []).filter((g) => g.until);
  if (!enabled) return { ...x, enabled, off: [...off, { from: today, until: null }], fetchedAt: 0 };
  const open = x?.off?.find((g) => !g.until);
  if (!open) return { ...x, enabled, from: today, fetchedAt: 0 }; // war nie an oder wurde früher rückwirkend ausgeschaltet
  return { ...x, enabled, off: open.from < today ? [...off, { from: open.from, until: addDays(today, -1) }] : off, fetchedAt: 0 };
}

/**
 * Neu geladene Zeiträume übernehmen: ab dem Stichtag gelten die neuen, davor bleiben die bisherigen.
 * Stichtag ist der Beginn der Abfrage (from) oder, falls später, der Wechsel des Bundeslands (since).
 */
export function mergePeriods(old, fetched, from, since = '') {
  const cut = since > from ? since : from;
  return [
    ...(old || []).filter((p) => p.start < cut).map((p) => (p.end < cut ? p : { ...p, end: addDays(cut, -1) })),
    ...fetched.filter((p) => p.end >= cut).map((p) => (p.start >= cut ? p : { ...p, start: cut })),
  ];
}
