"""Loader fuer DomainSchemas.

Built-in-Schemata liegen als JSON in Unterordnern von src/schemata/ -- ein
Ordner je Notation (ERD/, UML/, BPMN/, ...). Der Loader durchsucht den
Baum rekursiv und matched per "name"-Feld im JSON; der Dateiname ist frei
waehlbar. So heisst load_builtin("erd_schlageter") einfach: "finde das JSON,
in dem 'name' == 'erd_schlageter' steht".

Eigene Schemata kann der Aufrufer als Dict oder Dateipfad uebergeben.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Mapping

from .model import DomainSchema

# The notation files live once, in <repo>/notation/ (shared with the dashboard).
# comparator/schemata/registry.py -> parents[4] is the repo root.
_BUILTINS_DIR = Path(__file__).resolve().parents[4] / "notation"


def _iter_builtin_jsons() -> list[Path]:
    """All JSON files below <repo>/notation/ (recursive)."""
    return sorted(_BUILTINS_DIR.rglob("*.json"))


def load_builtin(name: str) -> DomainSchema:
    """Laedt das Built-in-Schema, dessen 'name'-Feld dem Argument entspricht."""
    available: list[str] = []
    for jpath in _iter_builtin_jsons():
        try:
            data = json.loads(jpath.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if not isinstance(data, dict):
            continue
        schema_name = data.get("name")
        if schema_name == name:
            return load_from_dict(data)
        if isinstance(schema_name, str):
            available.append(schema_name)
    raise FileNotFoundError(
        f"Kein Built-in-Schema {name!r}. Verfuegbar: {sorted(set(available))}"
    )


def load_instance_schema(name: str) -> dict | None:
    """Built-in Wire-Instance-Schema fuer eine Notation -- oder ``None``.

    NICHT zu verwechseln mit dem ``DomainSchema`` aus ``load_builtin``: das
    beschreibt die Notation (Knotentypen, erlaubte Kanten), dieses hier
    beschreibt die Wire-Form der JSON-Eingabe. Zwei verschiedene Artefakte
    zum selben ``name``.

    Konvention: zum ``DomainSchema`` `{name}` (Pydantic, semantische Regeln)
    existiert -- falls vorhanden -- ein draft-2020-12 JSON-Schema
    `{name}.instance.schema.json` im selben Verzeichnis, das die Wire-Form
    einer einzelnen Submission beschreibt (z.B. dass jede Edge genau zwei
    Endpoints mit IDs hat). Es wird per Convention an der Const-Property
    `properties.schema.const == "{name}.v1"` identifiziert -- das ist ein
    Feld IM Wire-Dict, nicht der Name des DomainSchemas -- so kann auch
    eine spaetere Versionierung (.v2, ...) sauber nebeneinander liegen.

    Nicht jede Notation muss eines liefern: Notations ohne Instance-Schema
    laufen weiterhin nur durch die Pydantic-Semantik-Validierung. Das ist
    Absicht -- die Wire-Validierung ist ein zusaetzliches Gate, kein
    Pflichtbestandteil.
    """
    const = f"{name}.v1"
    for jpath in _iter_builtin_jsons():
        if not jpath.name.endswith(".instance.schema.json"):
            continue
        try:
            data = json.loads(jpath.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if not isinstance(data, dict):
            continue
        try:
            if data["properties"]["schema"]["const"] == const:
                return data
        except (KeyError, TypeError):
            continue
    return None


def load_from_dict(data: Mapping[str, Any]) -> DomainSchema:
    return DomainSchema.model_validate(dict(data))


def load_from_path(path: str | Path) -> DomainSchema:
    p = Path(path)
    return load_from_dict(json.loads(p.read_text(encoding="utf-8")))


def resolve(schema: DomainSchema | Mapping[str, Any] | str | None) -> DomainSchema:
    """Bequemer Universal-Loader fuer Bibliothek und Datei-Ebene der CLI.

        None              -> Default 'erd_schlageter'
        DomainSchema      -> 1:1
        dict              -> load_from_dict
        Pfad (existiert)  -> load_from_path
        str (sonst)       -> load_builtin (per Name)

    Diese Variante kann Dateien lesen und gehoert damit auf die Aufrufer-Seite:
    sie loest einen Pfad gegen das Arbeitsverzeichnis *des lesenden Prozesses*
    auf. Der Runner nimmt deshalb ``resolve_wire``.
    """
    if schema is None:
        return load_builtin("erd_schlageter")
    if isinstance(schema, DomainSchema):
        return schema
    if isinstance(schema, Mapping):
        return load_from_dict(schema)
    if isinstance(schema, str):
        p = Path(schema)
        if p.exists():
            return load_from_path(p)
        return load_builtin(schema)
    raise TypeError(f"Unbekannter Schema-Eingabetyp: {type(schema).__name__}")


def resolve_wire(schema: Mapping[str, Any] | str) -> DomainSchema:
    """Die strikte Variante fuer das, was ueber die Grenze kommt.

        dict -> load_from_dict   (die Notation liegt als Objekt vor)
        str  -> load_builtin     (ein Name, NIE ein Pfad)

    Der Unterschied zu ``resolve`` ist der fehlende ``exists()``-Test, und der
    ist der ganze Punkt: sonst laese ein ``notation``-String, der im
    Arbeitsverzeichnis des Servers zufaellig als Datei existiert, diese Datei
    ein. Damit haette der Kern doch wieder einen Dateizugriff -- den letzten,
    und den unauffaelligsten.
    """
    if isinstance(schema, Mapping):
        return load_from_dict(schema)
    if isinstance(schema, str):
        return load_builtin(schema)
    raise TypeError(f"Unbekannter Schema-Eingabetyp: {type(schema).__name__}")
