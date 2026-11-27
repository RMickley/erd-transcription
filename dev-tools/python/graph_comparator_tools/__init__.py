"""Sauberer Entry-Point gegen den graph-comparator-service + Graph-/Schema-
Tooling, das vom Service unabhaengig laeuft.

Schichten:
* ``api`` -- Public API: ``call_comparator(ComparatorCall) -> dict``.
* ``config`` -- Call-Configs laden, materialisieren, Step-Modes laden.
* ``http`` -- Low-Level: Spec bauen, POST, Body parsen, per-Step-Fallback.
* ``logger`` -- JSONL-Logger pro Tag unter
  ``sindbad/tools/comparator-runs/<YYYY-MM-DD>.jsonl``.
* ``schemas`` -- Schema-Konstanten + Roh-IO (erd_schlageter.v1).
* ``parser`` -- ``diff_apply_na`` (06-jsoned correction-ops auf einen
  schlageter-nx.v1-Graphen anwenden, kein Kaskaden-Remove) und
  ``nx_diff_v1`` (Comparator-Output-Diff).
* ``repo`` -- Dataset-Layout-Repo (Filenames, DatasetRepo).
* ``normstats`` -- Kennzahlen der Normalisierung ueber einen Korpus
  (Reduktionsraten, Wachstumskurve, Messprofile ts1-ts3). Bewusst hier und
  nicht im Service: der Service vergleicht ein Paar Graphen, diese Zahlen
  beschreiben viele. Wird nicht mit-importiert -- ``from
  graph_comparator_tools.normstats import label_stats``.
"""
from .api import ComparatorCall, call_comparator
from .config import (
    CALL_CONFIG_KEYS,
    FROZEN_SPEC,
    load_call_config,
    load_mode,
    materialize_call_config,
)
from .http import (
    DEFAULT_EZD_HARD_TIMEOUT,
    DEFAULT_GED_HARD_TIMEOUT,
    DEFAULT_GED_TIMEOUT,
    DEFAULT_LANGUAGE,
    NOTATION,
    ComparatorError,
)
from .logger import ComparatorRunLogger
from .parser.diff_apply_na import apply_diff_na
from .parser.nx_diff_v1 import apply_nx_diff, compute_nx_diff, invert_nx_diff
from .render.dot import (
    edges_table,
    graph_stats,
    graph_to_dot,
    load_graph,
    nodes_table,
    warnings_text,
)
from .repo.dataset_repo import DatasetRepo, Filenames
from .schemas import (
    SCHEMA_ERD_SCHLAGETER_V1,
    SCHEMA_META_V1,
    SchemaError,
    detect_schema,
    dump_json_bytes,
    load_json,
    load_submission,
)

__all__ = [
    "CALL_CONFIG_KEYS",
    "ComparatorCall",
    "ComparatorError",
    "ComparatorRunLogger",
    "DEFAULT_EZD_HARD_TIMEOUT",
    "DEFAULT_GED_HARD_TIMEOUT",
    "DEFAULT_GED_TIMEOUT",
    "DEFAULT_LANGUAGE",
    "DatasetRepo",
    "FROZEN_SPEC",
    "Filenames",
    "NOTATION",
    "SCHEMA_ERD_SCHLAGETER_V1",
    "SCHEMA_META_V1",
    "SchemaError",
    "apply_diff_na",
    "apply_nx_diff",
    "call_comparator",
    "compute_nx_diff",
    "detect_schema",
    "dump_json_bytes",
    "edges_table",
    "graph_stats",
    "graph_to_dot",
    "invert_nx_diff",
    "load_call_config",
    "load_graph",
    "load_json",
    "load_mode",
    "load_submission",
    "materialize_call_config",
    "nodes_table",
    "warnings_text",
]
