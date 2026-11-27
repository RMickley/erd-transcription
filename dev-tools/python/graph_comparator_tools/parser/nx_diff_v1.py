"""schlageter-nx-diff.v1: Differenzielle Repraesentation zweier
schlageter-nx.v1-Graphen (node-link-Dicts).

Drei pure Funktionen, keine I/O:

    compute_nx_diff(left, right) -> diff
    apply_nx_diff(graph, diff)   -> (graph, warnings)
    invert_nx_diff(diff)         -> diff   (tauscht missing<->extra, from<->to)

Semantik (analog zur Comparator-Konvention "missing/extra aus Sicht der
Submission"): left = submission, right = reference.

    missing = fehlt in left, muss hinzugefuegt werden um right zu erreichen.
    extra   = ist in left zuviel, muss entfernt werden.
    modify  = Property-Diff mit from/to (left -> right).

Damit gilt per Konstruktion:
    apply_nx_diff(left,  compute_nx_diff(left, right))  ~= right
    apply_nx_diff(right, invert_nx_diff(diff))           ~= left
("~=" = Knoten/Edge-Mengen + Property-Inhalte gleich, Reihenfolge egal.)

Identitaeten:
    Node:  id
    Edge:  (sortierte Endpoints, key)  -- undirected MultiGraph
Selektor im JSON ist 'u->v#key' mit u/v aus dem Original-Link.

Type-Wechsel eines Nodes wird als extra(alter_typ) + missing(neuer_typ)
modelliert, damit die nach-Typ-gruppierte Struktur konsistent bleibt.
"""
from __future__ import annotations

import copy
from typing import Any

from ..schemas import SCHEMA_NX_DIFF_V1

_NODE_ID_FIELDS = {"id"}
_EDGE_ID_FIELDS = {"source", "target", "key"}


# --------------------------------------------------------- Identitaet & Helper


def _edge_selector(link: dict) -> str:
    return f"{link['source']}->{link['target']}#{link.get('key', 0)}"


def _edge_identity(link: dict) -> tuple:
    u, v = link["source"], link["target"]
    if u > v:
        u, v = v, u
    return (u, v, link.get("key", 0))


def _parse_selector(sel: str) -> tuple[str, str, int]:
    """'u->v#key' -> (u, v, key); key default 0 wenn '#' fehlt."""
    if "#" in sel:
        edge_part, key_part = sel.rsplit("#", 1)
        key = int(key_part)
    else:
        edge_part, key = sel, 0
    if "->" not in edge_part:
        raise ValueError(f"ungueltiger edge selector '{sel}'")
    u, v = edge_part.split("->", 1)
    return u, v, key


def _selector_identity(sel: str) -> tuple:
    u, v, key = _parse_selector(sel)
    if u > v:
        u, v = v, u
    return (u, v, key)


def _node_props(node: dict) -> dict:
    return {k: v for k, v in node.items() if k not in _NODE_ID_FIELDS}


def _edge_props(link: dict) -> dict:
    return {k: v for k, v in link.items() if k not in _EDGE_ID_FIELDS}


def _property_diff(left: dict, right: dict) -> dict:
    # sorted: Set-Union waere hash-abhaengig und brechen step6's bytewise
    # Idempotenz-Garantie zwischen Laeufen.
    out: dict[str, Any] = {}
    for prop in sorted(left.keys() | right.keys()):
        l, r = left.get(prop), right.get(prop)
        if l != r:
            out[prop] = {"from": l, "to": r}
    return out


def _section(**buckets: dict) -> dict:
    """Setzt nur die nicht-leeren Buckets, in Reihenfolge missing/extra/modify."""
    out: dict[str, Any] = {}
    for name in ("missing", "extra", "modify"):
        val = buckets.get(name)
        if val:
            out[name] = val
    return out


# ----------------------------------------------------------------- compute


def compute_nx_diff(left: dict, right: dict) -> dict:
    """Berechnet den Diff von left nach right (left = submission, right = reference)."""
    left_nodes = {n["id"]: n for n in left.get("nodes", [])}
    right_nodes = {n["id"]: n for n in right.get("nodes", [])}
    left_links = {_edge_identity(e): e for e in left.get("links", [])}
    right_links = {_edge_identity(e): e for e in right.get("links", [])}

    nt_missing: dict[str, dict] = {}
    nt_extra: dict[str, dict] = {}
    nt_modify: dict[str, dict] = {}

    # sorted: gleicher Grund wie in _property_diff -- Set-Union iteriert
    # hash-abhaengig, das macht den Output zwischen Laeufen byte-instabil.
    for nid in sorted(left_nodes.keys() | right_nodes.keys()):
        l, r = left_nodes.get(nid), right_nodes.get(nid)
        if l is None:
            nt_missing.setdefault(r.get("type", ""), {})[nid] = _node_props(r)
        elif r is None:
            nt_extra.setdefault(l.get("type", ""), {})[nid] = _node_props(l)
        else:
            lt, rt = l.get("type", ""), r.get("type", "")
            if lt != rt:
                nt_extra.setdefault(lt, {})[nid] = _node_props(l)
                nt_missing.setdefault(rt, {})[nid] = _node_props(r)
                continue
            pdiff = _property_diff(_node_props(l), _node_props(r))
            if pdiff:
                nt_modify.setdefault(lt, {})[nid] = pdiff

    ep_missing: dict[str, dict] = {}
    ep_extra: dict[str, dict] = {}
    ep_modify: dict[str, dict] = {}

    for eid in sorted(left_links.keys() | right_links.keys()):
        l, r = left_links.get(eid), right_links.get(eid)
        if l is None:
            ep_missing[_edge_selector(r)] = _edge_props(r)
        elif r is None:
            ep_extra[_edge_selector(l)] = _edge_props(l)
        else:
            pdiff = _property_diff(_edge_props(l), _edge_props(r))
            if pdiff:
                ep_modify[_edge_selector(l)] = pdiff

    return {
        "schema": SCHEMA_NX_DIFF_V1,
        "node_types": _section(
            missing=nt_missing, extra=nt_extra, modify=nt_modify
        ),
        "edge_properties": _section(
            missing=ep_missing, extra=ep_extra, modify=ep_modify
        ),
    }


# ----------------------------------------------------------------- invert


def _invert_modify(layer: dict) -> dict:
    """Rekursiv: blatt = {'from': X, 'to': Y} -> {'from': Y, 'to': X}."""
    out: dict[str, Any] = {}
    for k, v in layer.items():
        if isinstance(v, dict) and set(v.keys()) == {"from", "to"}:
            out[k] = {"from": v["to"], "to": v["from"]}
        elif isinstance(v, dict):
            out[k] = _invert_modify(v)
        else:
            out[k] = v
    return out


def _invert_section(sec: dict) -> dict:
    swapped = {
        "missing": sec.get("extra", {}),
        "extra": sec.get("missing", {}),
    }
    if "modify" in sec:
        swapped["modify"] = _invert_modify(sec["modify"])
    return _section(**swapped)


def invert_nx_diff(diff: dict) -> dict:
    return {
        "schema": diff.get("schema", SCHEMA_NX_DIFF_V1),
        "node_types": _invert_section(diff.get("node_types", {})),
        "edge_properties": _invert_section(diff.get("edge_properties", {})),
    }


# ----------------------------------------------------------------- apply


def apply_nx_diff(graph: dict, diff: dict) -> tuple[dict, list[str]]:
    """Wendet diff auf graph an. Quelle bleibt unveraendert (deepcopy)."""
    result = copy.deepcopy(graph)
    nodes = result.setdefault("nodes", [])
    links = result.setdefault("links", [])
    warn: list[str] = []

    node_idx = {n["id"]: i for i, n in enumerate(nodes)}
    link_idx = {_edge_identity(e): i for i, e in enumerate(links)}

    node_types = diff.get("node_types", {})
    edge_props = diff.get("edge_properties", {})

    # Reihenfolge: extra (remove) -> missing (add) -> modify. Damit kann ein
    # Type-Wechsel (extra(alt) + missing(neu)) den Slot sauber tauschen.

    for _typ, by_id in (node_types.get("extra") or {}).items():
        for nid in by_id:
            if nid not in node_idx:
                warn.append(f"node extra '{nid}': nicht vorhanden")
                continue
            del nodes[node_idx[nid]]
            node_idx = {n["id"]: i for i, n in enumerate(nodes)}

    for typ, by_id in (node_types.get("missing") or {}).items():
        for nid, props in by_id.items():
            if nid in node_idx:
                warn.append(f"node missing '{nid}': existiert bereits, ueberspringe")
                continue
            new_node = {"id": nid, **props}
            # type aus dem Bucket gewinnt, falls in props nicht gesetzt
            new_node.setdefault("type", typ)
            nodes.append(new_node)
            node_idx[nid] = len(nodes) - 1

    for _typ, by_id in (node_types.get("modify") or {}).items():
        for nid, prop_diff in by_id.items():
            if nid not in node_idx:
                warn.append(f"node modify '{nid}': nicht vorhanden")
                continue
            node = nodes[node_idx[nid]]
            for prop, ft in prop_diff.items():
                current = node.get(prop)
                if current != ft.get("from"):
                    warn.append(
                        f"node modify '{nid}'.{prop}: ist {current!r}, "
                        f"erwartet {ft.get('from')!r}; wird trotzdem auf "
                        f"{ft.get('to')!r}"
                    )
                if ft.get("to") is None:
                    node.pop(prop, None)
                else:
                    node[prop] = ft["to"]

    for sel in (edge_props.get("extra") or {}):
        ident = _selector_identity(sel)
        if ident not in link_idx:
            warn.append(f"edge extra '{sel}': nicht vorhanden")
            continue
        del links[link_idx[ident]]
        link_idx = {_edge_identity(e): i for i, e in enumerate(links)}

    for sel, edata in (edge_props.get("missing") or {}).items():
        ident = _selector_identity(sel)
        if ident in link_idx:
            warn.append(f"edge missing '{sel}': existiert bereits")
            continue
        u, v, key = _parse_selector(sel)
        new_link = {"source": u, "target": v, "key": key, **edata}
        links.append(new_link)
        link_idx[ident] = len(links) - 1

    for sel, prop_diff in (edge_props.get("modify") or {}).items():
        ident = _selector_identity(sel)
        if ident not in link_idx:
            warn.append(f"edge modify '{sel}': nicht vorhanden")
            continue
        link = links[link_idx[ident]]
        for prop, ft in prop_diff.items():
            current = link.get(prop)
            if current != ft.get("from"):
                warn.append(
                    f"edge modify '{sel}'.{prop}: ist {current!r}, "
                    f"erwartet {ft.get('from')!r}; wird trotzdem auf "
                    f"{ft.get('to')!r}"
                )
            if ft.get("to") is None:
                link.pop(prop, None)
            else:
                link[prop] = ft["to"]

    return result, warn
