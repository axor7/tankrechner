# ⛽ Spritfair – Fahrgemeinschaft fair teilen

Eine Website für Fahrgemeinschaften: Strecke mit Zwischenstopps planen, aktuelle Spritpreise an der Strecke holen, die beste Tankzeit sehen und die Kosten **fair** auf wechselnde Mitfahrer aufteilen.

## Funktionen

Das Motiv ist die Straße aus dem Logo: Eine Fahrt ist eine Straße mit Halten, eine Woche besteht aus Straßen für jeden Tag, Geld läuft auf Spuren zu einer Person, der gelbe Ring ist immer das Ziel. Jeder Bereich hat seine Fläche (Fahrt blau, Woche hellblau, Kasse gelb, Gruppe weiß), hell und dunkel nach dem Gerät oder fest gewählt (Gruppe, Einstellungen, Aussehen).

Handy: vier Bereiche unten, in der Mitte **+** zum Eintragen · Tablet hoch: „Übersicht“ (Fahrt, Woche und Kasse zusammen), Leiste unten · Tablet quer und Computer: Übersicht mit Leiste links. Alles Weitere öffnet sich als ganze Seite (auf großen Bildschirmen als Fenster); „Zurück“ führt immer dorthin, wo man herkam.

**Farben und Maße** stehen nur als Variablen oben in `css/app.css` (hell und dunkel). Karte, Linien und Statusleiste holen sie sich über `js/look.js`. Ein weiteres Aussehen ist also ein weiterer Block mit denselben Variablen; `tests/look.test.js` prüft, dass die Schrift darauf lesbar ist. Tippflächen sind mindestens 48 px hoch, Hauptknöpfe 56 px, Schrift nie unter 13 px.

### Aufbau: vier Bereiche und ein Plus

| Bereich | Frage | Inhalt |
|---|---|---|
| **Fahrt** | Wann geht es los? | Die nächste Fahrt als Straße: Uhrzeit, Halte, wer wo einsteigt, dein Anteil; Hin/Zurück umschalten. Fahrer: **Losfahren** (öffnet Google Maps mit allen Halten) und **Bin da** (Nachricht an den nächsten Mitfahrer). Alle: **Ich kann nicht**. Hinweise nur, wenn man etwas tun kann (Fahrer fällt aus, Sperrung auf eurer Strecke, Umleitung). Tag antippen = alles zu diesem Tag |
| **Woche** | Wer fährt wann mit? | Ein Kreis je Person und Tag, Antippen trägt ein oder aus, ein halber Kreis fährt nur hin oder nur zurück; vorige und nächste Wochen mit den Pfeilen oder durch Wischen, dein Teil je Tag, „Länger weg“, „Dein Rhythmus“ |
| **Kasse** | Wer gibt wem was? | Ein Betrag, darunter die Spuren der Personen. Antippen → einzelne Wochen auswählen, bar / PayPal (der Betrag wird dabei kopiert, weil die PayPal-App ihn aus dem Link oft nicht übernimmt) / Überweisung, **Ich habe bezahlt** / **Als bezahlt markieren**, Erinnerungstext; gemeldete Zahlungen bestätigen; „Bezahlt und erledigt“ |
| **Gruppe** | Wer und wie? | Karte mit der Strecke, Mitfahrer (antippen = Rhythmus, Abwesenheit, Auto, einladen), Spritpreis, Ferien und Feiertage; Zahnrad = **Einstellungen**: Wer fährt, Uhrzeiten, Abholreihenfolge, Ferien und Feiertage, Spritpreis, Autos, Aufteilung, Rechte, Verlauf, Daten und Infos. Name der Gruppe antippen = wechseln, neu, beitreten |
| **+** | Was gibt’s? | Ich kann nicht, Extrafahrt, Kosten ausrechnen, Geld bekommen |

Das eigene Profil (Tage, Rhythmus, Länger weg, Auto, PayPal, Adresse, Name, Konto) öffnet der eigene Kreis oben rechts.

**Strecke** (aus „Gruppe“) ist die Seite mit der großen Karte: Hin-/Rückfahrt, Halte in Reihenfolge (Admins: „Ändern“ für Ziel, Start und Reihenfolge), **Eigener Weg** (Admins: „Weg ändern“ → auf der Karte auf die gewünschte Straße tippen → „Hier entlangfahren“; Wegpunkte gelten ab heute je Richtung, lassen sich verschieben und löschen; ein Tipp wird auf die nächste richtige Straße gesetzt und nach ihr benannt. Strecken mit eigenen Wegpunkten rechnet Valhalla, weil OSRM z. B. Straßen mit Gewichtsgrenze unter 2 t auslässt und dann kurz vor dem Wegpunkt wendet), Sperrungen mit Umleitungen, Baustellen.

**Weg einer einzelnen Fahrt** (Seite eines Tages, Admins): „Weg für diese Fahrt ändern“ → auf der kleinen Karte tippen → „Hier entlangfahren (nur diese Fahrt)“ – auch rückwirkend; eigene Punkte verschieben oder löschen, allgemeine Wegpunkte mit „Auslassen“ für diesen Tag aussetzen. Kosten und km werden neu berechnet.

### Allein anfangen, später gemeinsam

- **Platzhalter:** Mitfahrer legt man nur mit Namen an (Rhythmus wie der Fahrer, änderbar). Wer die App nicht hat, für den trägt der Fahrer Fahrten ein und hakt Zahlungen ab – auch ganz ohne Konto, nur auf dem eigenen Gerät.
- **Einladen:** Gruppenlink, kurzer **Code** zum Abtippen (z. B. `K7M-4Q2`) und **QR-Code**. Wer so beitritt, wählt bei **„Wer bist du?“** seinen Platz aus. Auf Wunsch gibt es einen **persönlichen Link** für genau einen Platz – dann fragt die App nur noch „Bist du Max?“.
- **Übernehmen:** Mit „Ja, das bin ich“ gehört der Platz der Person; alles Bisherige (Fahrten, Abrechnung, abgehakte Zahlungen) bleibt. Der Fahrer sieht unter „Gruppe“ „Max ist jetzt mit der App dabei“ mit **Passt** oder **Rückgängig** (entfernt das Konto, der Platz ist wieder frei).
- Der Fahrer darf auch nach der Übernahme Fahrten für andere ändern; die Person sieht es.

### Konto und mehrere Gruppen

- **Meine Angaben** (Name, Adresse, Auto mit Name, Verbrauch, Kraftstoff, Verschleiß und festem Preis, PayPal) gehören zum Konto. Was man unter „Ich“ oder bei der Einrichtung einträgt, merkt sich das Konto automatisch; bestehende Angaben aus einer Gruppe werden einmalig übernommen. Ändern auch unter Gruppe → Konto.
- **Neue Gruppe:** Name eingeben, dann läuft die Einrichtung wie beim ersten Mal – nur mit den Angaben aus dem Konto vorausgefüllt. Die neue Gruppe startet leer: Es werden nie Daten aus einer anderen Gruppe übernommen. „Zurück“ im ersten Schritt bricht ab und löscht die Gruppe wieder.
- **Beitreten** (Link, Code, QR): Name, Abholadresse und PayPal kommen aus dem Konto; nur der Rhythmus wird noch gefragt.
- **Wechseln:** Titel auf „Gruppe“ (Computer: unten in der Seitenleiste) → Gruppe antippen. Offene Änderungen werden vorher gespeichert; was noch im Hintergrund für die alte Gruppe lief, wird verworfen.
- **Verlassen / Löschen:** unten auf „Gruppe“ oder unter „Deine Gruppen“ → „Bearbeiten“. Man bleibt angemeldet und landet in der vorigen Gruppe. Ist man der letzte Admin, wird jemand anderes Admin; ist man allein, wird die Gruppe gelöscht. Ohne Gruppe erscheint „Hallo …“ mit „Neue Gruppe erstellen“ und „Beitreten“.
- **Auf diesem Gerät:** Wer ohne Konto angefangen hat, behält diese Gruppe nach dem Anmelden (in der Liste „Auf diesem Gerät“) und kann sie mit „Gemeinsam nutzen“ hochladen.

### Wer fährt wann?

Drei Bausteine – gleich für Schüler, Azubis und Arbeitnehmer, für Mitfahrer und Fahrer:
- **Rhythmus:** *Immer* (feste Wochentage, hin/zurück), *Bestimmte Wochen* (jede 2. Woche, z. B. Wechselschicht – oder Wochen antippen, z. B. Blockunterricht), *Nach Absprache* (kein fester Plan, jede Fahrt einzeln).
- **Abwesend:** Urlaub oder anderer Grund, von–bis. „Krank“ gibt es bewusst nicht (Gesundheitsangabe), alte Einträge damit erscheinen als „Abwesend“. Wer abwesend ist, zahlt nichts. Ist der Fahrer abwesend, fallen seine Fahrten aus – wer fahren kann, wird unter „Fahrt“ gefragt: **„Übernimmst du?“**. Mit eigenem Auto rechnet die App an diesen Tagen mit dessen Verbrauch und Kraftstoff.
- **Freie Tage der Gruppe:** Schulferien und gesetzliche Feiertage (OpenHolidays) als Schalter, dazu eigene Zeiträume (z. B. Betriebsferien). Startwerte je Gruppenart: Schule/Ausbildung = Ferien + Feiertage, Arbeit = nur Feiertage. Das Bundesland erkennt die App aus dem Ziel; es lässt sich unter „Fahrfrei“ ändern. Ein neues Bundesland gilt ab heute, vergangene Wochen bleiben gleich.

Reihenfolge (die jüngere Angabe gewinnt): einzeln eingetragener Tag · Abwesenheit · fahrfreie Zeit · Rhythmus. Trägt sich jemand in den Ferien für einen Tag ein, fährt er.

**Wer fährt?** Immer dieselbe Person, je Wochentag oder wochenweise abwechselnd (gilt ab heute). Fahrer (in der Regel Admins) ändern die Daten der Gruppe und die Fahrten aller; Mitfahrer ihre eigenen.

### Einrichten

Eine Frage pro Bildschirm. Fahrer: Wohin fahrt ihr (Schule/Ausbildung, Arbeit, etwas anderes) · Ziel mit Ankunfts- und Rückfahrzeit · Name und Startadresse · Auto · Rhythmus · Mitfahrer (Namen). Mitfahrer: „Bist du Max?“ bzw. „Wer bist du?“ · Abholadresse · Rhythmus (vorausgefüllt) – fehlt nichts, geht es direkt los. Automatisch: Bundesland für Ferien/Feiertage, beste Abholreihenfolge, Abholzeiten, Rückfahrt umgekehrt.

### Unterwegs

- **Sperrungen umfahren:** Führt eure Route durch eine gemeldete Sperrung (Autobahn GmbH), steht oben unter „Fahrt“ ein roter Hinweis (nur für Admins und nur, wenn eure Route wirklich hindurchführt – geprüft wird Strecke und Fahrtrichtung). Auf „Strecke“: **„Umleitung wählen“** (Valhalla meidet die Sperrung, jede Variante wird als komplette Fahrt nachgerechnet) → Vorschlag antippen, Zeitraum prüfen → „Diese Umleitung fahren“. Später: Zeitraum ändern, „Normale Strecke“ oder ganz löschen. Mitfahrer sehen nur „Rückfahrt mit Umleitung über …“.
- **Wie aktuell?** Auf „Strecke“ steht „Sperrungen & Baustellen: Stand 14:32 Uhr · Aktualisieren“ (orange, wenn älter als 30 Minuten). Bei offener App wird von selbst alle 15 Minuten neu geladen und sofort, wenn man in die App zurückkommt (Admins immer, alle anderen auf „Strecke“). Klappt das Laden nicht, steht das rot da (und für Admins oben unter „Fahrt“) – nach einem Fehler wird schon nach 2 Minuten erneut versucht. Bei geschlossener App wird nichts geprüft.
- **Kosten ausrechnen** (über das Plus): Strecke als Linie – Von (vorausgefüllt mit der eigenen Adresse), optional Zwischenhalte, Nach, Tauschen; zuletzt benutzte Ziele zum Antippen; hin und zurück, teilen durch n Personen, **Verschleiß ein/aus** (eigener ct/km-Wert möglich) → Ergebnis-Karte mit Betrag (pro Person), Strecke, Fahrzeit, Liter, Sprit/Verschleiß/Gesamt und **Teilen** (z. B. in WhatsApp). An der Abrechnung und der Einstellung der Gruppe ändert sich nichts.

### Standort beim Fahren (noch ausgeschaltet)

- **Ablauf:** Wer fährt, stimmt einmal zu und wählt „Immer zulassen“. Ab dann muss niemand mehr tippen: Das Handy merkt an eigenen Fahrtagen, rund um die geplante Abfahrt, dass die Person zu Hause wegfährt. Android sieht nur alle paar Minuten nach, es kann also etwas dauern. Ohne „Immer zulassen“ (oder schneller) geht es mit „Losfahren“ in der App oder in der Mitteilung.
- **Mitfahrer** erfahren „Max ist losgefahren“, sobald sich das Auto wirklich bewegt (150 m weg und schneller als zu Fuß), sehen es **ab 10 Minuten vor ihrer eigenen Abholung** auf der Karte und bekommen im selben Moment „Max ist in 10 Minuten da“. Wer beim Losfahren schon so nah dran ist, bekommt nur eine Mitteilung. Nur auf der Hinfahrt, nur am selben Tag. Ist die App zu, kommen beide Mitteilungen über Firebase, wenn man sie unter „Mitteilungen“ einschaltet.
- **Schluss:** nach der letzten Abholung von selbst, sofort über „Beenden“ in der Mitteilung oder „Standort beenden“ in der App und spätestens nach 3 Stunden. Die App wegzuwischen beendet es nicht. Ohne sichtbare Mitteilung wird nicht geteilt. Wer beendet, wird am selben Tag nicht noch einmal von selbst geteilt.
- **Technik:** `Departure.java` meldet das Verlassen von zu Hause (Geofence, 150 m, eine Stunde vor bis eine Stunde nach der Abfahrt) und startet `LocationShareService.java` (Vordergrunddienst mit Mitteilung). Der öffnet `app/fahrt.html` in einer unsichtbaren WebView (`DrivePage.java`). Die hängt nie in einem Fenster, deshalb hält Android sie im Hintergrund nicht an, anders als die App selbst (nach 5 Minuten). Dort rechnet `js/drive.js` mit `js/live.js` auf diesem Handy aus, wer was bekommt, und `js/fahrt.js` verschickt es über Supabase Realtime, je Person in einem eigenen Kanal. Gespeichert wird nichts, auch nicht in den Gruppendaten. Gesendet wird höchstens alle 12 Sekunden und nur bei Bewegung. `js/liveride.js` zeigt nur an.
- **Mitteilungen bei geschlossener App:** `js/push.js` meldet das Handy an (Tabelle `push_devices`), `supabase/functions/ride-push` verschickt über Firebase Cloud Messaging, `PushService.java` zeigt an. Der Text ist verschlüsselt, Google sieht nur die Kennung des Handys. Ein Standort geht nie über Firebase.
- **Ansehen:** Website mit `?live=test` öffnen, unter „Fahrt“ gibt es dann eine Testfahrt im Zeitraffer. In der App: mit `LIVE=1 npm run android:sync` bauen. In beiden Fällen verlässt nichts das Gerät. Auf dem virtuellen Handy prüfen: `node .github/android/smoke.mjs <apk> <ordner> standort`.
- **Einschalten:**
  1. `supabase/live.sql` einspielen
  2. Firebase-Projekt ohne Analytics anlegen, Android-App `io.github.axor7.spritfair` hinzufügen, `google-services.json` nach `android/app/` legen (steht in `.gitignore`)
  3. In Firebase unter Dienstkonten einen privaten Schlüssel erzeugen und den Inhalt in Supabase als Secret `FIREBASE_SERVICE_ACCOUNT` eintragen (nie ins Repository), dann `supabase/functions/ride-push` veröffentlichen
  4. Rechtliches vorher prüfen lassen, auch ob der Standort im Hintergrund eine Datenschutz-Folgenabschätzung braucht. Für Firebase den Vertrag zur Auftragsverarbeitung von Google annehmen
  5. Datenschutzerklärung ergänzen (Standort im Hintergrund, Firebase) und in der App verlinken
  6. Rechte, Dienst und `Departure` aus `android/app/src/debug/AndroidManifest.xml` nach `src/main` verschieben
  7. In der Play Console den Standort im Hintergrund, den Vordergrunddienst und den genauen Standort begründen, mit Video. Lehnt Google den Hintergrund ab, bleibt „Losfahren“ zum Tippen
  8. `ON = true` in `js/drive.js`

### Wie die App rechnet

- Route je Fahrt: Start des Fahrers → Abholadressen der Mitfahrer dieses Tages (in Abholreihenfolge) → Ziel; wer nicht mitfährt, wird nicht angefahren
- Abholreihenfolge je Fahrer: Der Hauptfahrer fährt die normale Reihenfolge (von Hand oder die kürzeste). Springt jemand ein, gilt seine eigene – automatisch die kürzeste ab seinem Startort (der Hauptfahrer wird, wenn er mitfährt, unterwegs abgeholt), auf Wunsch von Hand festgelegt unter Abholreihenfolge → „Wenn fährt“. Zurück wird umgekehrt abgesetzt. Ältere, abgeschlossene Wochen bleiben bei der damaligen Reihenfolge
- Jede Teilstrecke wird unter denen geteilt, die dort im Auto sitzen → man zahlt ab der eigenen Adresse
- Jede Woche wird nur unter denen aufgeteilt, die in dieser Woche wirklich mitgefahren sind
- Auto: immer das des Fahrers dieser Fahrt – Verbrauch, Kraftstoff, Verschleiß (ct/km) und auf Wunsch ein fester Spritpreis kommen aus seinem Profil („Ich → Mein Auto“); ohne festen Preis gilt der automatische Preis für diesen Kraftstoff (Tankstellen an der Strecke bzw. Preis der Gruppe). Wer fahren kann, aber kein Auto eingetragen hat, fährt rechnerisch mit dem Auto des Hauptfahrers
- Kosten je km = Verbrauch × Spritpreis + Verschleiß (z. B. 5,1 l × 1,649 €/l = 8,4 ct + 6 ct = 14,4 ct/km); Änderungen am Auto gelten für die laufende und alle kommenden Wochen
- Umleitungen und eigene Wegpunkte („Hier entlangfahren“) sind zusätzliche Punkte der Route (je Richtung, mit Zeitraum oder nur für einen Tag); den Umweg zahlen die, die auf diesem Stück im Auto sitzen – bewusst auch rückwirkend für den gewählten Zeitraum
- Nichts sonst wirkt rückwirkend: Rhythmus, Fahrer-Plan, Ferien/Feiertage an/aus und Entfernen gelten ab heute; Rückfahrt an/aus, Adressen, Autos und Preise ab der laufenden Woche; geplante Fahrten werden erst ab dem Tag fällig
- Abgeschlossene Wochen werden mit ihren Werten eingefroren, sobald ein Admin die App offen hat, und immer **vor** der ersten Änderung eines Admins. Wer die Gruppe verlässt, zählt bis zu diesem Tag weiter mit
- „ca.“ vor einem Betrag heißt: Kilometer (noch) geschätzt. Fehlende Strecken lädt die App nach, auch für ältere Wochen
- Autogas und Erdgas haben keinen automatischen Preis, deshalb braucht so ein Auto einen festen. Preise nimmt die App nur zwischen 0,50 und 4 € an

### Wie Zahlungen zählen

- „Ich habe bezahlt“ meldet den Betrag, der in diesem Moment offen war. Bestätigt wird genau dieser Betrag, auch wenn sich die Woche danach noch ändert
- „Nein“ beim Bestätigen verwirft nur die neue Meldung, früher Bestätigtes bleibt stehen
- Zu viel Bezahltes wird mit offenen Wochen derselben Person verrechnet; bleibt mehr als 1 € übrig, steht es als Rückzahlung unter „Kasse“
- Bezahlt ein Admin jemanden ohne App (oder ist gar kein Konto im Spiel), zählt die Zahlung sofort, weil niemand bestätigen kann

## Fahrgemeinschaft mit Login

Technik: [Supabase](https://supabase.com) (Anmeldung, Datenbank, Live-Updates). Die Rechte werden auf dem Server durchgesetzt:
gemeinsame Daten ändern nur Admins (in der Regel die Fahrer); Mitfahrer schreiben nur ihr eigenes Profil (Adresse, Rhythmus, Tage, Abwesenheiten, „ich fahre“ als Vertretung, eigenes Auto, „bezahlt“); den Verlauf lesen nur Admins.

Einrichtung einmalig: `supabase/setup.sql` im SQL Editor ausführen (bei Nachfrage „Run without RLS“ – das Skript schaltet RLS selbst ein)
und unter Authentication → Email „Confirm email“ ausschalten (der eingebaute Mailversand erreicht nur Mitglieder des Supabase-Teams).
Nach einem Update das Skript einfach erneut ausführen (es ist gefahrlos wiederholbar) – seit Etappe 1 nötig für die **kurzen Einladungscodes**
(6 Zeichen ohne Verwechsler); vorher funktionieren die alten, langen Codes weiter. Neue Codes gibt es danach über Gruppe → Hinzufügen → „Neuen Code erstellen“.
Seit der Kontoverwaltung dürfen nach dem erneuten Ausführen **alle Admins** eine Gruppe löschen (vorher nur, wer sie erstellt hat).
Seit dem 28.12.2026 sorgt der Server außerdem dafür, dass
- jeder Platz nur einem Konto gehört (niemand kann den Platz eines anderen übernehmen),
- nach dem Entfernen eines Mitglieds der alte Einladungscode nicht mehr gilt,
- eine Gruppe erhalten bleibt, wenn das Konto des Erstellers gelöscht wird, und immer jemand Admin ist,
- im Verlauf der echte Name steht.

Auch dafür das Skript einmal erneut ausführen. App und Skript vertragen sich in beliebiger Reihenfolge.

**Ohne Netz:** Die App zeigt den letzten Stand vom Gerät. Änderungen bleiben als Entwurf auf dem Gerät, bis der Server sie hat – auch wenn die App vorher geschlossen wird – und werden von selbst gesendet. Haben zwei Geräte gleichzeitig etwas geändert, führt `js/merge.js` beides zusammen.

**Wenig Datenverkehr** (die kostenlose Stufe von Supabase endet zuerst dort, bei 5 GB im Monat): Beim Öffnen fragt die App nur nach der Versionsnummer der Gruppe und lädt die Daten nur, wenn sie sich geändert haben; dasselbe gilt für jedes Profil. Live-Updates schicken nur Versionsnummer oder Zeitstempel, nie ganze Daten, und werden 20 Sekunden nach dem Weglegen der App beendet. Steht die Live-Verbindung, schaut die App zusätzlich alle 3 Minuten nach, sonst alle 30 Sekunden. Routen werden ohne überflüssige Kartenpunkte gespeichert (Abweichung höchstens 5 m, Kilometer und Zeiten bleiben unverändert). Wer Daten in `state.js` ergänzt, die in der Gruppe geteilt werden, trägt sie in `SHARED_KEYS` ein: Dann laden alle Geräte einmal neu.

Die Angaben des Kontos (Name, Adresse, Auto, PayPal) liegen in den Nutzerdaten von Supabase Auth – dafür ist keine Tabelle nötig.

**Wege zur Anmeldung** (Logik in `js/signin.js`, `js/account.js`, `js/cloud.js`, Anzeige in `js/screens/signin.js`). Neben E-Mail und Passwort gibt es zwei weitere. Jeder Knopf erscheint von selbst, sobald er in Supabase unter [Authentication → Sign In / Providers](https://supabase.com/dashboard/project/_/auth/providers) eingeschaltet ist, vorher nirgends:

- **Ohne Konto mitfahren** (nur mit Einladung): „Allow anonymous sign-ins“ einschalten. Der Server legt eine Anmeldung ohne E-Mail an, die nur auf dem Gerät liegt. Legt die Person später ein Konto an, bleibt die Kennung dieselbe, also auch Platz und Einträge. Gruppen gründen geht nur mit Konto. Abmelden ohne Konto gibt den Platz frei und entfernt Name, Adresse, PayPal-Name und Auto aus der Anmeldung.
  Achtung beim Aufräumen: Wer ohne Konto mitfährt, steht in `auth.users` mit `is_anonymous = true`. Nie pauschal nach Alter löschen, sondern höchstens Einträge ohne Zeile in `group_members`.
- **Weiter mit Google:** „Allow manual linking“ und den Anbieter „Google“ einschalten. Dafür in der [Google Cloud Console](https://console.cloud.google.com/auth/clients) einen OAuth-Client vom Typ „Webanwendung“ anlegen, mit zwei autorisierten Weiterleitungs-URIs: `https://axor7.github.io/tankrechner/` und `https://axor7.github.io/tankrechner/konto-loeschen.html` (Webseite „Konto löschen“). Die Client-ID (kein Geheimnis) kommt bei Supabase in „Client IDs“ und in `GOOGLE_CLIENT_ID` in `js/signin.js`. Den Clientschlüssel braucht die App nicht, er gehört nie ins Repository.
  Gleiche E-Mail heißt gleiches Konto: Wer sich bisher mit Passwort angemeldet hat, landet über Google in denselben Gruppen, das Passwort gilt weiter. Bei anderer E-Mail hilft Konto → „Mit Google verbinden“. In der Android-App fehlt noch der Rückweg von Google, dort bleibt der Knopf ausgeblendet.

Offen: Solange „Confirm email“ aus ist, kann jemand ein Konto mit einer fremden E-Mail anlegen. Meldet sich die echte Person später mit Google an, landet sie in diesem Konto. Deshalb vor der Veröffentlichung einen Mailversand einrichten und „Confirm email“ einschalten.

**Passwort vergessen** (optional, braucht E-Mail-Versand):
1. Authentication → URL Configuration: „Site URL“ auf die Adresse der Seite setzen (z. B. `https://axor7.github.io/tankrechner/`) und dieselbe Adresse unter „Redirect URLs“ eintragen.
2. Authentication → Emails → SMTP Settings: einen eigenen Mailversand eintragen (z. B. kostenlos über Brevo oder Resend). Ohne eigenen Versand kommen die Mails nur bei Mitgliedern des Supabase-Teams an, höchstens ein paar pro Stunde.

Angemeldet kann man das Passwort jederzeit unter Gruppe → Du → Konto → „Passwort ändern“ neu setzen.

## Starten

Es ist eine reine statische Website (HTML/CSS/JavaScript, keine Installation, kein Server-Code).
Wegen der JavaScript-Module muss sie über einen Webserver geöffnet werden, nicht per Doppelklick:

```bash
npm start            # startet http://localhost:8080
# oder
python3 -m http.server 8080
```

Veröffentlichen z. B. über GitHub Pages: Repository → Settings → Pages → „Deploy from a branch“ → `main` / `root`.

Welche Version geladen ist, steht unter Gruppe → Einstellungen → Daten und Infos („Version vom …“ = Zeitpunkt der Veröffentlichung).
Ist inzwischen eine neuere Version online, erscheint oben „Neue Version verfügbar“ mit einem Knopf zum Neuladen.

### Live-Spritpreise

Für Live-Preise brauchst du einen kostenlosen API-Key von [Tankerkönig](https://onboarding.tankerkoenig.de/) und trägst ihn unter Gruppe → Spritpreis → „Automatisch“ ein.
Der Key wird nur in deinem Browser gespeichert. Ohne Key funktioniert alles mit einem manuell eingegebenen Preis.
Neue Preise holt die App beim Öffnen und beim Zurückkommen, höchstens einmal pro Stunde. Tankerkönig bittet darum, nicht nach Zeitplan abzufragen.

## Android-App

Die App ist dieselbe Oberfläche wie die Website, verpackt mit [Capacitor](https://capacitorjs.com). Aus demselben Projekt lässt sich später mit `npx cap add ios` auch die iOS-App bauen (dafür braucht es einen Mac).
Leaflet, protomaps-leaflet, Supabase und der QR-Code liegen in der App als Dateien bei; Karten, Routen, Preise und das Konto brauchen weiterhin Internet.

Voraussetzungen: [Node.js](https://nodejs.org) ab Version 24 und [Android Studio](https://developer.android.com/studio) ab 2026.1.4. Die App läuft ab Android 8.

```bash
npm install          # einmalig
npm run android      # baut die App, installiert und startet sie im Emulator oder auf dem angeschlossenen Handy
```

Nur neu bauen, ohne zu starten: `npm run android:sync`, danach den Ordner `android/` in Android Studio öffnen → Build → Generate App Bundles or APKs → Generate APKs. Nach jeder Änderung an der Website ist `npm run android:sync` (oder `npm run android`) nötig, damit sie in der App ankommt.

- **Version:** `version` in `package.json`. Sie steht in der App unter Gruppe → Einstellungen → Daten und Infos und muss mit jeder Veröffentlichung steigen.
- **App-Kennung:** `io.github.axor7.spritfair`. Nach der ersten Veröffentlichung im Play Store lässt sie sich nicht mehr ändern.
- **Test-Schlüssel:** `android/app/debug.keystore` ist nur für Test-APKs (Standard-Passwörter, nicht geheim). Der Schlüssel für den Store gehört nicht ins Repository.
- **Alte Handys:** Ist „Android System WebView“ älter als Version 98, zeigt die App `app/veraltet.html` mit dem Hinweis zum Aktualisieren (`minWebViewVersion` in `capacitor.config.json`).
- **Widgets und Mitteilungen:** Die App legt nach jeder Änderung einen Ausblick auf dem Gerät ab (`js/glance.js`: Fahrten der nächsten zwei Wochen, drei Wochen, Kasse). Daraus zeichnet `WidgetArt.java` die vier Widgets, und `RideNotice.java` baut die Erinnerung vor der Fahrt, ab Android 16 als Live-Mitteilung mit den Minuten in der Statusleiste. Es fragt niemand den Server: Was andere ändern, kommt beim nächsten Öffnen der App an, bis dahin steht „Stand Mo“ dabei. Die Wecker (`Timetable.java`) sind ungenau und brauchen kein Sonderrecht. Was später zu Pro gehören soll, steht in einer Zeile (`PRO_PARTS`), bis dahin ist alles frei. Die Namen der Widgets im Manifest nach der Veröffentlichung nicht mehr ändern.
- **Einladungslinks** aus der App zeigen auf die Website und öffnen sich dort; in der App tritt man mit dem Code bei.

## Daten & Datenschutz

Ohne Anmeldung liegen alle Daten (Personen, Fahrten, Einstellungen) nur im `localStorage` deines Browsers. In einer Fahrgemeinschaft liegen die gemeinsamen Daten in der Supabase-Datenbank; lesen und ändern können sie nur deren Mitglieder. Tankerkönig-Key und Messwerte bleiben immer auf dem Gerät.
Unter Gruppe → Einstellungen → Daten und Infos kannst du sie als Datei sichern (ohne Tankerkönig-Key) und wieder laden, z. B. um sie auf ein anderes Gerät zu übertragen. Vor dem Laden wird die Datei geprüft und nachgefragt.
Externe Dienste: OpenFreeMap (Kartendaten aus OpenStreetMap, gezeichnet auf dem Gerät mit protomaps-leaflet in eigenen Farben, siehe `js/basemap.js`), OSRM (Routing), Valhalla/FOSSGIS (Umleitungen um Sperrungen, Strecken mit eigenen Wegpunkten), Photon (Adresssuche), Tankerkönig (Preise), OpenHolidays (Schulferien, Feiertage), jsDelivr (QR-Code-Bibliothek), Autobahn GmbH des Bundes (Sperrungen & Baustellen, [verkehr.autobahn.de](https://verkehr.autobahn.de/o/autobahn/)).

Berechnete Strecken merkt sich das Gerät 30 Tage (höchstens 80, Zwischenspeicher `spritfair-strecken`), damit dieselbe Strecke nicht immer wieder abgefragt wird. Beim Abmelden und bei „Alles löschen“ wird der Speicher geleert.

Sperrungen auf Bundes-, Landes- und Kreisstraßen gibt es nicht als offene Echtzeitdaten. Der Routenplaner (OSRM) kennt nur Sperrungen, die in OpenStreetMap eingetragen sind (meist längere Baustellen) – für alles andere eine Umleitung eintragen.

## Tests

```bash
npm test
```

Testet die Rechenlogik (Kosten, Einzelfahrt, Teilstrecken-Aufteilung, Umleitungen, Rhythmus, Abwesenheit, fahrfreie Zeiten, Fahrer-Plan und Vertretung, Auto je Fahrer mit Name, festem Preis und Verschleiß, Abholzeiten, Ausgleichszahlungen, Kalenderwochen, Tankzeiten) und das Auslesen/Zuordnen der Verkehrsmeldungen.

## Aufbau

Oberfläche und Logik sind getrennt: Die Bildschirme zeichnen nur und rufen Aktionen auf; gerechnet und gespeichert wird in den Logik-Modulen (diese sind getestet und unverändert datenkompatibel).

```
index.html            Gerüst: Seitenleiste, Bildschirm, Karte (nur „Strecke“), Leiste mit den Bereichen, ein Fenster
css/app.css           Gestaltung (Farben hell/dunkel, Bausteine, Fenster, Abläufe)
js/main.js            Start, Navigation, Zeichnen, Karte auf „Strecke“
js/look.js            Farben aus css/app.css für Karte, Linien und Statusleiste
js/theme.js           Hell oder dunkel festlegen, bevor das erste Bild erscheint
js/colors.js          Personenfarben so abdunkeln, dass weiße Schrift lesbar bleibt (getestet)
js/kit.js             Bausteine: Abschnitt, Liste, Zeile, Schalter, Segmente, Knöpfe, Hinweise, Personen-Kreise, Seiten
js/road.js            Die Straße: Fahrt, Fortschritt, Spuren in der Kasse, Ziel-Ring, Landschaft
js/glance.js          Ausblick für Widgets und Mitteilungen der Android-App (getestet)
js/live.js            Standort beim Fahren: Ankunft je Halt, wer wann was erfährt, Testfahrt (getestet)
js/drive.js           Standort beim Fahren: der Schalter, eine Fahrt am Steuer begleiten (getestet)
js/fahrt.js           Standort beim Fahren: läuft in der unsichtbaren Seite app/fahrt.html und verschickt
js/lesend.js          Lädt dort zuerst: die unsichtbare Seite darf den Stand auf dem Gerät nur lesen
js/liveride.js        Standort beim Fahren: Zustimmung, Anzeige, zuhören, Testfahrt (getestet)
js/push.js            Mitteilungen bei geschlossener App ein- und ausschalten (nur Android)
js/navigate.js        Link zu Google Maps mit allen Halten (getestet)
js/basemap.js         Schlichte Karte (OpenFreeMap) für alle Karten
js/legal.js           Adressen von Impressum und Datenschutz; leer = keine Links
js/typing.js          Zeichnet eine Seite erst neu, wenn gerade niemand darin tippt
js/back.js            Zurück-Taste und Zurück-Wischen: eine Seite zurück, erst dann App verlassen
js/plan.js            Texte zu Tagen, Rhythmus, Abwesenheit, Abholzeiten, fehlende Fahrer
js/engine.js          Routen, Umleitungen, Sperrungen & Baustellen (inkl. „betrifft uns wirklich?“), Ferien laden, Daten sichern/laden
js/fuel.js            Spritpreis: Tankstellen an der Strecke, automatisch aktualisieren, beste Tankzeit
js/screens/ride.js    Fahrt: nächste Fahrt als Straße, Hinweise, Losfahren, Bin da
js/screens/live.js    Standort beim Fahren: zustimmen, Karte mit dem Auto
js/screens/week.js    Woche: Kreise je Person und Tag
js/screens/money.js   Kasse: Betrag, Spuren, bezahlen, bestätigen, Verlauf
js/screens/group.js   Gruppe: Karte, Mitfahrer, Einstellungen, Rechte, Einladen, Verlauf, Daten und Infos
js/screens/phone.js   Nur in der App: Erinnerung vor der Fahrt, Widgets hinzufügen
js/screens/enter.js   Plus: Ich kann nicht, Extrafahrt, Geld bekommen
js/screens/day.js     Ein Tag: wer fährt mit, Karte, Weg für diese Fahrt; Rhythmus und Abwesenheit
js/screens/costs.js   Wer zahlt was auf dieser Fahrt
js/screens/people.js  Eigenes Profil, andere Personen, Autos
js/screens/tripcalc.js Kosten ausrechnen
js/screens/route.js   Strecke: Hin/Zurück, Sperrung & Umleitung, Halte und Reihenfolge, Baustellen
js/screens/signin.js  Anmelden, Registrieren, Beitreten, Konto
js/screens/start.js   Abläufe im Vollbild: Willkommen, Übersicht ohne Gruppe, Einrichten, „Bist du Max?“ / „Wer bist du?“, erste Angaben
js/actions.js         Alle Änderungen: Rechte, Speicherort (Profil/gemeinsam), Protokoll
js/model.js           Datenmodell: Rhythmus, Tage, Abwesenheit, fahrfreie Zeiten, Fahrer-Plan, Strecke je Fahrt (getestet)
js/derived.js         Berechnete Werte (Wochen, Beträge, Bestätigungen)
js/dayroute.js        Strecke eines Tages (Halte, Zeiten, km je Stück, Auto), übliche Route zum Vergleich, Wochen
js/minimap.js         Kleine Karten (Tag, Gruppe)
js/calc.js            Kosten & Aufteilung, Abholzeiten (getestet)
js/debts.js           Offene Beträge je Woche, Zahlungen und Verrechnung (getestet)
js/holidays.js        Bundesland aus dem Ziel, Ferien- und Feiertagslisten übernehmen (getestet)
js/sync.js            Synchronisation mit Konfliktbehandlung und sicherem Gruppenwechsel (getestet)
js/merge.js           Zwei Stände zusammenführen (getestet)
js/backup.js          Sicherungsdatei prüfen, Rückfrage vor dem Laden (getestet)
js/account.js         Konto (meine Angaben), Gruppen anlegen/wechseln/verlassen/löschen, Rollen, Einladungen, Platz übernehmen
js/cloud.js           Supabase-Anbindung
js/pay.js             PayPal.me-Links und Nachrichten (getestet)
js/slim.js            Routen klein speichern: überflüssige Kartenpunkte weglassen (getestet)
js/detours.js         Umleitungen: Sperrung meiden (Valhalla), nachrechnen (OSRM), aussortieren (getestet)
js/traffic.js         Sperrungen & Baustellen (Autobahn GmbH): Zeiten, Strecke und Fahrtrichtung zuordnen (getestet)
js/platform.js        Unterschiede zwischen Website und App (Links, Zurück-Taste, Datei speichern, Version)
js/qr.js, address.js, map.js, api.js, state.js, icons.js, ui.js, version.js, example.js, fueltimes.js
app/native.js         Nur in der App: Teilen, Kopieren, Zurück-Taste, Datei speichern (über Capacitor)
app/fahrt.html        Nur in der App: unsichtbare Seite, die eine Fahrt begleitet
scripts/build-app.js  Baut www/ für die App (Website + Bibliotheken als Dateien)
android/              Android-Projekt (App-Symbol, Berechtigungen, Speichern-Dialog)
icons/                App-Zeichen für den Startbildschirm des iPhones
supabase/setup.sql    Datenbank: Tabellen, Rollen, Zugriffsregeln, Funktionen
tests/                Tests (node --test)
```
