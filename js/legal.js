// Pflichtseiten. Solange eine Adresse leer ist, erscheint der Link nirgends in der App.
// In der Android-App müssen es volle Adressen der Webseite sein (https://…), sonst öffnet sich die Seite in der App selbst.
export const LEGAL = {
  imprint: '',
  privacy: '',
};

/** Vorhandene Pflichtseiten als [Name, Adresse]. */
export const legalPages = () => [['Impressum', LEGAL.imprint], ['Datenschutz', LEGAL.privacy]].filter(([, url]) => url);
