"""schlageter ERD JSON (erd_schlageter.v1) -> Graphviz-DOT + Tabellen.

Format-Vertrag (Wire-Form, siehe schemata/ERD/erd_schlageter.instance.schema.json):
  nodes: [{id, type, label, ...typ-spezifisch}]
    - entity      -> weak: bool
    - attribute   -> key: none|primary|partial
    - relationship / isa -> keine Extra-Props
  edges: [{endpoints: [{id}, {id}], properties?: {...}}]
    - participates  -> properties.cardinality: [c1, c2]
    - isa-Supertype -> properties.supertype: true
    - hasAttribute / isa-Subtype -> keine properties

Wir bauen das DOT selbst (kein graphviz-Binary noetig): st.graphviz_chart rendert
den DOT-String im Browser. Notation visuell angelehnt an Chen/Schlageter:
Entity=Rechteck (doppelt=schwach), Relationship=Raute, ISA=Dreieck,
Attribut=Ellipse (PK -> unterstrichenes Label).

Endpoint-Reihenfolge ist nicht semantisch. Fuer das DOT bleibt sie aber stabil:
endpoints[0] wird zur Quelle, endpoints[1] zum Ziel. Der Vergleich zwischen Pre-
und Post-Refactor-Snapshot ist daher nur strukturgleich, wenn die emittierende
Quelle (step6 / Dashboard-Denormalizer) dieselbe Reihenfolge schreibt.
"""
from __future__ import annotations

import json
from pathlib import Path

_TYPE_STYLE = {
    "entity": dict(shape="box", style="filled", fillcolor="#e8f0fe", color="#3b6fb0"),
    "relationship": dict(shape="diamond", style="filled", fillcolor="#fde8e8", color="#b03b3b"),
    "isa": dict(shape="triangle", style="filled", fillcolor="#fff4e0", color="#c08a3b"),
    "attribute": dict(shape="ellipse", style="filled", fillcolor="#eafaf0", color="#3b9d5f"),
}


def load_graph(path: Path) -> dict | None:
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def _esc(s: str) -> str:
    return str(s).replace("\\", "\\\\").replace('"', '\\"')


def _node_label(n: dict) -> str:
    label = n.get("label", n.get("id", ""))
    if n.get("type") == "attribute" and n.get("key") == "primary":
        # Primaerschluessel: unterstrichen (HTML-like label)
        return f'<<u>{_esc(label)}</u>>'
    return f'"{_esc(label)}"'


def _edge_src_tgt(edge: dict) -> tuple[str | None, str | None]:
    eps = edge.get("endpoints") or []
    if len(eps) < 2:
        return None, None
    return eps[0].get("id"), eps[1].get("id")


def graph_to_dot(graph: dict, *, title: str = "") -> str:
    nodes = graph.get("nodes", [])
    edges = graph.get("edges", [])

    # ERD-Kanten sind im Schlageter-Schema strukturell ungerichtet:
    # hasAttribute, participates und auch die supertype/subtype-Verbindung der
    # ISA-Konstruktion tragen keine Pfeil-Semantik. Wir rendern daher als
    # `graph` (ungerichtet) mit `--`-Kanten. Die Supertyp/Subtyp-Richtung
    # bleibt durch das Edge-Label sichtbar.
    lines = ["graph ERD {", '  rankdir=LR;', '  bgcolor="transparent";',
             '  node [fontname="Helvetica", fontsize=11];',
             '  edge [fontname="Helvetica", fontsize=9, color="#666666"];']
    if title:
        lines.append(f'  labelloc="t"; label="{_esc(title)}"; fontname="Helvetica"; fontsize=13;')

    for n in nodes:
        nid = n.get("id", "")
        style = _TYPE_STYLE.get(n.get("type", ""), dict(shape="box"))
        # schwache Entitaet -> doppelter Rahmen
        if n.get("type") == "entity" and n.get("weak"):
            style = {**style, "peripheries": "2"}
        attrs = ", ".join(f'{k}="{v}"' for k, v in style.items())
        lines.append(f'  "{_esc(nid)}" [label={_node_label(n)}, {attrs}];')

    for e in edges:
        src, tgt = _edge_src_tgt(e)
        if src is None or tgt is None:
            continue
        props = e.get("properties") or {}
        elabel = ""
        if "cardinality" in props:
            c = props["cardinality"]
            txt = "/".join(x for x in c if x) if isinstance(c, list) else str(c)
            if txt:
                elabel = f' [label="{_esc(txt)}", fontcolor="#b03b3b"]'
        elif "supertype" in props:
            role_txt = "supertype" if props["supertype"] else "subtype"
            elabel = f' [label="{role_txt}", fontcolor="#c08a3b", style=dashed]'
        lines.append(f'  "{_esc(src)}" -- "{_esc(tgt)}"{elabel};')

    lines.append("}")
    return "\n".join(lines)


def nodes_table(graph: dict) -> list[dict]:
    out = []
    for n in graph.get("nodes", []):
        extra = {k: v for k, v in n.items() if k not in ("id", "type", "label")}
        out.append({
            "id": n.get("id"),
            "type": n.get("type"),
            "label": n.get("label"),
            "props": ", ".join(f"{k}={v}" for k, v in extra.items()),
        })
    return out


def edges_table(graph: dict) -> list[dict]:
    out = []
    for e in graph.get("edges", []):
        src, tgt = _edge_src_tgt(e)
        props = e.get("properties") or {}
        out.append({
            "source": src,
            "target": tgt,
            "props": ", ".join(f"{k}={v}" for k, v in props.items()),
        })
    return out


def graph_stats(graph: dict) -> dict:
    counts: dict[str, int] = {}
    for n in graph.get("nodes", []):
        counts[n.get("type", "?")] = counts.get(n.get("type", "?"), 0) + 1
    counts["edges"] = len(graph.get("edges", []))
    return counts


def warnings_text(path: Path) -> str:
    """Liest die <graph>.warnings-Sidecar-Datei (falls vorhanden)."""
    side = path.parent / (path.name + ".warnings")
    if side.is_file():
        return side.read_text(encoding="utf-8").strip()
    return ""
