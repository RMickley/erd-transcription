"""Validierung einer Submission auf zwei Ebenen.

Bewusst getrennt von der GED-Engine: Validierung ist KEIN Bestandteil des
Vergleichs, sondern ein eigener Pipeline-Schritt.

ACHTUNG, zwei verschiedene Dinge heissen hier "Schema" -- die Signaturen
unten halten sie konsequent auseinander:

    instance_schema   das draft-2020-12 JSON-Schema der Wire-Form
                      (``*.instance.schema.json``) -- Phase 1
    schema            das ``DomainSchema``, die Definition der Notation
                      (Knotentypen, erlaubte Kanten) -- Phase 2

Zwei Phasen, in dieser Reihenfolge:

    1. STRUKTUR    -- ``validate_structure(data, instance_schema)``
       Pruefung des Wire-Dicts gegen das Instance-JSON-Schema (draft 2020-12)
       in ``schemata/ERD/erd_schlageter.instance.schema.json``. Faengt Wire-
       Drift ab: ``additionalProperties``, ``enum``-Werte fuer ``type``/``key``,
       Pflichtfelder, endpoints-als-Liste-der-Laenge-2. Laeuft VOR
       ``nx_from_dict``: Strukturfehler duerfen Semantikfehler nicht
       ueberdecken, sonst landet z.B. ein deklarierter ``type=frob`` als
       Knoten im Graphen und der Semantik-Check meldet hinterher
       "unbekannter type" -- die eigentliche Ursache (das Wire-dict ist
       schon nicht spec-konform) ginge unter.

    2. SEMANTIK    -- ``validate_semantic(g, schema)``
       Pruefung des bereits konstruierten ``nx.Graph`` gegen das
       ``DomainSchema``. Hier laufen die Schlageter-eigenen Regeln:
           * jeder Knotentyp ist im Schema deklariert
           * Knoten-Properties entsprechen Typ + Enum aus der Spezifikation
           * jede Kante ist von mindestens einer ``allowed_edges``-Regel
             abgedeckt
           * ``required_properties`` an der Kante sind gesetzt
           * Kanten-Properties entsprechen Typ + Enum

``label``-Pflicht prueft die Validierung bewusst NICHT -- leere Labels sind
in einigen Notationen zulaessig. Was hier wirklich Pflicht ist, kommt aus
dem ``DomainSchema``.

Der dritte exportierte Helper ``assert_valid`` bleibt fuer Aufrufer
erhalten, die nur ein "alles gut, sonst raise"-Verhalten brauchen.
"""
from __future__ import annotations

from typing import Any

import networkx as nx

from ...errors import GraphInputError
from ...schemata.model import DomainSchema, PropertySpec

_TYPE_CHECKS = {
    "string": lambda v: isinstance(v, str),
    "boolean": lambda v: isinstance(v, bool),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
}


# --------------------------------------------------------------------------- #
# Phase 1 -- Strukturpruefung gegen das Wire-Instance-Schema (jsonschema).
# --------------------------------------------------------------------------- #

def validate_structure(data: Any, instance_schema: dict) -> list[str]:
    """Wire-dict gegen ein draft-2020-12 JSON-Schema validieren.

    Liefert die Liste aller Strukturprobleme (leer == sauber). Jeder Eintrag
    ist ein kurzer Klartext mit JSON-Pointer-Pfad und der Verstoss-Botschaft,
    z.B. ``edges[2].endpoints: must contain only specified items``.

    ``jsonschema`` wird lokal importiert, damit der Modulimport auch dann
    funktioniert, wenn die Lib (noch) nicht installiert ist; der ImportError
    schlaegt erst beim tatsaechlichen Aufruf durch -- mit eindeutiger
    Botschaft, was zu tun ist (``pip install jsonschema``).
    """
    try:
        from jsonschema import Draft202012Validator
    except ImportError as exc:  # noqa: F841 -- die Botschaft sagt das Wie
        raise GraphInputError(
            "Wire-Strukturpruefung braucht das Paket 'jsonschema' "
            "(>=4.18). Installation: 'pip install jsonschema'."
        ) from exc

    validator = Draft202012Validator(instance_schema)
    problems: list[str] = []
    for err in sorted(validator.iter_errors(data), key=lambda e: list(e.absolute_path)):
        path = "/".join(str(p) for p in err.absolute_path) or "<root>"
        problems.append(f"{path}: {err.message}")
    return problems


def assert_structure_valid(data: Any, instance_schema: dict) -> None:
    """Wirft ``GraphInputError`` mit allen Strukturproblemen, sonst ``None``.

    Wird vom Loader im ``core/runner.py`` aufgerufen -- noch vor
    ``nx_from_dict`` --, damit ein kaputtes Wire-Dict NICHT durch die
    Guards/den Semantik-Check tropft und dort einen weniger praezisen Fehler
    produziert.
    """
    problems = validate_structure(data, instance_schema)
    if problems:
        raise GraphInputError(
            "Wire-Struktur entspricht nicht dem Instance-Schema:\n  - "
            + "\n  - ".join(problems)
        )


# --------------------------------------------------------------------------- #
# Phase 2 -- Semantikpruefung des konstruierten Graphen gegen das DomainSchema.
# --------------------------------------------------------------------------- #

def _check_property(name: str, value: Any, spec: PropertySpec, where: str) -> list[str]:
    problems: list[str] = []
    if spec.type is not None and not _TYPE_CHECKS[spec.type](value):
        problems.append(
            f"{where}: Property {name!r} hat Typ {type(value).__name__}, erwartet {spec.type}"
        )
    if spec.enum is not None and value not in spec.enum:
        problems.append(
            f"{where}: Property {name!r}={value!r} nicht in enum={spec.enum!r}"
        )
    return problems


def _edges_with_key(g: nx.Graph):
    """``(u, v, key, attrs)`` je Kante; ``key`` ist ``None`` bei einfachen
    Graphen, wo es keinen gibt."""
    if g.is_multigraph():
        yield from g.edges(keys=True, data=True)
    else:
        for u, v, d in g.edges(data=True):
            yield u, v, None, d


def _edge_where(g: nx.Graph, u, v, k) -> str:
    """Ortsangabe einer Kante fuer die Problemmeldung.

    Der networkx-key kommt nur dann dazu, wenn es zwischen ``u`` und ``v``
    tatsaechlich mehrere Kanten gibt -- sonst waere die Meldung ohne Not
    unleserlich. Genau dort ist ``Kante u-v`` aber mehrdeutig: bei einer
    reflexiven Beziehung mit zwei Teilnahmen saehen die Meldungen zu beiden
    Kanten identisch aus, und der Leser koennte nicht sagen, ob eine oder beide
    betroffen sind.
    """
    if k is not None and g.number_of_edges(u, v) > 1:
        return f"Kante {u}-{v} (#{k})"
    return f"Kante {u}-{v}"


def validate_semantic(g: nx.Graph, schema: DomainSchema) -> list[str]:
    """Semantik-Pruefung. Liefert die Liste der Probleme (leer == gueltig)."""
    problems: list[str] = []

    for nid, d in g.nodes(data=True):
        t = d.get("type")
        if t not in schema.node_types:
            problems.append(f"Knoten {nid!r}: unbekannter type={t!r}")
            continue
        for pname, pspec in schema.node_types[t].properties.items():
            if pname in d:
                problems.extend(_check_property(pname, d[pname], pspec, f"Knoten {nid!r}"))

    # Ueber jede Kante einzeln, Parallelkanten eingeschlossen: eine reflexive
    # Beziehung traegt zwei Kanten zwischen denselben Knoten, und beide muessen
    # ihre eigenen required_properties mitbringen.
    for u, v, k, d in _edges_with_key(g):
        where = _edge_where(g, u, v, k)
        tu = g.nodes[u].get("type")
        tv = g.nodes[v].get("type")
        rules = schema.matching_edge_rules(tu, tv) if tu and tv else []
        if not rules:
            problems.append(
                f"{where}: keine erlaubte Verbindung zwischen "
                f"type={tu!r} und type={tv!r}"
            )
            continue
        # Mindestens eine Regel muss die Kante komplett (required + Property-Checks)
        # abdecken. Typischerweise gibt es eine Regel pro Typpaar.
        edge_ok_for_some_rule = False
        last_problems: list[str] = []
        for rule in rules:
            local: list[str] = []
            for pname, pspec in rule.required_properties.items():
                if pname not in d:
                    local.append(
                        f"{where}: required property {pname!r} fehlt"
                    )
                else:
                    local.extend(_check_property(pname, d[pname], pspec, where))
            for pname, pspec in rule.properties.items():
                if pname in d:
                    local.extend(_check_property(pname, d[pname], pspec, where))
            if not local:
                edge_ok_for_some_rule = True
                break
            last_problems = local
        if not edge_ok_for_some_rule:
            problems.extend(last_problems)

    return problems


# --------------------------------------------------------------------------- #
# Kompatibilitaets-Aliase fuer bestehende Aufrufer.
# --------------------------------------------------------------------------- #

# Historischer Alias fuer Aufrufer, die ``validate(g, schema)`` importieren.
# Das blanke ``validate`` meint IMMER die Semantik-Phase gegen das
# ``DomainSchema`` -- nie die Wire-Strukturpruefung aus Phase 1. Genau diese
# Zweideutigkeit ist der Grund, warum validate/step.py inzwischen direkt
# ``validate_semantic`` importiert; neuer Code sollte das auch tun.
validate = validate_semantic


def assert_valid(g: nx.Graph, schema: DomainSchema) -> None:
    """Wie ``validate_semantic``, aber wirft bei Problemen ein
    ``GraphInputError`` (das eine Eingabefehler-Vokabular -- CLI exit 1 /
    API 422).
    """
    problems = validate_semantic(g, schema)
    if problems:
        raise GraphInputError(
            f"Ungueltiges {schema.name}-Modell:\n  - " + "\n  - ".join(problems)
        )
