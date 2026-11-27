// Reine Additive-Logik: Property-Extraktion aus Submission-Knoten/-Kanten.

// Inline-Anzeige des Submission-Knotens/Kante zu einer modify-Op. Macht die
// Op-Liste fuer den Reviewer nutzbar, der die Modifikation typischerweise
// AUS der Original-Submission heraus baut: id/endpoints + bestehende
// Properties stehen direkt unter dem Chip, ohne dass man die submission.json
// daneben aufmachen muss.
//
// Suche:
//   * node:  submission.nodes[i].id === op.id
//   * edge:  endpoints-Mengen-Gleichheit (Edges sind ungerichtet; Reviewer
//            schreibt die Endpoints u.U. in anderer Reihenfolge als die
//            submission.json sie listet).
//
// Properties werden aus den Top-Level-Feldern des Submission-Knotens/-Kante
// abgeleitet -- alle Felder ausser id/endpoints/type, denn diese drei sind
// die Selektoren und stehen schon im Chip.
export function submissionNodeProps(node) {
  if (!node || typeof node !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "id" || k === "type") continue;
    out[k] = v;
  }
  return out;
}

export function submissionEdgeProps(edge) {
  if (!edge || typeof edge !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(edge)) {
    if (k === "endpoints") continue;
    out[k] = v;
  }
  return out;
}

export { edgeKey } from "./edge.js";
