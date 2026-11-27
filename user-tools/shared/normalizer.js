import { ALL_STATUSES } from "./submission.js";

// submission.json (erd_schlageter.v1, endpoints-form) <-> UI-State (hierarchisch).
// Im Vergleich zum jsx-Original ist der erd_v1-Pfad entfernt: 06-jsoned ist
// immer das neue Wire-Format ({nodes, edges:[{endpoints,properties}]}), ein
// Dispatcher waere reines tote Vergabelung.
//
// extraEdges: UI-Bucket fuer Kanten, die nicht in das hierarchische Schema
// passen (Attribut<->Attribut, direkte Entity<->Entity, hasAttribute mit
// ungewoehnlichem Owner). Ternaere Relationen werden hier NICHT mehr als
// Sonderfall geparkt -- jede participates-Kante ueber 2 hinaus ist eine ganz
// normale Endpoint-Kante. Die hierarchische UI zeigt nur die ersten zwei
// Participants pro Relationship; ueberzaehlige landen in extraEdges, damit der
// Reviewer sie sieht. Beim Denormalisieren werden sie unverandert
// zurueckgespiegelt.

function trimTrailingEmpties(arr) {
  const out = arr.slice();
  while (out.length && (out[out.length - 1] === "" || out[out.length - 1] == null)) {
    out.pop();
  }
  return out;
}

function buildCard(participates) {
  const firsts = participates.map((e) => (e.cardinality?.[0] || "").trim());
  const kept = trimTrailingEmpties(firsts);
  if (!kept.length) return "n:m";
  return kept.join(":");
}

// Endpoint-Edge -> pseudo-Edge mit kind/from/to, damit die hierarchische
// Klassifikation in einem Schritt laufen kann. Reihenfolge der endpoints ist
// nicht semantisch; from/to werden ueber die Typen bestimmt:
//   - hasAttribute: owner = entity/relationship, target = attribute
//   - participates: from = entity, to = relationship
//   - isaSuper/Sub: anhand properties.supertype, entity-Seite bestimmt
function edgeToInternal(edge, typeById) {
  const eps = Array.isArray(edge?.endpoints) ? edge.endpoints : [];
  if (eps.length !== 2) return null;
  const a = eps[0]; const b = eps[1];
  const aT = a?.type ?? typeById.get(a?.id);
  const bT = b?.type ?? typeById.get(b?.id);
  const props = edge.properties || {};
  const card = props.cardinality;

  if (bT === "attribute" && (aT === "entity" || aT === "relationship")) {
    return { kind: "hasAttribute", from: a.id, to: b.id };
  }
  if (aT === "attribute" && (bT === "entity" || bT === "relationship")) {
    return { kind: "hasAttribute", from: b.id, to: a.id };
  }
  if (aT === "entity" && bT === "relationship") {
    return { kind: "participates", from: a.id, to: b.id, cardinality: card };
  }
  if (aT === "relationship" && bT === "entity") {
    return { kind: "participates", from: b.id, to: a.id, cardinality: card };
  }
  if ((aT === "entity" && bT === "isa") || (aT === "isa" && bT === "entity")) {
    const entityId = aT === "entity" ? a.id : b.id;
    const isaId    = aT === "isa"    ? a.id : b.id;
    if (props.supertype === true) return { kind: "isaSuper", from: entityId, to: isaId };
    return { kind: "isaSub", from: isaId, to: entityId };
  }
  return { from: a.id, to: b.id, cardinality: card };
}

export function normalizeFromNxV1(sub, uid) {
  const nxNodes = Array.isArray(sub?.nodes) ? sub.nodes : [];
  const nxEdges = Array.isArray(sub?.edges) ? sub.edges : [];
  const typeById = new Map(nxNodes.map((n) => [n.id, n.type]));

  const nodes = nxNodes.map((n) => ({ ...n }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = nxEdges
    .map((e) => edgeToInternal(e, typeById))
    .filter(Boolean);

  const entityIds = new Set(nodes.filter((n) => n.type === "entity").map((n) => n.id));
  const relIds    = new Set(nodes.filter((n) => n.type === "relationship").map((n) => n.id));
  const isaIds    = new Set(nodes.filter((n) => n.type === "isa").map((n) => n.id));

  const consumed = new Set();

  const attrsByOwner = new Map();
  edges.forEach((e, idx) => {
    if (e.kind !== "hasAttribute") return;
    const attr = byId.get(e.to);
    if (!attr || attr.type !== "attribute") return;
    if (!entityIds.has(e.from) && !relIds.has(e.from)) return;
    consumed.add(idx);
    const list = attrsByOwner.get(e.from) || [];
    list.push({
      id: attr.id,
      name: attr.label || attr.id,
      pk: attr.key === "primary",
    });
    attrsByOwner.set(e.from, list);
  });

  // participates -> partsByRel. Erste zwei pro Relation gehen in source/target
  // des hierarchischen UI-Models; ab der dritten landet die Kante als
  // extraEdge, damit n-aere Relationen sichtbar bleiben.
  const partsByRel = new Map();
  edges.forEach((e, idx) => {
    if (e.kind !== "participates") return;
    if (!relIds.has(e.to)) return;
    const arr = partsByRel.get(e.to) || [];
    arr.push({ idx, from: e.from, cardinality: e.cardinality });
    partsByRel.set(e.to, arr);
  });
  for (const arr of partsByRel.values()) {
    arr.slice(0, 2).forEach((p) => consumed.add(p.idx));
  }

  edges.forEach((e, idx) => {
    if (e.kind === "isaSuper" && isaIds.has(e.to)) consumed.add(idx);
    else if (e.kind === "isaSub" && isaIds.has(e.from)) consumed.add(idx);
  });

  const entities = nodes
    .filter((n) => n.type === "entity")
    .map((n) => ({
      id: n.id,
      kind: "entity",
      name: n.label || n.id,
      etype: n.weak === true ? "schwach" : "stark",
      status: "open",
      attributes: attrsByOwner.get(n.id) || [],
    }));

  const relationships = nodes
    .filter((n) => n.type === "relationship")
    .map((n) => {
      const parts = partsByRel.get(n.id) || [];
      const source = parts[0]?.from || "";
      const target = parts[1]?.from || source;
      const partEdges = parts.slice(0, 2).map((p) => ({ cardinality: p.cardinality }));
      return {
        id: n.id,
        kind: "relationship",
        name: n.label || n.id,
        source,
        target,
        card: buildCard(partEdges),
        status: "open",
        attributes: attrsByOwner.get(n.id) || [],
      };
    });

  // ISA-State haelt eine flache Members-Liste: jedes Mitglied ist eine Entity
  // (entityId, ID-stabil) plus optionalem supertype-Flag. Damit ist die UI
  // schema-konform 1:1 zu den Wire-Kanten -- jede isa<->entity-Edge wird ein
  // member-Eintrag, mehr nicht. Label bleibt frei (Default "ISA"), wird nicht
  // aus dem Supertyp-Namen rekonstruiert.
  const isa = nodes
    .filter((n) => n.type === "isa")
    .map((n) => {
      const members = [];
      edges.forEach((e) => {
        if (e.kind !== "isaSuper" && e.kind !== "isaSub") return;
        const isaId = e.kind === "isaSuper" ? e.to : e.from;
        const entityId = e.kind === "isaSuper" ? e.from : e.to;
        if (isaId !== n.id) return;
        members.push({ entityId, supertype: e.kind === "isaSuper" });
      });
      return {
        id: n.id,
        kind: "isa",
        label: n.label || "ISA",
        members,
        status: "open",
      };
    });

  const extraEdges = edges
    .map((e, idx) => ({ e, idx }))
    .filter(({ idx }) => !consumed.has(idx))
    .map(({ e }, i) => {
      const card = Array.isArray(e.cardinality) ? e.cardinality : [];
      return {
        id: `extra_${i + 1}`,
        kind: "edge",
        from: e.from,
        to: e.to,
        cardinality: [card[0] || "", card[1] || ""],
        status: "open",
      };
    });

  return {
    id: uid,
    imageChecked: false,
    status: "offen",
    entities,
    relationships,
    isa,
    extraEdges,
    notation: "Chen",
    ausschlusskriterien: "",
    notationsabweichungen: "",
    einsendungsqualitaet: [],
    einsendungsqualitaet_text: "",
    fehlerklassen: [],
    fehlerklassen_text: "",
    fehlerklassen_punkte: {},
    fehlerklassen_haeufigkeit: {},
    kommentar: "",
    strokes: [],
  };
}

// Legt einen gespeicherten Manifest-Eintrag auf den frischen Normalisierungs-
// State drauf -- notation/Workflow/checked/removed/added/image_checked werden
// uebernommen. activeId wird hier nicht gesetzt; die App haelt sie separat.
export function applyManifest(state, entry) {
  if (!entry) return state;
  const v = entry.verification || {};
  const checked = new Set(v.checked_ids || []);
  const removed = new Set(v.removed_ids || []);
  const setStatus = (i) => {
    if (removed.has(i.id)) return { ...i, status: "removed" };
    if (checked.has(i.id)) return { ...i, status: "checked" };
    return i;
  };
  const restoredStatus = ALL_STATUSES.includes(entry.status)
    ? entry.status
    : (entry.greenlit_at ? "greenlit" : state.status || "offen");
  const next = {
    ...state,
    imageChecked: !!v.image_checked,
    status: restoredStatus,
    entities: state.entities.map(setStatus),
    relationships: state.relationships.map(setStatus),
    isa: state.isa.map(setStatus),
    extraEdges: (state.extraEdges || []).map(setStatus),
    strokes: Array.isArray(v.strokes) ? v.strokes : (state.strokes || []),
  };
  for (const item of v.added_items || []) {
    const withId = {
      ...item,
      id: item.id || "restored_" + Math.random().toString(36).slice(2),
      added: true,
      status: "checked",
    };
    if (item.kind === "entity") next.entities.push({ attributes: [], etype: "stark", ...withId });
    else if (item.kind === "relationship") next.relationships.push({ attributes: [], ...withId });
    else if (item.kind === "isa") next.isa.push({ members: [], label: "ISA", ...withId });
    else if (item.kind === "edge") next.extraEdges.push({ cardinality: ["", ""], ...withId });
  }
  return next;
}

// Erste noch offene Zeile -- als initialer aktiver Eintrag, wenn die App
// frisch oeffnet. Null, wenn alles abgehakt/entfernt ist.
export function firstOpenId(state) {
  const lists = [state.entities, state.relationships, state.isa, state.extraEdges || []];
  for (const list of lists) {
    for (const item of list) {
      if (item.status === "open") return item.id;
    }
  }
  return null;
}

// Endpoint-Edge schreiben: {endpoints:[{id},{id}], properties?:{...}}.
// Der Knotentyp lebt am Knoten, nicht am Endpoint -- Endpoints tragen nur
// die ID. properties wird weggelassen, wenn weder cardinality noch supertype
// gesetzt sind, damit Attribut-/Subtyp-Edges schlank bleiben (entspricht der
// Form, die step6 in 06-jsoned schreibt).
function emitEdge(idA, idB, props) {
  const edge = {
    endpoints: [{ id: idA }, { id: idB }],
  };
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

// State -> erd_schlageter.v1 ({schema, graph:{}, nodes, edges:[...]}).
// Wird vom Save-Pfad und vom Validate-Endpoint erwartet. removed-Items werden
// weggelassen, added-Items voll mit eingebaut.
export function denormalizeStateToNx(state) {
  const nodes = [];
  const edges = [];
  const typeById = new Map();
  const registerNode = (node) => {
    nodes.push(node);
    typeById.set(node.id, node.type);
  };

  for (const e of state.entities) {
    if (e.status === "removed") continue;
    const node = { id: e.id, type: "entity", label: e.name || "" };
    if (e.etype === "schwach") node.weak = true;
    registerNode(node);
    for (const a of e.attributes || []) {
      registerNode({ id: a.id, type: "attribute", label: a.name || "",
                     key: a.pk ? "primary" : "none" });
      edges.push(emitEdge(e.id, a.id));
    }
  }
  for (const r of state.relationships) {
    if (r.status === "removed") continue;
    registerNode({ id: r.id, type: "relationship", label: r.name || "" });
    const parts = (r.card || "").split(":");
    const cSrc = parts[0] || "";
    const cTgt = parts[1] || "";
    if (r.source) {
      edges.push(emitEdge(r.source, r.id, { cardinality: [cSrc, ""] }));
    }
    if (r.target && r.target !== r.source) {
      edges.push(emitEdge(r.target, r.id, { cardinality: [cTgt, ""] }));
    }
    for (const a of r.attributes || []) {
      registerNode({ id: a.id, type: "attribute", label: a.name || "",
                     key: a.pk ? "primary" : "none" });
      edges.push(emitEdge(r.id, a.id));
    }
  }
  for (const h of state.isa) {
    if (h.status === "removed") continue;
    registerNode({ id: h.id, type: "isa", label: h.label || "ISA" });
    // Members emittieren als isa<->entity-Edges. Schema akzeptiert beide
    // Richtungen via matching_edge_rules; wir emittieren konsistent
    // [entity, isa]. Supertype landet als properties.supertype=true; explizit
    // false wird weggelassen (Schema-Default).
    for (const m of h.members || []) {
      if (!m || !m.entityId) continue;
      if (typeById.get(m.entityId) !== "entity") continue;
      const props = m.supertype === true ? { supertype: true } : null;
      edges.push(emitEdge(m.entityId, h.id, props));
    }
  }
  for (const ed of state.extraEdges || []) {
    if (ed.status === "removed") continue;
    if (!typeById.has(ed.from) || !typeById.has(ed.to)) continue;
    const c0 = ed.cardinality?.[0] || "";
    const c1 = ed.cardinality?.[1] || "";
    const props = (c0 || c1) ? { cardinality: [c0, c1] } : null;
    edges.push(emitEdge(ed.from, ed.to, props));
  }
  return { schema: "erd_schlageter.v1", graph: {}, nodes, edges };
}

// Dev-Smoke-Hook fuer DevTools.
if (typeof window !== "undefined" && import.meta.env?.DEV) {
  window.__norm = { normalizeFromNxV1, denormalizeStateToNx, applyManifest, firstOpenId };
}
