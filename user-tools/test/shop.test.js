// Beide Dienste gleichzeitig: die Erfassung verdient Punkte, der Shop
// sieht sie, kauft davon, und die Erfassung sieht das Gekaufte wieder.
//
// Das ist der eigentliche Prüfstein von Etappe 4, denn die Verbindung
// zwischen den Diensten ist keine Schnittstelle, sondern zwei Dateibäume
// mit je einem Schreiber (Konzept 9.1):
//
//   out/_state/points.jsonl   schreibt die Erfassung, liest der Shop
//   shop-data/bestand.*.json  schreibt der Shop, liest die Erfassung
//
// Mitgeprüft wird deshalb auch, was NICHT passieren darf: der Shop rührt
// das Punkteprotokoll nicht an und legt keine Datei außerhalb seines
// eigenen Verzeichnisses ab.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { reference } from "./fixture.js";
import { normalizeFromWire } from "../core/model.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const IDS = ["001", "002", "003", "004", "005", "006"];

let erfassung; let shop; let erfassungBasis; let shopBasis; let tmp; let shopDir; let ledgerDatei;

const starte = async (datei, env, port) => {
  const proc = spawn(process.execPath, [path.join(ROOT, datei)], {
    env: { ...process.env, ...env, PORT: String(port) }, stdio: "ignore",
  });
  const basis = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try { await fetch(basis); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  return { proc, basis };
};

const jsonRuf = async (basis, methode, pfad, rumpf, kopf = {}) => {
  const res = await fetch(basis + pfad, {
    method: methode,
    headers: { "content-type": "application/json", ...kopf },
    body: rumpf === undefined ? undefined : JSON.stringify(rumpf),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const alsMax = (methode, pfad, rumpf) =>
  jsonRuf(erfassungBasis, methode, pfad, rumpf, { "x-erfasser": "max" });

test.before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "erf-shop-"));
  const data = path.join(tmp, "data");
  shopDir = path.join(tmp, "shop-data");
  ledgerDatei = path.join(tmp, "out", "_state", "points.jsonl");

  for (const id of IDS) {
    await fs.mkdir(path.join(data, "autovermietung", id), { recursive: true });
    await fs.writeFile(path.join(data, "autovermietung", id, "submission.png"), "nicht wirklich ein PNG");
  }
  await fs.writeFile(path.join(data, "autovermietung", "reference.json"), JSON.stringify(reference));

  const gemeinsam = { DATA_DIR: data, OUT_DIR: path.join(tmp, "out"), SHOP_DIR: shopDir, ERFASSER: "max,anna" };
  const wurf = () => 8600 + Math.floor(Math.random() * 300);

  ({ proc: erfassung, basis: erfassungBasis } =
    await starte("server/index.js", gemeinsam, wurf()));
  ({ proc: shop, basis: shopBasis } =
    await starte("shop/server.js", { ...gemeinsam, LEDGER_DIR: path.join(tmp, "out", "_state") }, wurf()));
});

test.after(() => { erfassung?.kill(); shop?.kill(); });

test("sechs Einsendungen bringen sechzig Punkte", async () => {
  const state = normalizeFromWire(reference, "autovermietung/001");
  for (const id of IDS) {
    const { status } = await alsMax("POST", `/api/item/autovermietung/${id}/finish`, { state, dauer_s: 300 });
    assert.equal(status, 200);
  }
  const { body } = await alsMax("GET", "/api/points");
  assert.equal(body.verdient, 60);
  assert.equal(body.stand, 60);
  assert.equal(body.statistik.abschluesse, 6);
});

test("der Shop liest denselben Stand aus dem Protokoll", async () => {
  const { body } = await jsonRuf(shopBasis, "GET", "/api/bestand?user=max");
  assert.equal(body.verdient, 60);
  assert.equal(body.stand, 60);
  assert.equal(body.ausgegeben, 0);
  assert.equal(body.ausstattung.grundfarbe, "schiefer");
});

test("ein Kauf im Shop wandert in die Erfassung", async () => {
  const vorher = await fs.readFile(ledgerDatei, "utf-8");

  const kauf = await jsonRuf(shopBasis, "POST", "/api/kauf", { user: "max", id: "farbe_ocker" });
  assert.equal(kauf.status, 200);
  assert.equal(kauf.body.vorher.grundfarbe, "schiefer");
  assert.equal(kauf.body.nachher.grundfarbe, "ocker");
  assert.equal(kauf.body.stand, 20);

  // Und hier schließt sich der Kreis: die Erfassung liest die Datei, die
  // der Shop geschrieben hat, ohne ihn je zu fragen.
  const { body } = await alsMax("GET", "/api/points");
  assert.equal(body.ausstattung.grundfarbe, "ocker");
  assert.equal(body.ausgegeben, 40);
  assert.equal(body.stand, 20);
  assert.equal(body.verdient, 60, "Kaufen verdient nichts");

  // Der Shop rührt das Punkteprotokoll nicht an.
  assert.equal(await fs.readFile(ledgerDatei, "utf-8"), vorher);
});

test("der Shop schreibt nur in sein eigenes Verzeichnis", async () => {
  assert.deepEqual(await fs.readdir(shopDir), ["bestand.max.json"]);
});

test("zu teuer nennt die Lücke und schreibt nichts", async () => {
  const { status, body } = await jsonRuf(shopBasis, "POST", "/api/kauf", { user: "max", id: "frisur_zopf" });
  assert.equal(status, 409);
  assert.equal(body.error, "noch 60 Punkte");
  assert.equal((await jsonRuf(shopBasis, "GET", "/api/bestand?user=max")).body.stand, 20);
});

test("Ablegen und Anlegen kosten nichts", async () => {
  await jsonRuf(shopBasis, "POST", "/api/ablegen", { user: "max", slot: "grundfarbe" });
  assert.equal((await alsMax("GET", "/api/points")).body.ausstattung.grundfarbe, "schiefer");

  await jsonRuf(shopBasis, "POST", "/api/anlegen", { user: "max", id: "farbe_ocker" });
  const { body } = await alsMax("GET", "/api/points");
  assert.equal(body.ausstattung.grundfarbe, "ocker");
  assert.equal(body.stand, 20, "der Wechsel hat nichts gekostet");
});

test("ein zurückgegebener Antrag gibt die Punkte frei", async () => {
  // Vorgelegt, weil 300 Punkte in diesem Test niemand verdient — der
  // Statuswechsel ist das, was hier geprüft wird.
  await fs.writeFile(path.join(shopDir, "bestand.anna.json"), JSON.stringify({
    schema: "erfassung.bestand.v1", user: "anna", gekauft: {}, getragen: {},
    antraege: [{ id: "kaffee", t: "2026-08-05T09:00:00Z", preis: 300, status: "beantragt" }],
  }));

  assert.equal((await jsonRuf(shopBasis, "GET", "/api/bestand?user=anna")).body.stand, -300);
  const { status, body } = await jsonRuf(shopBasis, "POST", "/api/antrag",
    { user: "anna", nr: 0, aktion: "ablehnen" });
  assert.equal(status, 200);
  assert.equal(body.stand, 0);
});

test("unbekannte Namen kommen nicht durch", async () => {
  assert.equal((await jsonRuf(shopBasis, "GET", "/api/bestand?user=eindringling")).status, 400);
  assert.equal((await jsonRuf(shopBasis, "POST", "/api/kauf", { user: "../max", id: "farbe_sand" })).status, 400);
});

test("der Verifikationsschub fällt einmal auf und dann nicht mehr", async () => {
  const zeilen = IDS.slice(0, 3).map((id) => `autovermietung/${id};passt;`).join("\n");
  await fetch(erfassungBasis + "/api/verify-import", {
    method: "POST", headers: { "x-erfasser": "max", "content-type": "text/plain" }, body: zeilen,
  });

  const erst = (await alsMax("GET", "/api/points")).body;
  assert.equal(erst.schub.anzahl, 3);
  assert.equal(erst.schub.summe, 45);

  await alsMax("POST", "/api/points/gesehen", { bis: erst.schub.bis });
  assert.equal((await alsMax("GET", "/api/points")).body.schub, null);
});

test("die Vitrine zählt, was index.json weiß", async () => {
  const { body } = await alsMax("GET", "/api/points");
  assert.equal(body.statistik.sets.autovermietung.fertig, 6);
  assert.equal(body.statistik.sets.autovermietung.gesamt, 6);
  assert.equal(body.statistik.sets_komplett, 1);
  assert.equal(body.statistik.verifiziert_passt, 3);
  assert.equal(body.statistik.dauer_median, 300);
  // Der Rückfluss darf den Eintrag nicht leerräumen — vor der Zusammen-
  // führung in updateIndex verlor er `ops` und `unsicher`.
  const index = JSON.parse(await fs.readFile(path.join(tmp, "out", "index.json"), "utf-8"));
  assert.ok(index.items["autovermietung/001"].max.ops, "ops nach der Verifikation verloren");

  const verdient = body.abzeichen.filter((a) => a.verdient).map((a) => a.id);
  assert.deepEqual(verdient, ["erste", "set"]);
});
