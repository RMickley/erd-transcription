"""'identical' -- the hardest baseline: is the submission identical to the model
solution in every schema-relevant field, labels included?

Node correspondence is by *content*, not by editor id (ids do not correspond
between model and submission). The match key is (type, label); only when a
(type, label) is non-unique within a graph (e.g. two attributes 'Name' on one
entity) is the neighbour context appended to disambiguate. Genuine,
interchangeable duplicates are then matched as a multiset of their full property
signatures; any count surplus surfaces as a missing/extra node.

The ``label_mode`` parameter controls how literally labels count toward
matching:

    strict   default; labels are part of the match key as before. A label
             difference is a missing + an extra node (and that node's edges
             become missing/extra too). Bit-for-bit compatible with prior runs.
    warn     labels are normalised through the ``relaxed`` profile of
             ``src/normalization`` before keying (whitespace, casing,
             separators collapse). With ``similarity`` set, a residual
             fuzzy pass over unmatched nodes catches typos and inflection
             variants; without it (the default) stage 3 is skipped. Matches
             that only succeeded thanks to normalisation surface as
             non-blocking ``label_warning`` mismatches -- ``passed``
             stays True if nothing else differs.
    ignore   same matching as ``warn`` but the label difference is silenced
             entirely; only visible via the dev trace.

Nothing else is suppressed: every other deviation, including the edges of a
missing/extra node, is listed as its own entry, so the output is a flat,
complete difference list.

Output shape::

    {"passed": bool, "trace": [..dev events..], "mismatches": [ <entry>, ... ]}

Every entry is keyed by ``kind`` and is self-contained: it carries the
reference-side content needed to reconstruct the reference FROM the submission
without the reference at hand. ``missing`` / ``extra`` are always from the
submission's point of view (missing FROM the submission / extra IN it):

    {"kind": "missing_node" | "extra_node",
     "node": {"type": .., "label": .., "properties": {..}}}

    {"kind": "missing_edge" | "extra_edge",
     "edge": {"endpoints": [{"type": .., "label": ..}, {"type": .., "label": ..}],
              "properties": {..}}}

    {"kind": "property",                    # a node property differs
     "node": {"type": .., "label": ..},
     "property": .., "reference": <soll>, "submission": <ist>}

    {"kind": "edge_property",
     "edge": {"endpoints": [..]},
     "property": .., "reference": <soll>, "submission": <ist>}

    {"kind": "label_warning",               # warn-mode only; non-blocking
     "node": {"type": .., "label": <ref>},
     "submission_label": <sub>, "norm_level": "relaxed" | "fuzzy"}

``missing_*`` / property ``reference`` entries carry the ref-side content;
``extra_*`` / property ``submission`` entries carry the sub-side content.
Setting the diverging field to ``reference`` reconstructs the model solution.

Property comparison runs through the schema's equivalence groups (e.g. cardinality
n == m), so no spurious diff is emitted; the carried ``reference``/``submission``
values are the raw stored ones (defaults filled in from the schema). Node/edge
``properties`` carry every schema-declared property at its effective value so
the element is reconstructable; editor noise (positions, colours) is dropped by
construction -- it is not in the schema.

When ``dev=True``, the step also fills ``StepResult.trace`` with structured
records describing every interesting matching decision (which normalisation
stage rescued which label, which strategy matched which pair, which property
equality survived only thanks to schema equivalents, ...). At ``dev=False`` the
trace stays empty, so there is no hot-path cost.

Endpoints are order-normalised (sorted by type, then label) so an undirected
edge has one canonical form regardless of which way round it was stored. DiGraph
schemata would lose direction here -- only undirected notations are supported
today, ``Graph`` and ``MultiGraph``.

Under ``MultiGraph`` an endpoint pair no longer names a single edge: a reflexive
relationship ("Mitarbeiter *leitet* Mitarbeiter") hangs the same entity twice off
the same relationship node, and the two edges may even carry identical
properties. Edges are therefore addressed by their index in ``g.edges()`` -- the
same identity the wire format uses, the position in the ``edges`` array -- and
the edges of one endpoint pair are compared as a *multiset* of property
signatures rather than one by one (see ``_match_edge_group``). The question is
not whether an edge exists between the mapped endpoints but how many, and with
which properties.

Pure ``compute(ref, sub, *, schema, label_mode, dev) -> IdenticalResult`` so
it is unit-testable on two plain graphs without the step machinery.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
from functools import partial
from typing import Optional

import networkx as nx

from ...normalization import SimilarityConfig, normalize, similar
from ...normalization.lang import Language
from ...schemata.model import DomainSchema
from ...schemata.props import (
    canonical,
    edge_props_for_pair,
    effective,
    node_label,
    node_props,
    node_type,
)
from ..base import StepResult


@dataclass
class IdenticalResult(StepResult):
    mismatches: list = field(default_factory=list)   # list[dict] -- see module docstring


# --------------------------------------------------------------------------- #
# Node matching -- by content, with neighbour-context disambiguation only for a
# non-unique (type, label) within a graph. ``norm_label_fn`` is identity in
# strict mode and the ``relaxed`` profile in warn/ignore mode.
# --------------------------------------------------------------------------- #

def _neighbour_context(g: nx.Graph, nid, norm_label_fn):
    """(type, label) multiset of a node's neighbours -- used only to
    disambiguate otherwise-identical labels within one graph.

    Was ``_owner_context`` and named the wrong thing: this is every neighbour,
    not the node an attribute hangs on. The repo now says *Traeger* for that
    (German prose) and ``anchor`` for it in code -- see
    ``mapping/phases/anchor.py`` -- so "owner" is gone here too.

    Counted over ``g.edges(nid)``, not ``g.neighbors(nid)``: under
    ``MultiGraph`` a neighbour reached over two parallel edges belongs in the
    multiset twice. That is what makes an entity taking part in a reflexive
    relationship distinguishable from one taking part once -- and the whole
    point of this context is to tell otherwise-identical nodes apart.
    """
    return frozenset(
        Counter(
            (node_type(g.nodes[n]), norm_label_fn(node_label(g.nodes[n])))
            for _u, n in g.edges(nid)
        ).items()
    )


def _match_keys(g: nx.Graph, norm_label_fn) -> dict:
    """nid -> match key. Base key (type, norm(label)); neighbour context appended
    only for keys that are non-unique within this graph."""
    base = {
        nid: (node_type(g.nodes[nid]), norm_label_fn(node_label(g.nodes[nid])))
        for nid in g.nodes
    }
    counts = Counter(base.values())
    return {
        nid: (k + (_neighbour_context(g, nid, norm_label_fn),)) if counts[k] > 1 else k
        for nid, k in base.items()
    }


def _by_key(keys: dict) -> dict:
    out: dict = defaultdict(list)
    for nid, k in keys.items():
        out[k].append(nid)
    return out


def _signature(g: nx.Graph, nid, schema: DomainSchema):
    """Order-independent signature of a node's (normalised) schema properties."""
    return tuple(sorted((p, str(v)) for p, v in node_props(g.nodes[nid], schema).items()))


# --------------------------------------------------------------------------- #
# Id-free, reconstructable element descriptors.
# --------------------------------------------------------------------------- #

def _node_identity(g: nx.Graph, nid) -> dict:
    return {"type": node_type(g.nodes[nid]), "label": node_label(g.nodes[nid])}


def _node_content(g: nx.Graph, nid, schema: DomainSchema) -> dict:
    d = g.nodes[nid]
    spec = schema.node_types.get(node_type(d))
    props = (
        {p: effective(d, p, ps.default) for p, ps in spec.properties.items()}
        if spec else {}
    )
    return {**_node_identity(g, nid), "properties": props}


def _endpoints(g: nx.Graph, u, v) -> list:
    a, b = _node_identity(g, u), _node_identity(g, v)
    return sorted([a, b], key=lambda x: (x["type"], x["label"]))


def _edge_content(g: nx.Graph, u, v, d: dict, schema: DomainSchema) -> dict:
    """Rekonstruierbarer Inhalt **einer** Kante.

    ``d`` reicht der Aufrufer herein, statt dass hier ``g.edges[u, v]`` steht:
    unter ``MultiGraph`` gibt es zwischen zwei Knoten mehrere Kanten mit
    verschiedenen Properties, und der Indexzugriff wirft dort ohnehin.
    """
    specs = schema.edge_property_specs(node_type(g.nodes[u]), node_type(g.nodes[v]))
    props = {p: effective(d, p, ps.default) for p, ps in specs.items()}
    return {"endpoints": _endpoints(g, u, v), "properties": props}


def _node_prop_default(schema: DomainSchema, ntype: str, pname: str):
    spec = schema.node_types.get(ntype)
    if spec and pname in spec.properties:
        return spec.properties[pname].default
    return None


def _edge_prop_default(schema: DomainSchema, type_u: str, type_v: str, pname: str):
    spec = schema.edge_property_specs(type_u, type_v).get(pname)
    return spec.default if spec else None


def _edge_sort_key(g: nx.Graph, u, v, sig=()):
    """Deterministic, endpoint-content-based sort key so output ordering is
    reproducible across runs (independent of networkx internal node order).

    ``sig`` is the edge's property signature (see ``_edge_prop_sig``) and only
    breaks ties: two parallel edges share their endpoints, so the endpoint part
    alone would leave their order to networkx insertion order. It defaults to
    ``()`` for callers that sort a set of edges that cannot contain parallels.
    """
    return (
        tuple(sorted((
            (node_type(g.nodes[u]), node_label(g.nodes[u])),
            (node_type(g.nodes[v]), node_label(g.nodes[v])),
        ))),
        sig,
    )


def _edge_prop_sig(g: nx.Graph, u, v, d: dict, schema: DomainSchema):
    """Canonical, sortable signature of an edge's schema-relevant properties.

    Runs through ``edge_props_for_pair``, so schema equivalence groups apply --
    two edges the schema calls equal get one signature. ``canonical`` maps the
    normalised values onto nested string tuples, which makes the signature
    hashable *and* totally ordered; raw ``frozenset`` values would only be
    partially ordered and could not be sorted stably.

    This is the key by which parallel edges of one endpoint pair are matched
    against each other.
    """
    props = edge_props_for_pair(
        node_type(g.nodes[u]), node_type(g.nodes[v]), d, schema)
    return tuple(sorted((p, canonical(val)) for p, val in props.items()))


# --------------------------------------------------------------------------- #
# Helpers for the matched-pair fan-out: label warnings, property diffs.
# --------------------------------------------------------------------------- #

def _maybe_label_warning(ref, ru, sub, su, label_mode, dev, trace, mismatches, norm_level):
    """Matched pair whose raw labels differ: emit non-blocking warning (warn
    mode) and / or trace record (any non-strict mode at dev=True)."""
    rl = node_label(ref.nodes[ru])
    sl = node_label(sub.nodes[su])
    if rl == sl:
        return
    if label_mode == "warn":
        mismatches.append({
            "kind": "label_warning",
            "node": _node_identity(ref, ru),
            "submission_label": sl,
            "norm_level": norm_level,
        })
    if dev:
        trace.append({
            "event": "label-normalised",
            "type": node_type(ref.nodes[ru]),
            "ref_label": rl,
            "sub_label": sl,
            "norm_level": norm_level,
        })


def _compare_node_properties(ref, ru, sub, su, schema, dev, trace, mismatches):
    """Emit ``property`` mismatches for diverging values; at ``dev=True`` also
    record ``property-equivalence-hit`` traces where the raw values differ but
    the schema equivalence groups collapsed them."""
    rp = node_props(ref.nodes[ru], schema)
    sp = node_props(sub.nodes[su], schema)
    rtype = node_type(ref.nodes[ru])
    for p in sorted(set(rp) | set(sp)):
        default = _node_prop_default(schema, rtype, p)
        rv = effective(ref.nodes[ru], p, default)
        sv = effective(sub.nodes[su], p, default)
        if rp.get(p) != sp.get(p):
            mismatches.append({
                "kind": "property",
                "node": _node_identity(ref, ru),
                "property": p,
                "reference": rv,
                "submission": sv,
            })
        elif dev and rv != sv:
            trace.append({
                "event": "property-equivalence-hit",
                "node": _node_identity(ref, ru),
                "property": p,
                "ref_raw": rv,
                "sub_raw": sv,
            })


def _compare_edge_properties(ref, u, v, d_ref, sub, su, sv, d_sub,
                             schema, dev, trace, mismatches):
    """Same dance as ``_compare_node_properties`` but for edge properties.

    Both attribute dicts are passed in rather than looked up: with parallel
    edges the endpoints no longer identify one edge, and which reference edge
    was paired with which submission edge is the caller's decision (see
    ``_match_edge_group``).
    """
    tu = node_type(ref.nodes[u])
    tv = node_type(ref.nodes[v])
    ep_r = edge_props_for_pair(tu, tv, d_ref, schema)
    ep_s = edge_props_for_pair(
        node_type(sub.nodes[su]), node_type(sub.nodes[sv]), d_sub, schema
    )
    for p in sorted(set(ep_r) | set(ep_s)):
        default = _edge_prop_default(schema, tu, tv, p)
        rv = effective(d_ref, p, default)
        sv_ = effective(d_sub, p, default)
        if ep_r.get(p) != ep_s.get(p):
            mismatches.append({
                "kind": "edge_property",
                "edge": {"endpoints": _endpoints(ref, u, v)},
                "property": p,
                "reference": rv,
                "submission": sv_,
            })
        elif dev and rv != sv_:
            trace.append({
                "event": "property-equivalence-hit",
                "edge": {"endpoints": _endpoints(ref, u, v)},
                "property": p,
                "ref_raw": rv,
                "sub_raw": sv_,
            })


# --------------------------------------------------------------------------- #
# Edge matching -- per endpoint pair, as a multiset of property signatures.
# --------------------------------------------------------------------------- #

def _canonical_pair(a, b) -> tuple:
    """Order-independent key for an undirected endpoint pair."""
    return tuple(sorted((a, b), key=str))


def _match_edge_group(R: list, S: list, rsig: dict, ssig: dict) -> list:
    """Pair up the edges of one endpoint pair. Returns the ``(ref index, sub
    index)`` pairs; whatever stays unpaired is a missing (ref side) or extra
    (sub side) edge and is emitted as such by the caller.

    Why this cannot be ``sub.has_edge(...)`` per reference edge any more: with
    two parallel reference edges and one submission edge, ``has_edge`` answers
    "yes" twice and the missing participation vanishes. The question is not
    *whether* an edge exists between the mapped endpoints but *how many*, and
    with which properties.

    Same-signature edges are paired first, so what remains on both sides are
    the genuine deviations. Without that ordering, a reference pair ``('1',
    'n')`` against a submission pair ``('n', '1')`` could be crossed and report
    two ``edge_property`` mismatches where there is none. The leftovers are then
    zipped in signature order -- an arbitrary but deterministic pairing, which
    is the honest answer: which of two equally deviating edges "means" which is
    not decidable from the data.

    A surplus on the reference side is a ``missing_edge``, one on the
    submission side an ``extra_edge``. For simple graphs every group holds at
    most one edge per side and this reduces exactly to the previous behaviour.
    """
    by_sig: dict = defaultdict(list)
    for j in sorted(S, key=lambda j: ssig[j]):
        by_sig[ssig[j]].append(j)

    pairs: list = []
    rest_r: list = []
    for i in sorted(R, key=lambda i: rsig[i]):
        bucket = by_sig.get(rsig[i])
        if bucket:
            pairs.append((i, bucket.pop(0)))
        else:
            rest_r.append(i)

    rest_s = sorted((j for bucket in by_sig.values() for j in bucket),
                    key=lambda j: ssig[j])
    pairs.extend(zip(rest_r, rest_s))   # zip stops at the shorter side
    return pairs


# --------------------------------------------------------------------------- #
# compute
# --------------------------------------------------------------------------- #

def compute(ref: nx.Graph, sub: nx.Graph, *, schema: DomainSchema,
            lang: Language,
            label_mode: str = "strict",
            similarity: Optional[SimilarityConfig] = None,
            dev: bool = False) -> IdenticalResult:
    mismatches: list[dict] = []
    trace: list[dict] = []

    norm_label_fn = ((lambda s: s) if label_mode == "strict"
                     else partial(normalize, profile="relaxed", lang=lang))

    rkeys, skeys = _match_keys(ref, norm_label_fn), _match_keys(sub, norm_label_fn)
    ref_by, sub_by = _by_key(rkeys), _by_key(skeys)
    node_map: dict = {}  # ref nid -> sub nid

    # Track nids that did not find a partner during the key/signature passes so
    # the fuzzy stage can have another go at them before they are emitted as
    # missing/extra.
    unmatched_ref: list = []
    unmatched_sub: list = []

    # ---- nodes: by-key + signature passes ----
    for key in sorted(set(ref_by) | set(sub_by), key=str):
        R, S = ref_by.get(key, []), sub_by.get(key, [])

        if len(R) == 1 and len(S) == 1:
            ru, su = R[0], S[0]
            node_map[ru] = su
            if dev:
                trace.append({
                    "event": "node-matched",
                    "ref": _node_identity(ref, ru),
                    "sub": _node_identity(sub, su),
                    "strategy": "direct-key",
                })
            if label_mode != "strict":
                _maybe_label_warning(ref, ru, sub, su, label_mode, dev, trace, mismatches, "relaxed")
            _compare_node_properties(ref, ru, sub, su, schema, dev, trace, mismatches)
        else:
            rsig: dict = defaultdict(list)
            for n in R:
                rsig[_signature(ref, n, schema)].append(n)
            ssig: dict = defaultdict(list)
            for n in S:
                ssig[_signature(sub, n, schema)].append(n)
            matched_ref: set = set()
            matched_sub: set = set()
            for sig in set(rsig) & set(ssig):
                for ru, su in zip(sorted(rsig[sig], key=str), sorted(ssig[sig], key=str)):
                    node_map[ru] = su
                    matched_ref.add(ru)
                    matched_sub.add(su)
                    if dev:
                        trace.append({
                            "event": "node-matched",
                            "ref": _node_identity(ref, ru),
                            "sub": _node_identity(sub, su),
                            "strategy": "signature",
                        })
                    if label_mode != "strict":
                        _maybe_label_warning(ref, ru, sub, su, label_mode, dev, trace, mismatches, "relaxed")
            for n in R:
                if n not in matched_ref:
                    unmatched_ref.append(n)
            for n in S:
                if n not in matched_sub:
                    unmatched_sub.append(n)

    # ---- nodes: fuzzy residual pass (stage 3) ----
    # Nur auf Zuruf: das Praedikat ist eine eigene Stufe ueber der
    # Normalisierung und laeuft nicht stillschweigend mit.
    if (label_mode in ("warn", "ignore") and similarity is not None
            and unmatched_ref and unmatched_sub):
        sub_taken: set = set()
        ref_done: set = set()
        for ru in unmatched_ref:
            rtype = node_type(ref.nodes[ru])
            rlabel = node_label(ref.nodes[ru])
            rnorm = normalize(rlabel, "relaxed", lang)
            for su in unmatched_sub:
                if su in sub_taken or node_type(sub.nodes[su]) != rtype:
                    continue
                slabel = node_label(sub.nodes[su])
                ok, reason = similar(rnorm, normalize(slabel, "relaxed", lang),
                                     similarity)
                if dev:
                    trace.append({
                        "event": "fuzzy-pass-considered",
                        "type": rtype,
                        "ref_label": rlabel,
                        "sub_label": slabel,
                        "matched": ok,
                        "reason": reason,
                    })
                if ok:
                    node_map[ru] = su
                    sub_taken.add(su)
                    ref_done.add(ru)
                    if label_mode == "warn":
                        mismatches.append({
                            "kind": "label_warning",
                            "node": _node_identity(ref, ru),
                            "submission_label": slabel,
                            "norm_level": "fuzzy",
                        })
                    if dev:
                        trace.append({
                            "event": "label-normalised",
                            "type": rtype,
                            "ref_label": rlabel,
                            "sub_label": slabel,
                            "norm_level": "fuzzy",
                        })
                    _compare_node_properties(ref, ru, sub, su, schema, dev, trace, mismatches)
                    break
        unmatched_ref = [n for n in unmatched_ref if n not in ref_done]
        unmatched_sub = [n for n in unmatched_sub if n not in sub_taken]

    # ---- nodes: emit missing/extra for the still-unmatched ----
    for n in unmatched_ref:
        mismatches.append({"kind": "missing_node", "node": _node_content(ref, n, schema)})
    for n in unmatched_sub:
        mismatches.append({"kind": "extra_node", "node": _node_content(sub, n, schema)})

    # ---- edges -- nothing suppressed: edges of missing/extra nodes are listed too ----
    #
    # Edges are addressed by their index in ``ref.edges()`` / ``sub.edges()``,
    # not by their endpoint pair: under ``MultiGraph`` the pair is no longer a
    # unique name, and two parallel edges may even be property-identical. The
    # index is the same identity the wire format uses -- the position in the
    # ``edges`` array.
    inv = {s: r for r, s in node_map.items()}
    ref_edges = list(ref.edges(data=True))
    sub_edges = list(sub.edges(data=True))
    rsig = {i: _edge_prop_sig(ref, u, v, d, schema)
            for i, (u, v, d) in enumerate(ref_edges)}
    ssig = {j: _edge_prop_sig(sub, u, v, d, schema)
            for j, (u, v, d) in enumerate(sub_edges)}

    # Group both sides by the endpoint pair *in submission ids*, so reference
    # and submission edges of the same pair land in the same bucket. An edge
    # whose endpoints are not both mapped has no bucket and stays unmatched --
    # it becomes a missing/extra edge below.
    ref_groups: dict = defaultdict(list)
    for i, (u, v, _d) in enumerate(ref_edges):
        if u in node_map and v in node_map:
            ref_groups[_canonical_pair(node_map[u], node_map[v])].append(i)
    sub_groups: dict = defaultdict(list)
    for j, (su, sv, _d) in enumerate(sub_edges):
        if su in inv and sv in inv:
            sub_groups[_canonical_pair(su, sv)].append(j)

    partner: dict = {}          # ref edge index -> sub edge index
    matched_sub: set = set()
    for key in sorted(set(ref_groups) | set(sub_groups), key=str):
        pairs = _match_edge_group(
            ref_groups.get(key, []), sub_groups.get(key, []), rsig, ssig)
        for i, j in pairs:
            partner[i] = j
            matched_sub.add(j)

    for i, (u, v, d) in sorted(enumerate(ref_edges),
                               key=lambda x: _edge_sort_key(ref, x[1][0], x[1][1],
                                                            rsig[x[0]])):
        if i in partner:
            su, sv, d_sub = sub_edges[partner[i]]
            _compare_edge_properties(ref, u, v, d, sub, su, sv, d_sub,
                                     schema, dev, trace, mismatches)
        else:
            mismatches.append({
                "kind": "missing_edge",
                "edge": _edge_content(ref, u, v, d, schema),
            })

    for j, (su, sv, d) in sorted(enumerate(sub_edges),
                                 key=lambda x: _edge_sort_key(sub, x[1][0], x[1][1],
                                                              ssig[x[0]])):
        if j in matched_sub:
            continue  # matched edge -- already handled in the reference loop
        mismatches.append({
            "kind": "extra_edge",
            "edge": _edge_content(sub, su, sv, d, schema),
        })

    hard = [m for m in mismatches if m["kind"] != "label_warning"]
    return IdenticalResult(passed=not hard, mismatches=mismatches, trace=trace)
