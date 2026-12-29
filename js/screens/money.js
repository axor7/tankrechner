// Bereich „Kasse“: wer wem wie viel gibt. Oben der eine Betrag und die Spuren zu der Person, die das Geld bekommt,
// darunter alles, was zu tun ist. Bezahlt wird je Person, bei Bedarf nur für einzelne Wochen.
import { state, update, rerender, personById, todayIso } from '../state.js';
import { aggregate, addDays, mondayOf, toISODate } from '../calc.js';
import { isAdmin, inGroup, claims } from '../account.js';
import { me, markPaid, confirmPayment, canUndo } from '../actions.js';
import { entries, toConfirm, myRejected, myWeek, forecast, openPairs, paidHistory } from '../derived.js';
import { paymentMessage, paypalLink, paypalUser } from '../pay.js';
import { h, icon, section, list, row, btn, note, banner, avatar, noApp, isPlaceholder, registerSheet, onLeave, openSheet, backSheet, closeSheet, sheet, attempt, toast, copyText } from '../kit.js';
import { moneyLanes, pairLane, ring, landscape } from '../road.js';
import { nameOf } from '../plan.js';
import { weekName } from './week.js';
import { fmtEuro, fmtKm, fmtDate, joinNames } from '../ui.js';

const VIA = { cash: 'Bar', paypal: 'PayPal', bank: 'Überweisung' };
const VIA_TEXT = { cash: 'bar', paypal: 'per PayPal', bank: 'per Überweisung' };

// ---------- PayPal: Betrag kopieren, kurz zeigen, dann öffnen ----------
// Die PayPal-App übernimmt den Betrag aus dem Link oft nicht. Deshalb liegt er beim Öffnen schon in der
// Zwischenablage – in PayPal einfach ins Betragsfeld einfügen.

const PP_DELAY = 700; // ms – lang genug zum Lesen, kurz genug, dass der Browser das Öffnen noch erlaubt
const PP_SHOW = 6000; // so lange bleibt der Knopf grün
const ppCopied = { key: null, until: 0, ok: true };

async function copyQuiet(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* ältere Browser */ }
  try {
    const ta = h('textarea', { readonly: true, style: { position: 'fixed', top: '0', opacity: '0' } });
    ta.value = text;
    (document.querySelector('dialog[open]') || document.body).append(ta); // außerhalb eines offenen Fensters wäre es gesperrt
    ta.focus();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

function openLink(link) {
  const w = window.open(link, '_blank');
  if (w) w.opener = null;
  else location.href = link; // Fenster blockiert → im selben Tab
}

function paypalButton(key, amount, link, onPicked) {
  const copied = ppCopied.key === key && Date.now() < ppCopied.until;
  const done = (ok) => [icon('check', { size: 24 }), h('span', { class: 'btn-lines' },
    h('span', {}, ok ? `${fmtEuro(amount)} kopiert` : 'PayPal öffnet sich …'),
    h('small', {}, ok ? 'PayPal öffnet sich. Füge den Betrag dort ein.' : `Betrag: ${fmtEuro(amount)}`))];
  if (copied) return h('button', { type: 'button', class: 'btn success full pp-btn', onclick: () => openLink(link) }, ...done(ppCopied.ok));
  return h('button', {
    type: 'button', class: 'btn primary full pp-btn',
    onclick: async (e) => {
      const el = e.currentTarget;
      const copying = copyQuiet(amount.toFixed(2).replace('.', ','));
      Object.assign(ppCopied, { key, until: Date.now() + PP_SHOW, ok: true });
      el.classList.replace('primary', 'success');
      el.replaceChildren(...done(true));
      const ok = await copying;
      if (!ok) { ppCopied.ok = false; el.replaceChildren(...done(false)); }
      onPicked();
      setTimeout(() => openLink(link), PP_DELAY);
      setTimeout(() => rerender(), PP_SHOW + 100); // danach wieder der normale Knopf
    },
  }, 'Mit PayPal bezahlen');
}
const pairOf = (from, to) => openPairs().find((p) => p.from === from && p.to === to);
/** Kilometer noch geschätzt? Dann kann sich der Betrag noch leicht ändern. */
const isRough = (...pairs) => pairs.some((p) => p.items.some((d) => d.estimated));
const amountText = (p) => `${isRough(p) ? 'ca. ' : ''}${fmtEuro(p.total)}`;
/** Nur zu viel Bezahltes, keine Fahrten: Geld geht zurück. */
const isRefund = (p) => p.items.every((d) => d.amount <= 0);
/** Was hinter dem Betrag einer Woche steckt */
const weekInfo = (d) => (d.amount > 0 ? count(d.trips, 'Fahrt', 'Fahrten') : d.due < 0 ? 'wird verrechnet' : 'zu viel bezahlt');
const sum = (xs, f) => Math.round(xs.reduce((a, x) => a + f(x), 0) * 100) / 100;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const openPair = (p) => openSheet('pair', { from: p.from, to: p.to });

// ---------- Zu bestätigen ----------

function confirmations(mine) {
  const accounts = claims();
  const out = toConfirm(mine, { admin: isAdmin(), hasAccount: (pid) => !inGroup() || accounts.has(pid) }).map((g) => {
    const via = g.items[0]?.pending?.via;
    return banner({
      lead: avatar(g.from, 44),
      title: `${nameOf(g.from)} hat ${fmtEuro(g.total)} ${g.to === mine ? '' : `an ${nameOf(g.to)} `}als bezahlt gemeldet.`,
      text: `${g.items.length > 1 ? `${g.items.length} Wochen` : weekName(g.items[0].week)}${via ? ` (${VIA_TEXT[via] || via})` : ''}. Stimmt das?`,
      buttons: [
        btn('Nein', { small: true, onClick: () => { if (confirm(`Ist die Zahlung von ${nameOf(g.from)} nicht angekommen? Der Betrag ist dann wieder offen.`)) attempt(() => confirmPayment(g.items, false)); } }),
        btn('Ja, stimmt', { kind: 'primary', small: true, onClick: () => attempt(() => { confirmPayment(g.items, true); toast('Bestätigt', 'ok'); }) }),
      ],
    });
  });
  const rejected = mine ? myRejected(mine) : [];
  if (rejected.length) {
    const names = [...new Set(rejected.map((d) => nameOf(d.to)))];
    out.push(banner({ tone: 'bad', ic: 'circle-alert', title: `${joinNames(names)} ${names.length > 1 ? 'haben' : 'hat'} dein Geld nicht bekommen`, text: `${fmtEuro(sum(rejected, (d) => d.due))} sind wieder offen.` }));
  }
  return out;
}

// ---------- Bereich ----------

const person = (pid, name) => h('span', { class: 'pair-end' }, avatar(pid, 76), h('span', {}, name));

/** Eine Zeile je Person: „Du gibst Ben“ oder „Anna gibt Ben“ */
function pairRow(p, mine) {
  const other = p.from === mine ? p.to : p.from;
  const title = p.from === mine ? `Du gibst ${nameOf(p.to)}` : p.to === mine ? `${nameOf(p.from)} gibt dir` : `${nameOf(p.from)} gibt ${nameOf(p.to)}`;
  return row({
    lead: avatar(other, 44), title: p.from !== mine && p.to !== mine ? title : h('span', {}, title, ' ', noApp(other)), sub: status(p, mine),
    value: h('strong', { class: 'amount' }, amountText(p)), onClick: () => openPair(p),
  });
}

function status(p, mine) {
  if (p.pendingTotal > 0) return p.from === mine ? `${nameOf(p.to)} muss noch bestätigen` : 'als bezahlt gemeldet';
  return isRefund(p) ? 'zu viel bezahlt, geht zurück' : count(p.items.length, 'Woche', 'Wochen');
}

/** width: Breite der gelben Fläche innen */
export function renderMoney(el, { width }) {
  const mine = me();
  const all = openPairs();
  const owe = all.filter((p) => p.from === mine);
  const get = all.filter((p) => p.to === mine);
  const oweTotal = sum(owe, (p) => p.total);
  const getTotal = sum(get, (p) => p.total);
  const others = isAdmin() ? all.filter((p) => p.from !== mine && p.to !== mine) : [];
  const paying = oweTotal > getTotal;
  const main = paying ? owe[0] : null;

  let hero;
  let rest;
  if (!owe.length && !get.length) {
    hero = [h('h1', { class: 'money-label' }, 'Kasse'), h('p', { class: 'money-amount word' }, 'Alles quitt'), h('div', { class: 'money-ring' }, ring(112))];
    rest = [];
  } else if (paying) {
    hero = [h('h1', { class: 'money-label' }, `Du gibst ${nameOf(main.to)}${isRough(main) ? ' etwa' : ''}`), h('p', { class: 'money-amount' }, fmtEuro(main.total)),
      h('button', { type: 'button', class: 'pair-btn', 'aria-label': `${nameOf(main.to)}: offene Wochen ansehen`, onclick: () => openPair(main) }, pairLane(person(mine, 'Du'), person(main.to, nameOf(main.to))))];
    rest = [...owe.slice(1), ...get];
  } else {
    hero = [h('h1', { class: 'money-label' }, isRough(...get) ? 'Du bekommst etwa' : 'Du bekommst'), h('p', { class: 'money-amount' }, fmtEuro(getTotal)),
      moneyLanes(get.map((p) => ({ mark: avatar(p.from, 44), name: nameOf(p.from), amount: fmtEuro(p.total), label: `${nameOf(p.from)}: ${fmtEuro(p.total)}, ansehen`, onClick: () => openPair(p) })), avatar(mine, 72), { width })];
    rest = owe;
  }

  const now = mondayOf(todayIso());
  const week = myWeek(mine, now);
  const next = forecast(2)[1];
  const nextGet = next?.drivers[mine]?.income || 0;
  const nextMine = next?.persons[mine]?.share || 0;
  const body = [
    main ? payActions(main) : null,
    ...confirmations(mine),
    main && main.items.length ? section('Wofür?', list(...main.items.map((d) => row({ title: weekName(d.week), sub: d.pending && !d.due ? `${nameOf(main.to)} muss noch bestätigen` : weekInfo(d), value: h('strong', { class: 'amount' }, fmtEuro(d.open)), chevron: false, onClick: () => openSheet('weektrips', { pid: mine, week: d.week }) })))) : null,
    rest.length ? list(...rest.map((p) => pairRow(p, mine))) : null,
    others.length ? section('Zwischen den anderen', list(...others.map((p) => pairRow(p, mine)))) : null,
    list(
      week.trips ? row({ title: 'Deine Spritkosten diese Woche', value: h('strong', { class: 'amount' }, fmtEuro(week.done + week.planned)), onClick: () => update((s) => { s.ui.screen = 'week'; s.ui.week = { on: todayIso(), monday: now }; }) }) : null,
      nextGet > 0.004 || nextMine > 0.004 ? row({ title: nextGet > 0.004 ? 'Nächste Woche bekommst du' : 'Nächste Woche zahlst du', sub: 'voraussichtlich', value: h('strong', { class: 'amount' }, fmtEuro(nextGet > 0.004 ? nextGet : nextMine)) }) : null,
      row({ title: 'Bezahlt und erledigt', onClick: () => openSheet('history') })),
  ];
  el.append(h('section', { class: 'money' },
    h('div', { class: 'money-hero' }, ...hero),
    h('div', { class: 'money-sheet' }, ...body.filter(Boolean))));
}

/** Knöpfe für das, was ich selbst schulde. */
function payActions(p) {
  const due = p.items.filter((d) => d.due);
  const total = p.due;
  if (!(total > 0)) {
    return h('div', { class: 'stack' }, note(`Du hast ${fmtEuro(p.pendingTotal)} als bezahlt gemeldet. ${nameOf(p.to)} muss das noch bestätigen.`), btn('Doch nicht bezahlt', { full: true, onClick: () => attempt(() => markPaid(p.items.filter((d) => d.pending), false)) }));
  }
  const pp = paypalUser(personById(p.to)?.paypal);
  return h('div', { class: 'stack pay-actions' },
    pp ? paypalButton(`${p.from}|${p.to}|${due.map((d) => d.key).join(',')}`, total, paypalLink(pp, total), () => { pairUi.next = 'paypal'; }) : null,
    btn('Ich habe schon bezahlt', { kind: pp ? 'tinted' : 'primary', full: true, onClick: () => openPair(p) }),
    p.pendingTotal > 0 ? note(`Davon hast du schon ${fmtEuro(p.pendingTotal)} als bezahlt gemeldet. ${nameOf(p.to)} muss das noch bestätigen.`) : null,
    isRefund(p) ? note(`${nameOf(p.to)} hat mehr bezahlt, als die Fahrten jetzt kosten. Der Rest geht zurück.`) : null,
    pp ? null : note(`${nameOf(p.to)} hat kein PayPal hinterlegt. Bitte zahle bar oder überweise das Geld.`));
}

// ---------- Seite: Zahlung zwischen zwei Personen ----------

// skip: abgewählte Wochen (neue Wochen sind automatisch ausgewählt) · next: zuletzt gewählter Weg (nach dem PayPal-Knopf)
const pairUi = { key: '', via: 'cash', skip: new Set(), next: null };
onLeave(['pair'], () => { pairUi.key = ''; });

/** Woche zum An- und Abwählen. */
function weekPick(d, on, { choose, onToggle, waiting }) {
  const inner = [
    waiting ? h('span', { class: 'pick is-pending' }, icon('clock', { size: 18 })) : choose ? h('span', { class: `pick ${on ? 'on' : ''}` }, on ? icon('check', { size: 20 }) : null) : null,
    h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, weekName(d.week)), h('span', { class: 'row-sub' }, waiting || `${weekInfo(d)}${d.amount > 0 && d.paid > 0 ? `, ${fmtEuro(d.paid)} schon bezahlt` : ''}`)),
    h('span', { class: 'row-value' }, h('strong', { class: 'amount' }, fmtEuro(d.open)))];
  const info = h('button', { type: 'button', class: 'round-btn info-btn', 'aria-label': `Fahrten ansehen: ${weekName(d.week)}`, onclick: () => openSheet('weektrips', { pid: d.amount < 0 ? d.to : d.from, week: d.week }) }, icon('chevron-right', { size: 20 }));
  return h('div', { class: 'pick-row' }, choose && !waiting
    ? h('button', { type: 'button', class: 'row', role: 'checkbox', 'aria-checked': String(on), onclick: onToggle }, ...inner)
    : h('div', { class: 'row' }, ...inner), info);
}

registerSheet('pair', ({ from, to }) => {
  const p = pairOf(from, to);
  if (!p) return null;
  const mine = me();
  const key = `${from}|${to}`;
  if (pairUi.key !== key) Object.assign(pairUi, { key, via: pairUi.next || 'cash', skip: new Set() });
  if (pairUi.next) { pairUi.via = pairUi.next; pairUi.next = null; }
  const iPay = from === mine;
  const iGet = to === mine;
  const due = p.items.filter((d) => d.due); // Wochen mit Rest, auch negativ: zu viel Bezahltes wird verrechnet
  const pp = paypalUser(personById(to)?.paypal);
  const canMark = isAdmin() || iPay || iGet;
  // Ausgewählte Wochen: nur diese werden bezahlt bzw. abgehakt
  const sel = due.filter((d) => !pairUi.skip.has(d.key));
  const selTotal = sum(sel, (d) => d.due);
  const payable = selTotal > 0;
  const choose = canMark && due.length > 1; // bei nur einer Woche gibt es nichts zu wählen
  const toggle = (k) => { pairUi.skip.has(k) ? pairUi.skip.delete(k) : pairUi.skip.add(k); rerender(); };
  const text = paymentMessage({
    fromName: nameOf(from), toName: nameOf(to), paypal: pp,
    items: due.map((d) => ({ label: weekName(d.week), amount: d.due, details: weekInfo(d) })),
  });
  const shown = due.length ? Math.max(0, selTotal) : p.total;
  return sheet({
    tone: 'yellow',
    title: `${iPay ? `Du gibst ${nameOf(to)}` : iGet ? `${nameOf(from)} gibt dir` : `${nameOf(from)} gibt ${nameOf(to)}`}${isRough(p) ? ' etwa' : ''}`,
    action: iPay || !due.length ? null : h('a', { class: 'round-btn', 'aria-label': `${nameOf(from)} per WhatsApp erinnern`, title: 'Per WhatsApp erinnern', href: `https://wa.me/?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener' }, icon('message-circle', { size: 24 })),
    hero: [h('p', { class: 'money-amount' }, fmtEuro(shown)), pairLane(avatar(from, 44), avatar(to, 44))],
    body: [
      isRefund(p) ? note(`${iGet ? 'Du hast' : `${nameOf(to)} hat`} mehr bezahlt, als die Fahrten jetzt kosten. Der Rest geht zurück.`) : null,
      section(choose ? 'Welche Wochen?' : 'Wofür?', list(...p.items.map((d) => weekPick(d, !pairUi.skip.has(d.key), {
        choose, onToggle: () => toggle(d.key), waiting: d.pending && !d.due ? (iGet ? 'gemeldet, noch nicht bestätigt' : `${nameOf(to)} muss noch bestätigen`) : null,
      }))), { foot: isRough(p) ? 'Die Kilometer sind zum Teil noch geschätzt. Deshalb kann sich der Betrag leicht ändern.' : null }),
      due.length && canMark ? section('Wie wurde bezahlt?', h('div', { class: 'pills', role: 'radiogroup', 'aria-label': 'Wie wurde bezahlt?' }, Object.entries(VIA).map(([v, label]) => h('button', { type: 'button', role: 'radio', class: pairUi.via === v ? 'on' : '', 'aria-checked': String(pairUi.via === v), onclick: () => { pairUi.via = v; rerender(); } }, label)))) : null,
      iPay && pp && pairUi.via === 'paypal' && payable ? paypalButton(`${key}|${sel.map((d) => d.key).join(',')}`, selTotal, paypalLink(pp, selTotal), () => {}) : null,
      !iPay && due.length && canMark ? note(!inGroup() ? 'Hak die Wochen ab, sobald das Geld da ist.' : isPlaceholder(from) ? `${nameOf(from)} hat die App nicht. Deshalb hakst du die Wochen selbst ab.` : `${nameOf(from)} meldet das normalerweise selbst. Du kannst es auch hier abhaken, zum Beispiel wenn du das Geld bar bekommen hast.`) : null,
      !iPay && due.length ? btn('Erinnerungstext kopieren', { kind: 'plain', full: true, ic: 'copy', onClick: () => copyText(text, 'Text kopiert') }) : null,
      iPay && p.pendingTotal > 0 ? btn('Meldung zurücknehmen', { kind: 'plain', full: true, onClick: () => attempt(() => markPaid(p.items.filter((d) => d.pending), false)) }) : null,
    ],
    foot: due.length && canMark ? btn(!payable ? 'Wähle zuerst eine Woche aus' : iPay ? 'Ich habe bezahlt' : 'Als bezahlt markieren', {
      kind: 'primary', full: true, disabled: !payable,
      onClick: () => attempt(() => {
        const items = sel;
        const waits = markPaid(items, true, pairUi.via);
        pairUi.skip.clear();
        openSheet('paid', { items, total: selTotal, waits, from, to, rest: Math.max(0, due.length - items.length) });
      }),
    }) : null,
  });
});

// ---------- Vollbild: Quitt! ----------

registerSheet('paid', ({ items, total, waits, from, to, rest }) => {
  const mine = me();
  const text = waits ? `${nameOf(to)} sieht deine Meldung und muss sie noch bestätigen.` : from === mine ? `${nameOf(to)} hat ${fmtEuro(total)} von dir bekommen.` : `${nameOf(from)} hat ${fmtEuro(total)} bezahlt.`;
  return sheet({
    kind: 'full', tone: 'blue',
    body: h('div', { class: 'done-page paid' }, landscape(),
      h('div', { class: 'done-main' }, h('span', { class: 'paid-ring' }, ring(220), icon('check', { size: 84 })), h('h1', {}, waits ? 'Gemeldet!' : rest ? 'Erledigt!' : 'Quitt!'), h('p', {}, text)),
      h('div', { class: 'done-actions' },
        btn('Fertig', { kind: 'yellow', full: true, onClick: closeSheet }),
        btn('Rückgängig', { kind: 'ghost', full: true, onClick: () => attempt(() => { markPaid(items, false); backSheet(); }) }))),
  });
});

// ---------- Seite: Fahrten einer Woche ----------

registerSheet('weektrips', ({ pid, week }) => {
  const found = entries(week, addDays(week, 6)).filter((e) => e.trip.legs.some((l) => l.includes(pid)) || e.trip.driver === pid);
  const trips = found.length ? aggregate(found, state.split).trips : [];
  const mine = me();
  return sheet({
    title: weekName(week), sub: `${pid === mine ? 'Deine Fahrten' : `Fahrten von ${nameOf(pid)}`}. Jedes Stück der Strecke zahlen alle gemeinsam, die dort im Auto sitzen.`,
    body: trips.length ? list(...trips.map((t) => row({
      title: `${fmtDate(t.date, { weekday: true })}, ${t.direction === 'hin' ? 'Hinfahrt' : 'Rückfahrt'}`, sub: fmtKm(t.result.kmPerPerson[pid] || 0),
      value: h('strong', { class: 'amount' }, fmtEuro(t.result.shares[pid] || 0)), onClick: () => openSheet('costs', { date: t.date, dir: t.direction }),
    }))) : note('Keine Fahrten in dieser Woche.'),
  });
});

// ---------- Seite: Bezahlt und erledigt ----------

registerSheet('history', () => {
  const mine = me();
  const admin = isAdmin();
  const paid = paidHistory().filter((d) => admin || d.from === mine || d.to === mine);
  return sheet({
    title: 'Bezahlt und erledigt',
    body: paid.length ? list(...paid.slice(0, 60).map((d) => row({
      lead: avatar(d.from === mine ? d.to : d.from, 44),
      title: d.from === mine ? `Du an ${nameOf(d.to)}` : d.to === mine ? `${nameOf(d.from)} an dich` : `${nameOf(d.from)} an ${nameOf(d.to)}`,
      sub: [weekName(d.week), d.via ? VIA_TEXT[d.via] || d.via : null, d.at ? `am ${fmtDate(toISODate(new Date(d.at)))}` : null].filter(Boolean).join(', '),
      value: h('strong', { class: 'amount' }, fmtEuro(d.amount)),
      trail: canUndo(d) ? h('button', { type: 'button', class: 'round-btn', 'aria-label': `Zahlung zurücknehmen: ${nameOf(d.from)}, ${weekName(d.week)}`, title: 'Zurücknehmen', onclick: () => { if (confirm('Diese Zahlung zurücknehmen? Der Betrag ist dann wieder offen.')) attempt(() => markPaid([d], false)); } }, icon('undo-2', { size: 22 })) : null,
    }))) : note('Es wurde noch nichts bezahlt.'),
  });
});
