// Bildschirm „Geld“: Wie viel ist offen, und an wen? Ein Betrag pro Person – alles Weitere im Fenster der Person.
import { state, update, personById, todayIso } from '../state.js';
import { aggregate, addDays, mondayOf, isoWeek } from '../calc.js';
import { isAdmin, inGroup, claims } from '../account.js';
import { me, markPaid, confirmPayment, canUndo } from '../actions.js';
import { entries, toConfirm, myRejected, myWeek, forecast, openPairs, paidHistory } from '../derived.js';
import { paymentMessage, paypalLink, paypalUser } from '../pay.js';
import { h, icon, header, section, list, row, seg, btn, note, banner, avatar, noApp, isPlaceholder, registerSheet, openSheet, closeSheet, sheet, attempt, toast, copyText } from '../kit.js';
import { nameOf, span } from '../plan.js';
import { fmtEuro, fmtKm, fmtDate } from '../ui.js';

const VIA = { cash: 'Bar', paypal: 'PayPal', bank: 'Überweisung' };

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
  const done = (ok) => [icon('check', { size: 19 }), h('span', { class: 'btn-lines' },
    h('span', {}, ok ? `${fmtEuro(amount)} kopiert` : 'PayPal öffnet sich …'),
    h('small', {}, ok ? 'PayPal öffnet sich – Betrag dort einfügen' : `Betrag: ${fmtEuro(amount)}`))];
  if (copied) return h('button', { type: 'button', class: 'btn success full', onclick: () => openLink(link) }, ...done(ppCopied.ok));
  return h('button', {
    type: 'button', class: 'btn primary full',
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
      setTimeout(() => update(() => {}), PP_SHOW + 100); // danach wieder der normale Knopf
    },
  }, icon('wallet', { size: 17 }), `${fmtEuro(amount)} mit PayPal senden`);
}
const kw = (monday) => `KW ${isoWeek(monday).week}`;
const pairOf = (from, to) => openPairs().find((p) => p.from === from && p.to === to);
/** Betrag, der sich noch leicht ändern kann, weil Kilometer erst geschätzt sind. */
const amountText = (v, items) => `${items.some((d) => d.estimated) ? 'ca. ' : ''}${fmtEuro(v)}`;
/** Nur zu viel Bezahltes, keine Fahrten: Geld geht zurück. */
const isRefund = (p) => p.items.every((d) => d.amount <= 0);

// ---------- Oben: der eine Betrag ----------

function balance(mine) {
  const all = openPairs();
  const out = all.filter((p) => p.from === mine);
  const inc = all.filter((p) => p.to === mine);
  const owe = out.reduce((a, p) => a + p.total, 0);
  const get = inc.reduce((a, p) => a + p.total, 0);
  if (owe < 0.005 && get < 0.005) {
    return h('div', { class: 'card balance zero' }, h('div', { class: 'hero-label' }, 'Offen'), h('div', { class: 'hero-big' }, 'Alles bezahlt'));
  }
  const main = get >= owe ? { label: 'Du bekommst', v: get, cls: 'get', list: inc } : { label: 'Du zahlst', v: owe, cls: 'owe', list: out };
  const other = get >= owe ? (owe > 0.004 ? `Du zahlst selbst ${fmtEuro(owe)}` : null) : (get > 0.004 ? `Du bekommst ${fmtEuro(get)}` : null);
  return h('div', { class: `card balance ${main.cls}` },
    h('div', { class: 'hero-label' }, main.label),
    h('div', { class: 'hero-big' }, amountText(main.v, main.list.flatMap((p) => p.items))),
    other ? h('div', { class: 'hero-sub' }, other) : null);
}

// ---------- Zu bestätigen ----------

function confirmations(mine) {
  const accounts = claims();
  const list = toConfirm(mine, { admin: isAdmin(), hasAccount: (pid) => !inGroup() || accounts.has(pid) });
  const out = list.map((g) => {
    const via = g.items[0]?.pending?.via;
    return banner({
      tone: 'good', ic: 'hand-coins',
      title: `${nameOf(g.from)} hat ${g.to === mine ? 'dir' : nameOf(g.to)} ${fmtEuro(g.total)} bezahlt`,
      text: `${via ? `${VIA[via] || via} · ` : ''}${g.items.map((d) => kw(d.week)).join(', ')} · Angekommen?`,
      buttons: [
        btn('Ja', { kind: 'primary', small: true, onClick: () => attempt(() => { confirmPayment(g.items, true); toast('Bestätigt', 'ok'); }) }),
        btn('Nein', { kind: 'plain', small: true, onClick: () => { if (confirm(`Zahlung von ${nameOf(g.from)} nicht erhalten? Der Betrag ist dann wieder offen.`)) attempt(() => confirmPayment(g.items, false)); } }),
      ],
    });
  });
  const rejected = mine ? myRejected(mine) : [];
  if (rejected.length) {
    out.push(banner({ tone: 'bad', ic: 'circle-alert', title: `${[...new Set(rejected.map((d) => nameOf(d.to)))].join(', ')} hat deine Zahlung nicht erhalten`, text: `${fmtEuro(rejected.reduce((a, d) => a + d.due, 0))} sind wieder offen.` }));
  }
  return out;
}

// ---------- Eine Zeile pro Person ----------

function pairRow(p, mine) {
  const iPay = p.from === mine;
  const other = iPay ? p.to : p.from;
  const status = p.pendingTotal > 0 ? (iPay ? 'gemeldet – wartet auf Bestätigung' : 'als bezahlt gemeldet')
    : isRefund(p) ? 'zu viel bezahlt, geht zurück' : `${p.items.length} ${p.items.length === 1 ? 'Woche' : 'Wochen'}`;
  return row({
    lead: avatar(other, 'm'),
    title: p.from !== mine && p.to !== mine ? `${nameOf(p.from)} → ${nameOf(p.to)}` : h('span', {}, nameOf(other), ' ', noApp(other)),
    sub: status, value: h('strong', { class: iPay ? 'neg' : 'pos' }, amountText(p.total, p.items)),
    onClick: () => openSheet('pair', { from: p.from, to: p.to }),
  });
}

function openLists(mine) {
  const all = openPairs();
  const mineList = all.filter((p) => p.from === mine || p.to === mine);
  const others = isAdmin() ? all.filter((p) => p.from !== mine && p.to !== mine) : [];
  return [
    mineList.length ? section('Offen', list(...mineList.map((p) => pairRow(p, mine)))) : null,
    others.length ? section('Zwischen den anderen', list(...others.map((p) => pairRow(p, mine)))) : null,
  ];
}

// ---------- Ausblick ----------

function outlook(mine) {
  const week = myWeek(mine, mondayOf(todayIso()));
  const next = forecast(2)[1];
  const nextMine = next?.persons[mine]?.share || 0;
  const nextGet = next?.drivers[mine]?.income || 0;
  const cells = [
    ['Diese Woche', week.trips ? fmtEuro(week.done + week.planned) : '–', week.planned && week.done ? `${fmtEuro(week.done)} schon gefahren` : null],
    nextGet > 0.004 ? ['Nächste Woche bekommst du', `ca. ${fmtEuro(nextGet)}`, null] : ['Nächste Woche', nextMine ? `ca. ${fmtEuro(nextMine)}` : '–', null],
  ];
  return section('Deine Kosten', h('div', { class: 'card tiles' }, cells.map(([l, v, s]) => h('div', { class: 'tile' }, h('span', {}, l), h('strong', {}, v), s ? h('small', {}, s) : null))));
}

export function renderMoney(el) {
  const mine = me();
  el.append(
    header({ title: 'Geld' }),
    balance(mine),
    ...confirmations(mine),
    ...openLists(mine).filter(Boolean),
    outlook(mine),
    list(row({ title: 'Verlauf', sub: 'Bezahlte Wochen', onClick: () => openSheet('history') })),
  );
}

// ---------- Fenster: offene Wochen zwischen zwei Personen ----------

// skip: abgewählte Wochen (neue Wochen sind automatisch ausgewählt), open: aufgeklappte Wochen
const pairUi = { key: '', via: 'cash', open: new Set(), skip: new Set() };

/** Runder Haken zum Aus-/Abwählen einer Woche. */
function pick(on, label, onToggle) {
  return h('button', {
    type: 'button', class: `pick ${on ? 'on' : ''}`, role: 'checkbox', 'aria-checked': String(on), 'aria-label': label,
    onclick: onToggle,
  }, on ? icon('check', { size: 15 }) : null);
}

function weekTrips(pid, monday) {
  const list = entries(monday, addDays(monday, 6)).filter((e) => e.trip.legs.some((l) => l.includes(pid)) || e.trip.driver === pid);
  if (!list.length) return null;
  const agg = aggregate(list, state.split);
  return h('ul', { class: 'trips' }, agg.trips.map((t) => h('li', {},
    h('span', {}, `${fmtDate(t.date, { weekday: true })} ${t.direction === 'hin' ? 'hin' : 'zurück'}`),
    h('span', { class: 'muted' }, fmtKm(t.result.kmPerPerson[pid] || 0)),
    h('strong', {}, fmtEuro(t.result.shares[pid] || 0)))));
}

registerSheet('pair', ({ from, to }) => {
  const p = pairOf(from, to);
  if (!p) return null;
  const mine = me();
  if (pairUi.key !== `${from}|${to}`) Object.assign(pairUi, { key: `${from}|${to}`, via: 'cash', open: new Set(), skip: new Set() });
  const iPay = from === mine;
  const iGet = to === mine;
  const due = p.items.filter((d) => d.due); // Wochen mit Rest – auch negativ: zu viel Bezahltes wird verrechnet
  const dueTotal = p.due;
  const pp = paypalUser(personById(to)?.paypal);
  const canMark = isAdmin() || iPay || iGet;
  const redraw = () => update(() => {});
  // Ausgewählte Wochen: nur diese werden bezahlt bzw. abgehakt
  const sel = due.filter((d) => !pairUi.skip.has(d.key));
  const selTotal = Math.round(sel.reduce((a, d) => a + d.due, 0) * 100) / 100;
  const payable = selTotal > 0;
  const partial = sel.length < due.length;
  const weeksTxt = (n) => `${n} ${n === 1 ? 'Woche' : 'Wochen'}`;
  const choose = canMark && due.length > 1; // bei nur einer Woche gibt es nichts zu wählen
  const trips = (d) => (d.amount > 0 ? `${d.trips} Fahrten` : d.due < 0 ? 'wird verrechnet' : 'zu viel bezahlt');
  const toggle = (key) => { pairUi.skip.has(key) ? pairUi.skip.delete(key) : pairUi.skip.add(key); redraw(); };
  const text = paymentMessage({
    fromName: nameOf(from), toName: nameOf(to), paypal: pp,
    items: due.map((d) => ({ label: `${kw(d.week)} (${span(d.week, addDays(d.week, 6))})`, amount: d.due, details: trips(d) })),
  });
  const title = iPay ? `An ${nameOf(to)}` : iGet ? `Von ${nameOf(from)}` : `${nameOf(from)} → ${nameOf(to)}`;
  return sheet({
    title, sub: p.pendingTotal > 0 ? `${fmtEuro(p.pendingTotal)} gemeldet – wartet auf ${nameOf(to)}` : null,
    body: [
      h('div', { class: 'big-amount' }, amountText(p.total, p.items)),
      isRefund(p) ? note(`${iGet ? 'Du hast' : `${nameOf(to)} hat`} mehr bezahlt, als die Fahrten jetzt kosten. Das Geld geht zurück.`) : null,
      choose && partial ? h('p', { class: 'sel-info' }, sel.length ? `Ausgewählt: ${weeksTxt(sel.length)} · ${fmtEuro(selTotal)}` : 'Keine Woche ausgewählt') : null,
      dueTotal > 0 && canMark ? h('div', { class: 'stack' },
        iPay && pp && payable ? paypalButton(`${pairUi.key}|${sel.map((d) => d.key).join(',')}`, selTotal, paypalLink(pp, selTotal), () => { pairUi.via = 'paypal'; setTimeout(redraw, 350); }) : null,
        seg(Object.entries(VIA), pairUi.via, (v) => { pairUi.via = v; redraw(); }),
        btn(payable ? `${iPay ? 'Ich habe bezahlt' : 'Als bezahlt abhaken'}${partial ? ` (${weeksTxt(sel.length)})` : ''}` : 'Erst Wochen auswählen', {
          kind: iPay && pp ? 'tinted' : 'primary', full: true, ic: 'check', disabled: !payable,
          onClick: () => attempt(() => {
            const waits = markPaid(sel, true, pairUi.via);
            for (const d of sel) pairUi.skip.delete(d.key);
            toast(waits ? `Gemeldet – ${nameOf(to)} bestätigt noch` : 'Abgehakt', 'ok');
            closeSheet();
          }),
        }),
        iPay && !pp ? note(`${nameOf(to)} hat kein PayPal hinterlegt – bar oder per Überweisung zahlen.`) : null,
        !iPay ? note(!inGroup() ? 'Hak die Wochen selbst ab, sobald das Geld da ist.' : isPlaceholder(from) ? `${nameOf(from)} hat die App nicht – du hakst selbst ab.` : `${nameOf(from)} meldet die Zahlung normalerweise selbst. Abhaken z. B. bei Barzahlung.`) : null) : null,
      iPay && p.pendingTotal > 0 ? btn('Meldung zurücknehmen', { kind: 'plain', full: true, onClick: () => attempt(() => markPaid(p.items.filter((d) => d.pending), false)) }) : null,
      !iPay && dueTotal > 0 ? h('div', { class: 'stack' },
        btn('Per WhatsApp erinnern', { kind: 'tinted', full: true, ic: 'message-circle', href: `https://wa.me/?text=${encodeURIComponent(text)}` }),
        btn('Text kopieren', { kind: 'plain', full: true, ic: 'copy', onClick: () => copyText(text, 'Text kopiert') })) : null,
      section('Wochen', list(...p.items.map((d) => {
        const open = pairUi.open.has(d.key);
        const label = `${kw(d.week)} · ${span(d.week, addDays(d.week, 6))}`;
        const waits = d.pending && !d.due;
        const r = row({
          title: label, sub: waits ? 'gemeldet – wartet auf Bestätigung' : `${trips(d)}${d.amount > 0 ? ` · ${fmtKm(d.km)}` : ''}${d.amount > 0 && d.paid > 0 ? ` · ${fmtEuro(d.paid)} schon bezahlt` : ''}`,
          value: fmtEuro(d.open), chevron: false,
          onClick: () => { open ? pairUi.open.delete(d.key) : pairUi.open.add(d.key); redraw(); },
        });
        return h('div', { class: 'week-item' },
          choose ? h('div', { class: 'week-line' },
            waits ? h('span', { class: 'pick is-pending', title: 'gemeldet' }, icon('clock', { size: 14 })) : pick(!pairUi.skip.has(d.key), `${label} auswählen`, () => toggle(d.key)),
            r) : r,
          open ? weekTrips(d.amount < 0 ? to : from, d.week) : null);
      })), {
        action: choose ? h('button', { type: 'button', class: 'link-btn', onclick: () => { if (sel.length === due.length) for (const d of due) pairUi.skip.add(d.key); else pairUi.skip.clear(); redraw(); } }, sel.length === due.length ? 'Keine' : 'Alle') : null,
        foot: [choose
          ? 'Mit dem Haken wählst du, welche Wochen bezahlt werden. Woche antippen zeigt die Fahrten.'
          : 'Antippen zeigt die Fahrten. Jede Strecke wird unter denen geteilt, die dort im Auto sitzen.',
        p.items.some((d) => d.estimated) ? ' „ca.“ heißt: Die Kilometer sind noch geschätzt, der Betrag kann sich leicht ändern.' : null],
      }),
    ],
  });
});

// ---------- Fenster: Verlauf ----------

registerSheet('history', () => {
  const mine = me();
  const admin = isAdmin();
  const paid = paidHistory().filter((d) => admin || d.from === mine || d.to === mine);
  return sheet({
    title: 'Verlauf', sub: 'Bezahlte Wochen',
    body: paid.length ? list(...paid.slice(0, 60).map((d) => row({
      title: `${d.from === mine ? 'Du' : nameOf(d.from)} → ${d.to === mine ? 'dich' : nameOf(d.to)}`,
      sub: `${kw(d.week)}${d.via ? ` · ${VIA[d.via] || d.via}` : ''}${d.at ? ` · ${new Date(d.at).toLocaleDateString('de-DE')}` : ''}`,
      value: fmtEuro(d.amount),
      trail: canUndo(d) ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Zurücknehmen', title: 'Zurücknehmen', onclick: () => { if (confirm('Diese Zahlung zurücknehmen? Der Betrag ist dann wieder offen.')) attempt(() => markPaid([d], false)); } }, icon('undo-2', { size: 16 })) : null,
    }))) : note('Noch nichts bezahlt.'),
  });
});

