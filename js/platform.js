// Unterschiede zwischen Website und App (Android, später iOS).
// In der App stellt app/native.js vor dem Start `window.nativeApp` bereit; auf der Website gibt es das nicht.

const WEBSITE = 'https://axor7.github.io/tankrechner/';
const app = () => globalThis.nativeApp || null;

/** Adresse für Links, die andere öffnen (Einladung, Passwort-Mail). In der App wäre die eigene Adresse nur „localhost“. */
export const publicUrl = () => (app() ? WEBSITE : `${location.origin}${location.pathname}`);

/** Versionsnummer der installierten App, auf der Website null. */
export const appVersion = () => app()?.version || null;

/** Zurück-Taste bzw. Zurück-Wischen in der App. fn gibt true zurück, wenn es etwas zu schließen gab. Website: false, dort gilt back.js. */
export function onBackButton(fn) { app()?.onBackButton(fn); return !!app(); }

/** Seite außerhalb öffnen, z. B. die Navigation. */
export const openLink = (url) => { window.open(url, '_blank', 'noopener'); };

/** Widgets und Mitteilungen des Handys: { set, state, remind, addWidget, settings, depart, onOpen } – auf der Website null. */
export const glance = () => app()?.glance || null;

let bars = '';
/**
 * Status- und Navigationsleiste an die Seite anpassen: gleiche Farbe dahinter, Symbole hell oder dunkel.
 * top, bottom: Farbe der Seite dort als [r, g, b] oder null (so lassen).
 */
export function systemBars({ top, bottom }) {
  if (!app()?.systemBars) return;
  const look = (c) => (c ? { color: `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`, dark: c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114 < 140 } : null);
  const next = { top: look(top), bottom: look(bottom) };
  const key = JSON.stringify(next);
  if (key === bars) return;
  bars = key;
  app().systemBars(next);
}

/** Datei auf dem Gerät speichern (Website: Download, App: Speicherort auswählen). */
export async function saveFile(name, text, type) {
  if (app()) { await app().saveFile(name, text, type); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Standort beim Fahren: Den kann nur die App teilen, weil sie auch weiterläuft, wenn die Navigation vorne ist. Website: null. */
export const liveNative = () => app()?.live || null;

/** JSON senden → { status, data }. In der App über das Gerät, damit es auch klappt, wenn die Seite im Hintergrund angehalten ist. */
export async function post(url, headers, data) {
  if (app()?.post) return app().post(url, headers, data);
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(data) });
  return { status: res.status, data: await res.json().catch(() => null) };
}
