// Unterschiede zwischen Website und App (Android, später iOS).
// In der App stellt app/native.js vor dem Start `window.nativeApp` bereit; auf der Website gibt es das nicht.

const WEBSITE = 'https://axor7.github.io/tankrechner/';
const app = () => globalThis.nativeApp || null;

/** Adresse für Links, die andere öffnen (Einladung, Passwort-Mail). In der App wäre die eigene Adresse nur „localhost“. */
export const publicUrl = () => (app() ? WEBSITE : `${location.origin}${location.pathname}`);

/** Versionsnummer der installierten App, auf der Website null. */
export const appVersion = () => app()?.version || null;

/** Zurück-Taste bzw. Zurück-Wischen (Android). fn gibt true zurück, wenn es etwas zu schließen gab. */
export function onBackButton(fn) { app()?.onBackButton(fn); }

let bars = '';
/** Symbole in Statusleiste und Navigationsleiste hell oder dunkel, je nach Fläche dahinter ([r, g, b] oder null = lassen). */
export function systemBars({ top, bottom }) {
  const onDark = (c) => (c ? c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114 < 140 : null);
  const next = { top: onDark(top), bottom: onDark(bottom) };
  const key = JSON.stringify(next);
  if (!app()?.systemBars || key === bars) return;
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
