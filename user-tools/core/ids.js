// Stabile Bezeichner. `slugify` und `disambigId` sind unverändert aus dem
// alten `domain/submission.js` übernommen — sie bestimmen mit, wie IDs im
// Wire-Format aussehen, und dürfen sich deshalb nicht ändern.
//
// `edgeKey` ersetzt die beiden divergenten Fassungen aus dem Altbestand
// (INCONSISTENCIES.md #1, FIXLIST A8): eine Variante, `String(x ?? "")`.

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

// Ungerichteter Kantenschlüssel — für Mengenvergleiche im Diff.
export function edgeKey(a, b) {
  const x = String(a ?? "");
  const y = String(b ?? "");
  return x <= y ? `${x}|${y}` : `${y}|${x}`;
}

// ID für ein neu ergänztes Attribut. Attribut-IDs müssen im Knotenraum
// eindeutig sein, und dasselbe Label kommt an mehreren Eigentümern vor
// ("name" an Kunde und an Fahrzeug) — deshalb der Eigentümer-Präfix.
export function attributeId(existingIds, ownerId, label) {
  return disambigId(existingIds, `${ownerId}_${slugify(label)}`);
}
