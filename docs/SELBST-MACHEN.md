# Selbst machen – Versionen veröffentlichen und kleine Änderungen

Diese Anleitung ist für Nils: was sich ohne Claude erledigen lässt, alles im Browser auf GitHub.

## Einmalig einstellen

Diese Einstellungen braucht der Knopf „Neue Version vorbereiten“ und das automatische Zurückführen:

1. **Settings → Actions → General → Workflow permissions:** „Read and write permissions“ wählen und
   **„Allow GitHub Actions to create and approve pull requests“** anhaken → Save.
2. **Settings → General → Pull Requests:** **„Allow auto-merge“** anhaken. Dann mergt GitHub den PR zum
   Zurückführen von selbst, sobald die Prüfung grün ist. Ohne diese Einstellung musst du ihn selbst mergen.

## Eine neue Version veröffentlichen

Alles, was gemergt wurde, sammelt sich zuerst in `naechste-version` und ist nur auf der Testversion zu sehen.
So bringst du es auf die echte Seite:

1. **GitHub → Actions → „Neue Version vorbereiten“ → „Run workflow“.**
   - **Art:** „automatisch“ passt fast immer. Hat einer der gesammelten PRs eine Zeile
     „Für ‚Was ist neu‘: …“, wird es eine neue Funktion (z. B. 0.43.0) mit genau diesen Sätzen in „Was ist neu“.
     Sonst wird es eine Fehlerbehebung (z. B. 0.42.1) ohne Eintrag.
   - **Eigener Text** (optional): ersetzt die gesammelten Sätze, mehrere Punkte mit `|` trennen.
2. Nach etwa einer Minute ist ein **PR „Version x.y.z“** nach `main` offen. Darin steht, was enthalten ist und was
   in „Was ist neu“ erscheint. Willst du den Text ändern: im PR auf „Files changed“ → bei `public/js/changelog.js`
   „…“ → „Edit file“.
3. Warten, bis **„Regeln prüfen“** grün ist, dann **mergen**. Damit geht die Version live (ein paar Minuten).
   Verlangt GitHub eine Freigabe („Approve“), zuerst unter „Files changed“ → „Review changes“ → „Approve“.
4. Danach legt GitHub den PR **„main (x.y.z) in naechste-version übernehmen“** von selbst an. Mit
   „Allow auto-merge“ wird er auch von selbst gemergt, sonst mergst du ihn. Fertig – ab jetzt wird wieder gesammelt.

Schlägt der Ablauf fehl, steht der Grund oben im Lauf, z. B. „es gibt nichts zu veröffentlichen“ oder „Text für
‚Was ist neu‘ fehlt“.

## Kleine Änderungen selbst machen

**So geht's im Browser:**

1. Auf GitHub die Datei öffnen (Tabelle unten) → Stift-Symbol „Edit this file“. Mehrere Dateien auf einmal:
   im Repo die Taste `.` drücken, dann öffnet sich ein Editor im Browser.
2. Ändern, dann **„Commit changes…“** → **„Create a new branch for this commit and start a pull request“**.
3. Im PR oben als Ziel (**base**) **`naechste-version`** wählen, nicht `main`.
4. Warten, bis „Regeln prüfen“ grün ist, dann mergen. Kurz darauf ist es auf der **Testversion** zu sehen; auf
   die echte Seite kommt es mit der nächsten Version.

**Wo was steht:**

| Was | Datei |
| --- | --- |
| Texte, Knöpfe und Hinweise der App-Bildschirme | `public/app/index.html` |
| Meldungen, die die App selbst anzeigt (Fehler, Bestätigungen) | `public/js/app.js` (nach dem Text suchen) |
| Startseite | `public/index.html` |
| Impressum, Hinweise zum Datenschutz, Nutzungsregeln | `public/impressum.html`, `public/datenschutz.html`, `public/nutzungsregeln.html` |
| Farben (dunkel und hell) | `public/css/style.css`, ganz oben die Variablen (`--accent` usw.) |
| Farben der Fächer nach Namen (z. B. Mathe → blau) | `public/js/app.js`, `SUBJECT_COLORS` |
| „Was ist neu“ | `public/js/changelog.js` – normalerweise macht das der Knopf oben |
| Adresse der App, Kontakt-E-Mail | `config.json` |
| Fehlermeldungen vom Server | `src/api/…` (z. B. `tasks.js`, `join.js`) |

**Bitte nicht anfassen:**

- Platzhalter wie `@@VERSION@@`, `@@KONTAKT_EMAIL@@`, `@@ANSCHRIFT_STRASSE@@` – sie werden beim Veröffentlichen
  ersetzt.
- `style="…"`, `onclick="…"` oder `<script>` mit Inhalt in HTML-Dateien – die Sicherheitsregeln (CSP) verbieten
  das, „Regeln prüfen“ wird dann rot.
- Alles in `migrations/` (Datenbank) und die Version in `config.json` – das macht der Knopf oben.
- Feste Farbwerte in CSS-Regeln: Farben immer über die Variablen oben in `style.css`, und für dunkel **und** hell.

**Wenn „Regeln prüfen“ rot ist:** auf „Details“ klicken. Die Meldung sagt meist genau, was nicht passt
(z. B. „Inline-Event-Handler gefunden“). Einfach im selben Branch korrigieren, der PR prüft dann neu.

## Testen

- **Testversion:** https://abgehakt-test.nilskaplan8.workers.dev/app/ (Passwort aus dem GitHub-Secret
  `TEST_PASSWORD`). Zeigt nach jedem Merge nach `naechste-version` den gesammelten Stand.
- Im orangen Test-Balken: **„Ansicht“** wechselt zwischen Admin, Eintragende*r und Mitglied, **„Betrieb“** öffnet
  `/betrieb` ohne Schlüssel.

## Etwas rückgängig machen

Im gemergten PR unten auf **„Revert“** klicken → GitHub legt einen PR an, der die Änderung zurücknimmt → mergen.
War es schon veröffentlicht, danach eine neue Version vorbereiten.

## Wann lieber Claude fragen

Neue Funktionen, Änderungen an der Datenbank oder am Server-Code, alles mit Anmeldung, Codes oder Datenschutz,
und wenn „Regeln prüfen“ rot bleibt und die Meldung nicht weiterhilft.
