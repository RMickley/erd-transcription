// Helfer fuer den Op-Lifecycle der Correction-Page. Eine Op ist ein Eintrag
// im Array, das gegen erd_diff.json validiert:
//   { op: "add"|"remove"|"modify",
//     id?: string,              // Node-Ops
//     endpoints?: [string,string],  // Edge-Ops
//     type?: "entity"|"relationship"|"isa"|"attribute",
//     properties?: object }
//
// Die UI braucht (a) einen stabilen Hash je Op, um das ✓-Manifest zu adressieren,
// (b) ein menschen-lesbares Label fuer den Chip, (c) ein Glyph mit Farbe fuer
// den Status-Dot und (d) Skeleton-Ops, wenn der Reviewer eine neue Zeile
// anlegt.

// Kanonisiert ein Objekt: rekursiv-sortierte Keys, Arrays bleiben in Reihenfolge.
// stringify() liefert deterministische Bytes, die wir als Eingabe fuer SHA-1
// in opHash() verwenden.
function canonicalStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalStringify).join(",") + "]";
  }
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) =>
    JSON.stringify(k) + ":" + canonicalStringify(value[k])
  ).join(",") + "}";
}

// SHA-1 ueber die kanonische JSON-Form. Liefert hex-string. Alle Felder zaehlen:
// editierte Op = neuer Hash = ✓ faellt automatisch ab.
export async function opHash(op) {
  const bytes = new TextEncoder().encode(canonicalStringify(op));
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function isNodeOp(op) {
  return op && typeof op === "object" && typeof op.id === "string";
}
export function isEdgeOp(op) {
  return op && typeof op === "object" && Array.isArray(op.endpoints);
}

// Glyph fuer den Status-Dot links. Farbe entspricht der Aktion -- der
// Abhak-Status (offen/✓/blau) wird im Chip-Rendering zusaetzlich darueber
// gelegt.
const GLYPHS = {
  add:    { symbol: "+", color: "#1f883d" },
  remove: { symbol: "−", color: "#cf222e" },
  modify: { symbol: "~", color: "#0969da" },
};
export function opGlyph(op) {
  return GLYPHS[op?.op] || { symbol: "?", color: "#57606a" };
}

// Typ-Kuerzel fuer das Label. Edge-Ops haben kein "type"-Feld -- da nehmen
// wir den generischen Begriff "Edge".
const TYPE_LABEL = {
  entity:       "Entity",
  relationship: "Rel",
  isa:          "ISA",
  attribute:    "Attr",
};
function typeLabel(op) {
  if (isEdgeOp(op)) return "Edge";
  return TYPE_LABEL[op?.type] || (op?.type ?? "");
}

// Kurzform fuer den Chip. Beispiele:
//   "+ ISA  auto_isa"
//   "− Edge  auto ↔ auto_kompakt_kombi"
//   "~ Entity  kompaktwagen"
//   "+ — ohne id/endpoints —"  (add ohne Targets ist laut Schema erlaubt)
export function opLabel(op) {
  const g = opGlyph(op);
  const t = typeLabel(op);
  let target;
  if (isNodeOp(op)) {
    target = op.id;
  } else if (isEdgeOp(op)) {
    const [a, b] = op.endpoints;
    target = `${a || "?"} ↔ ${b || "?"}`;
  } else {
    target = "—";
  }
  return `${g.symbol} ${t}  ${target}`.trim();
}

// Bucket-Label fuer die kumulierte Ansicht. Klassifiziert eine Op nach
// op-Verb x Target-Klasse, plus ein paar Property-Spezialfaelle, die der
// Reviewer im Alltag tatsaechlich unterscheidet ("Attribut -> Primary",
// "Edge umgehaengt", "Cardinality geaendert"). submission wird nur fuer
// Node-Ops ohne explizites op.type herangezogen (Lookup ueber id).
const VERB_DE = { add: "hinzugefuegt", remove: "entfernt", modify: "modifiziert" };
const NODE_KIND_DE = {
  entity:       "Entity",
  relationship: "Relationship",
  isa:          "ISA",
  attribute:    "Attribut",
};

function lookupNodeType(id, submission) {
  if (!id || !submission || !Array.isArray(submission.nodes)) return null;
  const hit = submission.nodes.find((n) => n && n.id === id);
  return hit ? (hit.type || null) : null;
}

export function classifyOp(op, submission) {
  if (!op || typeof op !== "object") return "Sonstige";
  const verb = op.op;
  if (isEdgeOp(op)) {
    if (verb === "remove") return "Edge entfernt";
    if (verb === "add")    return "Edge hinzugefuegt";
    if (verb === "modify") {
      const p = op.properties || {};
      if (p.from)        return "Edge umgehaengt";
      if (p.cardinality) return "Cardinality geaendert";
      return "Edge modifiziert";
    }
    return "Sonstige";
  }
  if (isNodeOp(op)) {
    const t = op.type || lookupNodeType(op.id, submission);
    const tLabel = NODE_KIND_DE[t] || "Node";
    if (verb === "modify" && t === "attribute"
        && op.properties && op.properties.key === "primary") {
      return "Attribut -> Primary";
    }
    if (verb === "add" || verb === "remove" || verb === "modify") {
      return `${tLabel} ${VERB_DE[verb]}`;
    }
  }
  return "Sonstige";
}

// Skeleton fuer "Add"-Buttons. kind kombiniert op und Discriminator.
const SKELETONS = {
  add_node:    { op: "add",    id: "",            type: "entity",    properties: {} },
  add_edge:    { op: "add",    endpoints: ["", ""], properties: {} },
  remove_node: { op: "remove", id: "",            type: "entity" },
  remove_edge: { op: "remove", endpoints: ["", ""] },
  modify_node: { op: "modify", id: "",            type: "entity",    properties: {} },
  modify_edge: { op: "modify", endpoints: ["", ""], properties: {} },
};
export function emptyOp(kind) {
  const skel = SKELETONS[kind];
  if (!skel) throw new Error(`unknown emptyOp kind: ${kind}`);
  // deep clone, damit der Reviewer nicht versehentlich das Shared-Skeleton
  // mutiert
  return JSON.parse(JSON.stringify(skel));
}
