// Sicherungsdatei prüfen, bevor sie die Daten ersetzt (reine Logik, wird getestet).

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const OBJECTS = ['car', 'price', 'split', 'days', 'weeks', 'payments', 'times', 'holidays', 'routeCache', 'driverOrders'];
const LISTS = ['drivers', 'detours', 'offPeriods', 'order', 'optimizedOrder', 'returnOrder'];

/** Inhalt der Datei → Daten der App. Wirft einen Fehler, wenn es keine Sicherung dieser App ist. */
export function parseBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('Die Datei konnte nicht gelesen werden.'); }
  const persons = isObj(d) && Array.isArray(d.persons) ? d.persons : [];
  const ids = new Set(persons.map((p) => p?.id));
  const ok = persons.length > 0 && ids.size === persons.length
    && persons.every((p) => isObj(p) && typeof p.id === 'string' && p.id && typeof p.name === 'string' && (p.plan == null || Array.isArray(p.plan)))
    && ids.has(d.defaultDriver)
    && OBJECTS.every((k) => d[k] == null || isObj(d[k]))
    && LISTS.every((k) => d[k] == null || Array.isArray(d[k]));
  if (!ok) throw new Error('Das ist keine Sicherung aus dieser App. Es wurde nichts geändert.');
  return d;
}

const listNames = (names) => (names.length > 4 ? `${names.slice(0, 3).join(', ')} und ${names.length - 3} weitere` : names.join(', '));

/**
 * Rückfrage vor dem Ersetzen.
 * online: ersetzt die Daten der ganzen Fahrgemeinschaft · seats: Namen je Platz, den jemand mit Konto übernommen hat { personId: name }
 */
export function backupQuestion(d, { online = false, seats = {} } = {}) {
  const ids = new Set(d.persons.map((p) => p.id));
  const lost = Object.entries(seats).filter(([pid]) => !pid.startsWith('u:') && !ids.has(pid)).map(([, name]) => name);
  return [
    `Die Datei enthält: ${listNames(d.persons.filter((p) => !p.archived).map((p) => p.name))}.`,
    online ? 'Wenn du sie lädst, werden die Daten der ganzen Gruppe für alle ersetzt.' : 'Wenn du sie lädst, werden deine Daten auf diesem Gerät ersetzt.',
    lost.length ? `Diese Personen würden ihren Platz verlieren: ${listNames(lost)}. Die Datei stammt vermutlich aus einer anderen Gruppe.` : null,
  ].filter(Boolean).join('\n\n');
}
