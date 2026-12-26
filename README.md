# Abgehakt

**Das kostenlose Hausaufgabenheft für die ganze Klasse.** Eine Person trägt ein, alle sehen es und haken für sich
ab. Abgehakt läuft im Browser, lässt sich wie eine App auf den Home-Bildschirm legen und funktioniert auch offline.
Es gibt keine Werbung, kein Tracking und keinen App-Store.

Abgehakt ist ein privates, nicht-kommerzielles Projekt und noch nicht offiziell gestartet.

## Was Abgehakt kann

- **Ein Heft pro Klasse:** Hausaufgaben, Schulaufgaben, Tests, Referate und andere Termine, sortiert nach Tagen.
- **Jede Person hakt für sich ab** und kann private Notizen und eigene Aufgaben anlegen, die niemand sonst sieht,
  auch keine Admins.
- **Rollen:** Admins verwalten die Klasse, Eintragende tragen ein (auf Wunsch nur in bestimmten Fächern), alle
  anderen lesen mit.
- **Fächer, Wahlfächer und Stundenplan:** Jede Person sieht nur ihre Fächer, beim Eintragen wird die nächste Stunde
  als Abgabetag vorgeschlagen, auch bei A/B-Wochen.
- **Wiederkehrende Einträge**, etwa jede Woche oder zu jeder Stunde eines Fachs.
- **Benachrichtigungen:** Erinnerung am Vorabend, anstehende Termine, auf Wunsch neue Einträge.
- **Offline nutzbar:** Das Heft erscheint sofort, Änderungen ohne Netz werden später nachgeschickt.
- **Dunkles und helles Design** nach Systemeinstellung, dazu eigene Farben.

## Datenschutz

- **Mitglieder brauchen kein Konto:** Beitreten geht mit einem Einladungscode und einem Namen. Nur Admins geben eine
  E-Mail-Adresse an und melden sich mit einem Code aus der E-Mail an, ohne Passwort.
- **Kein Lesezugriff für den Betreiber:** Es gibt keine Ansicht, in der der Betreiber Hefte lesen kann.
- **Nur eigener Code:** keine fremden Skripte, Schriften oder Analyse-Dienste, dazu eine strenge Content Security
  Policy.
- **Eigene Daten:** Jede Person kann ihre Daten in der App als Datei herunterladen und vollständig löschen.
  Klassen ohne Aktivität werden nach einem Jahr gelöscht, vorher bekommen die Admins eine Warnung.

## Technik

- **Server:** [Cloudflare Workers](https://developers.cloudflare.com/workers/) mit der Datenbank
  [D1](https://developers.cloudflare.com/d1/) (SQLite).
- **App:** HTML, CSS und JavaScript ohne Framework und ohne Build-Schritt, als Progressive Web App mit Service
  Worker.
- **E-Mails** über [Resend](https://resend.com), **Benachrichtigungen** per Web Push ohne Zusatzbibliothek.
- **Veröffentlichen:** GitHub Actions prüft jeden Pull Request und stellt ihn auf eine Testversion. Änderungen sammeln
  sich im Branch `naechste-version` und gehen gebündelt als neue Version nach `main`, das automatisch veröffentlicht wird.
  Wie das ohne Programmierkenntnisse geht, steht in [docs/SELBST-MACHEN.md](docs/SELBST-MACHEN.md).

```
public/        App und Webseiten (statisch ausgeliefert)
src/           Worker: API, täglicher Lauf, Benachrichtigungen
migrations/    Datenbank-Migrationen
scripts/       Regelprüfung, Version, Werte einsetzen
config.json    Version, Adresse, Kontakt-E-Mail
```

Ausführlicher stehen die Ideen hinter Abgehakt in [KONZEPT.md](KONZEPT.md). Die Regeln für die Entwicklung
(auch für KI-Assistenten) stehen in [CLAUDE.md](CLAUDE.md).

## Lokal ausprobieren

Voraussetzung ist [Node.js](https://nodejs.org) ab Version 20. Ein Cloudflare-Konto ist dafür nicht nötig.

```bash
npm install
```

```bash
echo "DEV_MODE=1" > .dev.vars
```

`DEV_MODE=1` zeigt Anmeldecodes in der Konsole an, statt sie per E-Mail zu schicken.

```bash
npm run db:migrate:local
```

```bash
npm run dev
```

Dann http://localhost:8787 öffnen. Eine Testklasse mit Einladungscode legt dieser Befehl an:

```bash
npm run class:create -- "8b Test"
```

Vor jedem Commit prüft `npm run check` die festen Regeln (Version, kein Inline-Code, nur additive Migrationen).

## Selbst betreiben

Abgehakt lässt sich im kostenlosen Tarif von Cloudflare betreiben. Kurz zusammengefasst:

1. **Datenbank anlegen:** `npx wrangler d1 create abgehakt-db` und die angezeigte ID in `wrangler.jsonc` bei
   `database_id` eintragen.
2. **Eigene Werte** in `config.json` eintragen (Adresse der App, Kontakt-E-Mail) und in `wrangler.jsonc` den
   Absender `EMAIL_FROM` auf eine bei Resend bestätigte Domain setzen.
3. **Secrets beim Worker hinterlegen** (`npx wrangler secret put …`):
   - `RESEND_API_KEY` für die Anmelde-E-Mails
   - `VAPID_PUBLIC_KEY` und `VAPID_PRIVATE_KEY` für Benachrichtigungen
   - optional `OPERATOR_KEY` (mindestens 32 Zeichen) für das Betreiber-Werkzeug unter `/betrieb`
4. **Automatisch veröffentlichen:** Im GitHub-Repository unter *Settings → Secrets and variables → Actions* die
   Secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` sowie `ANSCHRIFT_STRASSE` und `ANSCHRIFT_ORT` für das
   Impressum anlegen. Danach veröffentlicht jeder Push auf `main` die App.
5. **Rechtliches anpassen:** `public/impressum.html` und `public/datenschutz.html` beschreiben den Betrieb dieser
   Instanz und müssen für die eigene angepasst werden.

## Lizenz

Abgehakt ist freie Software unter der [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). Du darfst den
Code lesen, verändern und selbst betreiben. Wer eine veränderte Fassung im Internet anbietet, muss deren Quellcode
unter derselben Lizenz offenlegen.
