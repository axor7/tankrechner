// Zugehörigkeit zu Gruppen: wechseln, verlassen, löschen, gemeinsam nutzen, Rechte, Verlauf, Konto.
import { update, rerender, personById } from '../state.js';
import { isLoggedIn, isGuest, groupName, members, myUserId, myName, myEmail, setRole, removeMember, loadLog, leaveGroup, deleteGroup, leaveInfo, createGroup, allGroups, discardLocal } from '../account.js';
import { h, icon, section, list, row, btn, note, field, avatar, dot, registerSheet, onLeave, closeSheet, sheet, attempt, toast } from '../kit.js';
import { groupList, joinForm } from './start.js';
import { nameOf } from '../plan.js';
import { accountRows } from './signin.js';

// ---------- Deine Gruppen: wechseln, neu, beitreten, verlassen, löschen ----------

/** Verlassen mit passender Rückfrage (allein → löschen anbieten, letzter Admin → Nachfolger nennen). */
export function confirmLeave(g = { id: null, name: groupName() }) {
  attempt(async () => {
    const info = await leaveInfo(g.id || undefined);
    if (info.alone) {
      if (confirm(`Du bist allein in „${g.name}“. Wenn du die Gruppe verlässt, wird sie gelöscht. Fortfahren?`)) {
        // Darf man nicht löschen (nicht selbst erstellt), wenigstens verlassen
        try { await deleteGroup(g.id || undefined); } catch { await leaveGroup(g.id || undefined); }
        toast(`Die Gruppe „${g.name}“ ist gelöscht.`, 'ok');
      }
      return;
    }
    const text = info.handOver
      ? `„${g.name}“ verlassen? ${info.handOver} wird dann Admin. Bisherige Fahrten und Zahlungen bleiben in der Gruppe.`
      : `„${g.name}“ verlassen? Bisherige Fahrten und Zahlungen bleiben in der Gruppe.`;
    if (confirm(text)) {
      await leaveGroup(g.id || undefined);
      toast(`Du hast die Gruppe „${g.name}“ verlassen.`, 'ok');
    }
  });
}

export function confirmDelete(g = { id: null, name: groupName() }) {
  if (!confirm(`„${g.name}“ für alle löschen? Alle Fahrten, Zahlungen und Mitglieder dieser Gruppe sind dann weg.`)) return;
  attempt(async () => {
    await deleteGroup(g.id || undefined);
    toast(`Die Gruppe „${g.name}“ ist gelöscht.`, 'ok');
  });
}

const gs = { code: '', edit: false };
registerSheet('groups', () => {
  const items = allGroups();
  const online = items.filter((g) => !g.local);
  const manage = gs.edit && isLoggedIn();
  const manageRows = () => list(...items.map((g) => row({
    lead: dot(g.local ? 'smartphone' : 'users'),
    title: g.name, sub: g.current ? 'gerade geöffnet' : g.local ? 'ohne Konto, nur hier' : g.role === 'admin' ? 'Admin' : 'Mitfahrer', chevron: false,
    trail: h('span', { class: 'row-inline' },
      g.local
        ? btn('Löschen', { kind: 'danger', small: true, onClick: () => { if (confirm('Die Gruppe „Auf diesem Gerät“ mit allen Daten löschen?')) { discardLocal(); toast('Gelöscht', 'ok'); } } })
        : [
          btn('Verlassen', { kind: 'plain', small: true, onClick: () => confirmLeave(g) }),
          g.role === 'admin' ? btn('Löschen', { kind: 'danger', small: true, onClick: () => confirmDelete(g) }) : null,
        ]),
  })));
  return sheet({
    title: 'Deine Gruppen',
    sub: isGuest() ? 'Du bist ohne Konto dabei.' : isLoggedIn() ? `Angemeldet als ${myName()}` : 'Ohne Konto gibt es nur die Gruppe auf diesem Gerät.',
    body: [
      items.length ? section(null, manage ? manageRows() : groupList(items, { onPicked: closeSheet }),
        { action: isLoggedIn() && online.length ? h('button', { type: 'button', class: 'link-btn', onclick: () => { gs.edit = !gs.edit; rerender(); } }, gs.edit ? 'Fertig' : 'Bearbeiten') : null })
        : null,
      isLoggedIn()
        ? btn('Neue Gruppe', { kind: 'primary', full: true, ic: 'plus', onClick: () => { closeSheet(); update((s) => { s.ui.flow = 'newgroup'; }); } })
        : btn('Anmelden', { kind: 'primary', full: true, onClick: () => { closeSheet(); update((s) => { s.ui.flow = 'login'; }); } }),
      isLoggedIn() ? section('Mit Code beitreten', joinForm(gs)) : null,
      isLoggedIn() ? note('Dein Name, deine Adresse, dein Auto und dein PayPal-Name werden automatisch in die neue Gruppe übernommen.') : null,
    ],
  });
});

// ---------- Konto ----------
// Name, Adresse, Auto und PayPal stehen nur noch unter „Du“ und gehen von dort in jede neue Gruppe mit.

registerSheet('account', () => sheet({ title: 'Konto', sub: isGuest() ? 'Noch kein Konto' : myEmail(), body: accountRows() }));

// ---------- Gemeinsam nutzen: Daten von diesem Gerät hochladen ----------

const up = { name: '', busy: false };
registerSheet('upload', () => {
  const go = () => {
    if (!up.name.trim() || up.busy) return;
    up.busy = true; rerender();
    attempt(async () => { await createGroup(up.name, { fromLocal: true }); toast(`„${up.name.trim()}“ ist jetzt online. Lade deine Mitfahrer ein!`, 'ok'); up.name = ''; })
      .finally(() => { up.busy = false; rerender(); });
  };
  return sheet({
    title: 'Gemeinsam nutzen',
    sub: 'Aus den Daten auf diesem Gerät wird eine Online-Gruppe. Danach kannst du deine Mitfahrer einladen.',
    body: h('form', { onsubmit: (e) => { e.preventDefault(); go(); } },
      field('Name der Gruppe', h('input', { type: 'text', value: up.name, placeholder: 'z. B. Berufsschule Erfurt', maxlength: 80, 'data-focus-key': 'up-name', 'data-autofocus': '', oninput: (e) => { up.name = e.target.value; } }))),
    foot: btn(up.busy ? 'Wird hochgeladen …' : 'Hochladen', { kind: 'primary', full: true, ic: 'upload', disabled: up.busy, onClick: go }),
  });
});

// ---------- Rechte ----------

registerSheet('members', () => sheet({
  title: 'Rechte', sub: 'Admins können die Gruppe und alle Fahrten ändern, alle anderen nur ihre eigenen Fahrten.',
  body: list(...members().map((m) => row({
    lead: m.person_id && personById(m.person_id) ? avatar(m.person_id, 44) : dot('users'),
    title: h('span', {}, m.display_name || 'Unbekannt', m.user_id === myUserId() ? ' (du)' : ''),
    sub: personById(m.person_id) ? `Platz „${nameOf(m.person_id)}“` : 'hat noch keinen Platz',
    trail: h('span', { class: 'row-inline' },
      h('label', { class: 'mini-switch' }, 'Admin', h('input', { type: 'checkbox', class: 'switch', checked: m.role === 'admin', onchange: (e) => attempt(() => setRole(m.user_id, e.target.checked ? 'admin' : 'member')) })),
      m.user_id !== myUserId() ? h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': 'Entfernen', onclick: () => { if (confirm(`${m.display_name} aus der Gruppe entfernen? Der Platz bleibt erhalten.`)) attempt(() => removeMember(m.user_id)); } }, icon('x', { size: 22 })) : null),
  }))),
}));

// ---------- Verlauf ----------

// Geladener Verlauf: rows bleibt null, bis er da ist. Jedes Öffnen beginnt mit einem neuen Objekt.
let logUi = null;
function loadHistory() {
  const mine = { rows: null, failed: false };
  logUi = mine;
  loadLog().then((r) => { mine.rows = r; }).catch(() => { mine.failed = true; }).then(() => { if (logUi === mine) rerender(); });
}
/** Ältere Einträge nennen noch „krank“, das zeigen wir niemandem mehr. */
const logText = (action) => String(action || '').replace(/: krank (?=\d)/, ': abwesend ');
/** „Ben hat die Gruppe verlassen“ ist ein ganzer Satz, alles andere eine Notiz: Dann steht der Name unten beim Zeitpunkt. */
function logRow({ actor, action, at }) {
  const text = logText(action);
  const who = !actor || actor === 'Mitfahrer' ? 'Ein Mitfahrer' : actor; // ohne Konto und noch ohne Namen
  const when = new Date(at).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return /^(hat|ist) /.test(text) ? row({ title: h('span', {}, h('strong', {}, who), ' ', text), sub: when }) : row({ title: text, sub: `${who}, ${when}` });
}
registerSheet('log', () => {
  if (!logUi) loadHistory();
  const { rows, failed } = logUi;
  return sheet({
    title: 'Wer hat was geändert?',
    body: rows?.length ? list(...rows.slice(0, 100).map(logRow))
      : note(failed ? 'Der Verlauf konnte nicht geladen werden.' : rows ? 'Es gibt noch keine Änderungen.' : 'Lädt …'),
  });
});
onLeave(['log'], () => { logUi = null; });
