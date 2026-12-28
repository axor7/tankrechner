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

/** Datei auf dem Gerät speichern (Website: Download, App: Speicherort auswählen). */
export async function saveFile(name, text, type) {
  if (app()) { await app().saveFile(name, text, type); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
