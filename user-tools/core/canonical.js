// Kanonische Ausgabe (Konzept 4.1).
//
// Zweck: zwei Erfassungen derselben Einsendung müssen gegeneinander diffbar
// sein, ohne dass der Vergleich zu großen Teilen aus Rauschen besteht. Dafür
// müssen drei Dinge stimmen:
//
//   1. Reihenfolge — Knoten nach (Typ-Rang, ID), Kanten nach Endpunkt-IDs.
//   2. IDs — deterministisch aus dem Namen abgeleitet, nicht aus der
//      Tippreihenfolge. Wer "Rechnung" ergänzt, bekommt `rechnung`, egal ob
//      als erstes oder als letztes ergänzt wurde.
//   3. Schreibweise — feste Schlüsselreihenfolge, damit die Datei auch
//      byteweise stabil ist.
//
// Ausdrücklich NICHT in dieser Datei: Zeitstempel, Benutzernamen,
// Zählerstände. Die gehören in meta.json.

import { TYPE_RANK, denormalizeToWire, isLive } from "./model.js";
import { slugify, disambigId, attributeId } from "./ids.js";

// Ergänzte Elemente bekommen ihre endgültige ID erst hier — aus dem Namen,
// den sie am Ende tragen. Aus der Musterlösung stammende Elemente behalten
// ihre ID auch nach dem Umbenennen: die Umbenennung ist eine Änderung AN
// diesem Element und steht als `rename`-Operation im Diff.
export function assignCanonicalIds(state) {
  const used = new Set();
  for (const item of [...state.entities, ...state.relationships, ...state.isa]) {
    if (!item.added && isLive(item)) used.add(item.id);
    for (const a of item.attributes || []) if (!a.added) used.add(a.id);
  }

  const remap = new Map();
  const reid = (item) => {
    if (!item.added || !isLive(item)) return item;
    const id = disambigId(used, slugify(item.name));
    used.add(id);
    if (id !== item.id) remap.set(item.id, id);
    return { ...item, id };
  };

  const entities = state.entities.map(reid);
  const relationships = state.relationships.map(reid);
  const isa = state.isa.map(reid);

  // Attribute nach den Eigentümern, damit der Präfix schon die Endfassung ist.
  const reidAttrs = (owner) => {
    if (!(owner.attributes || []).some((a) => a.added)) return owner;
    return {
      ...owner,
      attributes: owner.attributes.map((a) => {
        if (!a.added) return a;
        const id = attributeId(used, owner.id, a.name);
        used.add(id);
        return { ...a, id };
      }),
    };
  };

  const fix = (ref) => (remap.has(ref) ? remap.get(ref) : ref);
  return {
    ...state,
    entities: entities.map(reidAttrs),
    relationships: relationships.map(reidAttrs).map((r) => ({
      ...r,
      participants: (r.participants || []).map((p) => ({ ...p, entityId: fix(p.entityId) })),
    })),
    isa: isa.map((h) => ({
      ...h,
      members: (h.members || []).map((m) => ({ ...m, entityId: fix(m.entityId) })),
    })),
  };
}

const rank = (type) => (TYPE_RANK[type] ?? 99);

function edgeSortKey(edge) {
  const [a, b] = edge.endpoints || [];
  return [a?.id ?? "", b?.id ?? "", JSON.stringify(edge.properties ?? null)].join("\u0000");
}

export function canonicalWire(state) {
  const wire = denormalizeToWire(assignCanonicalIds(state));
  const nodes = wire.nodes.slice().sort((x, y) =>
    rank(x.type) - rank(y.type) || String(x.id).localeCompare(String(y.id), "en"));
  const edges = wire.edges.slice().sort((x, y) =>
    edgeSortKey(x).localeCompare(edgeSortKey(y), "en"));
  return { ...wire, nodes, edges };
}

// Feste Schlüsselreihenfolge; alles Unbekannte alphabetisch hinterher.
// Eine rein alphabetische Sortierung wäre ebenso stabil, aber `edges` vor
// `graph` vor `nodes` vor `schema` liest sich beim Diffen von Hand schlecht.
const KEY_ORDER = [
  "schema", "graph", "nodes", "edges",
  "id", "type", "label", "key", "weak",
  "endpoints", "properties", "cardinality", "supertype",
];

function orderedKeys(obj) {
  const keys = Object.keys(obj);
  const known = KEY_ORDER.filter((k) => keys.includes(k));
  const rest = keys.filter((k) => !KEY_ORDER.includes(k)).sort();
  return [...known, ...rest];
}

export function stableStringify(value, indent = 2, level = 0) {
  const pad = " ".repeat(indent * level);
  const padIn = " ".repeat(indent * (level + 1));
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    const items = value.map((v) => padIn + stableStringify(v, indent, level + 1));
    return `[\n${items.join(",\n")}\n${pad}]`;
  }
  const keys = orderedKeys(value);
  if (!keys.length) return "{}";
  const items = keys.map((k) =>
    `${padIn}${JSON.stringify(k)}: ${stableStringify(value[k], indent, level + 1)}`);
  return `{\n${items.join(",\n")}\n${pad}}`;
}

export const serializeCanonical = (state) => stableStringify(canonicalWire(state)) + "\n";
