"""Dashboard-Helper: scannt 06-jsoned und liefert den Daten-Stand fuer die
nx-Dashboard-Uebersicht in einem einzigen JSON-Objekt.

Pro Item ({task}/{NNN}):
  - Datei-Praesenz fuer submission/correction/correction_additive/meta/PNGs
  - Schema-Check: submission.schema == erd_schlageter.v1. correction/additive
    tragen keinen Schema-Marker; ihre Struktur (erd_diff.json) prueft bei
    Bedarf der comparator-service.
  - Notation-Check: comparator-service validate-Step (target=submission). Wir
    senden die Submission allein -- die Korrektur waere fuer validate ohnehin
    irrelevant (target=submission liest nur submission).
  - Meta-Felder: ist notation gesetzt? ist einsendungsqualitaet gesetzt?
  - Stage-Status aus den 4 Reviewer-Manifesten in dashboard-state/

Pro Task: reference.json (Praesenz + Schema + Notation).

KPIs werden aus der Item-Liste aggregiert.

Aufruf (analog cli/additive_check.py):
    python -m graph_comparator_tools.cli.overview_scan \
        --root data/06-jsoned \
        --state-dir ../sindbad/dataprep/dashboard-state \
        --cache ../sindbad/dataprep/dashboard-cache/overview_nx_cache.json \
        --comparator http://localhost:8000 \
        --workers 8

Output (single-line JSON auf stdout) bei Erfolg:
    {"ok": true, "generated_at": "...", "root": "...",
     "kpis": {...}, "references": [...], "items": [...]}
Bei Fehler (auch ok==false; non-zero exit):
    {"ok": false, "error_type": "...", "error": "..."}
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import jsonschema

# SINDBAD_ROOT bootstrap (Vorbild: cli/additive_check.py).
# parents[3] = <repo>/ relativ zu dieser Datei
# (cli/ -> graph_comparator_tools/ -> graph-comparator-tools/ -> <repo>/).
os.environ.setdefault(
    "SINDBAD_ROOT",
    str(Path(__file__).resolve().parents[3] / ".local"),
)

from .. import (  # noqa: E402  (after SINDBAD_ROOT bootstrap)
    ComparatorCall,
    ComparatorError,
    DatasetRepo,
    NOTATION,
    SCHEMA_ERD_SCHLAGETER_V1,
    SchemaError,
    call_comparator,
    load_json,
    load_submission,
)


# ---------------------------------------------------------------- Konstanten

MANIFEST_FILES = {
    "submission_check": "submission_check_manifest.json",
    "correction_check": "correction_check_manifest.json",
    "additive_check": "additive_check_manifest.json",
    "meta_check": "meta_check_manifest.json",
    "final_greenlight": "final_greenlight_manifest.json",
}

ITEM_FILES = (
    "submission.json",
    "submission.png",
    "correction.json",
    "correction.png",
    "correction_additive.json",
    "meta.json",
)

# Cache-Schema-Version. Bumpen, wenn sich das Item-Output-Schema aendert --
# alte Cache-Eintraege werden dann ignoriert statt falsch wiederverwendet.
# v2: schema_ok ist tri-state (None bei fehlender submission.json).
# v3: 06-jsoned wechselt auf erd_schlageter.v1; apply_nx_diff entfaellt.
# v4: correction/additive verlieren ihren Schema-Marker (Plain-Array gegen
#     erd_diff.json); alte Cache-Eintraege duerfen nicht weiter verwendet werden.
# v5: stages-Block traegt jetzt eine zusaetzliche meta_check-Stage; alte Eintraege
#     ohne diesen Schluessel wuerden im UI fehlerhaft als "Eintrag fehlt" gedeutet.
# v6: validations-Dict pro Item mit per-Datei-Slots (present/input_ok/schema_ok/
#     notation_ok/problems) gegen die JSON-Schemata im comparator-service.
# v7: meta-Block traegt jetzt das kommentar-Feld aus meta.json (Overview-Spalte).
# v8: meta-Block traegt zusaetzlich die Rohwerte (notation-String, einsendungs-
#     qualitaet-Liste, fehlerklassen-Liste, fehlerklassen_punkte-Dict) fuer die
#     neuen Aggregations-Bloecke "Korrektur-Matrix / Ablehnungen / Meta /
#     Fehlerklassen" im Dashboard.
# v9: Item-Block traegt jetzt correction_empty (correction.json existiert und
#     ist ein leeres Array -- "keine Fehler markiert"). Wird im Dashboard mit
#     einem Haekchen in der Corr-Workflow-Spalte angezeigt.
CACHE_SCHEMA = 9

# The notation files: <repo>/notation/ (single source of truth).
# cli/overview_scan.py -> parents[4] = repo root.
_ERD_SCHEMATA_DIR = Path(__file__).resolve().parents[4] / "notation"

# Lazy-cached jsonschema-Validatoren. None = Schema-Datei nicht gefunden ->
# schema_ok bleibt null (Tooltip "kein Schema vorhanden").
_VALIDATOR_CACHE: dict[str, jsonschema.Draft202012Validator | None] = {}


def _get_validator(spec_filename: str) -> jsonschema.Draft202012Validator | None:
    if spec_filename in _VALIDATOR_CACHE:
        return _VALIDATOR_CACHE[spec_filename]
    path = _ERD_SCHEMATA_DIR / spec_filename
    if not path.is_file():
        _VALIDATOR_CACHE[spec_filename] = None
        return None
    try:
        spec = json.loads(path.read_text(encoding="utf-8"))
        v = jsonschema.Draft202012Validator(spec)
    except (OSError, json.JSONDecodeError, jsonschema.SchemaError) as ex:
        print(f"WARN jsonschema-Spec {path.name}: {ex} -> "
              f"schema_ok bleibt null", file=sys.stderr)
        v = None
    _VALIDATOR_CACHE[spec_filename] = v
    return v


def _format_jsonschema_error(err: jsonschema.ValidationError) -> str:
    loc = "/".join(str(p) for p in err.absolute_path) or "(root)"
    return f"{loc}: {err.message}"


def _validate_file(dsdir: Path, filename: str,
                   validator: jsonschema.Draft202012Validator | None) -> dict:
    """Per-Datei-Validierungs-Slot fuers validations-Dict.

    Liefert: {present, input_ok, schema_ok, notation_ok, problems}. notation_ok
    bleibt fuer Diffs/Meta dauerhaft None, fuer submission ergaenzt der
    Aufrufer das Feld aus dem Comparator-validate-Call.
    """
    path = dsdir / filename
    out = {
        "present": path.is_file(),
        "input_ok": None,
        "schema_ok": None,
        "notation_ok": None,
        "problems": {"input": [], "schema": [], "notation": []},
    }
    if not out["present"]:
        return out
    try:
        payload = load_json(path)
    except (OSError, json.JSONDecodeError) as ex:
        out["input_ok"] = False
        out["problems"]["input"].append(f"{filename} unlesbar: {ex}")
        return out
    out["input_ok"] = True
    if validator is None:
        return out
    errors = list(validator.iter_errors(payload))
    if errors:
        out["schema_ok"] = False
        out["problems"]["schema"] = [_format_jsonschema_error(e) for e in errors]
    else:
        out["schema_ok"] = True
    return out


# ---------------------------------------------------------------- Manifeste

def _load_manifests(state_dir: Path) -> dict[str, dict[str, Any]]:
    """Liest die 4 Reviewer-Manifeste. Fehlende/unlesbare -> leeres dict."""
    out: dict[str, dict[str, Any]] = {}
    for stage, filename in MANIFEST_FILES.items():
        path = state_dir / filename
        if not path.is_file():
            out[stage] = {}
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as ex:
            print(f"WARN manifest {path.name}: {ex} -> leer", file=sys.stderr)
            out[stage] = {}
            continue
        out[stage] = data if isinstance(data, dict) else {}
    return out


def _stage_status(manifests: dict[str, dict[str, Any]], uid: str,
                  meta_ausschluss: str = "") -> dict:
    """Stage-Status pro UID -- portiert aus jsx/vite.config.js:1246-1295.

    Fallback bei Altdaten ohne status-Feld: status = greenlit_at ? greenlit : offen.
    `meta_ausschluss` kommt aus meta.json (single source of truth, geteilt
    ueber alle Stages). Wir haengen ihn semantisch an die Submission-Stage,
    damit Dashboard-Konsumenten (StageDot, Ablehnungsliste) `sub.ausgeschlossen`
    bzw. `sub.ausschlusskriterien` weiter ueber den vertrauten Pfad finden;
    er blockiert fully_greenlit auch wenn status=greenlit.
    """
    subm = manifests["submission_check"].get(uid)
    corr = manifests["correction_check"].get(uid)
    add = manifests["additive_check"].get(uid)
    metac = manifests["meta_check"].get(uid)

    def _status_with_fallback(entry: dict | None) -> str | None:
        if not entry:
            return None
        return entry.get("status") or (
            "greenlit" if entry.get("greenlit_at") else "offen"
        )

    ausschluss_text = (meta_ausschluss or "").strip()
    sub_st = None
    if isinstance(subm, dict):
        sub_st = {
            "status": _status_with_fallback(subm),
            "ausgeschlossen": bool(ausschluss_text),
            # Grund-Text fuer Tooltips im Overview: nur weitergeben, wenn auch
            # tatsaechlich gesetzt -- so unterscheidet das UI klar zwischen
            # "geblockt ohne Grund" und "ausgeschlossen mit Grund".
            "ausschlusskriterien": ausschluss_text or None,
            "image_checked": bool(
                (subm.get("verification") or {}).get("image_checked")
            ),
            "greenlit_at": subm.get("greenlit_at"),
        }
    corr_st = None
    if isinstance(corr, dict):
        corr_st = {
            "status": _status_with_fallback(corr),
            "greenlit_at": corr.get("greenlit_at"),
        }
    add_st = None
    if isinstance(add, dict):
        add_st = {
            "status": _status_with_fallback(add),
            "greenlit_at": add.get("greenlit_at"),
            "check_passed": bool((add.get("check_result") or {}).get("passed")),
        }
    meta_st = None
    if isinstance(metac, dict):
        meta_st = {
            "status": _status_with_fallback(metac),
            "greenlit_at": metac.get("greenlit_at"),
        }

    # fully_greenlit liest jetzt direkt aus final_greenlight_manifest.json --
    # User-Vorgabe: "Dashboard zeigt den formal abgenickten Wert, nichts komisch
    # berechnen". AND-Kombi ueber die drei Stages entfaellt; der Reviewer setzt
    # den final-Status explizit, unabhaengig von den Einzel-Stages.
    fg_entry = manifests["final_greenlight"].get(uid)
    fully = bool(
        isinstance(fg_entry, dict)
        and _status_with_fallback(fg_entry) == "greenlit"
    )

    return {
        "submission": sub_st,
        "correction": corr_st,
        "additive": add_st,
        "meta_check": meta_st,
        "fully_greenlit": fully,
    }


# ----------------------------------------------------------- Schema/Validate

def _build_graph(dsdir: Path, files: dict[str, bool]) -> tuple[dict | None, list[str]]:
    """submission.json (erd_schlageter.v1) laden + Lesbarkeit der Diff-Slots
    pruefen.

    Returns (graph_or_None, problems). graph=None heisst: submission-Check
    failed. correction/additive sind schema-marker-frei (Plain-Arrays gegen
    erd_diff.json) -- wir pruefen hier nur, dass sie lesbar sind. Den
    eigentlichen Validate-Call macht der comparator-service gegen die
    Submission allein.
    """
    problems: list[str] = []
    if not files["submission.json"]:
        return None, ["submission.json fehlt"]

    sub_path = dsdir / "submission.json"
    try:
        obj, schema = load_submission(sub_path)
    except SchemaError as ex:
        return None, [str(ex)]
    except (OSError, json.JSONDecodeError) as ex:
        return None, [f"submission unlesbar: {ex}"]
    if schema != SCHEMA_ERD_SCHLAGETER_V1:
        return None, [
            f"submission.schema={schema!r}, erwartet {SCHEMA_ERD_SCHLAGETER_V1!r}"
        ]
    graph = obj

    for slot in ("correction.json", "correction_additive.json"):
        if not files[slot]:
            continue
        try:
            load_json(dsdir / slot)
        except (OSError, json.JSONDecodeError) as ex:
            problems.append(f"{slot} unlesbar: {ex}")
            return None, problems
    return graph, problems


def _validate_graph(graph_nl: dict, comparator_url: str) -> dict:
    """Ein validate-Roundtrip gegen den comparator-service.

    Spec verlangt reference+submission formal; validate(target=submission) liest
    aber nur submission. Wir senden denselben Graphen als beide Seiten --
    identisch zum jsx-Pattern in callCompareValidate.

    Returns {"passed": bool, "problems": list[str]}.
    """
    steps = [{"name": "validate",
              "config": {"target": "submission", "fail_hard": False}}]
    call = ComparatorCall(
        comparator_url=comparator_url,
        reference=graph_nl,
        submission=graph_nl,
        notation=NOTATION,
        steps=steps,
        label_mode="warn",
        ged_timeout=None,
        ged_hard_timeout=None,
        ezd_hard_timeout=None,
        dev=False,
        timeout_s=30.0,
        config_source="overview_scan",
        config_explicit={"steps": ["validate"], "target": "submission"},
        comment="",
    )
    result = call_comparator(call)
    v = (result.get("validate") if isinstance(result, dict) else None) or {}
    return {
        "passed": bool(v.get("passed")),
        "problems": list(v.get("problems") or []),
    }


# ------------------------------------------------------------------- Meta

def _empty_meta(present: bool, *, error: str | None = None) -> dict:
    out = {
        "present": present,
        "notation_set": False,
        "einsendungsqualitaet_set": False,
        "kommentar": "",
        "ausschlusskriterien": "",
        # Rohwerte fuers Dashboard-Aggregat (notation-Verteilung, Quality-Mix,
        # Fehlerklassen-Counts). Defaults sind so gewaehlt, dass der Frontend-
        # Aggregator sie ohne Sonderbehandlung ueberspringen kann.
        "notation": "",
        "einsendungsqualitaet": [],
        "fehlerklassen": [],
        "fehlerklassen_punkte": {},
    }
    if error is not None:
        out["error"] = error
    return out


def _meta_flags(dsdir: Path, files: dict[str, bool]) -> dict:
    if not files["meta.json"]:
        return _empty_meta(False)
    try:
        obj = load_json(dsdir / "meta.json")
    except (OSError, json.JSONDecodeError):
        return _empty_meta(True, error="meta.json unlesbar")
    if not isinstance(obj, dict):
        return _empty_meta(True, error="meta.json ist kein dict")
    notation_v = obj.get("notation")
    eq_v = obj.get("einsendungsqualitaet")
    komm_v = obj.get("kommentar")
    aussch_v = obj.get("ausschlusskriterien")
    fk_v = obj.get("fehlerklassen")
    fkp_v = obj.get("fehlerklassen_punkte")
    notation_str = notation_v.strip() if isinstance(notation_v, str) else ""
    eq_list = [s for s in eq_v if isinstance(s, str) and s.strip()] \
        if isinstance(eq_v, list) else []
    fk_list = [s for s in fk_v if isinstance(s, str) and s.strip()] \
        if isinstance(fk_v, list) else []
    if isinstance(fkp_v, dict):
        fkp_clean = {k: v for k, v in fkp_v.items()
                     if isinstance(k, str) and isinstance(v, (int, float))}
    else:
        fkp_clean = {}
    return {
        "present": True,
        "notation_set": bool(notation_str),
        "einsendungsqualitaet_set": len(eq_list) > 0,
        "kommentar": komm_v.strip() if isinstance(komm_v, str) else "",
        "ausschlusskriterien": aussch_v.strip() if isinstance(aussch_v, str) else "",
        "notation": notation_str,
        "einsendungsqualitaet": eq_list,
        "fehlerklassen": fk_list,
        "fehlerklassen_punkte": fkp_clean,
    }


# ----------------------------------------------------------- File Presence

def _file_presence(dsdir: Path) -> dict[str, bool]:
    return {name: (dsdir / name).is_file() for name in ITEM_FILES}


def _max_mtime(dsdir: Path) -> float:
    """Groesste mtime ueber ITEM_FILES. Fehlende Dateien zaehlen 0.

    Wenn sich eine bisher fehlende Datei dazukommt, wandert max_mtime ebenfalls
    nach oben (neue Datei hat neuere mtime) -- Cache-Invalidierung bleibt
    korrekt. Wechsel von vorhanden zu geloescht erkennt der Cache nicht ueber
    mtime, dafuer aber ueber den separaten files-Hash unten.
    """
    mt = 0.0
    for name in ITEM_FILES:
        p = dsdir / name
        if p.is_file():
            m = p.stat().st_mtime
            if m > mt:
                mt = m
    return mt


def _presence_fingerprint(files: dict[str, bool]) -> str:
    """Kompakter String, der die Praesenz-Kombination eindeutig identifiziert.

    Damit erkennt der Cache auch das Loeschen einer Datei (mtime der noch da
    seienden Dateien aendert sich dabei nicht).
    """
    return "".join("1" if files[name] else "0" for name in ITEM_FILES)


# ----------------------------------------------------------------- Cache

def _load_cache(path: Path) -> dict:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    if not isinstance(data, dict):
        return {}
    if data.get("schema") != CACHE_SCHEMA:
        return {}
    items = data.get("items")
    return items if isinstance(items, dict) else {}


def _save_cache(path: Path, items_cache: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {"schema": CACHE_SCHEMA, "items": items_cache}
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True),
        encoding="utf-8",
    )
    tmp.replace(path)


# ----------------------------------------------------- Item Scan + Reference

def _scan_item_uncached(uid: str, task: str, ds_id: str,
                        dsdir: Path,
                        files: dict[str, bool],
                        comparator_url: str) -> dict:
    """Frische Bestimmung des Schema/Notation-Blocks (ohne Stages)."""
    graph, schema_problems = _build_graph(dsdir, files)

    # Ohne submission.json gibt es nichts zu validieren -- weder schema noch
    # notation. "fail" hier waere irrefuehrend ("Datei fehlt" ist kein
    # Schema-Bug). Wir setzen schema_ok=None ("nicht pruefbar") und lassen
    # das problem stehen, damit das UI im Tooltip erklaeren kann.
    schema_ok: bool | None
    if not files["submission.json"]:
        schema_ok = None
    else:
        schema_ok = (graph is not None) and (not schema_problems)

    notation_ok: bool | None = None
    notation_problems: list[str] = []
    notation_error: str | None = None
    if schema_ok is True and graph is not None:
        try:
            v = _validate_graph(graph, comparator_url)
            notation_ok = v["passed"]
            notation_problems = v["problems"]
        except ComparatorError as ex:
            notation_error = f"ComparatorError: {ex}"
        except Exception as ex:  # noqa: BLE001
            notation_error = f"{type(ex).__name__}: {ex}"

    # validations-Dict: pro Datei {present, input_ok, schema_ok, notation_ok,
    # problems}. submission bekommt notation_ok aus dem comparator-Call, die
    # anderen drei bleiben notation_ok=None (Comparator-Phase-A nachgereicht).
    sub_val = _validate_file(dsdir, "submission.json",
                             _get_validator("erd_schlageter.instance.schema.json"))
    corr_val = _validate_file(dsdir, "correction.json",
                              _get_validator("erd_diff.json"))
    add_val = _validate_file(dsdir, "correction_additive.json",
                             _get_validator("erd_diff.json"))
    meta_val = _validate_file(dsdir, "meta.json", None)

    if sub_val["present"] and sub_val["input_ok"]:
        sub_val["notation_ok"] = notation_ok
        sub_val["problems"]["notation"] = list(notation_problems)
        if notation_error:
            sub_val["notation_error"] = notation_error

    # correction_empty: True genau dann, wenn correction.json existiert und ein
    # leeres Array ist -- der Reviewer hat keine Fehler markiert. Wird im
    # Dashboard als Haekchen in der Corr-Workflow-Spalte angezeigt.
    correction_empty = False
    if files["correction.json"]:
        try:
            corr_obj = load_json(dsdir / "correction.json")
            correction_empty = isinstance(corr_obj, list) and len(corr_obj) == 0
        except (OSError, json.JSONDecodeError):
            correction_empty = False

    return {
        "uid": uid, "task": task, "id": ds_id,
        "files": files,
        "schema_ok": schema_ok,
        "schema_problems": schema_problems,
        "notation_ok": notation_ok,
        "notation_problems": notation_problems,
        "notation_error": notation_error,
        "correction_empty": correction_empty,
        "meta": _meta_flags(dsdir, files),
        "validations": {
            "submission.json": sub_val,
            "correction.json": corr_val,
            "correction_additive.json": add_val,
            "meta.json": meta_val,
        },
    }


def _scan_item_with_cache(task: str, ds_id: str, dsdir: Path,
                          cache_in: dict, comparator_url: str,
                          use_cache: bool) -> tuple[dict, dict]:
    """Liefert (item_block_ohne_stages, cache_entry_for_uid)."""
    uid = f"{task}/{ds_id}"
    files = _file_presence(dsdir)
    mt = _max_mtime(dsdir)
    pfp = _presence_fingerprint(files)

    if use_cache:
        cached = cache_in.get(uid)
        if (isinstance(cached, dict)
                and cached.get("mtime") == mt
                and cached.get("presence") == pfp
                and isinstance(cached.get("data"), dict)
                # Transport-Fehler beim damaligen Comparator-Call (z.B.
                # Service war kurz down) duerfen nicht persistent gecacht
                # bleiben -- sonst zeigt das Dashboard fuer immer "?" obwohl
                # der Service inzwischen wieder erreichbar ist.
                and not cached["data"].get("notation_error")):
            return cached["data"], cached

    data = _scan_item_uncached(uid, task, ds_id, dsdir, files, comparator_url)
    new_entry = {"mtime": mt, "presence": pfp, "data": data}
    return data, new_entry


def _scan_reference(task: str, task_dir: Path, comparator_url: str) -> dict:
    p = task_dir / "reference.json"
    if not p.is_file():
        return {
            "task": task, "present": False,
            "schema_ok": None, "notation_ok": None,
            "problems": ["reference.json fehlt"],
        }
    try:
        obj, schema = load_submission(p)
    except SchemaError as ex:
        return {
            "task": task, "present": True,
            "schema_ok": False, "notation_ok": None,
            "problems": [str(ex)],
        }
    except (OSError, json.JSONDecodeError) as ex:
        return {
            "task": task, "present": True,
            "schema_ok": False, "notation_ok": None,
            "problems": [f"reference unlesbar: {ex}"],
        }
    if schema != SCHEMA_ERD_SCHLAGETER_V1:
        return {
            "task": task, "present": True,
            "schema_ok": False, "notation_ok": None,
            "problems": [f"schema={schema!r}, "
                         f"erwartet {SCHEMA_ERD_SCHLAGETER_V1!r}"],
        }

    try:
        v = _validate_graph(obj, comparator_url)
    except ComparatorError as ex:
        return {
            "task": task, "present": True,
            "schema_ok": True, "notation_ok": None,
            "problems": [f"comparator: {ex}"],
        }
    except Exception as ex:  # noqa: BLE001
        return {
            "task": task, "present": True,
            "schema_ok": True, "notation_ok": None,
            "problems": [f"{type(ex).__name__}: {ex}"],
        }

    return {
        "task": task, "present": True,
        "schema_ok": True, "notation_ok": v["passed"],
        "problems": v["problems"],
    }


# ------------------------------------------------------------------- KPIs

def _kpis(items: list[dict], references: list[dict]) -> dict:
    return {
        "items_total": len(items),
        "tasks_total": len(references),
        "schema_ok": sum(1 for it in items if it["schema_ok"]),
        "notation_ok": sum(1 for it in items if it["notation_ok"] is True),
        "meta_notation_set": sum(
            1 for it in items if it["meta"]["notation_set"]
        ),
        "einsendungsqualitaet_set": sum(
            1 for it in items if it["meta"]["einsendungsqualitaet_set"]
        ),
        "fully_greenlit": sum(
            1 for it in items if it["stages"]["fully_greenlit"]
        ),
        "reference_present": sum(1 for r in references if r["present"]),
        "reference_ok": sum(
            1 for r in references
            if r["schema_ok"] is True and r["notation_ok"] is True
        ),
    }


# ----------------------------------------------------------------- Output

def _emit(payload: dict, *, exit_code: int = 0) -> None:
    # Roh-UTF-8 via stdout.buffer schreiben -- auf Windows ist sys.stdout
    # standardmaessig nicht utf-8 (cp1252 o.ae.), und Vite liest die Bytes
    # via toString("utf-8"). Ohne den Bypass werden Umlaute mangled.
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") + b"\n"
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    sys.exit(exit_code)


# -------------------------------------------------------------------- Main

def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default="data/06-jsoned",
                    help="Datensatz-Wurzel relativ zum cwd (data-prep/).")
    ap.add_argument("--state-dir",
                    default="../sindbad/dataprep/dashboard-state",
                    help="Verzeichnis mit den 4 Reviewer-Manifesten.")
    ap.add_argument("--cache",
                    default="../sindbad/dataprep/dashboard-cache/"
                            "overview_nx_cache.json",
                    help="Cache-Datei (relativ zu cwd).")
    ap.add_argument("--comparator", default="http://localhost:8000")
    ap.add_argument("--workers", type=int, default=8,
                    help="Parallele Comparator-Calls pro Lauf.")
    ap.add_argument("--no-cache", action="store_true",
                    help="Cache ignorieren (alle Items frisch scannen).")
    ap.add_argument("--task", default=None,
                    help="Nur diesen Task verarbeiten (Debug).")
    args = ap.parse_args(argv)

    t0 = time.monotonic()
    root = Path(args.root).resolve()
    if not root.is_dir():
        _emit({"ok": False, "error_type": "MissingRoot",
               "error": f"root fehlt: {root}"}, exit_code=2)

    state_dir = Path(args.state_dir).resolve()
    cache_path = Path(args.cache).resolve()

    try:
        manifests = _load_manifests(state_dir)
        cache_in = {} if args.no_cache else _load_cache(cache_path)

        repo = DatasetRepo(root)
        datasets = list(repo.iter_uids(task_filter=args.task))

        # Items parallel scannen (Schema+Notation+Meta) -- Stages haengen wir
        # spaeter unparallelisiert aus den Manifesten dran.
        cache_out: dict = {}

        def _worker(entry):
            task, ds_id, dsdir = entry
            return _scan_item_with_cache(
                task, ds_id, dsdir, cache_in, args.comparator,
                use_cache=not args.no_cache,
            )

        items: list[dict] = []
        with ThreadPoolExecutor(max_workers=max(1, args.workers)) as ex:
            results = list(ex.map(_worker, datasets))

        for (task, ds_id, _dsdir), (data, new_entry) in zip(datasets, results):
            uid = f"{task}/{ds_id}"
            cache_out[uid] = new_entry
            data_with_stages = dict(data)
            meta_block = data.get("meta") or {}
            meta_ausschluss = meta_block.get("ausschlusskriterien") or ""
            data_with_stages["stages"] = _stage_status(
                manifests, uid, meta_ausschluss=meta_ausschluss,
            )
            items.append(data_with_stages)

        # Reference-Zeile pro Task. Auch wenn --task gesetzt ist, geben wir
        # nur den gefilterten Task aus -- konsistent zur Items-Liste.
        if args.task:
            seen_tasks = [args.task]
        else:
            seen_tasks = sorted({t for t, _, _ in datasets})
        references = [
            _scan_reference(t, root / t, args.comparator) for t in seen_tasks
        ]

        kpis = _kpis(items, references)

        if not args.no_cache:
            _save_cache(cache_path, cache_out)

        _emit({
            "ok": True,
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "root": str(root),
            "kpis": kpis,
            "references": references,
            "items": items,
            "elapsed_s": round(time.monotonic() - t0, 3),
        })

    except ComparatorError as ex:
        _emit({"ok": False, "error_type": "ComparatorError",
               "error": str(ex)}, exit_code=3)
    except Exception as ex:  # noqa: BLE001
        _emit({"ok": False, "error_type": type(ex).__name__,
               "error": str(ex), "trace": traceback.format_exc()},
              exit_code=2)


if __name__ == "__main__":
    main()
