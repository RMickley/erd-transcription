// Der Live-Graph (Konzept 6.1).
//
// Sitzt als einklappbares Feld unter der Elementliste, standardmäßig zu. Er
// ist die einzige Rückmeldung, ob der gebaute Graph stimmt — aber nicht
// dauernd nötig, und deshalb wird er auch nur gerechnet, wenn das Feld offen
// ist.
//
// Gezeichnet wird mit einem eigenen kleinen Layoutlauf statt mit
// wasm-graphviz. Der Grund ist der Container: keine Verbindung nach außen
// (Konzept 9.1), also müsste das wasm-Modul mit ausgeliefert werden. Für
// die Frage "stimmt der Graph?" reicht eine Federsimulation über zwanzig
// Knoten, und wer ein sauberes Bild will, nimmt den DOT-Quelltext darunter —
// der kommt aus `core/dot.js`, also aus derselben Datei, die der Server
// benutzt. Ein späterer Wechsel auf wasm-graphviz betrifft nur diese Datei.

import { h, svg } from "./dom.js";
import { canonicalWire } from "../core/canonical.js";
import { graphToDot } from "../core/dot.js";

const STIL = {
  entity: { fuell: "var(--ton-entity)", strich: "var(--typ-entity)" },
  relationship: { fuell: "var(--ton-relationship)", strich: "var(--typ-relationship)" },
  attribute: { fuell: "var(--flaeche)", strich: "var(--typ-attribute)" },
  isa: { fuell: "var(--ton-isa)", strich: "var(--typ-isa)" },
};

export function erstelleGraph({ erf }) {
  const buehne = h("div", { class: "graph-buehne" });
  const quelle = h("pre", { class: "graph-text", hidden: true });
  const kopieren = h("button", {
    onclick: async (ev) => {
      ev.preventDefault();
      try {
        await navigator.clipboard.writeText(graphToDot(canonicalWire(erf.zustand())));
        ev.target.textContent = "kopiert";
        setTimeout(() => { ev.target.textContent = "DOT kopieren"; }, 1400);
      } catch { quelle.hidden = false; }
    },
  }, "DOT kopieren");

  const umschalten = h("button", {
    onclick: (ev) => { ev.preventDefault(); quelle.hidden = !quelle.hidden; if (!quelle.hidden) zeichne(); },
  }, "Quelltext");

  const feld = h("details", { class: "graph-feld" },
    h("summary", {}, "Live-Graph",
      h("span", { class: "schub" }), umschalten, kopieren),
    buehne, quelle);

  feld.addEventListener("toggle", () => { if (feld.open) zeichne(); });

  function zeichne() {
    if (!feld.open) return;
    const wire = canonicalWire(erf.zustand());
    buehne.replaceChildren(male(wire, buehne.clientWidth || 420, buehne.clientHeight || 260));
    if (!quelle.hidden) quelle.textContent = graphToDot(wire);
  }

  return { knoten: feld, zeichne, offen: () => feld.open };
}

// ------------------------------------------------------------- Layout ---
// Federsimulation, deterministisch gestartet: gleicher Graph, gleiches
// Bild. Ein zufälliger Start ließe die Knoten bei jeder Änderung springen,
// und dann sähe man nicht mehr, WAS sich geändert hat.

function layout(nodes, links, schritte = 320) {
  const n = nodes.length;
  if (!n) return [];
  const pos = nodes.map((_, i) => ({
    x: Math.cos((i * 2.399963) % (Math.PI * 2)) * (40 + i * 7),
    y: Math.sin((i * 2.399963) % (Math.PI * 2)) * (40 + i * 7),
  }));
  const index = new Map(nodes.map((x, i) => [x.id, i]));
  const kanten = links
    .map((l) => [index.get(l.a), index.get(l.b)])
    .filter(([a, b]) => a !== undefined && b !== undefined && a !== b);

  const k = 60;
  // Die Abstoßung wirkt nur in der Nachbarschaft. Ohne diese Grenze fliegt
  // ein Knoten OHNE Kanten davon: nur die schwache Mittenkraft hält ihn,
  // und die kommt erst bei rund zweitausend Pixeln ins Gleichgewicht — der
  // Rest des Graphen schrumpft dann auf Briefmarkengröße. In der
  // Beispiel-Musterlösung ist "Buchungsposten" genau so ein Knoten.
  const reichweite2 = (3 * k) ** 2;
  const grenze = 8 * k;

  for (let s = 0; s < schritte; s++) {
    const temp = 22 * (1 - s / schritte) + 0.4;
    const kraft = pos.map(() => ({ x: 0, y: 0 }));

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        let d2 = dx * dx + dy * dy;
        if (d2 > reichweite2) continue;
        if (d2 < 0.01) { dx = (i % 3) - 1 + 0.1; dy = (j % 3) - 1 + 0.1; d2 = dx * dx + dy * dy; }
        const f = (k * k) / d2;
        kraft[i].x += dx * f; kraft[i].y += dy * f;
        kraft[j].x -= dx * f; kraft[j].y -= dy * f;
      }
    }
    for (const [a, b] of kanten) {
      const dx = pos[a].x - pos[b].x;
      const dy = pos[a].y - pos[b].y;
      const d = Math.hypot(dx, dy) || 0.01;
      const f = (d * d) / k / d;
      kraft[a].x -= dx * f; kraft[a].y -= dy * f;
      kraft[b].x += dx * f; kraft[b].y += dy * f;
    }
    for (let i = 0; i < n; i++) {
      kraft[i].x -= pos[i].x * 0.03;      // sanft zur Mitte
      kraft[i].y -= pos[i].y * 0.03;
      const d = Math.hypot(kraft[i].x, kraft[i].y) || 1;
      pos[i].x += (kraft[i].x / d) * Math.min(d, temp);
      pos[i].y += (kraft[i].y / d) * Math.min(d, temp);
      // Notbremse: kein Knoten verlässt das Feld, egal wie der Graph aussieht.
      pos[i].x = Math.max(-grenze, Math.min(grenze, pos[i].x));
      pos[i].y = Math.max(-grenze, Math.min(grenze, pos[i].y));
    }
  }
  return pos;
}

// ------------------------------------------------------------ Zeichnen ---

function male(wire, breite, hoehe) {
  const nodes = wire.nodes || [];
  if (!nodes.length) {
    return h("p", { class: "leer", style: "padding:14px", text: "Der Graph ist leer — alles gestrichen." });
  }

  const links = (wire.edges || [])
    .map((e) => ({ a: e.endpoints?.[0]?.id, b: e.endpoints?.[1]?.id, p: e.properties }))
    .filter((l) => l.a && l.b);

  const pos = layout(nodes, links);
  const masse = nodes.map((n) => groesse(n));

  const xs = pos.map((p, i) => [p.x - masse[i].w / 2, p.x + masse[i].w / 2]).flat();
  const ys = pos.map((p, i) => [p.y - masse[i].h / 2, p.y + masse[i].h / 2]).flat();
  const rand = 14;
  const minX = Math.min(...xs) - rand; const maxX = Math.max(...xs) + rand;
  const minY = Math.min(...ys) - rand; const maxY = Math.max(...ys) + rand;

  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const stuecke = [];

  for (const l of links) {
    const a = pos[index.get(l.a)]; const b = pos[index.get(l.b)];
    if (!a || !b) continue;
    const attr = nodes[index.get(l.a)].type === "attribute" || nodes[index.get(l.b)].type === "attribute";
    stuecke.push(svg("line", {
      x1: a.x, y1: a.y, x2: b.x, y2: b.y,
      stroke: attr ? "var(--typ-attribute)" : "var(--leise)",
      "stroke-width": attr ? 0.7 : 1.1,
      "stroke-opacity": attr ? 0.5 : 0.75,
    }));
    const kard = (l.p?.cardinality || []).filter(Boolean).join(":");
    if (kard) {
      stuecke.push(svg("text", {
        x: a.x + (b.x - a.x) * 0.62, y: a.y + (b.y - a.y) * 0.62 - 2,
        "text-anchor": "middle", "font-size": 8, fill: "var(--leise)",
        "font-family": "ui-monospace, monospace",
      }, kard));
    }
  }

  nodes.forEach((n, i) => {
    const p = pos[i]; const m = masse[i];
    const st = STIL[n.type] || STIL.attribute;
    const gemein = { fill: st.fuell, stroke: st.strich, "stroke-width": n.weak ? 1.8 : 1 };

    if (n.type === "entity") {
      stuecke.push(svg("rect", { ...gemein, x: p.x - m.w / 2, y: p.y - m.h / 2, width: m.w, height: m.h, rx: 2 }));
    } else if (n.type === "relationship") {
      stuecke.push(svg("polygon", { ...gemein,
        points: `${p.x},${p.y - m.h / 2} ${p.x + m.w / 2},${p.y} ${p.x},${p.y + m.h / 2} ${p.x - m.w / 2},${p.y}` }));
    } else if (n.type === "isa") {
      stuecke.push(svg("polygon", { ...gemein,
        points: `${p.x},${p.y - m.h / 2} ${p.x + m.w / 2},${p.y + m.h / 2} ${p.x - m.w / 2},${p.y + m.h / 2}` }));
    } else {
      stuecke.push(svg("ellipse", { ...gemein, cx: p.x, cy: p.y, rx: m.w / 2, ry: m.h / 2 }));
    }

    stuecke.push(svg("text", {
      x: p.x, y: p.y + 3, "text-anchor": "middle", "font-size": 8.5,
      fill: "var(--tinte)", "font-family": "ui-sans-serif, system-ui, sans-serif",
      "text-decoration": n.key === "primary" ? "underline" : null,
    }, n.label || n.id));
  });

  return svg("svg", {
    viewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}`,
    preserveAspectRatio: "xMidYMid meet",
  }, stuecke);
}

function groesse(n) {
  const l = (n.label || n.id || "").length;
  if (n.type === "relationship") return { w: Math.max(46, l * 6.2 + 22), h: 26 };
  if (n.type === "isa") return { w: 34, h: 26 };
  if (n.type === "attribute") return { w: Math.max(34, l * 5.4 + 12), h: 17 };
  return { w: Math.max(40, l * 5.6 + 14), h: 21 };
}
