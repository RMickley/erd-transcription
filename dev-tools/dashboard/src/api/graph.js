import { jpost } from "./client.js";

// Notation-Validierung gegen den comparator-service. graph muss
// schlageter-nx.v1 sein (denormalizeStateToNx-Output). Liefert
// {ok, passed, problems} -- problems ist auch bei passed=true non-fatal-
// Warnungen.
export const validateGraph = (graph) => jpost("/api/validate", graph);

// DOT-Render fuer den Live-Graphen. Backend ruft graph_to_dot() aus
// render/dot.py. Frontend rendert das Resultat via wasm-graphviz.
export const renderDot = (graph) => jpost("/api/render-dot", graph);
