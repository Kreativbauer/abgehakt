// Setzt die Werte aus config.json (und die Anschrift aus Secrets) in die Dateien unter public/ ein.
// Im Repository stehen dort nur Platzhalter – die Werte stehen an EINER Stelle: config.json.
//
//   @@VERSION@@        Version (in ?v=… und im Service Worker die Version für den Offline-Speicher)
//   @@APP_URL@@        Adresse der App ohne / am Ende (z. B. https://abgehakt.example)
//   @@KONTAKT_EMAIL@@  Kontakt-E-Mail (Impressum, Hinweise zum Datenschutz)
//   @@ISSUE_REPO@@     privates Repo für Issues aus /betrieb („Als Issue anlegen“), z. B. owner/repo
//   @@ANSCHRIFT_STRASSE@@, @@ANSCHRIFT_ORT@@   aus den Secrets ANSCHRIFT_STRASSE / ANSCHRIFT_ORT (nie im Code)
//
// Aufrufe:
//   node scripts/einsetzen.js --pflicht           echte Seite (deploy.yml): fehlt die Anschrift → Abbruch
//   node scripts/einsetzen.js --version 0.38.1-3 --cache-version 0.38.1-3.17.1 --app-url https://… --write-config
//                                                 Testversion (deploy.yml): Build-Nummer, eigene Adresse
//   node scripts/einsetzen.js --out .dev-public   lokal (npm run dev): Kopie von public/ mit eingesetzten Werten
// Ohne --out wird public/ direkt geändert – das passiert nur im Ablauf beim Veröffentlichen, nie committen.
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { join, extname, dirname, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const strict = args.includes("--pflicht");
const config = JSON.parse(readFileSync(join(root, "config.json"), "utf8"));

const shown = opt("--version") || config.version;          // angezeigte Version
const cache = opt("--cache-version") || shown;              // ?v=… und Offline-Speicher
const appUrl = (opt("--app-url") || config.appUrl).replace(/\/+$/, "");
const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Anschrift (siehe CLAUDE.md, „Anschrift nie in den Code“)
const anschrift = {};
for (const [key, fallback] of [["ANSCHRIFT_STRASSE", "[Straße]"], ["ANSCHRIFT_ORT", "[PLZ Ort]"]]) {
  const v = (process.env[key] || "").trim();
  if (!v && strict) {
    console.error(`::error::Secret ${key} fehlt (Settings → Secrets and variables → Actions). Ohne Anschrift kein Impressum.`);
    process.exit(1);
  }
  anschrift[key] = escapeHtml(v || fallback);
}

const TEXT = new Set([".html", ".js", ".xml", ".txt", ".webmanifest", ".json", ".css", ".svg"]);
const src = join(root, "public");
const out = opt("--out") ? join(root, opt("--out")) : src;
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

if (out !== src) rmSync(out, { recursive: true, force: true });
let left = [];
for (const file of walk(src)) {
  const target = join(out, relative(src, file));
  if (out !== src) mkdirSync(dirname(target), { recursive: true });
  if (!TEXT.has(extname(file))) {
    if (out !== src) copyFileSync(file, target);
    continue;
  }
  const before = readFileSync(file, "utf8");
  const after = before
    .replace(/\?v=@@VERSION@@/g, `?v=${cache}`)
    .replace(/const VERSION = "@@VERSION@@"/g, `const VERSION = "${cache}"`)
    .replace(/@@VERSION@@/g, shown)
    .replace(/@@APP_URL@@/g, appUrl)
    .replace(/@@KONTAKT_EMAIL@@/g, config.kontaktEmail)
    .replace(/@@ISSUE_REPO@@/g, config.issueRepo || "")
    .replace(/@@ANSCHRIFT_STRASSE@@/g, anschrift.ANSCHRIFT_STRASSE)
    .replace(/@@ANSCHRIFT_ORT@@/g, anschrift.ANSCHRIFT_ORT);
  const rest = after.match(/@@[A-Z_]+@@/g);
  if (rest) left.push(`${relative(root, file)}: ${[...new Set(rest)].join(", ")}`);
  if (after !== before || out !== src) writeFileSync(target, after);
}
if (left.length) {
  console.error(`::error::Unbekannte Platzhalter übrig:\n  ${left.join("\n  ")}`);
  process.exit(1);
}

// Testversion: der Server meldet in /api/health dieselbe Version wie die Seite (sonst Update-Schleife).
if (args.includes("--write-config")) {
  writeFileSync(join(root, "config.json"), `${JSON.stringify({ ...config, version: shown, appUrl }, null, 2)}\n`);
}
console.log(`Eingesetzt: Version ${shown}${cache !== shown ? ` (Offline-Speicher ${cache})` : ""}, Adresse ${appUrl}${out !== src ? `, nach ${relative(root, out)}/` : ""}.`);
