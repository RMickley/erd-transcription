"""Dashboard-Helper: Batch-Match aller matchbaren Items gegen die
Task-Reference. Pro Item wird submission + (optional) correction + (optional)
correction_additive zu einem Graphen aufgebaut und gegen
``<task>/reference.json`` mit den Comparator-Steps ``identical`` + ``isomorph``
verglichen. additive ist drin: der Match prueft das jeweils aktuelle Gesamtbild
(alle vorhandenen Reviewer-Stages angewandt) gegen die Musterloesung.

Wird vom nx-Dashboard (vite-Middleware) per child_process aufgerufen.
Output ist ein einziges JSON-Objekt auf stdout (kein Persistieren ins
Manifest, kein UI-Block bei Fail -- der Knopf zeigt das Ergebnis nur an).

Aufruf:
    python -m graph_comparator_tools.cli.reference_match \\
        --root data/06-jsoned \\
        --comparator http://localhost:8000 \\
        --workers 4

Erfolgs-Output (single-line JSON):
    {"ok": true,
     "summary": {"total": N, "pass": N, "fail": N, "error": N},
     "items": [{"uid": "...", "ok": true, "passed": bool,
                "has_correction": bool, "has_additive": bool,
                "identical_passed": bool,
                "warnings": [...], "elapsed_s": float}, ...],
     "elapsed_s": float}
Fehler-Output:
    {"ok": false, "error_type": "...", "error": "..."}

Kandidaten: jede UID unter ``<root>/<task>/<id>/`` mit vorhandener
``submission.json``, deren Task eine ``reference.json`` besitzt. Stage-Status
wird bewusst NICHT geprueft -- Reviewer wollen den Match auch sehen, solange
die Submission noch ``in_Arbeit`` ist.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

# SINDBAD_ROOT bootstrap (Vorbild: cli/additive_check.py).
os.environ.setdefault(
    "SINDBAD_ROOT",
    str(Path(__file__).resolve().parents[3] / ".local"),
)

from .. import (  # noqa: E402  (after SINDBAD_ROOT bootstrap)
    ComparatorCall,
    ComparatorError,
    DatasetRepo,
    NOTATION,
    call_comparator,
)
from ..parser.diff_apply_na import apply_diff_na  # noqa: E402


def _emit(payload: dict, *, exit_code: int = 0) -> None:
    # Roh-UTF-8 via stdout.buffer (s. overview_scan._emit fuer Begruendung).
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") + b"\n"
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    sys.exit(exit_code)


def _load_json(p: Path) -> dict | list:
    return json.loads(p.read_text(encoding="utf-8"))


def _process_one(
    task: str, ds_id: str, root: Path, comparator_url: str,
) -> dict:
    """Match fuer genau eine UID. Voraussetzung: Caller hat schon gefiltert."""
    uid = f"{task}/{ds_id}"
    t0 = time.monotonic()
    ds_dir = root / task / ds_id
    sub_path = ds_dir / "submission.json"
    corr_path = ds_dir / "correction.json"
    addi_path = ds_dir / "correction_additive.json"
    ref_path = root / task / "reference.json"

    try:
        if not sub_path.is_file():
            return {"uid": uid, "ok": False,
                    "error_type": "MissingSubmission",
                    "error": f"submission.json fehlt: {sub_path}",
                    "elapsed_s": round(time.monotonic() - t0, 3)}
        if not ref_path.is_file():
            return {"uid": uid, "ok": False,
                    "error_type": "MissingReference",
                    "error": f"reference.json fehlt: {ref_path}",
                    "elapsed_s": round(time.monotonic() - t0, 3)}

        submission = _load_json(sub_path)
        reference = _load_json(ref_path)
        correction = _load_json(corr_path) if corr_path.is_file() else None
        additive = _load_json(addi_path) if addi_path.is_file() else None

        # 06-jsoned: submission ist schlageter-nx.v1, correction/additive sind
        # Plain-Arrays gegen erd_diff.json -- apply via apply_diff_na.
        # Reihenfolge ist load-bearing: erst correction, dann additive auf das
        # Ergebnis von correction (running graph). Damit entspricht das dem
        # gegreenlighteten Gesamtbild aus dem jsx-Dashboard.
        # Kein Kaskaden-Remove: Node-Remove-Ops loeschen nur den Node, nicht
        # inzidente Edges -- der Reviewer haengt das explizite remove-edge mit
        # dazu.
        corrected = submission
        warnings: list[str] = []
        for label, ops in (("correction", correction), ("additive", additive)):
            if ops is None:
                continue
            if not isinstance(ops, list):
                return {"uid": uid, "ok": False,
                        "error_type": f"{label.capitalize()}Format",
                        "error": f"{label}.json ist kein Array: {type(ops).__name__}",
                        "elapsed_s": round(time.monotonic() - t0, 3)}
            corrected, w = apply_diff_na(corrected, ops)
            warnings.extend(f"[{label}] {m}" for m in (w or []))

        result = call_comparator(ComparatorCall(
            reference=reference,
            submission=corrected,
            steps=[
                {"name": "identical", "config": {}},
                {"name": "isomorph", "config": {}},
            ],
            timeout_s=None,
            config_source=f"reference-match {uid}",
            config_explicit={
                "task": task, "id": ds_id,
                "comparator": comparator_url,
                "steps": ["identical", "isomorph"],
            },
            comment="",
            comparator_url=comparator_url,
            notation=NOTATION,
            label_mode="warn",
            ged_timeout=None,
            ged_hard_timeout=None,
            ezd_hard_timeout=None,
            dev=False,
        ))
        ident = result.get("identical") or {}
        iso = result.get("isomorph") or {}
        return {
            "uid": uid,
            "ok": True,
            "passed": bool(iso.get("passed")),
            "has_correction": correction is not None,
            "has_additive": additive is not None,
            "identical_passed": bool(ident.get("passed")),
            "warnings": warnings,
            "elapsed_s": round(time.monotonic() - t0, 3),
        }
    except ComparatorError as ex:
        return {"uid": uid, "ok": False, "error_type": "ComparatorError",
                "error": str(ex),
                "elapsed_s": round(time.monotonic() - t0, 3)}
    except (OSError, json.JSONDecodeError) as ex:
        return {"uid": uid, "ok": False, "error_type": type(ex).__name__,
                "error": f"Datei nicht lesbar/parsebar: {ex}",
                "elapsed_s": round(time.monotonic() - t0, 3)}
    except Exception as ex:                              # noqa: BLE001
        return {"uid": uid, "ok": False, "error_type": type(ex).__name__,
                "error": str(ex),
                "elapsed_s": round(time.monotonic() - t0, 3)}


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default="data/06-jsoned",
                    help="Datensatz-Wurzel relativ zum cwd (data-prep/).")
    ap.add_argument("--comparator", default="http://localhost:8000")
    ap.add_argument("--workers", type=int, default=4,
                    help="Parallele Comparator-Calls. Default 4.")
    args = ap.parse_args(argv)

    t0 = time.monotonic()
    try:
        root = Path(args.root).resolve()
        if not root.is_dir():
            _emit({"ok": False, "error_type": "MissingRoot",
                   "error": f"root nicht gefunden: {root}"}, exit_code=2)

        # Kandidaten direkt aus dem Filesystem -- jede UID mit submission.json,
        # deren Task eine reference.json hat. Kein Stage-Filter; der Reviewer
        # will den Match auch fuer in_Arbeit/offen-Items sehen, solange er
        # technisch laufen kann.
        repo = DatasetRepo(root)
        candidates: list[tuple[str, str]] = []
        for task, ds_id, ds_dir in repo.iter_uids():
            if not (ds_dir / "submission.json").is_file():
                continue
            if not (root / task / "reference.json").is_file():
                continue
            candidates.append((task, ds_id))

        items: list[dict] = []
        workers = max(1, args.workers)
        if candidates:
            with ThreadPoolExecutor(max_workers=workers) as pool:
                futures = [pool.submit(_process_one, t, i, root, args.comparator)
                           for t, i in candidates]
                for fut in futures:
                    items.append(fut.result())

        items.sort(key=lambda r: r["uid"])

        summary = {
            "total": len(items),
            "pass": sum(1 for it in items if it.get("ok") and it.get("passed")),
            "fail": sum(1 for it in items
                        if it.get("ok") and not it.get("passed")),
            "error": sum(1 for it in items if not it.get("ok")),
        }
        _emit({
            "ok": True,
            "summary": summary,
            "items": items,
            "elapsed_s": round(time.monotonic() - t0, 3),
        })
    except Exception as ex:                              # noqa: BLE001
        _emit({"ok": False, "error_type": type(ex).__name__,
               "error": str(ex), "trace": traceback.format_exc()},
              exit_code=2)


if __name__ == "__main__":
    main()
