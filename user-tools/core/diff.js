// diff.json — die Korrektur (Konzept 4.2).
//
// Endstand gegen Musterlösung. Das ist faktisch das Ergebnis der Erfassung
// und der Grund, warum die Erfassung von der Musterlösung ausgeht: die
// Abweichungen fallen nebenbei an, statt hinterher berechnet werden zu
// müssen.
//
// Erweiterungen gegenüber dem Beispiel im Konzept: `participants` (die
// Teilnehmer einer n-ären Beziehung können sich ändern, nicht nur ihre
// Kardinalität) und `isa_member`. Beide sind im Journal-Vokabular ohnehin
// vorgesehen; ohne sie wäre das Diff für ISA und n-är unvollständig.

import { assignCanonicalIds } from "./canonical.js";
import { cardString, isLive, allElements, liveAttributes } from "./model.js";

export const DIFF_SCHEMA = "erfassung.diff.v1";

const byId = (list) => new Map(list.map((i) => [i.id, i]));
// Gestrichene Attribute sind für die Korrektur nicht vorhanden — sie
// erzeugen dadurch von selbst ein `attr_remove`, ohne Sonderfall.
const attrMap = (item) => new Map(liveAttributes(item).map((a) => [a.name, a]));
const memberKey = (m) => `${m.entityId}|${m.supertype ? "super" : "sub"}`;

function participantsKey(rel, labelOf) {
  return (rel.participants || [])
    .map((p) => `${labelOf(p.entityId)}:${p.cardinality || ""}`)
    .join(", ");
}

export function buildDiff(referenceState, finalState, { uid, referencePath } = {}) {
  const ref = assignCanonicalIds(referenceState);
  const fin = assignCanonicalIds(finalState);

  const ops = [];
  const labelOfFinal = (id) => {
    const hit = allElements(fin).find((i) => i.id === id);
    return hit ? (hit.name || id) : id;
  };
  const labelOfRef = (id) => {
    const hit = allElements(ref).find((i) => i.id === id);
    return hit ? (hit.name || id) : id;
  };

  const groups = [
    ["entity", ref.entities, fin.entities],
    ["relationship", ref.relationships, fin.relationships],
    ["isa", ref.isa, fin.isa],
  ];

  for (const [kind, refList, finList] of groups) {
    const finById = byId(finList);
    const refById = byId(refList);

    for (const r of refList) {
      const f = finById.get(r.id);

      // Nicht im Bild -> gestrichen. Attribute des Elements werden nicht
      // einzeln gemeldet, sie fallen mit dem Element weg.
      if (!f || !isLive(f)) {
        ops.push({ op: "remove", kind, id: r.id, label: r.name });
        continue;
      }

      if ((f.name || "") !== (r.name || "")) {
        ops.push({ op: "rename", kind, id: r.id, from: r.name, to: f.name });
      }

      if (kind === "entity" && (f.etype || "stark") !== (r.etype || "stark")) {
        ops.push({ op: "etype", id: r.id, from: r.etype || "stark", to: f.etype || "stark" });
      }

      if (kind === "relationship") {
        const cardFrom = cardString(r);
        const cardTo = cardString(f);
        if (cardFrom !== cardTo) {
          ops.push({ op: "cardinality", id: r.id, from: cardFrom, to: cardTo });
        }
        const partFrom = participantsKey(r, labelOfRef);
        const partTo = participantsKey(f, labelOfFinal);
        // Reine Kardinalitätsänderung steht schon oben; hier zählt nur, ob
        // sich die Teilnehmermenge selbst verschoben hat.
        const idsFrom = (r.participants || []).map((p) => p.entityId).join(",");
        const idsTo = (f.participants || []).map((p) => p.entityId).join(",");
        if (idsFrom !== idsTo) {
          ops.push({ op: "participants", id: r.id, from: partFrom, to: partTo });
        }
      }

      if (kind === "isa") {
        const from = new Set((r.members || []).map(memberKey));
        const to = new Set((f.members || []).map(memberKey));
        for (const m of f.members || []) {
          if (!from.has(memberKey(m))) {
            ops.push({ op: "isa_member", id: r.id, add: labelOfFinal(m.entityId), role: m.supertype ? "super" : "sub" });
          }
        }
        for (const m of r.members || []) {
          if (!to.has(memberKey(m))) {
            ops.push({ op: "isa_member", id: r.id, remove: labelOfRef(m.entityId), role: m.supertype ? "super" : "sub" });
          }
        }
      }

      // Attribute über den Namen vergleichen, nicht über die ID: ein
      // ergänztes Attribut soll gegen das gleichnamige der Musterlösung
      // matchen, auch wenn es eine andere ID trägt.
      if (kind !== "isa") {
        const aFrom = attrMap(r);
        const aTo = attrMap(f);
        for (const [name, a] of aTo) {
          if (!aFrom.has(name)) ops.push({ op: "attr_add", owner: r.id, label: name, pk: !!a.pk });
        }
        for (const [name] of aFrom) {
          if (!aTo.has(name)) ops.push({ op: "attr_remove", owner: r.id, label: name });
        }
        for (const [name, a] of aFrom) {
          const b = aTo.get(name);
          if (b && !!a.pk !== !!b.pk) {
            ops.push({ op: "pk_change", owner: r.id, attr: a.id, from: !!a.pk, to: !!b.pk });
          }
        }
      }
    }

    // Ergänzungen: alles, was der Student modelliert hat und die
    // Musterlösung nicht kennt. Strukturell bestimmt (nicht in der
    // Musterlösung = Ergänzung), NICHT über das `added`-Flag der Oberfläche:
    // das Flag überlebt den Weg über die Platte nicht, und ein Diff, der aus
    // zwei abgelegten Dateien neu gerechnet wird, verlöre sonst stillschweigend
    // jede Ergänzung. Das trifft die Zweiterfassung (§3) und den Rückfluss
    // aus der Verifikation (§8.4).
    for (const f of finList) {
      if (!isLive(f)) continue;
      if (refById.has(f.id) && !f.added) continue;
      ops.push({ op: "add", kind, id: f.id, label: f.name });
    }
  }

  const counts = { remove: 0, add: 0, rename: 0, cardinality: 0, attr: 0 };
  for (const o of ops) {
    if (o.op === "remove") counts.remove++;
    else if (o.op === "add") counts.add++;
    else if (o.op === "rename") counts.rename++;
    else if (o.op === "cardinality") counts.cardinality++;
    else if (o.op.startsWith("attr_") || o.op === "pk_change") counts.attr++;
  }

  const uncertain = allElements(fin)
    .filter((i) => i.uncertain && isLive(i))
    .map((i) => i.id)
    .sort();

  return {
    schema: DIFF_SCHEMA,
    uid: uid ?? finalState.uid ?? null,
    reference: referencePath ?? null,
    ops: sortOps(ops),
    counts,
    uncertain,
  };
}

// Auch das Diff wird kanonisch geschrieben — sonst hinge die Reihenfolge
// der Operationen an der Reihenfolge der Musterlösung und wäre bei zwei
// Erfassungen zufällig verschieden.
const OP_RANK = {
  remove: 0, add: 1, rename: 2, etype: 3, cardinality: 4,
  participants: 5, isa_member: 6, attr_add: 7, attr_remove: 8, pk_change: 9,
};

function sortOps(ops) {
  return ops.slice().sort((a, b) =>
    (OP_RANK[a.op] ?? 99) - (OP_RANK[b.op] ?? 99)
    || String(a.id ?? a.owner ?? "").localeCompare(String(b.id ?? b.owner ?? ""), "en")
    || String(a.label ?? a.attr ?? "").localeCompare(String(b.label ?? b.attr ?? ""), "en"));
}
