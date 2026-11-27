"""DomainSchema: Pydantic-Beschreibung einer Notation.

Das Schema beschreibt deklarativ:
    node_types     welche Knotentypen es gibt und welche Properties sie tragen
    allowed_edges  zwischen welchen Typen Kanten erlaubt sind und welche
                   Properties an diesen Kanten zulaessig oder verpflichtend sind

Beispiel ER (Kurstext 01671):

    {
      "name": "erd_schlageter",
      "graph_class": "MultiGraph",
      "node_types": {
        "entity":       {"properties": {"weak": {"type": "boolean", "default": false}}},
        "relationship": {},
        "isa":          {},
        "attribute":    {"properties": {"key": {"enum": ["none", "primary", "partial"], "default": "none"}}}
      },
      "edge_properties": {
        "cardinality": {"tuple": [{"type": "string"}, {"type": "string"}]},
        "supertype":   {"type": "boolean", "default": false}
      },
      "allowed_edges": [
        {"between": [["entity", "relationship", "attribute"], ["attribute"]]},
        {"between": [["entity"], ["relationship"]], "properties": ["cardinality"]},
        {"between": [["entity"], ["isa"]],          "properties": ["supertype"]}
      ]
    }

``edge_properties`` ist eine Top-Level-Tabelle, in der Kanten-Properties einmal
deklariert werden. ``allowed_edges[*].properties`` kann dann als Liste von Refs
auf diese Tabelle geschrieben werden (DRY); die alte Dict-Form bleibt zulaessig.

Pydantic validiert das Schema selbst beim Laden (Tippfehler in Typ-Referenzen,
Enum-Konsistenz). So fallen kaputte Schemata frueh auf, nicht erst beim
ersten compare-Aufruf.
"""
from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator


class PropertySpec(BaseModel):
    """Spezifikation einer Knoten- oder Kantenproperty.

    ``tuple`` macht aus einer Property einen Tupel-Wert fester Stelligkeit, in
    dem jede Position wieder per PropertySpec beschrieben ist (z. B. ER-
    Kardinalitaet als zweistelliges Tupel). ``tuple`` schliesst sich mit
    ``type``/``enum`` aus.

    ``extra="forbid"`` faengt Schema-JSONs mit unbekannten Feldern (z. B. einer
    versehentlich verschachtelten ``array``-Form) schon beim Laden ab, statt
    sie still zu leerer Spec degenerieren zu lassen und der Pipeline einen
    Laufzeit-Crash zu schenken.
    """

    model_config = ConfigDict(extra="forbid")

    type: Optional[Literal["string", "boolean", "integer", "number"]] = None
    enum: Optional[list[Any]] = None  # erlaubt None als Eintrag
    tuple: Optional[list["PropertySpec"]] = None
    default: Any = None

    @model_validator(mode="after")
    def _konsistent(self):
        if self.tuple is not None and (self.type is not None or self.enum is not None):
            raise ValueError("tuple schliesst type/enum aus")
        if self.enum is not None and self.default is not None and self.default not in self.enum:
            raise ValueError(
                f"default={self.default!r} ist nicht in enum={self.enum!r}"
            )
        return self


class NodeTypeDef(BaseModel):
    """Definition eines Knotentyps."""

    properties: dict[str, PropertySpec] = Field(default_factory=dict)


class EdgeRule(BaseModel):
    """Eine erlaubte Kantenform.

    between ist ein Paar von Typ-Mengen [A, B]: die Kante laeuft zwischen
    einem Typ aus A und einem aus B (symmetrisch, da der Graph ungerichtet
    ist; falls graph_class == "DiGraph" gilt: Quelle aus A, Ziel aus B).

    Eine Regel sagt, welche Kanten *erlaubt* sind -- nicht, wie oft. Unter
    ``MultiGraph`` darf dasselbe Knotenpaar mehrfach verbunden sein; die
    Multiplizitaet ist Fachaussage der Einsendung und wird hier nicht
    begrenzt.

    properties           optionale Properties an der Kante (Enum/Type-Check)
    required_properties  muessen gesetzt sein und passend zur Spezifikation
    """

    between: tuple[list[str], list[str]]
    properties: dict[str, PropertySpec] = Field(default_factory=dict)
    required_properties: dict[str, PropertySpec] = Field(default_factory=dict)


class EdgeEndpointSpec(BaseModel):
    """Wie ein Edge-Endpoint im Wire-Format aussieht.

    Verankerung der id-only-Konvention: ein Endpoint traegt genau die
    Felder, die in ``keys`` stehen. Default ``["id"]`` reicht fuer alle
    heutigen Notationen -- der Knotentyp lebt am Knoten, nicht am Endpoint.
    """

    model_config = ConfigDict(extra="forbid")

    arity: int = 2
    keys: list[str] = Field(default_factory=lambda: ["id"])


class DomainSchema(BaseModel):
    """Vollstaendige Beschreibung einer Notation."""

    name: str
    # ``MultiGraph`` traegt Parallelkanten zwischen demselben Knotenpaar -- die
    # Darstellung einer reflexiven Beziehung (Entitaet zweimal an derselben
    # Beziehung). ``MultiDiGraph`` steht bewusst nicht hier: keine Notation
    # braucht es heute, und ein unerreichbarer Zweig ist ein ungetesteter.
    graph_class: Literal["Graph", "DiGraph", "MultiGraph"] = "Graph"
    node_types: dict[str, NodeTypeDef]
    # Wiederverwendbare Edge-Property-Specs. Referenzierbar aus
    # ``allowed_edges[*].properties`` per Listen-Form (Refs auf Namen).
    edge_properties: dict[str, PropertySpec] = Field(default_factory=dict)
    # Wire-Form eines Endpoints. Default ``{arity: 2, keys: ["id"]}`` --
    # damit traegt das DomainSchema die Wahrheit ueber die Endpoint-Form,
    # nicht laenger nur das Wire-Instance-Schema.
    edge_endpoints: EdgeEndpointSpec = Field(default_factory=EdgeEndpointSpec)
    allowed_edges: list[EdgeRule] = Field(default_factory=list)
    # Werte, die fuer den Vergleich als gleichbedeutend gelten sollen.
    # Beispiel: [["n", "m"]] -> in der Engine zaehlt cardinality=n == cardinality=m.
    equivalents: list[list[Any]] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def _resolve_edge_property_refs(cls, data: Any) -> Any:
        """Loest ``allowed_edges[*].properties: ["name", ...]`` (Listen-Refs auf
        die Top-Level-``edge_properties``-Tabelle) zu Dict-Form auf, bevor
        ``EdgeRule`` validiert. Dict-Form bleibt unveraendert durchgereicht.
        """
        if not isinstance(data, dict):
            return data
        table = data.get("edge_properties") or {}
        rules = data.get("allowed_edges")
        if not isinstance(rules, list):
            return data
        for i, rule in enumerate(rules):
            if not isinstance(rule, dict):
                continue
            props = rule.get("properties")
            if not isinstance(props, list):
                continue
            resolved: dict = {}
            for name in props:
                if name not in table:
                    raise ValueError(
                        f"allowed_edges[{i}].properties: unbekannte edge-property "
                        f"{name!r} (nicht in edge_properties deklariert)"
                    )
                resolved[name] = table[name]
            rule["properties"] = resolved
        return data

    @model_validator(mode="after")
    def _kanten_typen_existieren(self):
        known = set(self.node_types.keys())
        for i, rule in enumerate(self.allowed_edges):
            for side_index, side in enumerate(rule.between):
                for t in side:
                    if t not in known:
                        raise ValueError(
                            f"allowed_edges[{i}].between[{side_index}]: "
                            f"unbekannter Knotentyp {t!r}"
                        )
        return self

    def edge_property_specs(self, type_u: str, type_v: str) -> dict[str, PropertySpec]:
        """Liefert die Vereinigung aller Property-Specs der Regeln, die das
        Typpaar (type_u, type_v) abdecken. Dient den Providern dazu, alle
        relevanten Properties an einer Kante zu kennen, ohne den Regeltyp zu
        kennen.
        """
        out: dict[str, PropertySpec] = {}
        for rule in self.matching_edge_rules(type_u, type_v):
            out.update(rule.properties)
            out.update(rule.required_properties)
        return out

    def matching_edge_rules(self, type_u: str, type_v: str) -> list[EdgeRule]:
        """Alle Regeln, die das Typpaar (type_u, type_v) zulassen."""
        out: list[EdgeRule] = []
        for rule in self.allowed_edges:
            a, b = rule.between
            if (type_u in a and type_v in b) or (type_u in b and type_v in a):
                out.append(rule)
        return out

    def equivalents_for(self, value: Any) -> set:
        """Die Aequivalenz-Gruppe, zu der `value` gehoert (inkl. sich selbst).
        Wenn der Wert in keiner Gruppe steht: {value}.
        """
        for group in self.equivalents:
            if value in group:
                return set(group)
        return {value}
