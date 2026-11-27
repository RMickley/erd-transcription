// erd_schlageter.v1 (Wire-Format) <-> Erfassungs-Zustand.
//
// Abgeleitet aus `domain/normalizer.js` des alten Dashboards, mit einer
// tragenden Änderung (Konzept 5.4): Beziehungen haben eine echte
// Teilnehmerliste statt `source`/`target`. Damit verschwindet der
// `extraEdges`-Sammeleimer als Modellbestandteil — und zwei Datenverluste
// des Altbestands verschwinden mit:
//
//   1. n-äre Beziehungen. Alt landete jeder Teilnehmer ab dem dritten in
//      `extraEdges`; wer den Eimer streicht, zerlegt die Beziehung.
//   2. Reflexive Beziehungen. `denormalizeStateToNx` hatte
//      `if (r.target && r.target !== r.source)` — bei "Mitarbeiter leitet
//      Mitarbeiter" fiel die zweite participates-Kante still weg.
//
// Kanten, die in keine der bekannten Formen passen (Attribut<->Attribut,
// Entity<->Entity direkt), gehen NICHT verloren: sie liegen als
// `orphanEdges` im Zustand, werden unverändert zurückgeschrieben und in der
// Oberfläche nicht gezeigt. Sie sind ein Datenbefund, keine Bedienfunktion.

import { slugify, disambigId, attributeId } from "./ids.js";

export const WIRE_SCHEMA = "erd_schlageter.v1";

// Zustände eines Musterlösungs-Elements (Konzept 6.3). "unsicher" ist
// bewusst kein vierter Zustand, sondern ein unabhängiges Kennzeichen.
export const OPEN = "open";
export const CONFIRMED = "confirmed";
export const DROPPED = "dropped";
export const STATUSES = [OPEN, CONFIRMED, DROPPED];

// Sortier-Rang der Knotentypen für die kanonische Ausgabe (Konzept 4.1).
export const TYPE_RANK = { entity: 0, relationship: 1, isa: 2, attribute: 3 };

export const CARD_ATOMS = ["", "1", "m", "n"];

// ---------------------------------------------------------------- lesen ---

// Endpoint-Kante -> interne Form. Die Reihenfolge der `endpoints` ist nicht
// semantisch; from/to werden über die Knotentypen bestimmt.
function classifyEdge(edge, typeById) {
  const eps = Array.isArray(edge?.endpoints) ? edge.endpoints : [];
  if (eps.length !== 2) return null;
  const a = eps[0]; const b = eps[1];
  const aT = a?.type ?? typeById.get(a?.id);
  const bT = b?.type ?? typeById.get(b?.id);
  const props = edge.properties || {};
  const card = Array.isArray(props.cardinality) ? props.cardinality : null;

  if (bT === "attribute" && (aT === "entity" || aT === "relationship")) {
    return { kind: "hasAttribute", owner: a.id, attr: b.id };
  }
  if (aT === "attribute" && (bT === "entity" || bT === "relationship")) {
    return { kind: "hasAttribute", owner: b.id, attr: a.id };
  }
  if (aT === "entity" && bT === "relationship") {
    return { kind: "participates", entity: a.id, rel: b.id, card };
  }
  if (aT === "relationship" && bT === "entity") {
    return { kind: "participates", entity: b.id, rel: a.id, card };
  }
  if ((aT === "entity" && bT === "isa") || (aT === "isa" && bT === "entity")) {
    return {
      kind: "isaMember",
      entity: aT === "entity" ? a.id : b.id,
      isa: aT === "isa" ? a.id : b.id,
      supertype: props.supertype === true,
    };
  }
  return null;  // -> orphanEdge, unverändert durchgereicht
}

// Eine Kardinalität pro Teilnehmer. Das Wire-Format trägt sie als
// zweistelliges Array, benutzt aber (wie schon `buildCard` im Altbestand)
// nur Index 0. Index 1 wird beim Schreiben leer gelassen.
function cardAtom(card) {
  return (card?.[0] || "").trim();
}

export function normalizeFromWire(wire, uid) {
  const wireNodes = Array.isArray(wire?.nodes) ? wire.nodes : [];
  const wireEdges = Array.isArray(wire?.edges) ? wire.edges : [];
  const typeById = new Map(wireNodes.map((n) => [n.id, n.type]));
  const byId = new Map(wireNodes.map((n) => [n.id, n]));

  const attrsByOwner = new Map();
  const partsByRel = new Map();
  const membersByIsa = new Map();
  const orphanEdges = [];

  for (const raw of wireEdges) {
    const e = classifyEdge(raw, typeById);
    if (!e) { orphanEdges.push(raw); continue; }

    if (e.kind === "hasAttribute") {
      const node = byId.get(e.attr);
      if (!node || node.type !== "attribute") { orphanEdges.push(raw); continue; }
      const list = attrsByOwner.get(e.owner) || [];
      list.push({ id: node.id, name: node.label || node.id, pk: node.key === "primary" });
      attrsByOwner.set(e.owner, list);
    } else if (e.kind === "participates") {
      const list = partsByRel.get(e.rel) || [];
      list.push({ entityId: e.entity, cardinality: cardAtom(e.card) });
      partsByRel.set(e.rel, list);
    } else if (e.kind === "isaMember") {
      const list = membersByIsa.get(e.isa) || [];
      list.push({ entityId: e.entity, supertype: e.supertype });
      membersByIsa.set(e.isa, list);
    }
  }

  const entities = wireNodes
    .filter((n) => n.type === "entity")
    .map((n) => ({
      id: n.id,
      kind: "entity",
      name: n.label || n.id,
      etype: n.weak === true ? "schwach" : "stark",
      attributes: attrsByOwner.get(n.id) || [],
      status: OPEN,
    }));

  const relationships = wireNodes
    .filter((n) => n.type === "relationship")
    .map((n) => ({
      id: n.id,
      kind: "relationship",
      name: n.label || n.id,
      participants: partsByRel.get(n.id) || [],   // 2..n, reflexiv erlaubt
      attributes: attrsByOwner.get(n.id) || [],
      status: OPEN,
    }));

  const isa = wireNodes
    .filter((n) => n.type === "isa")
    .map((n) => ({
      id: n.id,
      kind: "isa",
      name: n.label || "ISA",
      members: membersByIsa.get(n.id) || [],
      status: OPEN,
    }));

  return {
    uid: uid || null,
    entities,
    relationships,
    isa,
    orphanEdges,
    strokes: [],
  };
}

// -------------------------------------------------------------- schreiben ---

function emitEdge(idA, idB, props) {
  const edge = { endpoints: [{ id: idA }, { id: idB }] };
  const cleaned = {};
  if (Array.isArray(props?.cardinality)) {
    const c0 = props.cardinality[0] ?? "";
    const c1 = props.cardinality[1] ?? "";
    if (c0 || c1) cleaned.cardinality = [c0, c1];
  }
  if (props?.supertype === true) cleaned.supertype = true;
  if (Object.keys(cleaned).length) edge.properties = cleaned;
  return edge;
}

export const isLive = (item) => (item?.status || OPEN) !== DROPPED;

// Attribute haben keinen eigenen Dreier-Zustand — sie werden im Editor ihres
// Eigentümers gestrichen und wieder zurückgeholt. `dropped` ist das
// Gegenstück zu DROPPED auf Elementebene: das Attribut bleibt im Zustand
// stehen (sonst wäre das Zurückholen ein Neuanlegen und die ID aus der
// Musterlösung wäre weg), fällt aber aus der Ausgabe.
export const liveAttributes = (owner) => (owner?.attributes || []).filter((a) => !a.dropped);

// Zustand -> erd_schlageter.v1. Gestrichene Elemente fallen weg, samt aller
// Kanten, die auf sie zeigen — sonst entstünden Kanten ins Leere.
export function denormalizeToWire(state) {
  const nodes = [];
  const edges = [];
  const present = new Set();
  const push = (node) => { nodes.push(node); present.add(node.id); };

  const liveEntities = (state.entities || []).filter(isLive);
  const liveRels = (state.relationships || []).filter(isLive);
  const liveIsa = (state.isa || []).filter(isLive);

  for (const e of liveEntities) {
    const node = { id: e.id, type: "entity", label: e.name || "" };
    if (e.etype === "schwach") node.weak = true;
    push(node);
  }
  for (const r of liveRels) {
    push({ id: r.id, type: "relationship", label: r.name || "" });
  }
  for (const h of liveIsa) {
    push({ id: h.id, type: "isa", label: h.name || "ISA" });
  }

  const emitAttrs = (owner) => {
    for (const a of liveAttributes(owner)) {
      push({
        id: a.id, type: "attribute", label: a.name || "",
        key: a.pk ? "primary" : "none",
      });
      edges.push(emitEdge(owner.id, a.id));
    }
  };
  liveEntities.forEach(emitAttrs);
  liveRels.forEach(emitAttrs);

  for (const r of liveRels) {
    // Jeder Teilnehmer eine eigene Kante — auch der zweite auf dieselbe
    // Entität (reflexiv) und auch der dritte und vierte (n-är).
    for (const p of r.participants || []) {
      if (!p?.entityId || !present.has(p.entityId)) continue;
      edges.push(emitEdge(p.entityId, r.id, { cardinality: [p.cardinality || "", ""] }));
    }
  }

  for (const h of liveIsa) {
    for (const m of h.members || []) {
      if (!m?.entityId || !present.has(m.entityId)) continue;
      edges.push(emitEdge(m.entityId, h.id, m.supertype === true ? { supertype: true } : null));
    }
  }

  for (const raw of state.orphanEdges || []) {
    const eps = Array.isArray(raw?.endpoints) ? raw.endpoints : [];
    if (eps.length !== 2) continue;
    if (!present.has(eps[0]?.id) || !present.has(eps[1]?.id)) continue;
    edges.push(raw);
  }

  return { schema: WIRE_SCHEMA, graph: {}, nodes, edges };
}

// ------------------------------------------------------------- Zustands-API ---

export const allElements = (st) => [
  ...(st.entities || []), ...(st.relationships || []), ...(st.isa || []),
];

export const mapElements = (st, fn) => ({
  ...st,
  entities: (st.entities || []).map(fn),
  relationships: (st.relationships || []).map(fn),
  isa: (st.isa || []).map(fn),
});

export const setStatus = (st, id, status) =>
  mapElements(st, (i) => (i.id === id ? { ...i, status } : i));

export const patchElement = (st, id, patch) =>
  mapElements(st, (i) => (i.id === id ? { ...i, ...patch } : i));

export const dropElement = (st, id) => ({
  ...st,
  entities: (st.entities || []).filter((i) => i.id !== id),
  relationships: (st.relationships || []).filter((i) => i.id !== id),
  isa: (st.isa || []).filter((i) => i.id !== id),
});

// Nächstes offenes Element — überspringt das gerade aktive, damit
// Bestätigen/Streichen sofort eine andere Zeile aufklappt.
export function nextOpenId(st, currentId) {
  const cand = allElements(st)
    .find((i) => (i.status || OPEN) === OPEN && i.id !== currentId);
  return cand ? cand.id : null;
}

// Fortschritt (Konzept 7). Der Nenner zählt ausschließlich Elemente der
// Musterlösung — Ergänzungen stehen daneben und gehen nie ein, sonst könnte
// der Balken rückwärts laufen.
export function progress(st) {
  const all = allElements(st);
  const seeded = all.filter((i) => !i.added);
  const decided = seeded.filter((i) => (i.status || OPEN) !== OPEN);
  return {
    total: seeded.length,
    decided: decided.length,
    added: all.filter((i) => i.added).length,
    uncertain: all.filter((i) => i.uncertain).length,
    complete: seeded.length > 0 && decided.length === seeded.length,
  };
}

// Ein neues Element ergänzen. Die ID entsteht aus dem Namen; endgültig
// festgelegt wird sie erst beim Abschließen (siehe canonical.js), damit ein
// späteres Umbenennen nicht zu einer irreführenden ID einfriert.
export function addElement(st, kind, name, extras = {}) {
  const used = new Set(usedIds(st));
  const id = disambigId(used, slugify(name));
  const base = { id, name: name || id, status: CONFIRMED, added: true };
  if (kind === "entity") {
    return { ...st, entities: [...st.entities, { ...base, kind, etype: "stark", attributes: [], ...extras }] };
  }
  if (kind === "relationship") {
    return { ...st, relationships: [...st.relationships, { ...base, kind, participants: [], attributes: [], ...extras }] };
  }
  if (kind === "isa") {
    return { ...st, isa: [...st.isa, { ...base, kind, name: name || "ISA", members: [], ...extras }] };
  }
  return st;
}

export function addAttribute(st, ownerId, label, pk = false) {
  const used = new Set(usedIds(st));
  const id = attributeId(used, ownerId, label);
  const add = (o) => (o.id === ownerId
    ? { ...o, attributes: [...(o.attributes || []), { id, name: label, pk, added: true }] }
    : o);
  return { ...st, entities: st.entities.map(add), relationships: st.relationships.map(add) };
}

export function usedIds(st) {
  const out = [];
  for (const e of st.entities || []) { out.push(e.id); for (const a of e.attributes || []) out.push(a.id); }
  for (const r of st.relationships || []) { out.push(r.id); for (const a of r.attributes || []) out.push(a.id); }
  for (const h of st.isa || []) out.push(h.id);
  return out;
}

// Kardinalitäts-String einer Beziehung ("n:m", "1:n:n" bei n-är) — die
// Anzeigeform und die Form, in der das Diff Änderungen protokolliert.
export function cardString(rel) {
  const atoms = (rel.participants || []).map((p) => (p.cardinality || "").trim());
  while (atoms.length && !atoms[atoms.length - 1]) atoms.pop();
  return atoms.length ? atoms.join(":") : "";
}

// ------------------------------------------------------- Editor (Etappe 3) ---
// Reine Zustandsübergänge für den Inline-Editor. Ohne DOM, ohne React —
// damit sie sich wie der Rest von core/ testen lassen, ohne Browser.

export const findElement = (st, id) => allElements(st).find((i) => i.id === id) || null;

// Bewegung durch die Liste (J/K bzw. ↓/↑, Konzept 6.2). Läuft über ALLE
// Elemente, nicht nur die offenen — sonst käme man an eine bereits
// entschiedene Zeile nicht zurück. Kein Umlauf am Ende: das Anschlagen ist
// die Rückmeldung "hier ist Schluss".
export function neighbourId(st, currentId, dir = 1) {
  const list = allElements(st);
  if (!list.length) return null;
  const at = list.findIndex((i) => i.id === currentId);
  if (at < 0) return list[0].id;
  const next = at + (dir >= 0 ? 1 : -1);
  if (next < 0 || next >= list.length) return currentId;
  return list[next].id;
}

// Bestätigen/Streichen springen dagegen auf das nächste OFFENE Element
// (`nextOpenId`); ist keines mehr offen, bleibt der Fokus stehen.
export const advanceId = (st, currentId) => nextOpenId(st, currentId) || currentId;

export function patchAttribute(st, ownerId, attrId, patch) {
  const fix = (o) => (o.id !== ownerId ? o : {
    ...o,
    attributes: (o.attributes || []).map((a) => (a.id === attrId ? { ...a, ...patch } : a)),
  });
  return { ...st, entities: st.entities.map(fix), relationships: st.relationships.map(fix) };
}

// Streichen und Zurückholen sind dieselbe Aktion. Ein ergänztes Attribut,
// das gestrichen wird, verschwindet ganz — es hat kein Gegenstück in der
// Musterlösung, das man aufheben müsste.
export function toggleAttributeDropped(st, ownerId, attrId) {
  const owner = allElements(st).find((i) => i.id === ownerId);
  const attr = (owner?.attributes || []).find((a) => a.id === attrId);
  if (!attr) return st;
  if (attr.added && !attr.dropped) return removeAttribute(st, ownerId, attrId);
  return patchAttribute(st, ownerId, attrId, { dropped: !attr.dropped });
}

export function removeAttribute(st, ownerId, attrId) {
  const fix = (o) => (o.id !== ownerId ? o : {
    ...o, attributes: (o.attributes || []).filter((a) => a.id !== attrId),
  });
  return { ...st, entities: st.entities.map(fix), relationships: st.relationships.map(fix) };
}

// Teilnehmer einer Beziehung (Konzept 5.4). Die Liste ist 2..n lang, ein
// Eintrag darf zweimal dieselbe Entität nennen (reflexiv).
const mapRel = (st, relId, fn) => ({
  ...st, relationships: st.relationships.map((r) => (r.id === relId ? fn(r) : r)),
});

export const addParticipant = (st, relId, entityId = "", cardinality = "") =>
  mapRel(st, relId, (r) => ({ ...r, participants: [...(r.participants || []), { entityId, cardinality }] }));

export const patchParticipant = (st, relId, index, patch) =>
  mapRel(st, relId, (r) => ({
    ...r, participants: (r.participants || []).map((p, i) => (i === index ? { ...p, ...patch } : p)),
  }));

export const removeParticipant = (st, relId, index) =>
  mapRel(st, relId, (r) => ({ ...r, participants: (r.participants || []).filter((_, i) => i !== index) }));

// ISA-Mitglieder. `supertype` unterscheidet Ober- von Untertyp; genau ein
// Obertyp ist die Regel, erzwungen wird sie hier nicht (das wäre eine
// inhaltliche Prüfung, und die gehört ins Hauptrepo).
const mapIsa = (st, isaId, fn) => ({
  ...st, isa: st.isa.map((h) => (h.id === isaId ? fn(h) : h)),
});

export const addIsaMember = (st, isaId, entityId = "", supertype = false) =>
  mapIsa(st, isaId, (h) => ({ ...h, members: [...(h.members || []), { entityId, supertype }] }));

export const patchIsaMember = (st, isaId, index, patch) =>
  mapIsa(st, isaId, (h) => ({
    ...h, members: (h.members || []).map((m, i) => (i === index ? { ...m, ...patch } : m)),
  }));

export const removeIsaMember = (st, isaId, index) =>
  mapIsa(st, isaId, (h) => ({ ...h, members: (h.members || []).filter((_, i) => i !== index) }));

// Markierungsspur je Element (Konzept 5.1). Die Striche liegen am Zustand,
// nicht am Bild — deshalb überleben sie das Zoomen und werden mit dem
// Entwurf gespeichert.
export const addStroke = (st, stroke) => ({ ...st, strokes: [...(st.strokes || []), stroke] });

export const removeStrokes = (st, ids) => {
  const gone = new Set(ids);
  return { ...st, strokes: (st.strokes || []).filter((s) => !gone.has(s.id)) };
};
