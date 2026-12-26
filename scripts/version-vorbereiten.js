// Neue Version vorbereiten – läuft im Ablauf „Neue Version vorbereiten“ (.github/workflows/version.yml), geht aber auch lokal.
//
// 1. Sammelt die PRs, die seit der letzten Version in naechste-version gemergt wurden (git log main..HEAD).
// 2. Liest aus deren Beschreibung die Zeilen „Für ‚Was ist neu‘: …“ (bzw. „Für „Was ist neu“: …“).
// 3. Erhöht die Version: automatisch MINOR, wenn es solche Zeilen gibt (neue Funktion), sonst PATCH – oder wie angegeben.
// 4. Trägt bei MINOR die Zeilen in public/js/changelog.js ein und prüft alles (npm run check).
// 5. Schreibt eine PR-Beschreibung und die neue Version (für den Ablauf).
//
//   node scripts/version-vorbereiten.js [--art automatisch|patch|minor] [--text "Satz 1 | Satz 2"] [--base origin/main]
//                                       [--body datei.md] [--output datei]
// --text ersetzt die gesammelten Zeilen (mehrere Punkte mit | trennen).
// Braucht `gh` (im Ablauf mit GH_TOKEN angemeldet), um die PR-Beschreibungen zu lesen.
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { execSync, execFileSync } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const opt = (name, fallback = "") => { const i = args.indexOf(name); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback; };
const art = opt("--art", "automatisch");
const text = opt("--text").trim();
const base = opt("--base", "origin/main");
const bodyFile = opt("--body");
const outputFile = opt("--output");
const repo = process.env.GITHUB_REPOSITORY || "Kreativbauer/abgehakt";

const git = (cmd) => execSync(`git ${cmd}`, { cwd: root, encoding: "utf8" }).trim();
const fail = (msg) => { console.error(`::error::${msg}`); process.exit(1); };

if (!["automatisch", "patch", "minor"].includes(art)) fail(`Unbekannte Art „${art}“ (automatisch, patch oder minor).`);

// 1. Gesammelte PRs
const ahead = Number(git(`rev-list --count ${base}..HEAD`));
if (!ahead) fail("Seit der letzten Version wurde nichts gesammelt – es gibt nichts zu veröffentlichen.");
const prNumbers = [...new Set(
  git(`log ${base}..HEAD --merges --format=%s`).split("\n")
    .map((s) => (s.match(/^Merge pull request #(\d+)/) || [])[1]).filter(Boolean),
)].reverse();

// 2. „Was ist neu“-Zeilen aus den PR-Beschreibungen
const LINE = /^\s*(?:[-*]\s*)?Für\s+[„‚"'«]?Was ist neu[“‘"'»]?\s*:\s*(.+?)\s*$/gim;
const prs = prNumbers.map((n) => {
  let title = "", body = "", head = "";
  try {
    const json = execFileSync("gh", ["api", `repos/${repo}/pulls/${n}`, "--jq", "{title, body, head: .head.ref}"], { encoding: "utf8" });
    ({ title, body, head } = JSON.parse(json));
  } catch {
    console.warn(`Hinweis: PR #${n} ließ sich nicht lesen – wird ohne „Was ist neu“ übernommen.`);
  }
  const notes = head === "main" ? [] : [...(body || "").matchAll(LINE)].map((m) => m[1].replace(/\s+/g, " "));
  return { n, title: title || `PR #${n}`, head, notes };
}).filter((p) => p.head !== "main"); // Rückführungen main → naechste-version gehören nicht in die Liste

const notes = text ? text.split("|").map((s) => s.trim()).filter(Boolean) : prs.flatMap((p) => p.notes);

// 3. Version erhöhen
const kind = art === "automatisch" ? (notes.length ? "minor" : "patch") : art;
if (kind === "minor" && !notes.length) {
  fail("Für eine neue Funktion (minor) fehlt der Text für „Was ist neu“: In keinem PR steht „Für ‚Was ist neu‘: …“. Bitte beim Start einen Text angeben oder „patch“ wählen.");
}
const before = JSON.parse(readFileSync(join(root, "config.json"), "utf8")).version;
try {
  execSync(`node scripts/version.js ${kind}`, { cwd: root, stdio: "pipe" }); // bei minor schlägt die Prüfung bis zum Ausfüllen fehl
} catch { /* unten ausfüllen und erneut prüfen */ }
const version = JSON.parse(readFileSync(join(root, "config.json"), "utf8")).version;
if (version === before) fail(`Die Version ließ sich nicht erhöhen (steht noch auf ${before}).`);

// 4. „Was ist neu“ eintragen (nur bei MINOR – Fehlerbehebungen bekommen keinen Eintrag)
if (kind === "minor") {
  const file = join(root, "public", "js", "changelog.js");
  const todo = '      "TODO: 1–3 kurze Sätze in Alltagssprache, was für Nutzer neu ist.",\n';
  const src = readFileSync(file, "utf8");
  if (!src.includes(todo)) fail("In public/js/changelog.js fehlt der neue Eintrag mit TODO.");
  writeFileSync(file, src.replace(todo, notes.map((t) => `      ${JSON.stringify(t)},\n`).join("")));
}
try {
  execSync("node scripts/check-version.js", { cwd: root, stdio: "inherit" });
} catch {
  fail("Die Regelprüfung ist fehlgeschlagen (siehe oben).");
}

// 5. Ausgaben für den Ablauf
const body = [
  `## Version ${version}`,
  "",
  `Bringt alles Gesammelte aus \`naechste-version\` auf die echte Seite (${kind === "minor" ? "neue Funktion" : "Fehlerbehebung"}, vorher ${before}).`,
  "",
  "**Enthalten:**",
  ...(prs.length ? prs.map((p) => `- #${p.n} ${p.title}`) : ["- (keine PRs gefunden – Änderungen direkt im Sammel-Branch)"]),
  "",
  kind === "minor" ? "**„Was ist neu“ in der App:**" : "**„Was ist neu“:** kein Eintrag (nur Fehlerbehebungen).",
  ...(kind === "minor" ? notes.map((t) => `- ${t}`) : []),
  "",
  "**So geht es weiter:** Prüfen, ob die Texte passen (ändern geht direkt hier im PR in `public/js/changelog.js`), dann mergen – damit geht die Version live. Danach legt GitHub den PR zum Zurückführen nach `naechste-version` von selbst an.",
  "",
  "_Erstellt vom Ablauf „Neue Version vorbereiten“._",
].join("\n");
if (bodyFile) writeFileSync(bodyFile, `${body}\n`);
if (outputFile) appendFileSync(outputFile, `version=${version}\n`);
console.log(`\nVersion ${before} → ${version} (${kind}), ${prs.length} PR(s), ${notes.length} Punkt(e) für „Was ist neu“.`);
