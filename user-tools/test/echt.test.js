// Tests gegen die *echten* Daten aus dem Hauptrepo (Aufgabe autovermietung):
// die Musterlösung und zwei Einsendungen. Der Rest der Suite läuft auf der
// synthetischen Fixture, die absichtlich Fälle enthält, die hier gar nicht
// vorkommen (ternär, reflexiv). Beides zusammen: die Fixture prüft, was
// schiefgehen *kann*, diese Datei prüft, was tatsächlich anliegt.
//
// Die Daten unter test/echt/ sind nicht im Repo (Musterlösung und echte
// Einsendungen). Fehlt der Ordner, werden diese Tests übersprungen.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { normalizeFromWire, denormalizeToWire, isLive, CONFIRMED, DROPPED } from "../core/model.js";
import { collectRenames, summarizeRenames } from "../core/renames.js";
import { buildDiff } from "../core/diff.js";

const ECHT = new URL("./echt/", import.meta.url);
const skip = existsSync(ECHT) ? false : "test/echt/ fehlt (echte Daten, nicht im Repo)";
const lade = (n) => (skip ? null : JSON.parse(readFileSync(new URL(`${n}.json`, ECHT), "utf-8")));
const reference = lade("reference");
const einsendungA = lade("einsendung_a");
const einsendungB = lade("einsendung_b");
const alle = { reference, einsendungA, einsendungB };

test("echte Daten: Rundlauf verliert weder Knoten noch Kanten", { skip }, () => {
  for (const [name, wire] of Object.entries(alle)) {
    const zurueck = denormalizeToWire(normalizeFromWire(wire, "autovermietung/001"));
    assert.equal(zurueck.nodes.length, wire.nodes.length, `${name}: Knotenzahl`);
    assert.equal(zurueck.edges.length, wire.edges.length, `${name}: Kantenzahl`);
  }
});

test("echte Daten: keine verwaisten Kanten", { skip }, () => {
  for (const [name, wire] of Object.entries(alle)) {
    const st = normalizeFromWire(wire, "autovermietung/001");
    assert.equal(st.orphanEdges.length, 0, `${name}: verwaiste Kanten`);
  }
});

// Der Befund, auf dem das Datenmodell steht: die Kardinalität ist EIN Wert
// je Teilnehmer, Index 1 des Tupels wird nicht benutzt. Bricht dieser Test,
// führen die Daten Min-Max — dann müssen `cardAtom` und `emitEdge` in
// model.js zweistellig werden, und der Editor braucht zwei Felder.
test("echte Daten: Kardinalität nutzt nur Index 0", { skip }, () => {
  let geprueft = 0;
  for (const wire of Object.values(alle)) {
    for (const e of wire.edges) {
      const c = e.properties?.cardinality;
      if (!c) continue;
      geprueft += 1;
      assert.equal(c[1] ?? "", "", `Index 1 belegt: ${JSON.stringify(c)}`);
    }
  }
  assert.equal(geprueft, 30);
});

test("echte Daten: Ergänzungen erscheinen im Diff auch ohne added-Flag", { skip }, () => {
  // Rohe Graphen tragen kein `added` — der Diff muss die Ergänzungen
  // strukturell finden, sonst verliert die Zweiterfassung sie stumm.
  const ref = normalizeFromWire(reference, "autovermietung/reference");
  const fin = normalizeFromWire(einsendungA, "autovermietung/001");
  const d = buildDiff(ref, fin, { uid: "autovermietung/001" });
  const adds = d.ops.filter((o) => o.op === "add").map((o) => o.id).sort();
  assert.deepEqual(adds, ["betreiben", "leitung", "mietvorgang", "nutzung", "verwaltung"]);
  assert.equal(d.counts.add, 5);
});

test("Umbenennungen: Elemente und Attribute über die ID gepaart", { skip }, () => {
  const ref = normalizeFromWire(reference, "autovermietung/001");
  const umbenannt = { betreibt: "Betreiben", hat: "Leitung" };
  const attrNeu = { filiale_ort: "Standort", kunde_email: "Mail" };

  const patch = (list) => list.map((i) => ({
    ...i,
    status: CONFIRMED,
    name: umbenannt[i.id] ?? i.name,
    attributes: (i.attributes || []).map((a) => ({ ...a, name: attrNeu[a.id] ?? a.name })),
  }));
  const fin = { ...ref, entities: patch(ref.entities), relationships: patch(ref.relationships) };

  const e = collectRenames(ref, fin, { uid: "autovermietung/001", user: "max", task: "autovermietung" });
  const paare = e.map((x) => `${x.from}->${x.to}`).sort();
  assert.deepEqual(paare, ["Email->Mail", "Ort->Standort", "betreibt->Betreiben", "hat->Leitung"]);

  const attr = e.find((x) => x.kind === "attribute" && x.from === "Ort");
  assert.equal(attr.owner, "filiale");
  assert.equal(attr.uid, "autovermietung/001");
  assert.equal(attr.user, "max");
});

test("Umbenennungen: gestrichene Elemente zählen nicht als umbenannt", { skip }, () => {
  const ref = normalizeFromWire(reference, "autovermietung/001");
  const fin = {
    ...ref,
    relationships: ref.relationships.map((r) =>
      r.id === "betreibt" ? { ...r, status: DROPPED, name: "Betreiben" } : r),
  };
  assert.equal(collectRenames(ref, fin, {}).length, 0);
  assert.ok(!isLive(fin.relationships.find((r) => r.id === "betreibt")));
});

test("Umbenennungen: Auswertung zählt gleiche Paare zusammen", () => {
  const roh = [
    { kind: "attribute", from: "Ort", to: "Standort", uid: "autovermietung/001" },
    { kind: "attribute", from: "Ort", to: "Standort", uid: "autovermietung/002" },
    { kind: "attribute", from: "Email", to: "Mail", uid: "autovermietung/001" },
  ];
  const [erstes, zweites] = summarizeRenames(roh);
  assert.equal(erstes.from, "Ort");
  assert.equal(erstes.n, 2);
  assert.equal(erstes.uids.length, 2);
  assert.equal(zweites.n, 1);
});
