"""Dashboard-Helper: validiert einen schlageter-nx.v1-Graphen gegen das
Notations-Schema (Chen-Schlageter) via comparator-service.

Liest den Graphen aus stdin, ruft den validate-Step (target=submission),
gibt {ok, passed, problems} als Single-Line-JSON auf stdout aus.

Aufruf:
    echo '<nx-json>' | python -m graph_comparator_tools.cli.validate_one \\
        --comparator http://localhost:8000

Wird vom nx-Dashboard (vite-Middleware /api/validate) per child_process gespawnt.
Dieselbe Validate-Semantik wie overview_scan._validate_graph -- dieselben
Defaults (NOTATION, label_mode=warn, target=submission, fail_hard=False).

``label_mode=warn`` bringt das Aehnlichkeitspraedikat NICHT mehr mit: der
Fuzzy-Residual-Pass des identical-Steps ist seit der Umstellung opt-in
(``identical:similarity=on``). Wer die Ergebnisse mit Scans von davor
vergleicht, muss das wissen.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import traceback
from pathlib import Path

# SINDBAD_ROOT bootstrap (siehe overview_scan.py).
os.environ.setdefault(
    "SINDBAD_ROOT",
    str(Path(__file__).resolve().parents[3] / ".local"),
)

from .. import (  # noqa: E402  (after SINDBAD_ROOT bootstrap)
    ComparatorCall,
    ComparatorError,
    NOTATION,
    call_comparator,
)


def _emit(payload: dict, *, exit_code: int = 0) -> None:
    # Roh-UTF-8 via stdout.buffer (s. overview_scan._emit fuer Begruendung).
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") + b"\n"
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    sys.exit(exit_code)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--comparator", default="http://localhost:8000")
    ap.add_argument("--timeout", type=float, default=30.0)
    args = ap.parse_args(argv)

    try:
        raw = sys.stdin.read()
        if not raw.strip():
            _emit({"ok": False, "error_type": "EmptyInput",
                   "error": "stdin leer -- nx-Graph erwartet"}, exit_code=2)
        graph = json.loads(raw)
    except json.JSONDecodeError as ex:
        _emit({"ok": False, "error_type": "InvalidJson",
               "error": f"stdin kein JSON: {ex}"}, exit_code=2)
    except OSError as ex:
        _emit({"ok": False, "error_type": "IOError",
               "error": str(ex)}, exit_code=2)

    try:
        steps = [{"name": "validate",
                  "config": {"target": "submission", "fail_hard": False}}]
        call = ComparatorCall(
            comparator_url=args.comparator,
            reference=graph,
            submission=graph,
            notation=NOTATION,
            steps=steps,
            label_mode="warn",
            ged_timeout=None,
            ged_hard_timeout=None,
            ezd_hard_timeout=None,
            dev=False,
            timeout_s=args.timeout,
            config_source="validate_one",
            config_explicit={"steps": ["validate"], "target": "submission"},
            comment="",
        )
        result = call_comparator(call)
    except ComparatorError as ex:
        _emit({"ok": False, "error_type": "ComparatorError",
               "error": str(ex)}, exit_code=3)
    except Exception as ex:  # noqa: BLE001
        _emit({"ok": False, "error_type": type(ex).__name__,
               "error": str(ex), "trace": traceback.format_exc()}, exit_code=2)

    v = (result.get("validate") if isinstance(result, dict) else None) or {}
    _emit({
        "ok": True,
        "passed": bool(v.get("passed")),
        "problems": list(v.get("problems") or []),
    })


if __name__ == "__main__":
    main()
