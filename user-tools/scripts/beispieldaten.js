// Legt unter ./data einen Beispielbestand an, damit der Server ohne die
// echten Daten aus dem Hauptrepo startbar und vorführbar ist. Überschreibt
// nichts, was schon existiert.

import fs from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";
import { reference } from "../test/fixture.js";

const DATA = path.resolve(process.env.DATA_DIR || "./data");
const TASKS = ["autovermietung", "krankenhaus"];

// Minimales PNG (1x1, grau) — Platzhalter für submission.png.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

for (const task of TASKS) {
  const refPath = path.join(DATA, task, "reference.json");
  await fs.mkdir(path.dirname(refPath), { recursive: true });
  if (!existsSync(refPath)) {
    await fs.writeFile(refPath, JSON.stringify(reference, null, 2) + "\n");
  }
  for (let i = 1; i <= 8; i++) {
    const id = String(i).padStart(3, "0");
    const png = path.join(DATA, task, id, "submission.png");
    await fs.mkdir(path.dirname(png), { recursive: true });
    if (!existsSync(png)) await fs.writeFile(png, PNG);
  }
}

console.log(`Beispieldaten unter ${DATA}: ${TASKS.join(", ")}, je 8 Einsendungen.`);
