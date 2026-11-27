"""JSONL-Logger fuer Comparator-Calls.

Eine Datei pro Tag: ``sindbad/tools/comparator-runs/<YYYY-MM-DD>.jsonl``;
jeder Call ist eine JSON-Zeile mit dem im Plan festgelegten Schema (ts,
run_id, config_source, config_explicit, config_materialized, request,
response, status, elapsed_s, error, comment).

Append-only: mehrere parallele Caller (z.B. Eval-Run und Dashboard-Check
gleichzeitig) duerfen in dieselbe Tages-Datei schreiben -- jede Zeile wird
einzeln geoeffnet/geflusht/geschlossen, keine offenen File-Handles ueber
Process-Lebenszeit.
"""
from __future__ import annotations

import json
import os
import time
import uuid
from pathlib import Path
from typing import Any


def _default_log_root() -> Path:
    """Pfad ``$SINDBAD_ROOT/tools/comparator-runs/``.

    Das Package ist von keinem Repo-Layout mehr abhaengig -- Aufrufer setzen
    entweder die env var ``SINDBAD_ROOT`` (z.B. via Bootstrap in
    ``data-prep/src/evaluate/run.py``) oder uebergeben dem
    ``ComparatorRunLogger`` direkt einen ``log_root=``. Lieber explizit
    fehlschlagen als stillschweigend in einen falschen Pfad schreiben.
    """
    root = os.environ.get("SINDBAD_ROOT")
    if not root:
        raise RuntimeError(
            "SINDBAD_ROOT not set. Either export SINDBAD_ROOT=<repo>/sindbad "
            "or construct ComparatorRunLogger(log_root=<path>)."
        )
    return Path(root) / "tools" / "comparator-runs"


def short_run_id() -> str:
    """``YYYYMMDD_HHMMSS_xxxx`` mit 4-Hex-UUID, damit zwei Calls in derselben
    Sekunde kollisionsfrei bleiben."""
    return f"{time.strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:4]}"


class ComparatorRunLogger:
    """Append-Logger: pro Tag eine ``<YYYY-MM-DD>.jsonl``, jeder Call eine Zeile.

    Kein Context-Manager noetig -- jede Zeile wird einzeln geoeffnet, geschrieben
    und geschlossen. Aufrufer koennen einen eigenen ``log_root`` setzen (Tests).
    """

    def __init__(self, log_root: Path | None = None):
        self.log_root = log_root or _default_log_root()
        self.log_root.mkdir(parents=True, exist_ok=True)

    def _path_for_today(self) -> Path:
        return self.log_root / f"{time.strftime('%Y-%m-%d')}.jsonl"

    def log_call(self, *,
                 run_id: str,
                 config_source: str,
                 config_explicit: dict,
                 config_materialized: dict,
                 request: dict,
                 response: dict | None,
                 status: str,
                 elapsed_s: float,
                 error: dict | None,
                 comment: str) -> None:
        entry: dict[str, Any] = {
            "ts": time.strftime("%Y-%m-%dT%H:%M:%S"),
            "run_id": run_id,
            "config_source": config_source,
            "config_explicit": config_explicit,
            "config_materialized": config_materialized,
            "request": request,
            "response": response,
            "status": status,
            "elapsed_s": elapsed_s,
            "error": error,
            "comment": comment,
        }
        path = self._path_for_today()
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(entry, default=str, ensure_ascii=False) + "\n")
