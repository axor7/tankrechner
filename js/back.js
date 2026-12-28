// Zurück-Taste und Zurück-Wischen im Browser: schließt erst das Fenster, dann die Unterseite, dann geht es zu „Fahrten“ –
// sonst wäre man mit einem Mal aus der App. Dafür liegt ein Eintrag mehr im Verlauf, sobald etwas offen ist.

/**
 * canGoBack(): ist etwas offen, das „Zurück“ schließen soll? · goBack(): eine Ebene schließen.
 * Genügt einmal beim Start – danach wird nach jedem Tippen nachgesehen.
 */
export function initBack({ canGoBack, goBack }) {
  let armed = !!history.state?.back; // nach dem Neuladen liegt der Eintrag noch da
  let href = location.href;
  const arm = () => {
    if (armed || !canGoBack()) return;
    history.pushState({ back: true }, '');
    armed = true;
    href = location.href;
  };
  window.addEventListener('popstate', () => {
    const moved = location.href !== href; // anderer Link (z. B. eine Einladung) – kein „Zurück“
    href = location.href;
    const wasArmed = armed;
    armed = !!history.state?.back;
    if (moved || armed || !wasArmed) return;
    if (canGoBack()) { goBack(); setTimeout(arm, 0); } else history.back(); // nichts mehr offen: App verlassen
  });
  document.addEventListener('click', () => setTimeout(arm, 0));
  arm();
}
