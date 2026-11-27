// DOT-Erzeugung in JS — Ersatz für `graph_comparator_tools.cli.render_dot`
// (Konzept 5.3). Gerendert wird weiterhin im Browser über wasm-graphviz;
// hier entsteht nur der Quelltext.
//
// Chen-Notation: Entität = Rechteck (schwach = doppelt), Beziehung = Raute,
// Attribut = Ellipse (Primärschlüssel unterstrichen), ISA = Dreieck. Kanten
// sind ungerichtet; die Kardinalität steht als Label an der Kante zwischen
// Entität und Beziehung.
//
// ACHTUNG: Das ist eine Neuschöpfung, keine Portierung — die Python-Fassung
// lag nicht bei. Wenn das Erscheinungsbild dem alten Dashboard entsprechen
// soll, ist dies die einzige Datei, die dafür angefasst werden muss.

const esc = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
const escHtml = (s) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const q = (id) => `"${esc(id)}"`;

export function graphToDot(wire, opts = {}) {
  const nodes = Array.isArray(wire?.nodes) ? wire.nodes : [];
  const edges = Array.isArray(wire?.edges) ? wire.edges : [];
  const typeById = new Map(nodes.map((n) => [n.id, n.type]));
  const L = [];

  L.push("digraph ERD {");
  L.push(`  graph [rankdir=${opts.rankdir || "LR"}, splines=true, overlap=false, nodesep=0.35, ranksep=0.55, bgcolor="transparent"];`);
  L.push('  node  [fontname="Helvetica", fontsize=11, penwidth=1.1];');
  L.push('  edge  [fontname="Helvetica", fontsize=10, dir=none, color="#5b6776"];');
  L.push("");

  for (const n of nodes) {
    const label = n.label || n.id;
    if (n.type === "entity") {
      const weak = n.weak === true;
      L.push(`  ${q(n.id)} [shape=box, style="filled${weak ? ",bold" : ""}", fillcolor="#eef3fb", color="#31527d"${weak ? ", peripheries=2" : ""}, label="${esc(label)}"];`);
    } else if (n.type === "relationship") {
      L.push(`  ${q(n.id)} [shape=diamond, style=filled, fillcolor="#fdf2e3", color="#a5701d", label="${esc(label)}"];`);
    } else if (n.type === "attribute") {
      // Primärschlüssel wird unterstrichen — dafür braucht Graphviz ein
      // HTML-Label, deshalb der zweite Escaping-Pfad.
      const inner = n.key === "primary" ? `<U>${escHtml(label)}</U>` : escHtml(label);
      L.push(`  ${q(n.id)} [shape=ellipse, style=filled, fillcolor="#f4f6f8", color="#7a828c", label=<${inner}>];`);
    } else if (n.type === "isa") {
      L.push(`  ${q(n.id)} [shape=triangle, style=filled, fillcolor="#eef7ef", color="#3f7a4a", height=0.5, fixedsize=false, label="${esc(label)}"];`);
    } else {
      L.push(`  ${q(n.id)} [shape=note, label="${esc(label)}"];`);
    }
  }

  L.push("");

  for (const e of edges) {
    const [a, b] = e.endpoints || [];
    if (!a?.id || !b?.id) continue;
    const props = e.properties || {};
    const aT = typeById.get(a.id);
    const bT = typeById.get(b.id);
    const attrs = [];

    const card = Array.isArray(props.cardinality)
      ? props.cardinality.filter(Boolean).join(":")
      : "";
    if (card) attrs.push(`label="${esc(card)}"`);

    // Attributkanten dünn und blass — sie sollen die Struktur nicht
    // überdecken.
    if (aT === "attribute" || bT === "attribute") {
      attrs.push('color="#aab1ba"', "len=0.6");
    }
    // Der Supertyp hängt oben an der ISA-Raute.
    if (props.supertype === true) {
      attrs.push('color="#3f7a4a"', "penwidth=1.4", 'arrowhead=none');
    }

    const tail = attrs.length ? ` [${attrs.join(", ")}]` : "";
    L.push(`  ${q(a.id)} -> ${q(b.id)}${tail};`);
  }

  L.push("}");
  return L.join("\n") + "\n";
}
