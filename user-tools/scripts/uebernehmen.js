// Übernimmt echte Einsendungen aus dem Hauptrepo nach DATA_DIR.
//
//   node scripts/uebernehmen.js <quelle> [task ...]
//   node scripts/uebernehmen.js ../data-prep/data/06-jsoned
//
// Die Quelle steht als Argument da und nicht im Code: das Werkzeug soll
// keinen Weg ins Hauptrepo kennen (README "kein Zugriff aufs Hauptrepo").
// `scripts/` steht in .dockerignore — dieses Skript liegt also nie im Abbild.
//
// Kopiert wird ausschließlich `submission.png`. Die daneben liegende
// `correction.png` ist die korrigierte Fassung des Lehrenden; sie würde den
// Erfasser beeinflussen, und der Server serviert sie ohnehin nie (routes.js).
//
// Die Musterlösung wird NICHT mitgenommen. `reference.json` entsteht separat
// (Selbst-Bootstrap aus reference.png) und wird von Hand hineingelegt.
//
// Überschreibt nichts, was schon existiert — mehrfaches Laufen ist harmlos.

import fs from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";
import { DATA_DIR, TASK_RE, ID_RE } from "../server/config.js";

const [quelle, ...gewuenscht] = process.argv.slice(2);

if (!quelle) {
  console.error("Aufruf: node scripts/uebernehmen.js <quelle> [task ...]");
  process.exit(2);
}

const QUELLE = path.resolve(quelle);
if (!existsSync(QUELLE)) {
  console.error(`Quelle nicht gefunden: ${QUELLE}`);
  process.exit(2);
}

// Ohne Task-Argumente alles nehmen, was in der Quelle wie eine Aufgabe
// aussieht — dieselbe Prüfung, mit der der Server später die Ordner liest.
const verzeichnisse = async (dir, re) =>
  (await fs.readdir(dir, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && re.test(e.name))
    .map((e) => e.name)
    .sort();

const tasks = gewuenscht.length ? gewuenscht : await verzeichnisse(QUELLE, TASK_RE);

let fehler = false;

for (const task of tasks) {
  if (!TASK_RE.test(task)) {
    console.error(`  ${task}: kein gültiger Aufgabenname (${TASK_RE}) — übersprungen`);
    fehler = true;
    continue;
  }
  const von = path.join(QUELLE, task);
  if (!existsSync(von)) {
    console.error(`  ${task}: nicht in der Quelle — übersprungen`);
    fehler = true;
    continue;
  }

  let kopiert = 0;
  let vorhanden = 0;
  const ohneBild = [];

  for (const id of await verzeichnisse(von, ID_RE)) {
    const src = path.join(von, id, "submission.png");
    // Ein Fall ohne Bild bekommt keinen leeren Ordner: er stünde sonst
    // unerfassbar in der Warteschlange.
    if (!existsSync(src)) { ohneBild.push(id); continue; }

    const dst = path.join(DATA_DIR, task, id, "submission.png");
    if (existsSync(dst)) { vorhanden++; continue; }

    await fs.mkdir(path.dirname(dst), { recursive: true });
    await fs.copyFile(src, dst);
    kopiert++;
  }

  const teile = [`${kopiert} kopiert`];
  if (vorhanden) teile.push(`${vorhanden} schon da`);
  if (ohneBild.length) teile.push(`${ohneBild.length} ohne Bild (${ohneBild.join(", ")})`);
  console.log(`  ${task}: ${teile.join(", ")}`);

  if (!existsSync(path.join(DATA_DIR, task, "reference.json"))) {
    console.log(`  ${task}: keine reference.json — Erfassung läuft ohne Musterlösung`);
  }
}

console.log(`\nZiel: ${DATA_DIR}`);
if (fehler) process.exit(1);
