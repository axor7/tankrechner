# ⛽ Spritfair – Fahrgemeinschaft fair teilen

Eine Website und Android-App für Fahrgemeinschaften: Strecke mit Zwischenstopps planen, aktuelle Spritpreise holen und die Kosten **fair** auf wechselnde Mitfahrer aufteilen.

## Funktionen

| Bereich | Frage | Inhalt |
|---|---|---|
| **Fahrt** | Wann geht es los? | Die nächste Fahrt als Straße: Uhrzeiten, Halte, dein Anteil. Fahrer: „Losfahren“ (Google Maps mit allen Halten) und „Bin da“. Alle: „Ich kann nicht“. Hinweise nur, wenn man etwas tun kann |
| **Woche** | Wer fährt wann mit? | Ein Kreis je Person und Tag. Antippen trägt ein oder aus, ein halber Kreis fährt nur eine Richtung |
| **Kasse** | Wer gibt wem was? | Offene Beträge je Person: Wochen auswählen, bezahlen, melden, bestätigen, erinnern. Bei PayPal wird der Betrag kopiert, weil die PayPal-App ihn aus dem Link oft nicht übernimmt |
| **Gruppe** | Wer und wie? | Karte, Mitfahrer, Einladen, Einstellungen (Zahnrad). Name der Gruppe antippen: wechseln, neu anlegen, beitreten |
| **+** | Was gibt’s? | Ich kann nicht, Extrafahrt, Kosten ausrechnen, Geld bekommen |

Auf dem Handy liegen die Bereiche unten. Große Bildschirme zeigen Fahrt, Woche und Kasse zusammen als „Übersicht“. Der eigene Kreis oben rechts öffnet das Profil, „Strecke“ (über „Gruppe“) die große Karte.

**Farben und Maße** stehen nur als Variablen oben in `css/app.css` (hell und dunkel). Karte, Linien und Statusleiste holen sie sich über `js/look.js`. Ein weiteres Aussehen ist also ein weiterer Block mit denselben Variablen; `tests/look.test.js` prüft, dass die Schrift darauf lesbar ist. Tippflächen sind mindestens 48 px hoch, Hauptknöpfe 56 px, Schrift nie unter 13 px.

### Wer fährt wann?

- **Rhythmus:** *Immer* (feste Wochentage), *Bestimmte Wochen* (jede 2. Woche oder einzeln gewählte, z. B. Blockunterricht) oder *Nach Absprache* (jede Fahrt einzeln).
- **Abwesend:** Urlaub oder anderer Grund, von–bis. „Krank“ gibt es bewusst nicht (Gesundheitsangabe), alte Einträge damit erscheinen als „Abwesend“. Wer abwesend ist, zahlt nichts. Ist der Fahrer abwesend, fallen seine Fahrten aus, bis jemand übernimmt.
- **Freie Tage der Gruppe:** Schulferien, gesetzliche Feiertage und eigene Zeiträume. Startwerte: Schule/Ausbildung = Ferien und Feiertage, Arbeit = nur Feiertage. Das Bundesland erkennt die App aus dem Ziel. Ein neues Bundesland gilt ab heute, vergangene Wochen bleiben gleich.
- **Reihenfolge** (die jüngere Angabe gewinnt): einzeln eingetragener Tag · Abwesenheit · freier Tag · Rhythmus. Trägt sich jemand in den Ferien für einen Tag ein, fährt er.
- **Fahrer:** immer dieselbe Person, je Wochentag oder wochenweise abwechselnd (gilt ab heute). Fahrer sind in der Regel Admins und ändern die Daten der Gruppe und die Fahrten aller; Mitfahrer ändern ihre eigenen.

### Plätze, Einladung, Konto

- **Platzhalter:** Mitfahrer legt man nur mit Namen an. Für Leute ohne App trägt der Fahrer Fahrten ein und hakt Zahlungen ab, auch ganz ohne Konto.
- **Einladen** geht über Gruppenlink, kurzen Code (z. B. `K7M-4Q2`), QR-Code oder einen persönlichen Link für genau einen Platz. Wer beitritt, wählt seinen Platz; alles Bisherige darin bleibt. Der Fahrer kann das rückgängig machen.
- **Meine Angaben** (Name, Adresse, Auto, PayPal) gehören zum Konto und füllen neue Gruppen vor. Eine neue Gruppe übernimmt nie Daten aus einer anderen.
- **Verlassen:** Ist man der letzte Admin, wird jemand anderes Admin; ist man allein, wird die Gruppe gelöscht. Wer ohne Konto angefangen hat, behält diese Gruppe unter „Auf diesem Gerät“ und kann sie mit „Gemeinsam nutzen“ hochladen.

### Strecke, Umleitungen, Sperrungen

- **Eigener Weg** (Admins): „Weg ändern“, auf die gewünschte Straße tippen, „Hier entlangfahren“. Auf „Strecke“ gilt der Wegpunkt ab heute je Richtung, auf der Seite eines Tages nur für diese Fahrt, auch rückwirkend. Auf dem Teilstück mit Wegpunkt darf der Routenplaner nicht wenden (`continue_straight`), an Abholpunkten schon.
- **Sperrungen** (Autobahn GmbH): Ein roter Hinweis erscheint nur für Admins und nur, wenn eure Route in dieser Richtung wirklich hindurchführt. Unter „Umleitung wählen“ sucht der Routenplaner Wege an der Sperrung vorbei, und jede Variante wird als ganze Fahrt nachgerechnet. Bei mehr als 150 km Luftlinie geht das nicht (Grenze des Anbieters).
- **Aktualisieren:** Bei offener App alle 15 Minuten und beim Zurückkommen, nach einem Fehler schon nach 2 Minuten. Admins laden immer, alle anderen nur auf „Strecke“.
- **Kosten ausrechnen** (über das Plus) ändert nichts an der Abrechnung und den Einstellungen der Gruppe.

### Standort beim Fahren (noch ausgeschaltet)

- **Ablauf:** Wer fährt, stimmt einmal zu und wählt „Immer zulassen“. Ab dann muss niemand mehr tippen: Das Handy merkt an eigenen Fahrtagen, rund um die geplante Abfahrt, dass die Person zu Hause wegfährt. Android sieht nur alle paar Minuten nach, es kann also etwas dauern. Lässt Android den Start einmal nicht zu, kommt die Mitteilung „Fährst du gerade los?“ zum Antippen. Ohne „Immer zulassen“ (oder schneller) geht es mit „Losfahren“ in der App oder in der Mitteilung.
- **Mitfahrer** erfahren „Max ist losgefahren“, sobald sich das Auto wirklich bewegt (150 m weg und schneller als zu Fuß), sehen es **ab 10 Minuten vor ihrer eigenen Abholung** auf der Karte und bekommen im selben Moment „Max ist in 10 Minuten da“. Wer beim Losfahren schon so nah dran ist, bekommt nur eine Mitteilung. Nur auf der Hinfahrt, nur am selben Tag. Ist die App zu, kommen beide Mitteilungen über Firebase, wenn man sie unter „Mitteilungen“ einschaltet.
- **Schluss:** nach der letzten Abholung von selbst, sofort über „Beenden“ in der Mitteilung oder „Standort beenden“ in der App und spätestens nach 3 Stunden. Die App wegzuwischen beendet es nicht. Ohne sichtbare Mitteilung wird nicht geteilt. Wer beendet, wird am selben Tag nicht noch einmal von selbst geteilt.
- **Technik:** `Departure.java` meldet das Verlassen von zu Hause (Geofence, 150 m, eine Stunde vor bis eine Stunde nach der Abfahrt) und startet `LocationShareService.java` (Vordergrunddienst mit Mitteilung). Der öffnet `app/fahrt.html` in einer unsichtbaren WebView (`DrivePage.java`). Die hängt nie in einem Fenster, deshalb hält Android sie im Hintergrund nicht an, anders als die App selbst (nach 5 Minuten). Dort rechnet `js/drive.js` mit `js/live.js` auf diesem Handy aus, wer was bekommt, und `js/fahrt.js` verschickt es über Supabase Realtime, je Person in einem eigenen Kanal. Gespeichert wird nichts, auch nicht in den Gruppendaten. Gesendet wird höchstens alle 12 Sekunden und nur bei Bewegung. `js/liveride.js` zeigt nur an.
- **Mitteilungen bei geschlossener App:** `js/push.js` meldet das Handy an (Tabelle `push_devices`), `supabase/functions/ride-push` verschickt über Firebase Cloud Messaging, `PushService.java` zeigt an. Der Text ist verschlüsselt, Google sieht nur die Kennung des Handys. Ein Standort geht nie über Firebase.
- **Ansehen:** Website mit `?live=test` öffnen, unter „Fahrt“ gibt es dann eine Testfahrt im Zeitraffer. In der App: mit `LIVE=1 npm run android:sync` bauen. In beiden Fällen verlässt nichts das Gerät. Auf dem virtuellen Handy prüfen: `node .github/android/smoke.mjs <apk> <ordner> standort`.
- **Einschalten:**
  1. `supabase/live.sql` einspielen (erledigt am 30.12.2026)
  2. Firebase-Projekt ohne Analytics anlegen, Android-App `io.github.axor7.spritfair` hinzufügen, `google-services.json` nach `android/app/` legen (steht in `.gitignore`, erledigt)
  3. In Firebase unter Dienstkonten einen privaten Schlüssel erzeugen und den Inhalt in Supabase als Secret `FIREBASE_SERVICE_ACCOUNT` eintragen (nie ins Repository), dann `supabase/functions/ride-push` mit JWT-Prüfung veröffentlichen (erledigt, echte Mitteilungen sind geprüft)
  4. Rechtliches vorher prüfen lassen, auch ob der Standort im Hintergrund eine Datenschutz-Folgenabschätzung braucht. Für Firebase den Vertrag zur Auftragsverarbeitung von Google annehmen
  5. Datenschutzerklärung ergänzen (Standort im Hintergrund, Firebase) und in der App verlinken
  6. Rechte, Dienst und `Departure` aus `android/app/src/debug/AndroidManifest.xml` nach `src/main` verschieben
  7. In der Play Console den Standort im Hintergrund, den Vordergrunddienst und den genauen Standort begründen, mit Video. Lehnt Google den Hintergrund ab, bleibt „Losfahren“ zum Tippen
  8. `ON = true` in `js/drive.js`

### Wie die App rechnet

- Route je Fahrt: Start des Fahrers → Abholadressen der Mitfahrer dieses Tages (in Abholreihenfolge) → Ziel; wer nicht mitfährt, wird nicht angefahren
- Abholreihenfolge je Fahrer: Beim Hauptfahrer gilt die normale (von Hand oder die kürzeste). Springt jemand ein, gilt die kürzeste ab seinem Startort oder seine von Hand festgelegte. Zurück wird umgekehrt abgesetzt. Abgeschlossene Wochen bleiben bei der damaligen Reihenfolge
- Jede Teilstrecke wird unter denen geteilt, die dort im Auto sitzen → man zahlt ab der eigenen Adresse
- Jede Woche wird nur unter denen aufgeteilt, die in dieser Woche wirklich mitgefahren sind
- Auto: immer das des Fahrers dieser Fahrt, mit Verbrauch, Kraftstoff, Verschleiß (ct/km) und auf Wunsch festem Spritpreis. Ohne festen Preis gilt der automatische für diesen Kraftstoff. Wer fährt, aber kein Auto eingetragen hat, fährt rechnerisch mit dem Auto des Hauptfahrers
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

Technik: [Supabase](https://supabase.com) (Anmeldung, Datenbank, Live-Updates). Die Rechte setzt der Server durch: Gemeinsame Daten ändern nur Admins, Mitfahrer nur ihr eigenes Profil, den Verlauf lesen nur Admins, und seine Einträge löscht die Datenbank nach 12 Monaten. Jeder Platz gehört nur einem Konto, und eine Gruppe hat immer einen Admin. Nach dem Entfernen eines Mitglieds gilt der alte Einladungscode nicht mehr.

Einrichtung:
1. `supabase/setup.sql` im SQL Editor ausführen (bei Nachfrage „Run without RLS“, das Skript schaltet RLS selbst ein). Nach jeder Änderung daran erneut ausführen. Das ist gefahrlos wiederholbar, und App und Skript vertragen sich in beliebiger Reihenfolge.
2. Unter Authentication → Email „Confirm email“ ausschalten, solange kein eigener Mailversand eingerichtet ist (der eingebaute erreicht nur Mitglieder des Supabase-Teams).

**Ohne Netz:** Die App zeigt den letzten Stand vom Gerät. Änderungen bleiben als Entwurf auf dem Gerät, bis der Server sie hat – auch wenn die App vorher geschlossen wird – und werden von selbst gesendet. Haben zwei Geräte gleichzeitig etwas geändert, führt `js/merge.js` beides zusammen.

**Wenig Datenverkehr** (die kostenlose Stufe von Supabase endet zuerst dort, bei 5 GB im Monat): Beim Öffnen fragt die App nur nach der Versionsnummer der Gruppe und lädt die Daten nur, wenn sie sich geändert haben; dasselbe gilt für jedes Profil. Live-Updates schicken nur Versionsnummer oder Zeitstempel, nie ganze Daten, und werden 20 Sekunden nach dem Weglegen der App beendet. Steht die Live-Verbindung, schaut die App zusätzlich alle 3 Minuten nach, sonst alle 30 Sekunden. Routen werden ohne überflüssige Kartenpunkte gespeichert (Abweichung höchstens 5 m). Wer Daten in `state.js` ergänzt, die in der Gruppe geteilt werden, trägt sie in `SHARED_KEYS` ein: Dann laden alle Geräte einmal neu.

Die Angaben des Kontos (Name, Adresse, Auto, PayPal) liegen in den Nutzerdaten von Supabase Auth – dafür ist keine Tabelle nötig.

**Wege zur Anmeldung:** Neben E-Mail und Passwort gibt es zwei weitere. Jeder Knopf erscheint von selbst, sobald er in Supabase unter [Authentication → Sign In / Providers](https://supabase.com/dashboard/project/_/auth/providers) eingeschaltet ist, vorher nirgends:

- **Ohne Konto mitfahren** (nur mit Einladung): „Allow anonymous sign-ins“ einschalten. Der Server legt eine Anmeldung ohne E-Mail an, die nur auf dem Gerät liegt. Legt die Person später ein Konto an, bleibt die Kennung dieselbe, also auch Platz und Einträge. Gruppen gründen geht nur mit Konto. Abmelden ohne Konto gibt den Platz frei und entfernt Name, Adresse, PayPal-Name und Auto aus der Anmeldung.
  Achtung beim Aufräumen: Wer ohne Konto mitfährt, steht in `auth.users` mit `is_anonymous = true`. Nie pauschal nach Alter löschen. Wer in keiner Gruppe mehr ist und die App 30 Tage nicht benutzt hat, wird täglich von selbst gelöscht (`clean_guests()` in `supabase/setup.sql`).
- **Weiter mit Google:** „Allow manual linking“ und den Anbieter „Google“ einschalten. Dafür in der [Google Cloud Console](https://console.cloud.google.com/auth/clients) einen OAuth-Client vom Typ „Webanwendung“ anlegen, mit zwei autorisierten Weiterleitungs-URIs: `https://axor7.github.io/tankrechner/` und `https://axor7.github.io/tankrechner/konto-loeschen.html` (Webseite „Konto löschen“). Die Client-ID (kein Geheimnis) kommt bei Supabase in „Client IDs“ und in `GOOGLE_CLIENT_ID` in `js/signin.js`. Den Clientschlüssel braucht die App nicht, er gehört nie ins Repository.
  Gleiche E-Mail heißt gleiches Konto: Wer sich bisher mit Passwort angemeldet hat, landet über Google in denselben Gruppen, das Passwort gilt weiter. Bei anderer E-Mail hilft Konto → „Mit Google verbinden“.
  In der Android-App fragt das Handy selbst nach dem Google-Konto (`GooglePlugin.java`), ohne Browser. Damit Google mitmacht, im selben Google-Projekt einen zweiten OAuth-Client vom Typ „Android“ anlegen: Paketname `io.github.axor7.spritfair` und SHA-1 des Schlüssels, mit dem die APK signiert ist. In der App und in Supabase ist dafür nichts einzutragen, der Ausweis gilt weiter für die Kennung der „Webanwendung“. Jeder Schlüssel braucht einen eigenen Client:
  - Test-APK (`android/app/debug.keystore`): `C1:0D:2A:74:0F:6D:EC:E6:7B:91:0F:AF:8A:41:8D:7E:10:BE:CC:DC`
  - Play Store: SHA-1 aus der Play Console unter „App-Signatur“, erst nach dem ersten Hochladen bekannt.

Offen: Solange „Confirm email“ aus ist, kann jemand ein Konto mit einer fremden E-Mail anlegen. Meldet sich die echte Person später mit Google an, landet sie in diesem Konto. Deshalb vor der Veröffentlichung einen Mailversand einrichten und „Confirm email“ einschalten.

**Passwort vergessen** (optional, braucht E-Mail-Versand):
1. Authentication → URL Configuration: „Site URL“ auf die Adresse der Seite setzen (z. B. `https://axor7.github.io/tankrechner/`) und dieselbe Adresse unter „Redirect URLs“ eintragen.
2. Authentication → Emails → SMTP Settings: einen eigenen Mailversand eintragen (z. B. kostenlos über Brevo oder Resend). Ohne eigenen Versand kommen die Mails nur bei Mitgliedern des Supabase-Teams an, höchstens ein paar pro Stunde.

Angemeldet kann man das Passwort jederzeit unter Gruppe → Du → Konto → „Passwort ändern“ neu setzen.

**Konto löschen:** in der App unter Gruppe → Du → Konto → „Konto löschen“, ohne App auf der Seite `konto-loeschen.html` (diese Adresse bei Google Play angeben). Beides fragt nach dem Passwort (mit Google oder ohne Konto nur „Wirklich?“) und braucht `delete_account()` aus `supabase/setup.sql` – **vor** dem Veröffentlichen der App das Skript also einmal erneut ausführen.
- Gelöscht werden Konto, E-Mail, Name, Adresse, PayPal-Name, Autoname, Gründe von Abwesenheiten und die eigenen Einträge im Verlauf; Gruppen ohne weitere Mitglieder ganz.
- Fahrten und Zahlungen bleiben für die Abrechnung der anderen, unter „Gelöschtes Konto“. Aus der Adresse wird ein zufälliger Punkt in der Nähe (Raster von etwa 1 km); die schon berechneten Kilometer und damit alle Beträge bleiben gleich.
- Das übernimmt ein Trigger auf `auth.users`. Es gilt deshalb auch, wenn du ein Konto im Supabase-Dashboard löschst.
- Für „Passwort vergessen“ auf der Seite ihre Adresse zusätzlich unter „Redirect URLs“ eintragen.
- Wer ohne Konto mitfährt, kann nur in der App löschen (Konto → „Meine Daten löschen“), denn die Anmeldung liegt nur auf dem Gerät. Abmelden entfernt die Angaben nur aus der Anmeldung: Der Platz wird frei, Name und Adresse stehen dort weiter.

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

### Routen und Adressen

Strecken und Adresssuche kommen von [openrouteservice](https://openrouteservice.org) (HeiGIT, Heidelberg). Die App fragt nicht dort, sondern unsere Zwischenstelle `supabase/functions/wege` (Supabase Edge Function): Sie kennt den Schlüssel, prüft jede Anfrage, gibt nur Koordinaten und Suchtext weiter und schickt eine kleine Antwort zurück. Gespeichert wird dort nichts.

- **Schlüssel:** kostenloses Konto unter [account.heigit.org](https://account.heigit.org/signup), in Supabase unter Edge Functions → Secrets als `ORS_KEY` eintragen. Er gehört weder in die App noch ins Repository.
- **Veröffentlichen:** `npx supabase functions deploy wege --no-verify-jwt --project-ref xuiexfvmirbnvfffbunn`. Ohne `--no-verify-jwt` könnten Leute ohne Anmeldung keine Strecken berechnen; dass nur die App fragt, prüft die Zwischenstelle am öffentlichen Schlüssel, und sie bremst ab 60 Anfragen in der Minute je Absender.
- **Straßennummern** (für Sperrungen und die Namen der Umleitungen) kommen aus einer eigenen Anfrage mit höchstens 100 Punkten entlang der Strecke. Die Fahranweisungen des Anbieters taugen dafür nicht, dort fehlt eine Autobahn oft ganz.
- **Adresssuche** ist Photon unter `api.heigit.org/photon/v1`. Der Vorgänger Pelias wird am 31. März 2027 abgeschaltet.
- **Grenzen** (kostenlos, für alle zusammen): 2.000 Strecken, 2.000 Abfragen von Straßen, 3.000 Adressabfragen und 500 Reihenfolgen am Tag, 40 Strecken in der Minute. Ist ein Kontingent erschöpft, macht die Zwischenstelle eine Pause, und die App versucht es einmal neu.
- Die App nennt den Anbieter unter Gruppe → Einstellungen → Daten und Infos, das verlangen seine Bedingungen.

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
Externe Dienste: OpenFreeMap (Kartendaten aus OpenStreetMap, gezeichnet auf dem Gerät mit protomaps-leaflet in eigenen Farben, siehe `js/basemap.js`), openrouteservice von HeiGIT (Strecken, Umleitungen, Adresssuche), Tankerkönig (Preise), OpenHolidays (Schulferien, Feiertage), jsDelivr (QR-Code-Bibliothek), Autobahn GmbH des Bundes (Sperrungen & Baustellen, [verkehr.autobahn.de](https://verkehr.autobahn.de/o/autobahn/)).

Berechnete Strecken merkt sich das Gerät 30 Tage (höchstens 80, Zwischenspeicher `spritfair-strecken`), damit dieselbe Strecke nicht immer wieder abgefragt wird. Beim Abmelden und bei „Alles löschen“ wird der Speicher geleert.

Sperrungen auf Bundes-, Landes- und Kreisstraßen gibt es nicht als offene Echtzeitdaten. Der Routenplaner kennt nur Sperrungen, die in OpenStreetMap eingetragen sind (meist längere Baustellen) – für alles andere eine Umleitung eintragen.

## Tests

```bash
npm test
```

Testet die Rechenlogik (Kosten, Einzelfahrt, Teilstrecken-Aufteilung, Umleitungen, Rhythmus, Abwesenheit, fahrfreie Zeiten, Fahrer-Plan und Vertretung, Auto je Fahrer mit Name, festem Preis und Verschleiß, Abholzeiten, Ausgleichszahlungen, Kalenderwochen, Tankzeiten) und das Auslesen/Zuordnen der Verkehrsmeldungen.

Was beim Löschen eines Kontos passiert, prüft ein eigener Test auf einer echten Datenbank. Er legt Konten an und löscht sie, läuft deshalb nur auf dem eigenen Rechner (braucht Docker und `psql`):

```bash
npx supabase init && npx supabase start
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:db
```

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
js/screens/group.js   Gruppe: Karte, Mitfahrer, das Wichtigste
js/screens/settings.js Einstellungen: Wer fährt, Uhrzeiten, freie Tage, Spritpreis, Autos, Aufteilung, Aussehen, Daten und Infos
js/screens/membership.js Gruppen wechseln, verlassen, löschen, gemeinsam nutzen; Rechte, Verlauf, Konto
js/screens/phone.js   Nur in der App: Erinnerung vor der Fahrt, Widgets hinzufügen
js/screens/enter.js   Plus: Ich kann nicht, Extrafahrt, Geld bekommen
js/screens/day.js     Ein Tag: wer fährt mit, Karte, Weg für diese Fahrt; Rhythmus und Abwesenheit
js/screens/costs.js   Wer zahlt was auf dieser Fahrt
js/screens/people.js  Eigenes Profil, andere Personen, Autos
js/screens/tripcalc.js Kosten ausrechnen
js/screens/route.js   Strecke: Hin/Zurück, Sperrung & Umleitung, Halte und Reihenfolge, Baustellen
js/screens/signin.js  Anmelden, Registrieren, Beitreten, Konto
js/screens/deleteaccount.js Fenster „Konto löschen“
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
js/deleteaccount.js   Konto löschen: Texte und Ablauf für App und Webseite
js/konto-loeschen.js  Webseite `konto-loeschen.html` (Konto löschen ohne App)
js/cloud.js           Supabase-Anbindung
js/pay.js             PayPal.me-Links und Nachrichten (getestet)
js/slim.js            Routen klein speichern: überflüssige Kartenpunkte weglassen (getestet)
js/detours.js         Umleitungen: Sperrung meiden, nachrechnen, aussortieren (getestet)
js/traffic.js         Sperrungen & Baustellen (Autobahn GmbH): Zeiten, Strecke und Fahrtrichtung zuordnen (getestet)
js/platform.js        Unterschiede zwischen Website und App (Links, Zurück-Taste, Datei speichern, Version)
js/swipe.js           Woche: seitlich blättern
js/ui.js              Kleine Helfer für alle: Beträge, Zahlen, Datum, Wochentage, „Hinfahrt“, Meldungen
js/qr.js, address.js, map.js, api.js, state.js, icons.js, version.js, example.js, fueltimes.js
app/native.js         Nur in der App: Teilen, Kopieren, Zurück-Taste, Datei speichern (über Capacitor)
app/fahrt.html        Nur in der App: unsichtbare Seite, die eine Fahrt begleitet
scripts/build-app.js  Baut www/ für die App (Website + Bibliotheken als Dateien)
android/              Android-Projekt (App-Symbol, Berechtigungen, Speichern-Dialog)
icons/                App-Zeichen für den Startbildschirm des iPhones
supabase/setup.sql    Datenbank: Tabellen, Rollen, Zugriffsregeln, Funktionen
supabase/functions/wege/ Zwischenstelle für Strecken und Adressen (getestet)
tests/                Tests (node --test); tests/db/ auf einer lokalen Supabase-Datenbank
```
