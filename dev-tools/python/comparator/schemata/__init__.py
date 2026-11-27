"""Notations-Repraesentation.

Das Paket haelt die Definitionen der Notationen; das Objekt, in dem eine
geladene Notation steckt, heisst ``DomainSchema`` -- und ab hier im ganzen
Service schlicht ``schema``. Das Wort "notation" bleibt dem Domaenenbegriff
an der Aussenkante vorbehalten (``spec.notation``, ``--notation``).

Bundle aus drei Dingen:
    model       Pydantic-Definition (DomainSchema), beschreibt eine Notation
    registry    Loader: findet Built-in-Schemas in den Unterordnern (ERD/, UML/, ...)
                und akzeptiert Dicts/Pfade als Eingabe
    graph_io    dict <-> networkx.Graph: ueberfuehrt die Eingabe in die
                Repraesentation, gegen die alle weiteren Pipeline-Schritte arbeiten

Die JSON-Definitionen der Notationen liegen in Unterordnern (ERD/, UML/, BPMN/).
Der Loader durchsucht den Baum rekursiv und matched per "name"-Feld im JSON.

Achtung: neben den ``DomainSchema``-JSONs liegen dort auch die
``*.instance.schema.json`` -- das sind draft-2020-12 JSON-Schemas fuer die
Wire-Form, ein anderes Artefakt (siehe ``registry.load_instance_schema``).
"""
from .graph_io import dict_from_nx, nx_from_dict
from .guards import GraphInputError
from .model import DomainSchema, EdgeRule, NodeTypeDef, PropertySpec
from .registry import (
    load_builtin,
    load_from_dict,
    load_from_path,
    load_instance_schema,
    resolve,
    resolve_wire,
)

__all__ = [
    "DomainSchema",
    "EdgeRule",
    "GraphInputError",
    "NodeTypeDef",
    "PropertySpec",
    "dict_from_nx",
    "load_builtin",
    "load_from_dict",
    "load_from_path",
    "load_instance_schema",
    "nx_from_dict",
    "resolve",
    "resolve_wire",
]
