import test from "node:test";
import assert from "node:assert/strict";

import { reference, shuffled } from "./fixture.js";
import {
  normalizeFromWire, denormalizeToWire, setStatus, patchElement,
  addElement, addAttribute, progress, cardString, CONFIRMED, DROPPED,
} from "../core/model.js";
import { serializeCanonical, canonicalWire, assignCanonicalIds } from "../core/canonical.js";
import { buildDiff } from "../core/diff.js";
import { graphToDot } from "../core/dot.js";
import { journalLine, parseJournal, summarizeJournal } from "../core/journal.js";
import { schwierigkeitsfaktor, grundpunkte, serienTag, serienbonus } from "../core/points.js";

const st = () => normalizeFromWire(reference, "autovermietung/001");

test("Rundlauf erhält Knoten- und Kantenzahl", () => {
  const wire = denormalizeToWire(st());
  assert.equal(wire.nodes.length, reference.nodes.length);
  assert.equal(wire.edges.length, reference.edges.length);
});

test("n-äre Beziehung behält alle drei Teilnehmer", () => {
  const s = st();
  const rel = s.relationships.find((r) => r.id === "vermittelt");
  assert.equal(rel.participants.length, 3);
  assert.equal(cardString(rel), "n:m:1");

  const wire = denormalizeToWire(s);
  const edges = wire.edges.filter((e) => e.endpoints.some((p) => p.id === "vermittelt"));
  assert.equal(edges.length, 3);
});

test("reflexive Beziehung behält beide Kanten", () => {
  const s = st();
  const rel = s.relationships.find((r) => r.id === "leitet");
  assert.equal(rel.participants.length, 2);
  assert.deepEqual(rel.participants.map((p) => p.entityId), ["mitarbeiter", "mitarbeiter"]);

  const wire = denormalizeToWire(s);
  const edges = wire.edges.filter((e) => e.endpoints.some((p) => p.id === "leitet"));
  assert.equal(edges.length, 2);
  assert.deepEqual(edges.map((e) => e.properties.cardinality[0]).sort(), ["1", "n"]);
});

test("schwache Entität und Primärschlüssel überleben den Rundlauf", () => {
  const s = st();
  assert.equal(s.entities.find((e) => e.id === "buchungsposten").etype, "schwach");
  const wire = denormalizeToWire(s);
  assert.equal(wire.nodes.find((n) => n.id === "buchungsposten").weak, true);
  assert.equal(wire.nodes.find((n) => n.id === "kunde_kdnr").key, "primary");
});

test("ISA-Mitglieder mit Super-/Subtyp-Rollen überleben", () => {
  const s = st();
  const h = s.isa[0];
  assert.equal(h.members.length, 2);
  assert.equal(h.members.find((m) => m.entityId === "mitarbeiter").supertype, true);
  assert.equal(h.members.find((m) => m.entityId === "fahrer").supertype, false);
});

test("kanonische Ausgabe ist unabhängig von der Eingabereihenfolge", () => {
  const a = serializeCanonical(normalizeFromWire(reference, "x"));
  const b = serializeCanonical(normalizeFromWire(shuffled(reference, 7), "x"));
  const c = serializeCanonical(normalizeFromWire(shuffled(reference, 99), "x"));
  assert.equal(a, b);
  assert.equal(a, c);
});

test("kanonische Ausgabe enthält weder Zeitstempel noch Benutzernamen", () => {
  const text = serializeCanonical(st());
  assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(text), "kein Zeitstempel");
  assert.ok(!/user|erfasst_am|status/.test(text), "keine Erfassungs-Metadaten");
});

test("ergänzte Elemente bekommen ihre ID aus dem Namen, nicht aus der Reihenfolge", () => {
  const eins = addElement(addElement(st(), "entity", "Mahnung"), "entity", "Rechnung");
  const zwei = addElement(addElement(st(), "entity", "Rechnung"), "entity", "Mahnung");
  assert.equal(serializeCanonical(eins), serializeCanonical(zwei));
  assert.ok(canonicalWire(eins).nodes.some((n) => n.id === "rechnung"));
});

test("Umbenennen ändert die ID eines Musterlösungselements nicht", () => {
  const s = patchElement(st(), "kunde", { name: "Kunde/in", status: CONFIRMED });
  const wire = canonicalWire(s);
  const node = wire.nodes.find((n) => n.id === "kunde");
  assert.equal(node.label, "Kunde/in");
});

test("gestrichenes Element nimmt seine Kanten mit — keine Kante ins Leere", () => {
  const s = setStatus(st(), "fahrzeug", DROPPED);
  const wire = canonicalWire(s);
  const ids = new Set(wire.nodes.map((n) => n.id));
  assert.ok(!ids.has("fahrzeug"));
  assert.ok(!ids.has("fahrzeug_kennzeichen"), "Attribute der Entität fallen mit");
  for (const e of wire.edges) {
    for (const ep of e.endpoints) assert.ok(ids.has(ep.id), `Kante ins Leere: ${ep.id}`);
  }
});

test("Diff bildet Streichen, Ergänzen, Umbenennen, Kardinalität und Attribute ab", () => {
  const ref = st();
  let s = ref;
  s = setStatus(s, "mietet", CONFIRMED);
  s = setStatus(s, "leitet", DROPPED);
  s = patchElement(s, "kunde", { name: "Kunde/in", status: CONFIRMED });
  s = patchElement(s, "mietet", {
    participants: [
      { entityId: "kunde", cardinality: "1" },
      { entityId: "fahrzeug", cardinality: "n" },
    ],
  });
  s = addElement(s, "entity", "Rechnung");
  s = addAttribute(s, "fahrzeug", "Farbe");
  s = patchElement(s, "fahrzeug", {
    attributes: [
      { id: "fahrzeug_kennzeichen", name: "Kennzeichen", pk: false },
      { id: "fahrzeug_farbe", name: "Farbe", pk: false, added: true },
    ],
  });
  s = patchElement(s, "vermittelt", { uncertain: true, note: "Kardinalität unleserlich" });

  const diff = buildDiff(ref, s, { uid: "autovermietung/001", referencePath: "autovermietung/reference.json" });
  const ops = (op) => diff.ops.filter((o) => o.op === op);

  assert.equal(diff.schema, "erfassung.diff.v1");
  assert.ok(ops("remove").some((o) => o.id === "leitet"));
  assert.ok(ops("add").some((o) => o.label === "Rechnung"));
  assert.ok(ops("rename").some((o) => o.id === "kunde" && o.from === "Kunde" && o.to === "Kunde/in"));
  assert.ok(ops("cardinality").some((o) => o.id === "mietet" && o.from === "n:m" && o.to === "1:n"));
  assert.ok(ops("attr_add").some((o) => o.owner === "fahrzeug" && o.label === "Farbe"));
  assert.ok(ops("attr_remove").some((o) => o.owner === "fahrzeug" && o.label === "Baujahr"));
  assert.ok(ops("pk_change").some((o) => o.owner === "fahrzeug" && o.from === true && o.to === false));
  assert.deepEqual(diff.uncertain, ["vermittelt"]);
  assert.equal(diff.counts.attr, 3);
});

test("Diff ist reihenfolgestabil", () => {
  const ref = st();
  const a = buildDiff(ref, addElement(addElement(ref, "entity", "Mahnung"), "entity", "Rechnung"), {});
  const b = buildDiff(ref, addElement(addElement(ref, "entity", "Rechnung"), "entity", "Mahnung"), {});
  assert.deepEqual(a.ops, b.ops);
});

test("Fortschritt zählt nur Musterlösungselemente, Ergänzungen daneben", () => {
  let s = st();
  const gesamt = progress(s).total;
  s = setStatus(s, "kunde", CONFIRMED);
  s = addElement(s, "entity", "Rechnung");
  const p = progress(s);
  assert.equal(p.total, gesamt, "Nenner bleibt stabil");
  assert.equal(p.decided, 1);
  assert.equal(p.added, 1);
  assert.equal(p.complete, false);
});

test("DOT enthält die Chen-Formen", () => {
  const dot = graphToDot(canonicalWire(st()));
  assert.match(dot, /digraph ERD/);
  assert.match(dot, /"kunde" \[shape=box/);
  assert.match(dot, /"mietet" \[shape=diamond/);
  assert.match(dot, /"isa_person" \[shape=triangle/);
  assert.match(dot, /<U>KdNr<\/U>/, "Primärschlüssel unterstrichen");
  assert.match(dot, /peripheries=2/, "schwache Entität doppelt");
});

test("Journal schreibt gültige Zeilen und erkennt Zögern", () => {
  const lines = [
    journalLine("open", { uid: "autovermietung/001" }),
    journalLine("confirm", { id: "kunde" }),
    journalLine("remove", { id: "kunde" }),
    journalLine("undo", { of: "remove", id: "kunde" }),
    journalLine("rename", { id: "kunde", from: "Kunde", to: "Kunde/in" }),
    journalLine("finish", { duration_s: 518 }),
  ].join("\n");
  const entries = parseJournal(lines);
  assert.equal(entries.length, 6);
  assert.equal(entries[0].ev, "open");
  const sum = summarizeJournal(entries);
  assert.equal(sum.undos, 1);
  assert.equal(sum.duration_s, 518);
  assert.deepEqual(sum.hesitated, ["kunde"]);
  assert.throws(() => journalLine("quatsch", {}));
});

test("Punkte: Schwierigkeit, Grundpunkte, Serie", () => {
  assert.equal(schwierigkeitsfaktor(12), 1.0);
  assert.equal(schwierigkeitsfaktor(20), 1.1);
  assert.equal(schwierigkeitsfaktor(60), 1.5);
  assert.equal(grundpunkte(12), 10);
  assert.equal(grundpunkte(40), 15);

  const tage = (d, n) => Array.from({ length: n }, () => ({
    t: `${d}T09:00:00Z`, user: "max", punkte: 10, anlass: "abschluss",
  }));
  const ledger = [...tage("2026-08-03", 3), ...tage("2026-08-04", 3), ...tage("2026-08-05", 3)];
  assert.equal(serienTag(ledger, "max", "2026-08-05"), 3);
  assert.equal(serienbonus(3), 10);
  // Zwei Einsendungen an einem Tag reichen für die Serie nicht.
  assert.equal(serienTag([...tage("2026-08-05", 2)], "max", "2026-08-05"), 0);
});
