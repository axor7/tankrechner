// Abläufe im Vollbild (ohne Reiter): Willkommen, Anmelden/Registrieren, Passwort, Einrichten in Schritten,
// „Wer bist du?“ / „Bist du Max?“ und die ersten Angaben eines neuen Mitfahrers. Eine Frage pro Bildschirm.
import { state, update, rerender, personById, activePersons, todayIso } from '../state.js';
import { FUELS } from '../calc.js';
import { hasPlan } from '../model.js';
import { inGroup, isAdmin, isLoggedIn, isGuest, claims, claimPerson, claimNew, myProfile, updateProfile, hasPendingJoin, pendingClaim, clearClaimOffer, parseJoin, setPendingJoin, joinWith, signIn, signUp, leaveSignIn, requestPasswordReset, setNewPassword, isRecovering, cancelRecovery, accountReady,
  switchingTo, localHasData, allGroups, switchGroup, createGroup, isFreshGroup, cancelNewGroup, groupSetupDone, leaveGroup, groupName, myName, accountData } from '../account.js';
import { me, setAddress, setMyName, addPerson, adminSet, setGroupCar, applyAccountDefaults } from '../actions.js';
import { openPairs } from '../derived.js';
import { data } from '../engine.js';
import { addressInput } from '../address.js';
import { h, icon, appMark, list, row, btn, field, avatar, dot, roundBtn, attempt, toast, registerSheet, openSheet, closeSheet, sheet } from '../kit.js';
import { landscape, progressRoad, crossRoad } from '../road.js';
import { rhythmEditor } from './day.js';
import { openTripCalc } from './tripcalc.js';
import { signInWays, askSignOut } from './signin.js';
import { deleteLabel } from './deleteaccount.js';
import { nameOf, shortLabel, rhythmText } from '../plan.js';
import { stateName } from '../holidays.js';
import { legalPages } from '../legal.js';
import { fmtEuro, joinNames } from '../ui.js';


/** Eine Seite eines Ablaufs: oben Zurück und die Straße als Fortschritt, große Frage, Inhalt, unten der Hauptknopf. */
function page({ step, steps, back, title, text, body, foot, tone = '', art }) {
  return h('div', { class: `flow ${tone}` },
    h('div', { class: 'flow-top' }, back ? roundBtn('arrow-left', 'Zurück', back, { cls: 'back' }) : null, steps ? progressRoad(step, steps) : null),
    art || null,
    h('div', { class: 'flow-body' },
      h('h1', {}, title),
      text ? h('p', { class: 'flow-text' }, text) : null,
      ...[body].flat().filter(Boolean)),
    foot ? h('div', { class: 'flow-foot' }, ...[foot].flat().filter(Boolean)) : null);
}

// ---------- Welcher Ablauf ist dran? ----------

/** Liefert den Ablauf, der gerade gezeigt werden muss – oder null für die normale App. */
export function currentFlow() {
  if (!accountReady()) return 'loading';
  if (switchingTo()) return 'switching';
  if (isRecovering()) return 'newpass';
  const f = state.ui.flow;
  if (['login', 'register', 'forgot', 'password'].includes(f)) return f;
  if (f === 'newgroup' && isLoggedIn()) return isGuest() ? 'register' : f; // gründen geht nur mit Konto
  if (hasPendingJoin() && (!isLoggedIn() || (isGuest() && !inGroup()))) return 'register';
  // Angemeldet, aber gerade in keiner Gruppe (und nichts auf dem Gerät): Übersicht statt leerer Einrichtung
  if (isLoggedIn() && !inGroup() && !localHasData()) return 'hub';
  if (!state.ui.welcomeDone && !inGroup() && !hasPendingJoin()) return 'welcome';
  if (inGroup() && !me()) return 'claim';
  if (isAdmin() && !state.setupDone) return 'setup';
  if (inGroup() && !isAdmin()) {
    const prof = myProfile();
    const p = personById(me());
    if (!prof.onboarded && !(p && (p.address?.lat || prof.noAddress) && hasPlan(p))) return 'member';
  }
  return null;
}

export function renderFlow(el, flow) {
  const fn = { loading, switching: loading, welcome, hub, newgroup: newGroup, login: auth, register: auth, forgot, password: newPassword, newpass: newPassword, setup, claim, member }[flow];
  el.append(fn(flow));
}

const loading = (flow) => h('div', { class: 'flow blue center' },
  appMark({ big: true }),
  flow === 'switching' ? h('p', { class: 'flow-text' }, `„${switchingTo()}“ wird geöffnet …`) : null);

// ---------- Angemeldet, aber in keiner Gruppe ----------

const hubUi = { code: '' };
function hub() {
  const list = allGroups();
  return page({
    title: `Hallo ${myName()}!`,
    text: list.length ? 'Wähle eine Gruppe oder starte eine neue.' : 'Du bist gerade in keiner Gruppe. Starte eine neue oder tritt mit einem Code bei.',
    body: [
      list.length ? groupList(list) : null,
      btn('Neue Gruppe', { kind: 'primary', full: true, ic: 'plus', onClick: () => update((s) => { s.ui.flow = 'newgroup'; }) }),
      joinForm(hubUi),
    ],
    foot: [
      h('button', { type: 'button', class: 'link-btn', onclick: askSignOut }, 'Abmelden'),
      h('button', { type: 'button', class: 'link-btn danger', onclick: () => openSheet('delete-account') }, deleteLabel()),
    ],
  });
}

/** Liste von Gruppen zum Wechseln (auch im Fenster „Deine Gruppen“). */
export function groupList(items, { onPicked } = {}) {
  return list(...items.map((g) => row({
    lead: dot(g.local ? 'smartphone' : 'users'),
    title: g.name, sub: g.local ? 'ohne Konto, nur hier' : g.role === 'admin' ? 'Admin' : 'Mitfahrer',
    trail: g.current ? icon('check', { size: 24 }) : null, chevron: !g.current,
    onClick: g.current ? null : () => { onPicked?.(); attempt(() => switchGroup(g)); },
  })));
}

/** Mit Code oder Link beitreten. */
export function joinForm(ui) {
  return h('form', { class: 'inline-form', onsubmit: (e) => {
    e.preventDefault();
    const j = parseJoin(ui.code);
    if (!j) { toast('Das ist kein gültiger Code.', 'error'); return; }
    attempt(async () => { await joinWith(j); ui.code = ''; });
  } },
  h('input', { type: 'text', placeholder: 'Einladungscode', autocapitalize: 'characters', value: ui.code, 'data-focus-key': 'join-code', oninput: (e) => { ui.code = e.target.value; } }),
  h('button', { type: 'submit', class: 'btn tinted' }, 'Beitreten'));
}

// ---------- Neue Gruppe ----------

const ng = { name: '', busy: false };
function newGroup() {
  const acc = accountData();
  const known = [acc.address?.label ? 'Adresse' : null, acc.car?.consumption ? 'Auto' : null, acc.paypal ? 'PayPal' : null].filter(Boolean);
  const submit = (e) => {
    e?.preventDefault();
    if (!ng.name.trim() || ng.busy) return;
    ng.busy = true; rerender();
    attempt(async () => {
      Object.assign(sd, { names: '', arrive: null, leave: null, car: null });
      await createGroup(ng.name);
      ng.name = '';
      update((s) => { s.ui.flow = null; s.ui.setupStep = 0; s.ui.screen = 'rides'; s.ui.welcomeDone = true; });
    }).finally(() => { ng.busy = false; rerender(); });
  };
  return page({
    back: closeFlow, title: 'Wie heißt eure Gruppe?',
    text: known.length ? `${joinNames(['Name', ...known])} werden aus deinem Konto übernommen.` : null,
    body: h('form', { class: 'stack', onsubmit: submit },
      field('Name der Gruppe', h('input', { type: 'text', value: ng.name, placeholder: 'z. B. Arbeit Erfurt', maxlength: 80, 'data-focus-key': 'ng-name', 'data-autofocus': '', oninput: (e) => { ng.name = e.target.value; rerender(); } }))),
    foot: btn(ng.busy ? 'Wird erstellt …' : 'Weiter', { kind: 'primary', full: true, disabled: !ng.name.trim() || ng.busy, onClick: submit }),
  });
}

// ---------- Willkommen ----------

const text = (label, onClick) => h('button', { type: 'button', class: 'link-btn', onclick: onClick }, label);

function welcome() {
  return h('div', { class: 'flow blue welcome' }, landscape(),
    h('div', { class: 'welcome-top' },
      h('img', { class: 'welcome-mark', src: './icons/zeichen.svg', alt: '' }),
      h('h1', {}, h('img', { src: './icons/spritfair-weiss.svg', alt: 'Spritfair' })),
      h('p', {}, 'Zusammen fahren.', h('br'), 'Sprit fair teilen.')),
    h('div', { class: 'welcome-actions' },
      btn('Fahrgemeinschaft gründen', { kind: 'yellow', full: true, onClick: () => update((s) => { s.ui.welcomeDone = true; s.ui.setupStep = 0; }) }),
      btn('Ich fahre nur mit', { kind: 'glass', full: true, onClick: () => openSheet('join') }),
      h('div', { class: 'welcome-links' },
        text('Anmelden', () => update((s) => { s.ui.flow = 'login'; })),
        text('Kosten ausrechnen', openTripCalc),
        text('Beispiel', data.example)),
      legalPages().length ? h('div', { class: 'welcome-legal' }, legalPages().map(([title, url]) => h('a', { href: url, target: '_blank', rel: 'noopener' }, title))) : null));
}

const join = { code: '' };
registerSheet('join', () => {
  const go = () => {
    const j = parseJoin(join.code);
    if (!j) { toast('Das ist kein gültiger Code.', 'error'); return; }
    closeSheet();
    setPendingJoin(j);
    if (isLoggedIn()) attempt(() => joinWith(j));
  };
  return sheet({
    tone: 'sky', title: 'Wie lautet dein Code?', sub: 'Er steht in der Einladung. Wenn du einen Link bekommen hast, tippe einfach darauf.',
    body: h('form', { onsubmit: (e) => { e.preventDefault(); go(); } },
      h('input', { type: 'text', class: 'code-input', 'aria-label': 'Einladungscode', placeholder: 'Code oder Link', autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, value: join.code, 'data-focus-key': 'w-code', 'data-autofocus': '', oninput: (e) => { join.code = e.target.value; } })),
    foot: btn('Weiter', { kind: 'primary', full: true, onClick: go }),
  });
});

// ---------- Anmelden / Registrieren ----------

const form = { name: '', email: '', password: '', password2: '', busy: false, sent: '', byMail: false };
const closeFlow = () => { form.byMail = false; update((s) => { s.ui.flow = null; }); };

function auth(flow) {
  const register = flow === 'register';
  const upgrade = isGuest() && !hasPendingJoin(); // aus „ohne Konto“ wird ein Konto
  if (upgrade) form.name ||= accountData().name;
  const submit = (e) => {
    e.preventDefault();
    form.busy = true; rerender();
    attempt(async () => {
      if (register) await signUp(form.name, form.email, form.password);
      else await signIn(form.email, form.password);
      Object.assign(form, { password: '', byMail: false });
      if (upgrade) toast('Dein Konto ist angelegt.', 'ok');
      leaveSignIn();
    }).finally(() => { form.busy = false; rerender(); });
  };
  const invited = hasPendingJoin();
  const other = upgrade && inGroup() ? null : h('button', { type: 'button', class: 'link-btn', onclick: () => update((s) => { s.ui.flow = register ? 'login' : 'register'; }) }, register ? 'Ich habe schon ein Konto' : 'Neues Konto anlegen');
  const head = {
    title: !register ? 'Willkommen zurück' : invited ? 'Du bist eingeladen' : 'Konto anlegen',
    text: invited ? 'Noch ein Schritt, dann bist du dabei.' : upgrade ? (state.ui.flow === 'newgroup' ? 'Zum Gründen brauchst du ein Konto.' : 'Dein Platz und deine Einträge bleiben.') : register ? 'Damit seht ihr alle dieselben Fahrten.' : null,
  };
  // Erst die einfachen Wege, das Formular nur auf Wunsch
  const ways = form.byMail ? null : signInWays();
  if (ways) return page({ ...head, back: closeFlow, tone: 'sky', body: [ways, btn('Weiter mit E-Mail', { kind: 'plain', full: true, onClick: () => { form.byMail = true; rerender(); } })], foot: other });
  return page({
    ...head,
    back: form.byMail && signInWays() ? () => { form.byMail = false; rerender(); } : closeFlow,
    body: h('form', { class: 'stack', id: 'auth-form', onsubmit: submit },
      register ? field('Dein Name', h('input', { type: 'text', required: true, autocomplete: 'name', value: form.name, oninput: (e) => { form.name = e.target.value; } })) : null,
      field('E-Mail', h('input', { type: 'email', required: true, autocomplete: 'email', value: form.email, oninput: (e) => { form.email = e.target.value; } })),
      field('Passwort', h('input', { type: 'password', required: true, minlength: 6, autocomplete: register ? 'new-password' : 'current-password', value: form.password, oninput: (e) => { form.password = e.target.value; } }), register ? 'Mindestens 6 Zeichen' : null),
      h('button', { type: 'submit', class: 'btn primary full', disabled: form.busy }, form.busy ? 'Einen Moment …' : register ? 'Konto anlegen' : 'Anmelden')),
    foot: [
      other,
      register ? null : h('button', { type: 'button', class: 'link-btn', onclick: () => update((s) => { s.ui.flow = 'forgot'; }) }, 'Passwort vergessen?'),
    ],
  });
}

function forgot() {
  if (form.sent) {
    return page({ back: () => { form.sent = ''; update((s) => { s.ui.flow = 'login'; }); }, title: 'Die E-Mail ist unterwegs',
      text: `Falls es ein Konto für ${form.sent} gibt, kommt gleich ein Link. Damit legst du ein neues Passwort fest. Der Link gilt eine Stunde.` });
  }
  return page({
    back: () => update((s) => { s.ui.flow = 'login'; }), title: 'Passwort vergessen?', text: 'Du bekommst einen Link, mit dem du ein neues Passwort festlegst.',
    body: h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); attempt(async () => { await requestPasswordReset(form.email); form.sent = form.email; rerender(); }); } },
      field('E-Mail', h('input', { type: 'email', required: true, autocomplete: 'email', value: form.email, oninput: (e) => { form.email = e.target.value; } })),
      h('button', { type: 'submit', class: 'btn primary full' }, 'Link schicken')),
  });
}

function newPassword(flow) {
  return page({
    back: flow === 'newpass' ? cancelRecovery : closeFlow, title: 'Neues Passwort',
    body: h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (form.password !== form.password2) { toast('Die Passwörter stimmen nicht überein.', 'error'); return; }
      attempt(async () => { await setNewPassword(form.password); form.password = ''; form.password2 = ''; toast('Gespeichert', 'ok'); closeFlow(); });
    } },
    field('Neues Passwort', h('input', { type: 'password', required: true, minlength: 6, autocomplete: 'new-password', oninput: (e) => { form.password = e.target.value; } })),
    field('Noch einmal', h('input', { type: 'password', required: true, minlength: 6, autocomplete: 'new-password', oninput: (e) => { form.password2 = e.target.value; } })),
    h('button', { type: 'submit', class: 'btn primary full' }, 'Speichern')),
  });
}

// ---------- Einrichten (Fahrer) ----------

const KINDS = [['school', 'Schule oder Ausbildung', 'Schulferien und Feiertage sind frei'], ['work', 'Arbeit', 'Feiertage sind frei'], ['other', 'Etwas anderes', 'Freie Tage trägst du selbst ein']];
const sd = { names: '', arrive: null, leave: null, car: null };

function setup() {
  const steps = 6;
  const step = Math.min(state.ui.setupStep || 0, steps - 1);
  const go = (k) => update((s) => { s.ui.setupStep = k; });
  const next = () => go(step + 1);
  const back = step > 0 ? () => go(step - 1)
    : isFreshGroup() ? () => { if (confirm(`Einrichtung abbrechen? Die Gruppe „${groupName()}“ wird wieder gelöscht.`)) attempt(cancelNewGroup); }
      : !inGroup() ? () => update((s) => { s.ui.welcomeDone = false; }) : null;
  const driver = personById(state.defaultDriver);
  const others = activePersons().filter((p) => p.id !== state.defaultDriver);
  const common = { step, steps, back };
  if (step === 0) {
    return page({ ...common, title: 'Wohin fahrt ihr?',
      body: h('div', { class: 'choices' }, KINDS.map(([k, label, sub]) => h('button', {
        type: 'button', class: `choice ${state.kind === k ? 'on' : ''}`, 'aria-pressed': String(state.kind === k),
        onclick: () => {
          const today = todayIso();
          attempt(() => adminSet((s) => { s.kind = k; s.holidays = { ...s.holidays, enabled: k === 'school', from: today, fetchedAt: 0, public: { ...(s.holidays?.public || {}), enabled: k !== 'other', from: today, fetchedAt: 0 } }; }, `Gruppenart: ${label}`));
          next();
        },
      }, h('span', { class: 'choice-ring' }), h('span', {}, h('strong', {}, label), h('span', {}, sub))))) });
  }
  if (step === 1) {
    sd.arrive ??= state.times?.arrive || '';
    sd.leave ??= state.times?.leave || '';
    return page({ ...common, title: state.kind === 'work' ? 'Wo arbeitet ihr?' : 'Wo ist das Ziel?', text: 'Aus den Uhrzeiten berechnet die App für jeden die Abholzeit.',
      body: [
        field('Ziel', addressInput({ value: state.destination, placeholder: 'Adresse oder Name suchen', focusKey: 'su-dest', onSelect: (a) => a && attempt(() => adminSet((s) => { s.destination = a; }, `Ziel: ${a.label}`)) })),
        h('div', { class: 'two' },
          field('Ankunft', h('input', { type: 'time', value: sd.arrive, onchange: (e) => { sd.arrive = e.target.value; } })),
          field('Rückfahrt ab', h('input', { type: 'time', value: sd.leave, onchange: (e) => { sd.leave = e.target.value; } }))),
      ],
      foot: btn('Weiter', { kind: 'primary', full: true, disabled: !state.destination?.lat, onClick: () => { attempt(() => adminSet((s) => { s.times = { arrive: sd.arrive || '', leave: sd.leave || '' }; })); next(); } }) });
  }
  if (step === 2) {
    return page({ ...common, title: 'Wo startest du?', text: 'Gib deinen Namen ein und den Ort, an dem die Fahrt beginnt.',
      body: [
        field('Name', h('input', { type: 'text', autocomplete: 'given-name', value: driver?.name && driver.name !== 'Ich' ? driver.name : '', 'data-focus-key': 'su-name', onchange: (e) => e.target.value.trim() && attempt(() => setMyName(e.target.value.trim())) })),
        field('Startadresse', addressInput({ value: driver?.address, allowLocate: true, focusKey: 'su-start', onSelect: (a) => a && attempt(() => setAddress(state.defaultDriver, a)) })),
      ],
      foot: btn('Weiter', { kind: 'primary', full: true, disabled: !driver?.address?.lat, onClick: next }) });
  }
  if (step === 3) {
    const local = (sd.car ??= { consumption: state.car.consumption, fuel: state.car.fuel, price: state.price.manual });
    return page({ ...common, title: 'Was verbraucht dein Auto?', text: 'Den Spritpreis kann die App später auch automatisch holen.',
      body: [
        h('div', { class: 'two' },
          field('Liter auf 100 km', h('input', { type: 'number', step: 0.1, min: 0, inputmode: 'decimal', value: local.consumption, oninput: (e) => { local.consumption = Number(e.target.value); } })),
          field('Kraftstoff', h('select', { onchange: (e) => { local.fuel = e.target.value; } }, Object.entries(FUELS).map(([k, f]) => h('option', { value: k, selected: k === local.fuel }, f.label))))),
        field('Euro pro Liter', h('input', { type: 'number', step: 0.001, min: 0, inputmode: 'decimal', value: local.price, oninput: (e) => { local.price = Number(e.target.value); } })),
      ],
      foot: btn('Weiter', { kind: 'primary', full: true, onClick: () => { attempt(() => setGroupCar({ consumption: Number(local.consumption) || state.car.consumption, fuel: local.fuel, price: Number(local.price) || state.price.manual })).then((ok) => ok && next()); } }) });
  }
  if (step === 4) {
    const free = { school: 'In den Schulferien und an Feiertagen', work: 'An Feiertagen' }[state.kind];
    const land = stateName(state.holidays?.region);
    return page({ ...common, title: 'Wann fährst du?', text: free ? `${free}${land ? ` (${land})` : ''} fährt nach Plan niemand.` : null, body: rhythmEditor(state.defaultDriver, { saveLabel: 'Weiter', onSaved: next }) });
  }
  return page({ ...common, title: 'Wer fährt mit?', text: 'Gib erst einmal nur die Namen ein. Einladen kannst du alle später.',
    body: [
      others.length ? list(...others.map((p) => row({ lead: avatar(p.id, 44), title: p.name, sub: rhythmText(p) }))) : null,
      h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault(); for (const n of sd.names.split(',').map((x) => x.trim()).filter(Boolean)) attempt(() => addPerson(n)); sd.names = ''; rerender(); } },
        h('input', { type: 'text', placeholder: 'Name', value: sd.names, 'data-focus-key': 'su-names', oninput: (e) => { sd.names = e.target.value; } }),
        h('button', { type: 'submit', class: 'btn tinted' }, 'Hinzufügen')),
    ],
    foot: btn(others.length ? 'Fertig' : 'Später', { kind: 'primary', full: true, onClick: () => attempt(() => { adminSet((s) => { s.setupDone = true; s.ui.screen = 'rides'; }, 'Einrichtung abgeschlossen'); groupSetupDone(); }) }) });
}

// ---------- Platz übernehmen ----------

const claimUi = { pick: null, newName: '' };

function claim() {
  const offer = pendingClaim();
  const taken = claims();
  const pick = claimUi.pick || (offer && !taken.has(offer) ? offer : null);
  if (pick && personById(pick)) {
    const p = personById(pick);
    const owe = openPairs().filter((x) => x.from === pick).reduce((a, x) => a + x.total, 0);
    return page({
      back: () => { claimUi.pick = null; clearClaimOffer(); },
      tone: 'sky joining', art: h('div', { class: 'join-art' }, crossRoad(avatar(pick, 160))),
      title: `Bist du ${p.name}?`, text: `${nameOf(state.defaultDriver)} hat dir einen Platz in „${groupName()}“ freigehalten.`,
      body: list(
        row({ title: 'Abholung', value: shortLabel(p.address?.label) || 'noch offen' }),
        row({ title: 'Rhythmus', value: rhythmText(p) }),
        row({ title: 'Offen', value: owe > 0.004 ? fmtEuro(owe) : 'nichts' })),
      foot: [
        btn('Ja, das bin ich', { kind: 'primary', full: true, onClick: () => attempt(async () => { await claimPerson(pick); claimUi.pick = null; applyAccountDefaults(); toast(`Willkommen, ${p.name}!`, 'ok'); }) }),
        btn('Nein, jemand anders', { kind: 'plain', full: true, onClick: () => { claimUi.pick = null; clearClaimOffer(); } }),
      ],
    });
  }
  const free = activePersons().filter((p) => !taken.has(p.id) && !p.id.startsWith('u:')); // u: selbst angelegter Platz, gehört fest zu einem Konto
  claimUi.newName ||= free.length ? '' : accountData().name || '';
  return page({
    back: () => { if (confirm(`„${groupName()}“ wieder verlassen?`)) attempt(() => leaveGroup()); },
    title: 'Wer bist du?', text: `Du trittst der Gruppe „${groupName()}“ bei. ${free.length ? 'Wähle deinen Namen aus.' : 'Trage deinen Namen ein.'}`,
    body: [
      free.length ? list(...free.map((p) => row({ lead: avatar(p.id, 44), title: p.name, sub: shortLabel(p.address?.label) || rhythmText(p), onClick: () => { claimUi.pick = p.id; rerender(); } }))) : null,
      h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault(); if (claimUi.newName.trim()) attempt(async () => { await claimNew(claimUi.newName.trim()); claimUi.newName = ''; applyAccountDefaults(); }); } },
        h('input', { type: 'text', placeholder: free.length ? 'Nicht dabei? Dein Name' : 'Dein Name', value: claimUi.newName, 'data-focus-key': 'cl-new', oninput: (e) => { claimUi.newName = e.target.value; } }),
        h('button', { type: 'submit', class: 'btn tinted' }, 'Weiter')),
    ],
  });
}

// ---------- Neuer Mitfahrer: Adresse, Rhythmus ----------

function member() {
  const mine = me();
  const p = personById(mine);
  const prof = myProfile();
  const needsAddr = !(p?.address?.lat || prof.noAddress) || state.ui.memberStep === 0;
  if (needsAddr && state.ui.memberStep !== 1) {
    return page({ step: 0, steps: 2, title: 'Wo wirst du abgeholt?', text: 'Du zahlst nur für die Strecke ab hier.',
      body: [
        addressInput({ value: p?.address, placeholder: 'Deine Adresse', allowLocate: true, near: personById(state.defaultDriver)?.address, focusKey: 'm-addr', onSelect: (a) => a && attempt(() => setAddress(mine, a)) }),
        h('button', { type: 'button', class: 'link-btn', onclick: () => { updateProfile((d) => { d.noAddress = true; }); update((s) => { s.ui.memberStep = 1; }); } }, 'Ich steige beim Fahrer ein'),
      ],
      foot: btn('Weiter', { kind: 'primary', full: true, disabled: !p?.address?.lat, onClick: () => update((s) => { s.ui.memberStep = 1; }) }) });
  }
  return page({ step: 1, steps: 2, back: () => update((s) => { s.ui.memberStep = 0; }), title: 'Wann fährst du mit?', text: 'Einzelne Tage kannst du später jederzeit ändern.',
    body: rhythmEditor(mine, { saveLabel: 'Fertig', onSaved: () => { updateProfile((d) => { d.planChecked = true; d.onboarded = true; }); update((s) => { s.ui.memberStep = null; s.ui.screen = 'rides'; }); } }) });
}

