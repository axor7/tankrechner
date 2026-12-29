// Nur in der App: Erinnerung vor der Fahrt und Widgets für den Startbildschirm. Beides gilt nur für dieses Gerät,
// deshalb merkt sich das Handy die Einstellung selbst (android/…/GlancePlugin.java).
import { glance } from '../platform.js';
import { h, icon, list, row, switchRow, seg, btn, note, banner, registerSheet, openSheet, sheet, attempt } from '../kit.js';
import { update } from '../state.js';
import { canPush, pushState, switchPush } from '../push.js';

const rerender = () => update(() => {});
const lead = (ic) => icon(ic, { size: 24 });
const TIMES = [[15, '15 Min.'], [30, '30 Min.'], [60, '60 Min.']];

let phone = { minutes: 0, allowed: true, live: 'none', canAdd: false }; // Antwort von GlancePlugin.state
let refused = false; // wollte einschalten, aber das Handy erlaubt es nicht
const take = (next) => { phone = next; if (phone.allowed) refused = false; rerender(); };
const load = () => glance().state().then(take);
if (glance()) {
  load();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); }); // zurück aus den Einstellungen des Handys
}

const remind = (minutes) => attempt(async () => { const next = await glance().remind(minutes); refused = minutes > 0 && !next.allowed; take(next); });

const push = (on) => attempt(async () => { refused = !await switchPush(on); rerender(); });

/** Zeilen für die Einstellungen, auf der Website keine. */
export const phoneRows = () => (glance() ? [
  row({ lead: lead('bell'), title: 'Mitteilungen', sub: [phone.minutes ? `${phone.minutes} Minuten vor der Fahrt` : '', canPush() && pushState().on ? 'Wenn du abgeholt wirst' : ''].filter(Boolean).join(', ') || 'Aus', onClick: () => openSheet('notices') }),
  row({ lead: lead('layout-grid'), title: 'Widgets', sub: 'Für den Startbildschirm', onClick: () => openSheet('widgets') }),
] : []);

registerSheet('notices', () => sheet({
  title: 'Mitteilungen', sub: 'Gilt nur auf diesem Gerät.',
  body: [
    refused ? banner({ tone: 'warn', ic: 'bell', title: 'Dein Handy lässt keine Mitteilungen von Spritfair zu.', buttons: [btn('Erlauben', { kind: 'primary', small: true, onClick: () => glance().settings(false) })] }) : null,
    list(
      switchRow({ title: 'Vor der Fahrt erinnern', sub: 'Mit Countdown bis zur Abfahrt oder Abholung', checked: phone.minutes > 0, onChange: (on) => remind(on ? 30 : 0) }),
      phone.minutes && phone.live === 'off' ? row({ title: 'Oben in der Statusleiste zeigen', sub: 'Schalte dafür auf der nächsten Seite Live-Infos ein', onClick: () => glance().settings(true) }) : null,
      canPush() ? switchRow({ title: 'Wenn du abgeholt wirst', sub: 'Wenn dein Fahrer losfährt und 10 Minuten bevor er da ist, auch bei geschlossener App', checked: pushState().on, onChange: push }) : null),
    phone.minutes ? h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Wie lange vorher?'), seg(TIMES, phone.minutes, remind)) : null,
    note('Die Zeiten kommen aus eurem Plan. Sagt jemand ab, ändert sich die Mitteilung, sobald du die App öffnest.'),
  ],
}));

const WIDGETS = [
  ['ride', 'Nächste Fahrt', 'Klein, mit Uhrzeit'],
  ['rideWide', 'Nächste Fahrt mit Halten', 'Breit, wer wann einsteigt'],
  ['week', 'Woche', 'Breit, wer an welchem Tag mitfährt'],
  ['money', 'Kasse', 'Klein, was du bekommst oder gibst'],
];
registerSheet('widgets', () => sheet({
  title: 'Widgets', sub: phone.canAdd ? 'Tippe an, was auf deinen Startbildschirm soll.' : null,
  body: [
    phone.canAdd ? list(...WIDGETS.map(([kind, title, sub]) => row({ title, sub, chevron: false, trail: h('span', { class: 'row-chev' }, icon('plus', { size: 24 })), onClick: () => glance().addWidget(kind) })))
      : note('Halte eine freie Stelle auf dem Startbildschirm gedrückt, tippe auf „Widgets“ und suche Spritfair.'),
    note('Widgets zeigen den Stand vom letzten Öffnen der App.'),
  ],
}));
