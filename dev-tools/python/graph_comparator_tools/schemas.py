"""Schema-Konstanten + Roh-IO fuer submission/correction-JSONs.

Single-Schema-Zustand: Submissions sind ``erd_schlageter.v1``; das ist die
einzige akzeptierte Form. Die Diff-Artefakte (correction.json /
correction_additive.json) tragen keinen Schema-Marker -- sie sind nackte
JSON-Arrays gegen das ``erd_diff.json``-Spec.

Der Submission-Schema-Name wird aus dem Spec-File in
``graph-comparator-service/src/schemata/ERD/`` gelesen. Damit existiert er
an genau einer Stelle.

``SCHEMA_NX_DIFF_V1`` bleibt als Konstante stehen: ``parser/nx_diff_v1.py``
schreibt das in den Output des Comparator-Diff-Wireformats. Wer den
Comparator-Output bauen oder lesen will, importiert die Konstante.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

# The notation files: <repo>/notation/. parents[3] = repo root.
_ERD_SCHEMATA_DIR = Path(__file__).resolve().parents[3] / "notation"


def _schema_const_from_spec(spec_filename: str) -> str:
    """Liest den Schemanamen aus dem 'const'-Wert von properties.schema im
    JSON-Schema-Spec-File. Garantiert, dass es keinen zweiten Ort gibt, an
    dem 'erd_schlageter.v1' o.ae. als String lebt.
    """
    path = _ERD_SCHEMATA_DIR / spec_filename
    spec = json.loads(path.read_text(encoding="utf-8"))
    try:
        return spec["properties"]["schema"]["const"]
    except (KeyError, TypeError) as e:
        raise RuntimeError(
            f"{path}: properties.schema.const fehlt -- Spec-File ist kaputt"
        ) from e


# Wire-Format -- Source of truth liegt im Spec-File.
SCHEMA_ERD_SCHLAGETER_V1 = _schema_const_from_spec(
    "erd_schlageter.instance.schema.json"
)

# Comparator-Output-Diff (parser/nx_diff_v1.py schreibt das in seinen Output).
SCHEMA_NX_DIFF_V1 = "schlageter-nx-diff.v1"

# meta.json-Wire-Format (data-prep/src/evaluate/meta_aggregate.py emittiert das).
SCHEMA_META_V1 = "meta.v1"


class SchemaError(ValueError):
    """obj['schema'] fehlt oder ist kein bekannter Wert."""


def detect_schema(obj: Any) -> str | None:
    """Liest obj['schema'] defensiv. Returns None wenn nicht gesetzt."""
    if not isinstance(obj, dict):
        return None
    schema = obj.get("schema")
    if isinstance(schema, str):
        return schema
    return None


def load_json(path: Path) -> Any:
    """Plain-JSON-Read, UTF-8. Keine Schema-Validierung."""
    return json.loads(Path(path).read_text(encoding="utf-8"))


_ACCEPTED_SUBMISSION_SCHEMAS = (SCHEMA_ERD_SCHLAGETER_V1,)


def load_submission(path: Path) -> tuple[dict, str]:
    """Laedt JSON von path und gibt (obj, schema) zurueck.

    Akzeptiert ausschliesslich ``erd_schlageter.v1``.
    """
    obj = load_json(path)
    schema = detect_schema(obj)
    if schema not in _ACCEPTED_SUBMISSION_SCHEMAS:
        raise SchemaError(
            f"{path}: schema={schema!r} nicht in "
            f"{ _ACCEPTED_SUBMISSION_SCHEMAS!r}"
        )
    return obj, schema


def dump_json_bytes(obj: Any) -> bytes:
    """Deterministische JSON-Bytes (UTF-8) fuer Hash-Vergleich + Schreiben.

    sort_keys=False, ensure_ascii=False, indent=2, trailing newline.
    """
    return (
        json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=False) + "\n"
    ).encode("utf-8")
