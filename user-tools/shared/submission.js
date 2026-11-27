// Reine Submission-Logik: State-Transforms, Ableitungen und
// Manifest-Serialisierung. Kein React, kein JSX, keine Styles --
// von View UND Hook gemeinsam genutzt.

// Status-Reihenfolge fuer den Dot-Toggle. open -> checked -> removed -> open.
export const STATUS_CYCLE = { open: "checked", checked: "removed", removed: "open" };

// Workflow-Status-Werte. STATUS_CHOICES sind die Radio-Optionen der vier
// Check-Views (offen / in_Arbeit / geblockt) -- "greenlit" ist BEWUSST nicht
// dabei: greenlit wird ausschliesslich ueber den Greenlight-Button gesetzt,
// der zusaetzlich Confetti feuert. ALL_STATUSES enthaelt zusaetzlich
// "greenlit" und wird zum Validieren restaurierter Manifest-Eintraege benutzt.
export const STATUS_CHOICES = ["offen", "in_Arbeit", "geblockt"];
export const ALL_STATUSES = [...STATUS_CHOICES, "greenlit"];

// Kardinalitaeten fuer den Inline-Editor. CARDS = kombinierte Werte fuer
// relationship.card (ein String, "n:m" / "1:n" / ...). CARD_ATOMS = einzelne
// Werte fuer die zweigeteilten Inputs der extraEdges-Kanten. Listen identisch
// zur jsx-Vorlage, damit das Vokabular ueber beide Dashboards einheitlich
// bleibt.
export const CARDS = ["n:m", "m:n", "1:n", "n:1", "1:m", "m:1", "1", "m", "n"];

export const CARD_ATOMS = ["", "1", "m", "n"];

// Flachliste aller adressierbaren Knoten (fuer Edge-Picker).
export function allNodeRefs(st) {
  const out = [];
  for (const e of st.entities) {
    if (e.status === "removed") continue;
    out.push({ id: e.id, name: e.name || "(unbenannt)", type: "entity" });
    for (const a of e.attributes || []) {
      out.push({ id: a.id, name: a.name || "(unbenannt)", type: "attribute", parent: e.name });
    }
  }
  for (const r of st.relationships) {
    if (r.status === "removed") continue;
    out.push({ id: r.id, name: r.name || "(unbenannt)", type: "relationship" });
    for (const a of r.attributes || []) {
      out.push({ id: a.id, name: a.name || "(unbenannt)", type: "attribute", parent: r.name });
    }
  }
  for (const h of st.isa) {
    if (h.status === "removed") continue;
    out.push({ id: h.id, name: h.label || "ISA", type: "isa" });
  }
  return out;
}

export function nodeRefLabel(st, id) {
  const ref = allNodeRefs(st).find((n) => n.id === id);
  if (!ref) return id || "?";
  return ref.parent ? `${ref.parent}.${ref.name}` : ref.name;
}

export function entName(st, id) {
  const e = st.entities.find((x) => x.id === id);
  return e ? e.name : "?";
}

// ISA-Chip-Label: "Sup1, Sup2 → Sub1, Sub2" -- aus den Member-Referenzen
// aufgeloest. Leerer Slot oder unbekannte Entity wird als "?" angezeigt, damit
// Drift sofort sichtbar ist (und nicht im Edit-Modus untergeht).
export function isaChipLabel(st, h) {
  const members = h.members || [];
  if (!members.length) return "(noch keine Mitglieder)";
  const nameOf = (m) => {
    if (!m.entityId) return "?";
    const e = st.entities.find((x) => x.id === m.entityId);
    return e ? (e.name || "(unbenannt)") : "?";
  };
  const sup = members.filter((m) => m.supertype).map(nameOf);
  const sub = members.filter((m) => !m.supertype).map(nameOf);
  const supText = sup.length ? sup.join(", ") : "(kein Supertyp)";
  const subText = sub.length ? sub.join(", ") : "(keine Subtypen)";
  return `${supText} → ${subText}`;
}

export const mapAll = (st, fn) => ({
  ...st,
  entities: st.entities.map(fn),
  relationships: st.relationships.map(fn),
  isa: st.isa.map(fn),
  extraEdges: (st.extraEdges || []).map(fn),
});

export const setItemStatus = (st, id, status) =>
  mapAll(st, (i) => (i.id === id ? { ...i, status } : i));

export const patchItem = (st, id, patch) =>
  mapAll(st, (i) => (i.id === id ? { ...i, ...patch } : i));

export const dropItem = (st, id) => ({
  ...st,
  entities: st.entities.filter((i) => i.id !== id),
  relationships: st.relationships.filter((i) => i.id !== id),
  isa: st.isa.filter((i) => i.id !== id),
  extraEdges: (st.extraEdges || []).filter((i) => i.id !== id),
});

// Naechste offene Zeile -- skip die gerade aktive (auch wenn sie noch open ist),
// damit Bestaetigen/Entfernen der aktiven Zeile sofort eine andere aufklappt.
export function nextOpenId(st, currentId) {
  const all = [
    ...st.entities, ...st.relationships, ...st.isa, ...(st.extraEdges || []),
  ];
  const cand = all.find((i) => (i.status || "open") === "open" && i.id !== currentId);
  return cand ? cand.id : null;
}

// Workflow-Verification aus dem UI-State zusammenbauen -- dieselbe Form, die
// das submission_check_manifest pro UID erwartet. Wird sowohl beim "Speichern"
// (damit strokes/verification persistiert sind) als auch beim Status-Wechsel
// benutzt; eine zentrale Quelle vermeidet Drift zwischen den beiden Wegen.
export function buildVerification(state) {
  const all = [
    ...state.entities, ...state.relationships, ...state.isa,
    ...(state.extraEdges || []),
  ];
  return {
    checked_ids: all
      .filter((i) => i.status === "checked" && !i.added).map((i) => i.id),
    removed_ids: all
      .filter((i) => i.status === "removed").map((i) => i.id),
    added_items: all.filter((i) => i.added).map((i) => {
      const base = { id: i.id, kind: i.kind, name: i.name };
      if (i.kind === "entity") return { ...base, etype: i.etype, attributes: i.attributes };
      if (i.kind === "relationship") return { ...base, source: i.source, target: i.target, card: i.card, attributes: i.attributes || [] };
      if (i.kind === "isa") return { id: i.id, kind: i.kind, label: i.label || "ISA", members: i.members || [] };
      if (i.kind === "edge") return { id: i.id, kind: i.kind, from: i.from, to: i.to, cardinality: i.cardinality || ["", ""] };
      return base;
    }),
    image_checked: !!state.imageChecked,
    strokes: state.strokes || [],
  };
}

export function buildManifestEntry(state, statusOverride) {
  return {
    status: statusOverride || state.status || "offen",
    verification: buildVerification(state),
  };
}

// Provenance-Notiz fuer aus der Musterloesung vorbelegte Einsendungen. Landet
// im kommentar-Feld von meta.json (nicht im Manifest -- das traegt nur
// Workflow) und ist damit vom Reviewer editier- und loeschbar. Idempotent:
// ein zweiter Seed haengt keine zweite Zeile an.
export const SEED_NOTE = "aus Musterlösung geseedet";

export function appendSeedNote(kommentar, day = new Date().toISOString().slice(0, 10)) {
  const text = (kommentar || "").trim();
  if (text.includes(SEED_NOTE)) return kommentar || "";
  const note = `${SEED_NOTE} (${day})`;
  return text ? `${text}\n${note}` : note;
}

export function kindLabel(item) {
  if (item.kind === "entity") return item.etype === "schwach" ? "schwache Entität" : "Entität";
  if (item.kind === "relationship") return "Beziehung";
  if (item.kind === "isa") return "ISA";
  if (item.kind === "edge") return "Verbindung";
  return item.kind || "?";
}

export function slugify(name) {
  return (name || "")
    .toLowerCase()
    .replace(/[äÄ]/g, "ae").replace(/[öÖ]/g, "oe")
    .replace(/[üÜ]/g, "ue").replace(/[ß]/g, "ss")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "n";
}

export function disambigId(existingIds, base) {
  if (!existingIds.has(base)) return base;
  let i = 2;
  while (existingIds.has(`${base}_${i}`)) i++;
  return `${base}_${i}`;
}
