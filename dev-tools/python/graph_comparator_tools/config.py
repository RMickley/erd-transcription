"""Config-Layer fuer Comparator-Calls.

Drei Verantwortungen:

1. ``load_call_config()`` -- Laedt eine Call-Config aus Datei ODER Inline-JSON
   und prueft auf bekannte Schluessel. Unbekanntes ist ein ValueError, damit
   Tippfehler nicht stillschweigend ignoriert werden.

2. ``FROZEN_SPEC`` + ``materialize_call_config()`` -- Default-Werte
   (Frozen-Spec nach Plan), die beim Call in die explizite Vollkonfig
   materialisiert werden. Im Log steht damit immer die volle, explizite
   Config -- nachvollziehbar auch wenn der User nur ein paar Felder gesetzt
   hat.

3. ``load_mode()`` -- Laedt eine Step-Liste aus ``configs/<name>.json``
   (z.B. ``fast.json`` / ``ged.json``). Gleiche Datei wie comparator-service
   CLI/API; muss also nicht doppelt gepflegt werden.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .http import (
    ComparatorError,
    DEFAULT_EZD_HARD_TIMEOUT,
    DEFAULT_GED_HARD_TIMEOUT,
    DEFAULT_GED_TIMEOUT,
    NOTATION,
)

# Configs (fast.json, ged.json) liegen im Package-Root unter ``configs/``.
# Anker: <pkg>/graph_comparator_tools/config.py -> parents[1] = Package-Root.
_CONFIGS_DIR = Path(__file__).resolve().parents[1] / "configs"


CALL_CONFIG_KEYS = {
    "root", "task", "comparator", "label_mode",
    "ged_timeout", "ged_hard_timeout", "ezd_hard_timeout", "dev",
    "fast_steps", "ged_steps", "notation",
}


# Frozen-Spec: alle Default-Werte, die ein Call kennt. Wer auf Default zurueck-
# faellt, sieht im Log unter ``config_materialized`` exakt diese Werte; der
# User-Eingabe-Block bleibt unter ``config_explicit`` daneben stehen.
# Werte spiegeln die heutigen run.py/_DEFAULTS + http.py/DEFAULT_*-Konstanten.
FROZEN_SPEC: dict[str, Any] = {
    "comparator": "http://localhost:8000",
    "notation": NOTATION,
    "label_mode": "warn",
    "ged_timeout": DEFAULT_GED_TIMEOUT,
    "ged_hard_timeout": DEFAULT_GED_HARD_TIMEOUT,
    "ezd_hard_timeout": DEFAULT_EZD_HARD_TIMEOUT,
    "dev": False,
}


def load_call_config(source: str) -> dict:
    """Laedt eine Call-Config aus Datei ODER Inline-JSON-String (Heuristik:
    String beginnt nach lstrip mit '{' oder '[' -> JSON-Parse; sonst -> Pfad).
    Unbekannte Schluessel sind ValueError."""
    s = str(source).lstrip()
    if s.startswith("{") or s.startswith("["):
        try:
            data = json.loads(source)
        except json.JSONDecodeError as ex:
            raise ValueError(f"Inline-Call-Config: Invalid JSON: {ex}") from ex
        origin = "inline JSON"
    else:
        path = Path(source)
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as ex:
            raise ValueError(f"Call-Config {str(path)!r}: {ex}") from ex
        origin = f"file {str(path)!r}"
    if not isinstance(data, dict):
        raise ValueError(
            f"Call-Config in {origin} muss ein JSON-Objekt sein, gefunden: "
            f"{type(data).__name__}."
        )
    unknown = set(data) - CALL_CONFIG_KEYS
    if unknown:
        raise ValueError(
            f"Unbekannte Schluessel in Call-Config ({origin}): "
            f"{sorted(unknown)}. Erlaubt: {sorted(CALL_CONFIG_KEYS)}."
        )
    return data


def materialize_call_config(explicit: dict) -> dict:
    """FROZEN_SPEC + explicit. Nicht angegebene Felder bekommen Default-Werte
    aus FROZEN_SPEC. ``fast_steps``/``ged_steps`` werden hier NICHT
    materialisiert -- Step-Resolution macht der Aufrufer via ``load_mode``."""
    return {**FROZEN_SPEC, **explicit}


def load_mode(name: str) -> list[dict]:
    """Lade eine Step-Liste aus ``configs/<name>.json``.

    Format pro Datei: ``{"steps": [{"name": ..., "config": {...}}, ...]}`` --
    exakt das Step-Sub-Schema, das auch der comparator-service erwartet.
    """
    path = _CONFIGS_DIR / f"{name}.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as ex:
        raise ComparatorError(f"Mode '{name}' nicht gefunden: {path}") from ex
    except (OSError, json.JSONDecodeError) as ex:
        raise ComparatorError(f"Mode '{name}' nicht lesbar ({path}): {ex}") from ex
    steps = data.get("steps")
    if not isinstance(steps, list):
        raise ComparatorError(
            f"Mode '{name}' ({path}): erwarte ein 'steps'-Array, gefunden: "
            f"{type(steps).__name__}."
        )
    return steps
