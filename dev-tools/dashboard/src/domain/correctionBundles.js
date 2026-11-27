// Gruppiert flache correction-ops in Sinneinheiten fuer den Chip-Stack.
// Bundle-Typen:
//   * isa-add     -- add(isa-node) + N add(edge) wo ein Endpoint die isa-Node ist
//   * entity-add  -- add(entity) + alle add(attribute) die per add(edge) an die
//                    Entity haengen + die zugehoerigen add(edge)
//   * rel-add     -- add(relationship) + N add(edge) wo ein Endpoint die rel-Node ist
//   * attr-add    -- add(attribute) + add(edge) zu einem nicht im selben Bundle
//                    angelegten Owner (typisch: Owner existiert schon in submission)
//   * lone        -- alle restlichen Ops einzeln (modify, remove, freie add-edge, ...)
//
// Reihenfolge der Bundles = anchorIdx (= kleinster Op-Index in der Sinneinheit),
// d.h. die Reihenfolge im correction.json bleibt im Chip-Stack erhalten.

export function buildBundles(ops) {
  const used = new Set();
  const bundles = [];

  const isAddEdgeBetween = (op, a, b) =>
    op?.op === "add" && Array.isArray(op.endpoints) &&
    ((op.endpoints[0] === a && op.endpoints[1] === b) ||
     (op.endpoints[1] === a && op.endpoints[0] === b));

  // 1. ISA-Connections
  ops.forEach((op, i) => {
    if (used.has(i)) return;
    if (op?.op !== "add" || op?.type !== "isa" || !op.id) return;
    const isaId = op.id;
    const claimed = new Set([i]);
    const members = [];
    ops.forEach((op2, j) => {
      if (claimed.has(j) || used.has(j)) return;
      if (op2?.op !== "add" || !Array.isArray(op2.endpoints)) return;
      const [a, b] = op2.endpoints;
      if (a !== isaId && b !== isaId) return;
      claimed.add(j);
      const other = a === isaId ? b : a;
      members.push({
        opIdx: j,
        memberId: other,
        supertype: !!op2.properties?.supertype,
      });
    });
    claimed.forEach((k) => used.add(k));
    bundles.push({
      kind: "isa-add",
      anchorIdx: i,
      opIndices: [...claimed].sort((x, y) => x - y),
      isaId,
      isaLabel: op.properties?.label || "ISA",
      members,
    });
  });

  // 2. Entity-Bundles
  ops.forEach((op, i) => {
    if (used.has(i)) return;
    if (op?.op !== "add" || op?.type !== "entity" || !op.id) return;
    const entityId = op.id;
    const claimed = new Set([i]);
    const attrs = [];
    ops.forEach((op2, j) => {
      if (claimed.has(j) || used.has(j)) return;
      if (op2?.op !== "add" || op2?.type !== "attribute" || !op2.id) return;
      const edgeIdx = ops.findIndex((op3, k) =>
        !used.has(k) && !claimed.has(k) && isAddEdgeBetween(op3, entityId, op2.id)
      );
      if (edgeIdx < 0) return;
      claimed.add(j);
      claimed.add(edgeIdx);
      attrs.push({
        opIdx: j,
        edgeOpIdx: edgeIdx,
        attrId: op2.id,
        attrLabel: op2.properties?.label || op2.id,
        pk: op2.properties?.key === "primary",
      });
    });
    claimed.forEach((k) => used.add(k));
    bundles.push({
      kind: "entity-add",
      anchorIdx: i,
      opIndices: [...claimed].sort((x, y) => x - y),
      entityId,
      entityLabel: op.properties?.label || entityId,
      weak: !!op.properties?.weak,
      attrs,
    });
  });

  // 3. Relationship-Bundles
  ops.forEach((op, i) => {
    if (used.has(i)) return;
    if (op?.op !== "add" || op?.type !== "relationship" || !op.id) return;
    const relId = op.id;
    const claimed = new Set([i]);
    const endpoints = [];
    ops.forEach((op2, j) => {
      if (claimed.has(j) || used.has(j)) return;
      if (op2?.op !== "add" || !Array.isArray(op2.endpoints)) return;
      const [a, b] = op2.endpoints;
      if (a !== relId && b !== relId) return;
      claimed.add(j);
      const other = a === relId ? b : a;
      endpoints.push({
        opIdx: j,
        entityId: other,
        cardinality: op2.properties?.cardinality || null,
      });
    });
    claimed.forEach((k) => used.add(k));
    bundles.push({
      kind: "rel-add",
      anchorIdx: i,
      opIndices: [...claimed].sort((x, y) => x - y),
      relId,
      relLabel: op.properties?.label || relId,
      endpoints,
    });
  });

  // 4. Standalone attribute-add (Attribut an existierenden Owner)
  ops.forEach((op, i) => {
    if (used.has(i)) return;
    if (op?.op !== "add" || op?.type !== "attribute" || !op.id) return;
    const attrId = op.id;
    const edgeIdx = ops.findIndex((op2, j) =>
      !used.has(j) && j !== i && op2?.op === "add" &&
      Array.isArray(op2.endpoints) &&
      (op2.endpoints[0] === attrId || op2.endpoints[1] === attrId)
    );
    if (edgeIdx < 0) return; // bleibt lone
    const edgeOp = ops[edgeIdx];
    const ownerId = edgeOp.endpoints[0] === attrId
      ? edgeOp.endpoints[1] : edgeOp.endpoints[0];
    const indices = [i, edgeIdx].sort((x, y) => x - y);
    indices.forEach((k) => used.add(k));
    bundles.push({
      kind: "attr-add",
      anchorIdx: indices[0],
      opIndices: indices,
      attrId,
      attrLabel: op.properties?.label || attrId,
      pk: op.properties?.key === "primary",
      ownerId,
    });
  });

  // 5. Lone-Bundles fuer alles Uebrige (Original-Reihenfolge)
  ops.forEach((op, i) => {
    if (used.has(i)) return;
    used.add(i);
    bundles.push({
      kind: "lone",
      anchorIdx: i,
      opIndices: [i],
      op,
    });
  });

  bundles.sort((a, b) => a.anchorIdx - b.anchorIdx);
  return bundles;
}

// Aggregierter checked/dirty-Zustand pro Bundle. checked = alle zugehoerigen
// Op-Hashes sind im checked_ops-Set; dirty = mindestens ein Hash ist neu
// gegenueber initialHashes (= seit dem Laden geaendert oder hinzugefuegt).
export function bundleStatus(bundle, opHashes, checkedSet, initialHashes) {
  if (!bundle.opIndices.length) return { checked: false, dirty: false };
  let allChecked = true;
  let anyDirty = false;
  for (const idx of bundle.opIndices) {
    const h = opHashes[idx];
    if (!h || !checkedSet.has(h)) allChecked = false;
    if (h && initialHashes.size > 0 && !initialHashes.has(h)) anyDirty = true;
  }
  return { checked: allChecked, dirty: anyDirty };
}
