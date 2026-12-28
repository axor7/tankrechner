// Hell oder dunkel, bevor das erste Bild erscheint (deshalb kein Modul), sonst blitzt es beim Öffnen weiß auf.
// Ohne eigene Wahl gilt die Einstellung des Geräts. Alles Weitere steht in js/look.js.
(() => {
  const system = matchMedia('(prefers-color-scheme: dark)');
  // systemDark: Die Android-App weiß es genauer als die WebView (app/native.js)
  window.applyTheme = () => {
    let wish = null;
    try { wish = localStorage.getItem('tankrechner:theme'); } catch { /* kein Speicher: wie das Gerät */ }
    document.documentElement.dataset.theme = ['light', 'dark'].includes(wish) ? wish : (window.systemDark ?? system.matches) ? 'dark' : 'light';
  };
  window.applyTheme();
  system.addEventListener('change', window.applyTheme);
})();
