// Version erhöhen – ändert config.json (die eine Stelle für die Version), dazu package.json/package-lock.json und
// bei neuer Funktion den Eintrag in „Was ist neu“. In public/ steht nur @@VERSION@@ (scripts/einsetzen.js setzt beim
// Veröffentlichen ein). Version von Hand in config.json ändern geht auch – dann package.json mit `npm run bump -- x.y.z`
// nachziehen (npm run check meldet es).
//
//   npm run bump -- patch        0.38.1 → 0.38.2   (Fehlerbehebung)
//   npm run bump -- minor        0.38.1 → 0.39.0   (neue Funktion – legt den „Was ist neu“-Eintrag als TODO an)
//   npm run bump -- major        0.38.1 → 1.0.0
//   npm run bump -- 1.2.3        genau diese Version
//   npm run bump -- patch --dry  nur anzeigen, nichts ändern
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const what = args.find((a) => !a.startsWith("--"));

const pkgPath = join(root, "package.json");
const configPath = join(root, "config.json");
const old = JSON.parse(readFileSync(configPath, "utf8")).version;
const oldPkg = JSON.parse(readFileSync(pkgPath, "utf8")).version;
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
if (next === old && oldPkg === old) {
  console.error(`Version ist schon ${old}.`);
  process.exit(1);
}
const older = (() => { const a = parse(next), b = parse(old); for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; })();
if (older) console.warn(`Achtung: ${next} ist kleiner als ${old}.`);

const changes = [];
function update(file, fn) {
  const before = readFileSync(file, "utf8");
  const after = fn(before);
  if (after === before) return;
  changes.push(file.slice(root.length));
  if (!dry) writeFileSync(file, after);
}

// config.json (die eine Stelle) und package.json / package-lock.json (für npm)
update(configPath, (s) => `${JSON.stringify({ ...JSON.parse(s), version: next }, null, 2)}\n`);
update(pkgPath, (s) => s.replace(`"version": "${oldPkg}"`, `"version": "${next}"`));
update(join(root, "package-lock.json"), (s) => {
  const lock = JSON.parse(s);
  lock.version = next;
  if (lock.packages && lock.packages[""]) lock.packages[""].version = next;
  return `${JSON.stringify(lock, null, 2)}\n`;
});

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
