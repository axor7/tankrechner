// Synchronisation mit dem Server – für die Daten der Fahrgemeinschaft und für das eigene Profil.
// Unabhängig von Supabase geschrieben (Backend wird übergeben) – dadurch ohne Server testbar.
//
// Prinzip: Jede lokale Änderung ist eine Funktion (s) => { … }. Sie wird gemerkt, bis der Server
// sie bestätigt hat. Hat inzwischen jemand anderes gespeichert (Versionskonflikt), wird der
// Serverstand geladen und die eigenen, noch offenen Änderungen darauf erneut angewendet.
//
// Damit nichts verloren geht, wenn die App vorher geschlossen wird, liegt solange ein „Entwurf“ auf dem Gerät:
// der Serverstand, von dem die Änderungen ausgehen. Beim nächsten Start ergibt der Vergleich mit den Daten auf dem
// Gerät, was noch fehlt (merge3).
import { same, merge3 } from './merge.js';

const MAX_RETRY = 60_000;
const copy = (v) => JSON.parse(JSON.stringify(v ?? {}));

/** Offene Änderungen aus einem Entwurf als eine Änderungsfunktion. */
function fromDraft(base, mine) {
  return (s) => {
    for (const k of new Set([...Object.keys(base), ...Object.keys(mine)])) {
      const v = merge3(base[k], mine[k], s[k]);
      if (v === undefined) delete s[k]; else s[k] = structuredClone(v);
    }
  };
}

/**
 * Welche Profile müssen geladen werden? Der Rest liegt in derselben Version schon auf dem Gerät.
 * versions: [{ userId, version }] vom Server · here: [{ userId, version, data }] · members: Set der Konten in der Gruppe
 * own: { userId, version } – das eigene Profil verwaltet die Synchronisation.
 */
export function profilesToLoad(versions, here, members, own) {
  const known = new Map(here.map((p) => [p.userId, p]));
  return versions.filter((v) => {
    if (v.userId === own.userId) return v.version !== own.version;
    const p = known.get(v.userId);
    // Beim Verlassen ergänzt der Server `left`, ohne die Version zu ändern
    return !v.version || p?.version !== v.version || (!members.has(v.userId) && !p.data?.left);
  }).map((v) => v.userId);
}

/**
 * @param backend  { save(id, data, version) → neue Version | -1, load(id) → { data, version }, version?(id) → Version }
 *                 Fehler mit denied: true heißen „nicht erlaubt“ – dann wird nicht erneut versucht.
 * @param getShared  () → aktuelle Daten (Objekt)
 * @param applyRemote (data, replayFns) → Serverstand übernehmen und offene Änderungen darauf anwenden
 * @param onStatus  (status, fehler) → 'saving' | 'synced' | 'offline'
 * @param drafts   { load(id), save(id, { base, data? }), clear(id) } – Entwürfe auf dem Gerät
 * @param isNewer  (a, b) → ist Version a neuer als b?
 * @param copy     { version(id), set(id, version | null) } – welcher Serverstand liegt schon vollständig auf dem Gerät?
 *                 Ist er noch aktuell, wird beim Start nichts geladen.
 */
export function createSync({ backend, getShared, applyRemote, onStatus = () => {}, drafts = null, copy: stored = null, isNewer = (a, b) => a > b, delay = 800, retryMs = 5000 }) {
  let groupId = null;
  let version; // undefined: noch nie geladen
  let server = {}; // Stand, den der Server zuletzt hatte
  let pending = []; // lokale Änderungen, die der Server noch nicht hat
  let draftBase = null; // Serverstand, zu dem schon ein Entwurf gespeichert ist
  let timer = null;
  let running = null;
  let fails = 0;
  let unsure = false; // letzter Speicherversuch ohne Antwort – vielleicht ist er trotzdem angekommen
  let status = 'synced';
  let startToken = 0; // jeder Start/Stopp bekommt eine neue Nummer – ein überholter Vorgang wird verworfen

  const setStatus = (s, error) => { if (s !== status) { status = s; onStatus(s, error); } };

  function schedule(ms = delay) {
    if (!groupId) return;
    clearTimeout(timer);
    timer = setTimeout(push, ms);
  }

  function keepDraft() {
    if (!drafts || draftBase === server) return;
    drafts.save(groupId, { base: server });
    draftBase = server;
  }

  function done() {
    pending = [];
    if (draftBase) { drafts.clear(groupId); draftBase = null; }
    if (stored && stored.version(groupId) !== version && same(getShared(), server)) stored.set(groupId, version);
    setStatus('synced');
  }

  /** Serverstand übernehmen, offene Änderungen darauf erneut anwenden. */
  function take(remote) {
    // Vielleicht steckt ein Teil der Änderungen schon im Serverstand: vergleichen statt noch einmal ausführen (sonst doppelt)
    if (unsure && pending.length) pending = [fromDraft(server, copy(getShared()))];
    unsure = false;
    version = remote.version;
    server = remote.data;
    applyRemote(remote.data, pending);
    if (pending.length && same(getShared(), server)) pending = [];
    if (pending.length) keepDraft();
  }

  function push() {
    clearTimeout(timer);
    if (!groupId || !pending.length) return running || Promise.resolve();
    if (!running) {
      const run = pushNow().finally(() => { if (running === run) running = null; });
      running = run;
    }
    return running;
  }

  async function pushNow() {
    const token = startToken;
    const gid = groupId;
    const data = copy(getShared());
    if (version !== undefined && same(data, server)) { done(); return; }
    if (status !== 'offline') setStatus('saving');
    const sent = pending.length;
    try {
      const v = await backend.save(gid, data, version);
      if (token !== startToken) return;
      if (v === -1) { // jemand anderes war schneller
        const remote = await backend.load(gid);
        if (token !== startToken) return;
        take(remote);
      } else {
        unsure = false;
        version = v;
        server = data;
        pending = pending.slice(sent);
        if (pending.length) keepDraft();
      }
      fails = 0;
    } catch (e) {
      if (token !== startToken) return;
      if (e?.denied) { await dropDenied(gid, token, e); return; }
      unsure = true;
      setStatus('offline', e);
      schedule(Math.min(retryMs * 2 ** fails++, MAX_RETRY));
      return;
    }
    if (pending.length) { setStatus('saving'); schedule(0); } else done();
  }

  /** Der Server erlaubt die Änderung nicht (z. B. kein Admin mehr): verwerfen und wieder den Serverstand zeigen. */
  async function dropDenied(gid, token, error) {
    pending = [];
    setStatus('offline', error);
    try {
      const remote = await backend.load(gid);
      if (token !== startToken) return;
      take(remote);
      done();
    } catch { /* beim nächsten Nachschauen */ }
  }

  return {
    get groupId() { return groupId; },
    get version() { return version; },
    get status() { return status; },
    get pendingCount() { return pending.length; },

    /**
     * Gruppe laden und ab jetzt synchronisieren. Solange geladen wird, ist keine Gruppe aktiv –
     * so landet nichts von vorher (andere Gruppe) in der neuen.
     * resume: dieselbe Gruppe wie zuletzt (Daten auf dem Gerät gehören schon dazu) – Änderungen werden
     * sofort gemerkt, und klappt das Laden nicht (offline), bleibt sie aktiv und wird später nachgeladen.
     */
    async start(id, { resume = false } = {}) {
      this.stop();
      const token = startToken;
      const draft = drafts?.load(id);
      const open = draft?.base && (resume || draft.data) ? [fromDraft(draft.base, draft.data || copy(getShared()))] : [];
      fails = 0;
      unsure = false;
      pending = resume ? open : [];
      groupId = resume ? id : null;
      server = draft?.base || copy(getShared());
      const known = resume && !draft ? stored?.version(id) ?? null : null;
      let remote = null;
      try {
        if (known === null || await backend.version(id) !== known) remote = await backend.load(id);
      } catch (e) {
        if (resume && token === startToken) setStatus('offline', e);
        throw e;
      }
      if (token !== startToken) return false;
      if (!resume) pending = open;
      groupId = id;
      if (remote) take(remote); else version = known; // unverändert: Der Stand auf dem Gerät gilt
      if (pending.length) { setStatus('saving'); schedule(0); } else { drafts?.clear(id); done(); }
      return true;
    },

    /** Trennen. Was der Server noch nicht hat, bleibt als Entwurf auf dem Gerät. */
    stop() {
      if (groupId && pending.length) drafts?.save(groupId, { base: server, data: copy(getShared()) });
      startToken++;
      groupId = null;
      pending = [];
      version = undefined;
      server = {};
      draftBase = null;
      running = null;
      clearTimeout(timer);
      status = 'synced';
    },

    /** Nach jeder lokalen Änderung aufrufen. */
    noteLocalChange(fn) {
      if (!groupId) return;
      if (!pending.length && same(getShared(), server)) return; // nur etwas auf diesem Gerät (Anzeige) geändert
      stored?.set(groupId, null);
      pending.push(fn);
      keepDraft();
      schedule(status === 'offline' ? 0 : delay);
    },

    /** Auf diesem Gerät geändert, ohne dass es gespeichert wird: Dann beim nächsten Start wieder alles laden. */
    noteForeignChange() {
      if (!groupId || !same(getShared(), server)) stored?.set(groupId, null);
    },

    /** Server meldet eine neue Version (Live-Update oder Nachschauen). */
    async remoteChanged(newVersion) {
      if (!groupId || running || (version !== undefined && !isNewer(newVersion, version))) return;
      const token = startToken;
      const known = version;
      try {
        // Beim Nachschauen erst nur die Versionsnummer holen – meistens hat sich nichts geändert
        if (known !== undefined && newVersion === Infinity && backend.version && !isNewer(await backend.version(groupId), known)) {
          if (token === startToken) this.remoteLoaded({ version: known }, known);
          return;
        }
        if (token !== startToken) return;
        const remote = await backend.load(groupId);
        if (token === startToken) this.remoteLoaded(remote, known);
      } catch (e) { if (token === startToken) setStatus('offline', e); }
    },

    /** Schon geladener Serverstand. known: Version, die beim Losschicken der Abfrage bekannt war. */
    remoteLoaded(remote, known) {
      if (!groupId || running || known !== version) return; // inzwischen selbst gespeichert – Stand ist überholt
      if (version === undefined || isNewer(remote.version, version)) take(remote);
      fails = 0;
      if (pending.length) schedule(0); else done();
    },

    /** Jetzt speichern (z. B. vor dem Schließen oder Wechseln) und warten, bis alles durch ist oder es nicht klappt. */
    async flush() {
      if (running) await running;
      for (let i = 0; i < 3 && pending.length; i++) {
        await push();
        if (status === 'offline') return;
      }
    },
  };
}
