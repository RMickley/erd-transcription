// Etappe 3: die Zustandsübergänge der Kernschleife.
//
// Geprüft wird der Kern, nicht die Oberfläche — `core/model.js` ist
// bewusst DOM-frei, damit genau das ohne Browser geht. Was nur im Browser
// zu prüfen ist (Fokus, Tasten, Zeichnen), steht nicht hier.

import test from "node:test";
import assert from "node:assert/strict";

import { reference } from "./fixture.js";
import {
  normalizeFromWire, denormalizeToWire, setStatus, addElement, addAttribute,
  toggleAttributeDropped, removeAttribute, patchAttribute, liveAttributes,
  neighbourId, advanceId, findElement, allElements, progress,
  addParticipant, patchParticipant, removeParticipant,
  addIsaMember, patchIsaMember, removeIsaMember,
  addStroke, removeStrokes, cardString,
  CONFIRMED, DROPPED, OPEN,
} from "../core/model.js";
import { buildDiff } from "../core/diff.js";
import { collectRenames } from "../core/renames.js";
import { assignCanonicalIds } from "../core/canonical.js";
import { EVENTS, journalLine, parseJournal, summarizeJournal } from "../core/journal.js";

const st = () => normalizeFromWire(reference, "autovermietung/001");
const kunde = (s) => s.entities.find((e) => e.id === "kunde");

// ------------------------------------------------ Attribute streichen ---

test("gestrichenes Attribut bleibt im Zustand, fällt aber aus der Ausgabe", () => {
  let s = st();
  const kdnr = kunde(s).attributes.find((a) => a.name === "KdNr");
  s = toggleAttributeDropped(s, "kunde", kdnr.id);

  // Im Zustand steht es noch — sonst wäre das Zurückholen ein Neuanlegen
  // und die ID aus der Musterlösung wäre verloren.
  assert.equal(kunde(s).attributes.length, 2);
  assert.equal(liveAttributes(kunde(s)).length, 1);

  const wire = denormalizeToWire(s);
  assert.ok(!wire.nodes.some((n) => n.id === kdnr.id));
  assert.ok(!wire.edges.some((e) => e.endpoints.some((p) => p.id === kdnr.id)));
});

test("Zurückholen stellt dieselbe ID wieder her", () => {
  let s = st();
  const kdnr = kunde(s).attributes.find((a) => a.name === "KdNr");
  s = toggleAttributeDropped(s, "kunde", kdnr.id);
  s = toggleAttributeDropped(s, "kunde", kdnr.id);
  assert.equal(liveAttributes(kunde(s)).length, 2);
  assert.ok(denormalizeToWire(s).nodes.some((n) => n.id === kdnr.id));
});

test("gestrichenes Attribut erzeugt attr_remove im Diff", () => {
  const ref = st();
  let s = st();
  const baujahr = s.entities.find((e) => e.id === "fahrzeug")
    .attributes.find((a) => a.name === "Baujahr");
  s = toggleAttributeDropped(s, "fahrzeug", baujahr.id);

  const diff = buildDiff(ref, s, { uid: "autovermietung/001" });
  const op = diff.ops.find((o) => o.op === "attr_remove");
  assert.deepEqual(
    { op: op.op, owner: op.owner, label: op.label },
    { op: "attr_remove", owner: "fahrzeug", label: "Baujahr" },
  );
  assert.equal(diff.counts.attr, 1);
});

test("eine ergänzte Attributzeile verschwindet beim Streichen ganz", () => {
  let s = addAttribute(st(), "kunde", "Adresse");
  const neu = kunde(s).attributes.find((a) => a.name === "Adresse");
  assert.equal(neu.added, true);
  s = toggleAttributeDropped(s, "kunde", neu.id);
  // Kein Gegenstück in der Musterlösung, also nichts aufzuheben.
  assert.equal(kunde(s).attributes.length, 2);
});

test("gestrichenes Attribut liefert keine Umbenennung", () => {
  const ref = st();
  let s = st();
  const kdnr = kunde(s).attributes.find((a) => a.name === "KdNr");
  s = patchAttribute(s, "kunde", kdnr.id, { name: "Kundennummer" });
  assert.equal(collectRenames(ref, assignCanonicalIds(s), {}).length, 1);

  s = toggleAttributeDropped(s, "kunde", kdnr.id);
  assert.equal(collectRenames(ref, assignCanonicalIds(s), {}).length, 0);
});

test("removeAttribute trifft nur den genannten Eigentümer", () => {
  // "Name" gibt es an Kunde; dasselbe Label an einem anderen Element darf
  // nicht mitgerissen werden.
  let s = addAttribute(st(), "fahrzeug", "Name");
  const beiFahrzeug = s.entities.find((e) => e.id === "fahrzeug")
    .attributes.find((a) => a.name === "Name");
  s = removeAttribute(s, "fahrzeug", beiFahrzeug.id);
  assert.equal(s.entities.find((e) => e.id === "fahrzeug").attributes.length, 2);
  assert.ok(kunde(s).attributes.some((a) => a.name === "Name"));
});

// ---------------------------------------------------------- Bewegung ---

test("J/K laufen über alle Elemente und schlagen am Ende an", () => {
  const s = st();
  const alle = allElements(s).map((i) => i.id);
  assert.equal(neighbourId(s, alle[0], 1), alle[1]);
  assert.equal(neighbourId(s, alle[1], -1), alle[0]);
  // Kein Umlauf: das Anschlagen ist die Rückmeldung "hier ist Schluss".
  assert.equal(neighbourId(s, alle[0], -1), alle[0]);
  assert.equal(neighbourId(s, alle.at(-1), 1), alle.at(-1));
});

test("Bestätigen springt auf das nächste OFFENE Element, nicht auf das nächste", () => {
  let s = st();
  const alle = allElements(s).map((i) => i.id);
  s = setStatus(s, alle[1], CONFIRMED);        // das direkt folgende ist erledigt
  s = setStatus(s, alle[0], CONFIRMED);
  assert.equal(advanceId(s, alle[0]), alle[2]);
});

test("ist nichts mehr offen, bleibt der Fokus stehen", () => {
  let s = st();
  for (const i of allElements(s)) s = setStatus(s, i.id, CONFIRMED);
  assert.equal(advanceId(s, "kunde"), "kunde");
});

// -------------------------------------------------------- Fortschritt ---

test("Ergänzungen gehen nie in den Nenner ein", () => {
  let s = st();
  const vorher = progress(s);
  s = addElement(s, "entity", "Rechnung");
  const nachher = progress(s);
  assert.equal(nachher.total, vorher.total);       // Nenner bleibt fest
  assert.equal(nachher.added, 1);
  // Der Balken kann dadurch nicht rückwärts laufen.
  assert.ok(nachher.decided >= vorher.decided);
});

test("vollständig wird erst, wenn jedes Element der Musterlösung entschieden ist", () => {
  let s = st();
  const alle = allElements(s).filter((i) => !i.added);
  for (const i of alle.slice(0, -1)) s = setStatus(s, i.id, CONFIRMED);
  assert.equal(progress(s).complete, false);
  s = setStatus(s, alle.at(-1).id, DROPPED);
  assert.equal(progress(s).complete, true);
});

test("unsicher zählt getrennt und ist kein vierter Zustand", () => {
  let s = st();
  s = setStatus(s, "mietet", CONFIRMED);
  s = { ...s, relationships: s.relationships.map((r) => (r.id === "mietet" ? { ...r, uncertain: true } : r)) };
  assert.equal(findElement(s, "mietet").status, CONFIRMED);
  assert.equal(progress(s).uncertain, 1);
});

// -------------------------------------------------------- Teilnehmer ---

test("Teilnehmer lassen sich ergänzen, ändern und entfernen", () => {
  let s = st();
  assert.equal(cardString(findElement(s, "mietet")), "n:m");

  s = addParticipant(s, "mietet", "mitarbeiter", "1");
  assert.equal(cardString(findElement(s, "mietet")), "n:m:1");
  assert.equal(denormalizeToWire(s).edges
    .filter((e) => e.endpoints.some((p) => p.id === "mietet")).length, 4);   // 3 + Attribut

  s = patchParticipant(s, "mietet", 2, { cardinality: "n" });
  assert.equal(cardString(findElement(s, "mietet")), "n:m:n");

  s = removeParticipant(s, "mietet", 2);
  assert.equal(cardString(findElement(s, "mietet")), "n:m");
});

test("eine verschobene Teilnehmermenge steht als participants im Diff", () => {
  const ref = st();
  let s = st();
  s = patchParticipant(s, "mietet", 1, { entityId: "mitarbeiter" });
  const diff = buildDiff(ref, s, {});
  const op = diff.ops.find((o) => o.op === "participants");
  assert.equal(op.id, "mietet");
  assert.match(op.to, /Mitarbeiter/);
});

test("reflexive Beziehung überlebt das Bearbeiten eines Teilnehmers", () => {
  let s = st();
  s = patchParticipant(s, "leitet", 1, { cardinality: "m" });
  const rel = findElement(s, "leitet");
  assert.deepEqual(rel.participants.map((p) => p.entityId), ["mitarbeiter", "mitarbeiter"]);
  assert.equal(denormalizeToWire(s).edges
    .filter((e) => e.endpoints.some((p) => p.id === "leitet")).length, 2);
});

test("ISA-Mitglieder lassen sich ergänzen, umrollen und entfernen", () => {
  let s = st();
  s = addIsaMember(s, "isa_person", "kunde", false);
  assert.equal(findElement(s, "isa_person").members.length, 3);

  s = patchIsaMember(s, "isa_person", 2, { supertype: true });
  assert.equal(findElement(s, "isa_person").members[2].supertype, true);
  assert.ok(denormalizeToWire(s).edges.some((e) =>
    e.endpoints.some((p) => p.id === "kunde") && e.properties?.supertype === true));

  s = removeIsaMember(s, "isa_person", 2);
  assert.equal(findElement(s, "isa_person").members.length, 2);
});

// ----------------------------------------------------- Markierungen ---

test("Striche hängen am Element und überleben den Rundlauf durch JSON", () => {
  let s = st();
  s = addStroke(s, { id: "s1", itemId: "kunde", pts: [{ x: 10, y: 12 }, { x: 40, y: 18 }] });
  s = addStroke(s, { id: "s2", itemId: "mietet", pts: [{ x: 1, y: 2 }] });
  assert.equal(s.strokes.length, 2);

  const zurueck = JSON.parse(JSON.stringify(s));
  assert.equal(zurueck.strokes[0].itemId, "kunde");

  s = removeStrokes(s, ["s1"]);
  assert.deepEqual(s.strokes.map((x) => x.id), ["s2"]);
});

test("Striche landen nicht in der Ausgabe — sie sind Arbeitsspur", () => {
  let s = addStroke(st(), { id: "s1", itemId: "kunde", pts: [{ x: 1, y: 1 }] });
  const wire = denormalizeToWire(s);
  assert.equal(JSON.stringify(wire).includes("s1"), false);
});

// ---------------------------------------------------------- Journal ---

test("das Ereignisvokabular deckt jede Bedienhandlung ab", () => {
  // Die Oberfläche schickt genau diese Arten; keine darf fehlen, sonst
  // verwirft der Server sie stillschweigend (routes.js: isEvent).
  for (const ev of [
    "open", "seed", "confirm", "remove", "restore", "rename", "add", "delete",
    "attr_add", "attr_remove", "pk_change", "cardinality", "participants",
    "etype", "isa_member", "uncertain", "undo", "defer", "finish",
  ]) {
    assert.ok(EVENTS.includes(ev), `Ereignisart fehlt: ${ev}`);
  }
});

test("Rückgängig steht als eigene Zeile im Protokoll", () => {
  const zeilen = [
    journalLine("remove", { id: "rechnung" }),
    journalLine("undo", { of: "remove", id: "rechnung" }),
  ].join("\n");
  const eintraege = parseJournal(zeilen);
  assert.equal(eintraege[1].ev, "undo");
  assert.equal(eintraege[1].of, "remove");
  assert.equal(summarizeJournal(eintraege).undos, 1);
});
