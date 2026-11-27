"""Schema-bewusstes Lesen von Properties an Knoten und Kanten.

"schema" heisst hier immer das ``DomainSchema`` der Notation des Laufs -- dasselbe
Objekt, das die Steps als ``schema``-Argument bekommen.

Warum in ``schemata/`` und nicht mehr in ``pipeline_modules/_helper.py``
------------------------------------------------------------------------
Dieses Paket besitzt ``DomainSchema`` und ``equivalents_for``. Der Satz "lies
eine schema-deklarierte Property von einem Graphelement, mit Default und
Aequivalenzgruppe" ist damit sein Satz und nicht der eines Steps: die Steps
*lesen* Properties, sie *definieren* sie nicht.

Der alte Ort war gegen ``core/`` begruendet ("core stays schema-free") und gegen
``schemata/`` gar nicht. Umgezogen ist die Sammlung, als ``src/structure/``
entstand: eine Bibliothek neben ``normalization/`` und ``semantics/``, die
dasselbe Vokabular braucht. Haette sie es aus ``pipeline_modules/`` gezogen,
importierte eine Bibliothek die Step-Schicht -- eine Schichtumkehr, die
``tests/arch/test_import_layering.py`` nicht mehr haette festhalten koennen.

Kein "gib mir die Kante zwischen u und v"-Helfer wohnt hier, und keiner ist
gewollt: unter ``MultiGraph`` hat diese Frage keine eindeutige Antwort, und jeder
Aufrufer in der Pipeline iteriert ohnehin ueber Kanten und haelt das gemeinte
Attribut-dict (``edge_props_for_pair`` nimmt darum ``d`` und kein Knotenpaar).
Ein Helfer fuer den Nachschlag waere nur von Code erreichbar, der den Ueberblick
darueber verloren hat, von welcher Kante er spricht.
"""
from __future__ import annotations

from typing import Any, Optional

import networkx as nx

from .model import DomainSchema, PropertySpec


def node_type(d: dict) -> str:
    return str(d.get("type", ""))


def node_label(d: dict) -> str:
    return str(d.get("label", ""))


def _norm(value: Any, schema: DomainSchema, spec: Optional[PropertySpec] = None):
    """Normalise a value through the schema's equivalence groups.

    Two values the schema declares equivalent (e.g. ER cardinality n == m)
    collapse to the same canonical group and so compare equal. A value in no
    group maps to ``{value}`` and only equals itself.

    Tuple specs (e.g. cardinality as a 2-tuple) are normalised positionally:
    each entry runs through its own sub-spec, the result is a tuple of
    frozensets -- hashable and order-preserving, so ``["1","n"]`` != ``["n","1"]``.
    """
    if spec is not None and spec.tuple is not None:
        if not isinstance(value, (list, tuple)):
            return frozenset(schema.equivalents_for(value))
        return tuple(_norm(v, schema, sub) for v, sub in zip(value, spec.tuple))
    return frozenset(schema.equivalents_for(value))


def canonical(value: Any):
    """Kanonische, total geordnete Darstellung eines ``_norm``-Werts.

    ``_norm`` liefert je nach Spec einen ``frozenset`` (Skalar) oder ein
    ``tuple`` von ``frozenset``s (Tupel-Spec wie ``cardinality``). Beide Formen
    koennen an derselben Stelle einer Signatur stehen -- an einer Kante mit
    Kardinalitaet steht das Tupel, an einer ohne der Default. Sobald so eine
    Signatur sortiert wird, vergleicht Python ``frozenset`` gegen ``tuple`` und
    wirft ``TypeError``. Und selbst zwischen zwei ``frozenset``s hilft die
    eingebaute Ordnung nicht: ``<`` ist dort die *Teilmengen*-Relation, also nur
    eine Halbordnung -- ``sorted`` liefert damit ein von der Eingabereihenfolge
    abhaengiges Ergebnis statt eines stabilen.

    Diese Funktion loest beides, indem sie jeden Wert auf verschachtelte Tupel
    aus Strings abbildet: hashbar, deterministisch, und jede Form ist gegen jede
    andere sortierbar (der Formtag ``"set"``/``"tup"``/``"val"`` entscheidet
    zuerst).

    Bewusst KEIN pauschales ``str(value)``: das wuerfe die Struktur weg und
    liesse verschiedene Werte kollidieren. Hier bleibt Menge Menge, Tupel Tupel
    und Position Position -- der Wert wird nur ordnungsfaehig gemacht, nicht
    vereinfacht. Der Typname steht vor dem ``str``, damit ``1`` und ``"1"``
    unterscheidbar bleiben.

    Vergleichslogik bleibt trotzdem der Wertevergleich: ``canonical`` wird zum
    Sortieren und Hashen benutzt, nicht um zwei Properties auf Gleichheit zu
    pruefen -- das tut ``_norm`` direkt und aequivalenzgruppen-korrekt.
    """
    if isinstance(value, (frozenset, set)):
        return ("set", tuple(sorted(canonical(v) for v in value)))
    if isinstance(value, (tuple, list)):
        return ("tup", tuple(canonical(v) for v in value))
    return ("val", type(value).__name__, str(value))


def node_props(d: dict, schema: DomainSchema) -> dict:
    """Comparable properties of a node: only those the schema declares for this
    node type, with defaults applied and values normalised. Editor noise
    (positions, colours, ...) is ignored by construction -- it is not in the
    schema. The label is NOT included here (callers decide whether labels
    count: identical does, isomorph does not).
    """
    spec = schema.node_types.get(node_type(d))
    if spec is None:
        return {}
    return {p: _norm(d.get(p, ps.default), schema, ps) for p, ps in spec.properties.items()}


def group_key(g: nx.Graph, nid, schema: DomainSchema):
    """Kandidatenraum-Schluessel: Typ + schema-relevante Properties.

    Ein ``entity`` darf nie gegen ein ``attribute`` gepaart werden, ein
    Primaerschluessel-Attribut nicht gegen ein gewoehnliches. Labels gehen hier
    NICHT ein -- die kommen je Verfahren als zweiter Schluesselteil dazu.

    Lag bis 0.5.0 in ``mapping/residual.py`` und ist gewandert, als der
    ``semantic``-Step denselben Kandidatenraum brauchte: ein Step, der den
    Schluessel aus einem anderen Step importiert, band die beiden aneinander,
    ohne dass einer von ihnen der Eigentuemer gewesen waere. Hier steht er
    neben ``node_type`` und ``node_props``, aus denen er ohnehin besteht.
    ``residual.py`` re-exportiert ihn, damit die Phasen unveraendert bleiben.

    ``sorted`` ohne key: die Property-Namen sind eindeutig, der Vergleich
    erreicht die Werte also nie. Ein ``key=str`` waere hier gefaehrlich --
    ``node_props`` liefert frozensets, deren repr-Reihenfolge prozessabhaengig
    ist (PYTHONHASHSEED).
    """
    d = g.nodes[nid]
    return (node_type(d), tuple(sorted(node_props(d, schema).items())))


def edge_prop_specs(schema: DomainSchema) -> dict[str, PropertySpec]:
    """All edge property names declared anywhere in the schema -> their
    PropertySpec. Used where the endpoint types are not available (e.g. inside
    an ``is_isomorphic`` edge_match, which only sees the two edge attribute
    dicts). The spec is required so ``_norm`` can take the tuple-aware path for
    properties like ``cardinality`` -- otherwise list values fall into the
    scalar branch and raise ``unhashable type: 'list'``.
    """
    out: dict[str, PropertySpec] = {}
    for rule in schema.allowed_edges:
        for pname, pspec in {**rule.properties, **rule.required_properties}.items():
            out.setdefault(pname, pspec)
    return out


def edge_props_for_pair(type_u: str, type_v: str, d: dict, schema: DomainSchema) -> dict:
    """Comparable properties of an edge given its endpoint types: the schema's
    edge property specs for that type pair, defaults applied, normalised.
    """
    specs = schema.edge_property_specs(type_u, type_v)
    return {p: _norm(d.get(p, ps.default), schema, ps) for p, ps in specs.items()}


def effective(d: dict, pname: str, default: Any) -> Any:
    """Raw (un-normalised) value for human messages: the stored value, or the
    schema default if absent."""
    return d.get(pname, default)


def declared_node_properties(schema: DomainSchema) -> set[str]:
    """Alle Node-Property-Namen, die irgendein Knotentyp deklariert."""
    out: set[str] = set()
    for spec in schema.node_types.values():
        out |= set(spec.properties)
    return out


def declared_edge_properties(schema: DomainSchema) -> set[str]:
    """Alle Edge-Property-Namen, die irgendeine erlaubte Kantenform traegt.

    Bewusst ueber ``allowed_edges`` und nicht ueber die Deklarationstabelle
    ``schema.edge_properties``: ein dort deklarierter, aber in keine Regel
    verdrahteter Name kann an keiner Kante vorkommen. Ihn in einem
    Ablationsprofil zuzulassen hiesse, eine Auswahl zu akzeptieren, die
    garantiert nichts tut.

    Lag als ``_declared_edge_properties`` privat in ``isomorph/compute.py``;
    umgezogen, als ``structure/probe.py`` denselben Strukturbegriff bauen musste.
    """
    return set(edge_prop_specs(schema))
