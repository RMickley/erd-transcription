"""Das Kuratierungs-Gate: welche Datensaetze aus 06-jsoned sind "fertig"?

Ein Datensatz passiert das Gate, wenn

1. **statisch**: ``submission.json`` + ``correction.json`` liegen auf Platte und
   sind in ihren Manifesten greenlit; existiert eine
   ``correction_additive.json``, muss auch die greenlit sein.
2. **live**: der re-gerechnete Gesamtgraph (submission -> correction ->
   additive) ist zur ``reference.json`` des Sets ``isomorph``. ``identical``
   wird zur Diagnose mitberechnet, ist aber nicht entscheidungsrelevant.

Frueher lebte diese Logik in ``cli/export_set.py``. Sie wanderte hierher, als
mit ``cli/promote_final.py`` ein zweiter Consumer dazukam: der Promote fuellt
``data/07-final`` (den kuratierten Eval-Stand), der Export packt daraus das
ZIP. Beide muessen sich exakt darueber einig sein, was "fertig" heisst -- also
gibt es die Antwort nur einmal, hier.

Liegt bewusst im ``repo``-Subpackage: das Gate arbeitet auf dem
``{task}/{NNN}``-Layout, ist also Datensatz-Wissen, kein CLI-Wissen.
"""
from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .. import ComparatorCall, ComparatorError, NOTATION, call_comparator
from ..parser.diff_apply_na import apply_diff_na

TASK_RE = re.compile(r"^[a-z]+$")
ID_RE = re.compile(r"^\d{3}$")

SUBMISSION_JSON = "submission.json"
CORRECTION_JSON = "correction.json"
ADDITIVE_JSON = "correction_additive.json"
REFERENCE_JSON = "reference.json"

# Die JSONs, die einen gate-passierten Datensatz ausmachen. meta.json ist
# bewusst nicht dabei -- das sind Reviewer-Notizen, die weder in den Eval-Stand
# noch ins Auslieferungs-ZIP gehoeren.
GATE_FILES = (SUBMISSION_JSON, CORRECTION_JSON)
GATE_ADDITIVE = ADDITIVE_JSON

MANIFEST_NAMES = {
    "submission": "submission_check_manifest.json",
    "correction": "correction_check_manifest.json",
    "additive": "additive_check_manifest.json",
}


def load_json(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def load_json_or_empty(p: Path) -> dict:
    if not p.is_file():
        return {}
    try:
        obj = load_json(p)
    except (OSError, json.JSONDecodeError):
        return {}
    return obj if isinstance(obj, dict) else {}


def load_manifests(state_dir: Path) -> dict[str, dict]:
    """Laedt die drei Workflow-Manifeste aus dem dashboard-state-Verzeichnis.

    Fehlende oder kaputte Manifeste werden zu ``{}`` -- dann ist schlicht
    nichts greenlit, was der Aufrufer als "nichts zu promoten" sieht statt als
    Crash."""
    state_dir = Path(state_dir)
    return {
        key: load_json_or_empty(state_dir / name)
        for key, name in MANIFEST_NAMES.items()
    }


def is_greenlit(entry: dict | None) -> bool:
    # Altdaten-Fallback wie overview_scan._status_with_fallback: Eintraege
    # ohne explizites status-Feld zaehlen als greenlit, wenn greenlit_at
    # gesetzt ist. Sonst wichen Gate und Overview voneinander ab -- der
    # Overview zeigt das Sample als greenlit an.
    if not entry:
        return False
    status = entry.get("status")
    if status:
        return status == "greenlit"
    return bool(entry.get("greenlit_at"))


def check_static(uid: str, sample_dir: Path, manifests: dict) -> dict:
    """Statische Eligibility ohne Comparator-Call. Liefert ein Dict mit
    `eligible_static` und einer Liste `static_reasons` aller blockierenden
    Gruende.

    Reihenfolge der Gruende ist load-bearing fuer das Log: die erste Ursache
    ist die "echte". Wir sammeln aber alle, damit das Log zeigt, was sonst
    noch im Argen liegt."""
    reasons: list[str] = []
    has_additive_file = (sample_dir / ADDITIVE_JSON).is_file()

    if not (sample_dir / SUBMISSION_JSON).is_file():
        reasons.append("submission_missing")
    elif not is_greenlit(manifests.get("submission", {}).get(uid)):
        reasons.append("submission_not_greenlit")

    if not (sample_dir / CORRECTION_JSON).is_file():
        reasons.append("correction_missing")
    elif not is_greenlit(manifests.get("correction", {}).get(uid)):
        reasons.append("correction_not_greenlit")

    if has_additive_file and not is_greenlit(
            manifests.get("additive", {}).get(uid)):
        reasons.append("additive_not_greenlit")

    return {
        "has_additive": has_additive_file,
        "eligible_static": not reasons,
        "static_reasons": reasons,
    }


def run_match(
    uid: str, task: str, ds_id: str, sample_dir: Path, ref_path: Path,
    has_additive: bool, comparator_url: str,
) -> dict:
    """Re-rechnet den Gesamtgraphen (submission -> correction -> additive)
    und prueft via Comparator-Steps identical+isomorph gegen reference.json.

    Liefert {ok, passed, identical_passed, warnings, [error_type, error]}.
    """
    try:
        submission = load_json(sample_dir / SUBMISSION_JSON)
        correction = load_json(sample_dir / CORRECTION_JSON)
        additive = (load_json(sample_dir / ADDITIVE_JSON)
                    if has_additive else None)
        reference = load_json(ref_path)

        corrected = submission
        warnings: list[str] = []
        for label, ops in (("correction", correction), ("additive", additive)):
            if ops is None:
                continue
            if not isinstance(ops, list):
                return {"ok": False, "passed": False,
                        "error_type": f"{label.capitalize()}Format",
                        "error": f"{label}.json ist kein Array",
                        "warnings": warnings}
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
            config_source=f"final-gate {uid}",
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
            "ok": True,
            "passed": bool(iso.get("passed")),
            "identical_passed": bool(ident.get("passed")),
            "warnings": warnings,
        }
    except ComparatorError as ex:
        return {"ok": False, "passed": False,
                "error_type": "ComparatorError", "error": str(ex),
                "warnings": []}
    except (OSError, json.JSONDecodeError) as ex:
        return {"ok": False, "passed": False,
                "error_type": type(ex).__name__,
                "error": f"Datei nicht lesbar/parsebar: {ex}",
                "warnings": []}
    except Exception as ex:                              # noqa: BLE001
        return {"ok": False, "passed": False,
                "error_type": type(ex).__name__, "error": str(ex),
                "warnings": []}


def gate_one(
    task: str, ds_id: str, set_dir: Path, ref_path: Path | None,
    manifests: dict, comparator_url: str,
) -> dict:
    """Vollstaendiger Eligibility-Check fuer einen Datensatz.

    ``ref_path`` ist ``None``, wenn das Set keine ``reference.json`` hat. In
    dem Fall faellt das Live-Gate komplett aus -- der Sample bekommt
    ``no_reference`` als Grund und ist nicht eligible."""
    uid = f"{task}/{ds_id}"
    t0 = time.monotonic()
    sample_dir = set_dir / ds_id
    static = check_static(uid, sample_dir, manifests)
    record = {
        "uid": uid,
        "task": task,
        "id": ds_id,
        "has_additive": static["has_additive"],
        "eligible": False,
        "reasons": list(static["static_reasons"]),
        "match": None,
        "elapsed_s": 0.0,
    }
    if ref_path is None:
        # Ohne reference.json kein Live-Match moeglich. Wir setzen den Grund
        # nur, wenn statisch alles gepasst haette -- sonst sind die echten
        # Gruende (z.B. submission_missing) aussagekraeftiger.
        if static["eligible_static"]:
            record["reasons"].append("no_reference")
        record["elapsed_s"] = round(time.monotonic() - t0, 3)
        return record

    if not static["eligible_static"]:
        record["elapsed_s"] = round(time.monotonic() - t0, 3)
        return record

    match = run_match(uid, task, ds_id, sample_dir, ref_path,
                      static["has_additive"], comparator_url)
    record["match"] = match
    if not match["ok"]:
        record["reasons"].append("match_error")
    elif not match["passed"]:
        record["reasons"].append("match_failed")
    else:
        record["eligible"] = True

    record["elapsed_s"] = round(time.monotonic() - t0, 3)
    return record


def sample_ids(set_dir: Path) -> list[str]:
    """Alle ``<NNN>``-Sample-Ordner eines Sets, deterministisch sortiert."""
    out: list[str] = []
    for child in sorted(set_dir.iterdir()):
        if child.is_dir() and ID_RE.match(child.name):
            out.append(child.name)
    return out


def gate_set(
    set_name: str, set_dir: Path, ref_path: Path | None,
    manifests: dict, comparator_url: str, workers: int = 4,
    pool: ThreadPoolExecutor | None = None,
) -> list[dict]:
    """Faehrt das Gate ueber alle Samples eines Sets, nach ``id`` sortiert.

    ``pool`` erlaubt dem Aufrufer, einen Executor ueber mehrere Sets hinweg
    wiederzuverwenden; ohne wird pro Aufruf einer aufgemacht."""
    ids = sample_ids(set_dir)
    if not ids:
        return []

    def _run(executor: ThreadPoolExecutor) -> list[dict]:
        futures = [
            executor.submit(gate_one, set_name, sid, set_dir, ref_path,
                            manifests, comparator_url)
            for sid in ids
        ]
        return [f.result() for f in futures]

    if pool is not None:
        records = _run(pool)
    else:
        with ThreadPoolExecutor(max_workers=max(1, workers)) as own:
            records = _run(own)
    records.sort(key=lambda r: r["id"])
    return records


def summarize(records: list[dict]) -> dict:
    """Zaehl-Block ueber eine Record-Liste. ``skip_reasons`` zaehlt nur den
    *ersten* Grund pro Sample -- das ist die eigentliche Ursache, die
    Folgegruende wuerden die Statistik verwaessern."""
    from collections import Counter

    eligible = [r for r in records if r["eligible"]]
    skipped = [r for r in records if not r["eligible"]]
    reasons = Counter(
        r["reasons"][0] if r["reasons"] else "unknown" for r in skipped
    )
    return {
        "total": len(records),
        "eligible": len(eligible),
        "skipped": len(skipped),
        "skip_reasons": dict(reasons),
    }
