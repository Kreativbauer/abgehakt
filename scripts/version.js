// Zentrale Versionsverwaltung: setzt die Version an ALLEN Stellen auf einmal (siehe CLAUDE.md, Regel 1).
//
//   npm run bump -- patch        0.38.1 → 0.38.2   (Fehlerbehebung)
//   npm run bump -- minor        0.38.1 → 0.39.0   (neue Funktion – legt den „Was ist neu“-Eintrag als TODO an)
//   npm run bump -- major        0.38.1 → 1.0.0
//   npm run bump -- 1.2.3        genau diese Version
//   npm run bump -- patch --dry  nur anzeigen, nichts ändern
//
// Quelle ist package.json. Geändert werden nur diese Stellen (kein Suchen-und-Ersetzen im Fließtext):
//   - package.json und package-lock.json („version“)
//   - public/**/*.html: alle ?v=… und die angezeigte Version (<… class="status">Version x.y.z</…>)
//   - public/sw.js: const VERSION = "…" (neuer Offline-Speicher)
//   - public/js/changelog.js: bei x.y.0 ein neuer Eintrag mit TODO (npm run check schlägt fehl, bis er ausgefüllt ist)
// Danach läuft npm run check.
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { execSync } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const what = args.find((a) => !a.startsWith("--"));

const pkgPath = join(root, "package.json");
const old = JSON.parse(readFileSync(pkgPath, "utf8")).version;
const parse = (v) => v.split(".").map(Number);

let next;
if (/^\d+\.\d+\.\d+$/.test(what || "")) next = what;
else if (["patch", "minor", "major"].includes(what)) {
  const [ma, mi, pa] = parse(old);
  next = what === "major" ? `${ma + 1}.0.0` : what === "minor" ? `${ma}.${mi + 1}.0` : `${ma}.${mi}.${pa + 1}`;
} else {
  console.error("Aufruf: npm run bump -- patch | minor | major | x.y.z   (optional --dry)");
  process.exit(1);
}
if (next === old) {
  console.error(`Version ist schon ${old}.`);
  process.exit(1);
}
const older = (() => { const a = parse(next), b = parse(old); for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; })();
if (older) console.warn(`Achtung: ${next} ist kleiner als ${old}.`);

const esc = (s) => s.replace(/\./g, "\\.");
const changes = [];
function update(file, fn) {
  const before = readFileSync(file, "utf8");
  const after = fn(before);
  if (after === before) return;
  changes.push(file.slice(root.length));
  if (!dry) writeFileSync(file, after);
}

// package.json / package-lock.json
update(pkgPath, (s) => s.replace(`"version": "${old}"`, `"version": "${next}"`));
update(join(root, "package-lock.json"), (s) => {
  const lock = JSON.parse(s);
  lock.version = next;
  if (lock.packages && lock.packages[""]) lock.packages[""].version = next;
  return `${JSON.stringify(lock, null, 2)}\n`;
});

// HTML: ?v=… und angezeigte Version – nur in Elementen (>Version x.y.z<), nie im Fließtext.
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
for (const file of walk(join(root, "public")).filter((f) => extname(f) === ".html")) {
  update(file, (s) => s
    .replace(new RegExp(`\\?v=${esc(old)}(?![\\w.-])`, "g"), `?v=${next}`)
    .replace(new RegExp(`(>\\s*)Version ${esc(old)}(?=\\s*<)`, "g"), `$1Version ${next}`));
}

// Service Worker
update(join(root, "public", "sw.js"), (s) => s.replace(`const VERSION = "${old}";`, `const VERSION = "${next}";`));

// „Was ist neu“ bei neuer Funktion (x.y.0): Eintrag mit TODO anlegen, falls noch keiner da ist.
if (/\.0$/.test(next)) {
  update(join(root, "public", "js", "changelog.js"), (s) => (s.includes(`version: "${next}"`) ? s : s.replace(
    "const CHANGELOG = [\n",
    `const CHANGELOG = [\n  {\n    version: "${next}",\n    items: [\n      "TODO: 1–3 kurze Sätze in Alltagssprache, was für Nutzer neu ist.",\n    ],\n  },\n`,
  )));
}

console.log(`${dry ? "[nur anzeigen] " : ""}Version ${old} → ${next}`);
for (const c of changes) console.log(`  ${c}`);
if (dry) process.exit(0);
try {
  execSync("node scripts/check-version.js", { cwd: root, stdio: "inherit" });
} catch {
  if (/\.0$/.test(next)) console.log(`\n→ Jetzt in public/js/changelog.js den Eintrag für ${next} ausfüllen, dann npm run check.`);
  process.exit(1);
}
