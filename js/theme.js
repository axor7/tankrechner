// Hell oder dunkel, bevor das erste Bild erscheint (deshalb kein Modul), sonst blitzt es beim Öffnen weiß auf.
// Ohne eigene Wahl gilt die Einstellung des Geräts. Alles Weitere steht in js/look.js.
(() => {
  const system = matchMedia('(prefers-color-scheme: dark)');
  window.applyTheme = () => {
    let wish = null;
    try { wish = localStorage.getItem('tankrechner:theme'); } catch { /* kein Speicher: wie das Gerät */ }
    document.documentElement.dataset.theme = ['light', 'dark'].includes(wish) ? wish : system.matches ? 'dark' : 'light';
  };
  window.applyTheme();
  system.addEventListener('change', window.applyTheme);
})();
