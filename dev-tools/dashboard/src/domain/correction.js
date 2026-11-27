// Reine Correction-Logik: Submission-Graph-Lookups, adressierbare IDs und
// Schema-Property-Filter. Kein React/JSX.

import { edgeKey } from "./edge.js";
import { nodeProps } from "./schema.js";

export { edgeKey };

export const TYPE_CHOICES = ["", "entity", "relationship", "isa", "attribute"];

// Sammelt aus submission.edges das array {key,a,b,properties}. Edges ohne
// beide Endpoints werden uebersprungen.
export function listSubmissionEdges(submission) {
  if (!submission || !Array.isArray(submission.edges)) return [];
  const out = [];
  for (const e of submission.edges) {
    const a = e?.endpoints?.[0]?.id;
    const b = e?.endpoints?.[1]?.id;
    if (!a || !b) continue;
    out.push({ key: edgeKey(a, b), a, b, properties: e.properties || null });
  }
  return out;
}

export function findSubmissionNode(submission, id) {
  if (!submission || !id || !Array.isArray(submission.nodes)) return null;
  return submission.nodes.find((n) => n && n.id === id) || null;
}

export function findSubmissionEdge(submission, a, b) {
  const key = edgeKey(a, b);
  return listSubmissionEdges(submission).find((e) => e.key === key) || null;
}

// Alle Knoten-IDs, auf die ein Endpoint zeigen kann: aus submission + aus
// Add-Node-Ops innerhalb der laufenden Correction. Treibt die Datalist im
// Endpoint-Combobox, damit der Reviewer Edges zu Knoten ziehen kann, die er
// gerade erst in correction angelegt hat.
export function collectAddressableNodeIds(submission, ops) {
  const set = new Set();
  if (submission && Array.isArray(submission.nodes)) {
    for (const n of submission.nodes) if (n && n.id) set.add(n.id);
  }
  if (Array.isArray(ops)) {
    for (const op of ops) {
      if (op?.op === "add" && typeof op?.id === "string" && op.id) set.add(op.id);
    }
  }
  return Array.from(set).sort();
}

// Schluessel, die der Schema-Block selbst rendert. Werden im freitext-KV-
// Editor ausgeblendet, damit es keine doppelte UI fuer dieselbe Property gibt.
export function schemaKnownKeys(isEdge, schema, effectiveType) {
  if (isEdge) return new Set(["cardinality", "supertype"]);
  const out = new Set(["label"]);
  if (schema && effectiveType) {
    for (const def of nodeProps(schema, effectiveType)) out.add(def.name);
  }
  return out;
}

export function pickKnown(props, isEdge, schema, effectiveType) {
  const known = schemaKnownKeys(isEdge, schema, effectiveType);
  return Object.fromEntries(
    Object.entries(props || {}).filter(([k]) => known.has(k))
  );
}
