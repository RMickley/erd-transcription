"""Promote: fuellt ``data/07-final`` mit den kuratierten Datensaetzen aus
``data/06-jsoned``.

06-jsoned ist der *Arbeits*stand des nx-Dashboards -- da liegt alles drin, auch
halbfertige und kaputte Datensaetze. 07-final ist der Ausschnitt, der das
Kuratierungs-Gate passiert hat (siehe ``repo/final_gate.py``): alle Stages
greenlit und der re-gerechnete Gesamtgraph isomorph zur Musterloesung. Gegen
diesen Stand laufen die Eval-Laeufe, damit die FAIL-Listen Comparator-Verhalten
zeigen statt Datensatz-Defekten.

07-final ist ein **Wegwerf-Arbeitsstand mit genau einem Schreiber -- diesem
Skript**. Nicht von Hand editieren: der naechste Promote loescht die Aenderung
kommentarlos. Der Stand ist jederzeit reproduzierbar, weil 06-jsoned und die
Manifeste unter ``sindbad/dataprep/dashboard-state/`` beide versioniert sind.

Geschrieben werden pro eligiblem Sample nur die JSONs
(``submission.json``, ``correction.json``, ggf. ``correction_additive.json``),
pro Set zusaetzlich die ``reference.json``. Keine PNGs (die Eval braucht sie
nicht, sie liegen in 06 und wuerden 07 auf ~220 MB aufblasen) und keine
``meta.json`` (Reviewer-Notizen).

Replace-Semantik: ``<target>/<set>/`` wird vor dem Schreiben komplett geleert
und neu aufgebaut -- aber nur fuer die per ``--set`` gewaehlten Sets. Ein
Promote von ``autovermietung`` fasst ``bankfiliale`` nicht an.

Sets ohne ``reference.json`` (z.B. krankenhaus) koennen das Live-Gate nicht
fahren und werden mit einer Soft-Warning uebersprungen; der Lauf bleibt ok.

Wird vom nx-Dashboard (vite-Middleware ``/api/promote/run``) per child_process
aufgerufen.

Aufruf:
    python -m graph_comparator_tools.cli.promote_final \\
        --root data/06-jsoned \\
        --target data/07-final \\
        --set autovermietung [--set bankfiliale ...] \\
        --state-dir <abs path>/sindbad/dataprep/dashboard-state \\
        --log-root <abs path>/sindbad/dataprep/promote \\
        --comparator http://localhost:8000 \\
        [--workers 4]

Erfolgs-Output (single-line JSON):
    {"ok": true, "target": "...", "sets": ["autovermietung"],
     "summary": {"total": N, "eligible": K, "skipped": N-K,
                 "skip_reasons": {...}},
     "per_set": [...], "warnings": [...], "log_dir": "...",
     "elapsed_s": float}
Fehler-Output:
    {"ok": false, "error_type": "...", "error": "..."}
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import shutil
import sys
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

# SINDBAD_ROOT bootstrap (Vorbild: cli/export_set.py).
os.environ.setdefault(
    "SINDBAD_ROOT",
    str(Path(__file__).resolve().parents[3] / ".local"),
)

from ..repo.final_gate import (  # noqa: E402  (after SINDBAD_ROOT bootstrap)
    GATE_ADDITIVE,
    GATE_FILES,
    REFERENCE_JSON,
    TASK_RE,
    gate_set,
    load_manifests,
    summarize,
)

SUMMARY_NAME = "_promote_summary.json"
SUMMARY_SCHEMA = "promote-summary.v1"
TOOL_NAME = "graph_comparator_tools.cli.promote_final"

# Inventar-CSV in derselben Konvention wie die uebrigen Stufen
# (_index/00_raw_inventory.csv ... 06_jsoned_inventory.csv). Eine Zeile pro
# Sample der *Quelle*, nicht nur pro promotetem -- die CSV soll beantworten
# "welcher Satz ist wo gelandet und warum nicht", nicht nur "was liegt in 07".
#
# Sie ist versioniert, waehrend 07-final selbst gitignored ist. Damit haelt
# das Repo den Nachweis, welcher Stand zu welchem Commit gehoerte, ohne die
# Daten doppelt zu tragen.
INVENTORY_FIELDS = [
    "task", "id", "uid",
    "source_path", "target_path",
    "promoted", "promoted_at",
    "has_submission", "has_correction", "has_correction_additive",
    "identical_passed", "reasons",
]


def _emit(payload: dict, *, exit_code: int = 0) -> None:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") + b"\n"
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    sys.exit(exit_code)


def _write_json(target: Path, payload) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def _clear_set_dir(target_root: Path, set_name: str) -> Path:
    """Leert ``<target_root>/<set_name>/`` und liefert den Pfad zurueck.

    Das ist ein rekursiver Loeschpfad, der aus einem HTTP-Body gespeist werden
    kann -- deshalb wird hier nicht auf den Aufrufer vertraut: der Name muss
    auf TASK_RE matchen und der aufgeloeste Pfad ein *direktes* Kind von
    target_root sein. Sonst bricht der Lauf ab, statt irgendwo zu loeschen."""
    if not TASK_RE.match(set_name):
        raise ValueError(f"Set-Name nicht erlaubt: {set_name!r}")
    target_root = target_root.resolve()
    set_dir = (target_root / set_name).resolve()
    if set_dir.parent != target_root:
        raise ValueError(
            f"Set-Pfad liegt nicht direkt unter dem Ziel: {set_dir}")
    if set_dir.exists():
        if not set_dir.is_dir():
            raise ValueError(f"Ziel ist kein Verzeichnis: {set_dir}")
        shutil.rmtree(set_dir)
    set_dir.mkdir(parents=True)
    return set_dir


def _promote_set(
    set_name: str, src_set_dir: Path, ref_path: Path,
    records: list[dict], target_root: Path,
) -> tuple[list[str], list[dict]]:
    """Schreibt die eligiblen Samples eines Sets nach 07. Liefert
    (uids, missing) -- ``missing`` sind Dateien, die laut Gate da sein muessten,
    aber beim Kopieren fehlten (Manifest/Disk-Drift)."""
    dst_set_dir = _clear_set_dir(target_root, set_name)
    shutil.copyfile(ref_path, dst_set_dir / REFERENCE_JSON)

    uids: list[str] = []
    missing: list[dict] = []
    for rec in records:
        if not rec["eligible"]:
            continue
        ds_id = rec["id"]
        src = src_set_dir / ds_id
        dst = dst_set_dir / ds_id
        names = list(GATE_FILES)
        if rec["has_additive"]:
            names.append(GATE_ADDITIVE)
        dst.mkdir(parents=True, exist_ok=True)
        for fn in names:
            s = src / fn
            if s.is_file():
                shutil.copyfile(s, dst / fn)
            else:
                # Haette das Gate nicht ueberlebt -- hier waere zwischen Gate
                # und Kopie etwas auf Platte verschwunden.
                missing.append({"uid": rec["uid"], "file": fn})
        uids.append(rec["uid"])
    return uids, missing


def _bool_str(v) -> str:
    """true/false/leer -- gleiche Schreibweise wie helpers.bool_str in den
    uebrigen Inventar-CSVs, damit die Spalten vergleichbar bleiben."""
    if v is None:
        return ""
    return "true" if v else "false"


def _inventory_rows(
    set_name: str, src_set_dir: Path, target_root: Path,
    records: list[dict], stamp: str, root: Path,
) -> list[dict]:
    """Eine Zeile pro Sample des Sets, promotet oder nicht."""
    rows: list[dict] = []
    for rec in records:
        ds_id = rec["id"]
        promoted = bool(rec["eligible"])
        dst = target_root / set_name / ds_id
        match = rec.get("match") or {}
        rows.append({
            "task": set_name,
            "id": ds_id,
            "uid": rec["uid"],
            # Relativ zur data/-Wurzel, wie in 06_jsoned_inventory.csv.
            "source_path": f"{root.name}/{set_name}/{ds_id}",
            "target_path": (f"{target_root.name}/{set_name}/{ds_id}"
                            if promoted else ""),
            "promoted": _bool_str(promoted),
            "promoted_at": stamp,
            "has_submission": _bool_str(
                promoted and (dst / "submission.json").is_file()),
            "has_correction": _bool_str(
                promoted and (dst / "correction.json").is_file()),
            "has_correction_additive": _bool_str(
                promoted and (dst / GATE_ADDITIVE).is_file()),
            # Diagnose, nicht entscheidungsrelevant -- leer, wenn das Sample
            # den Live-Match gar nicht erst erreicht hat.
            "identical_passed": _bool_str(match.get("identical_passed")),
            "reasons": ";".join(rec.get("reasons") or []),
        })
    return rows


def _merge_inventory(csv_path: Path, new_rows: list[dict],
                     touched_sets: set[str]) -> list[dict]:
    """Merged die neuen Zeilen in eine bestehende CSV. Zeilen von Sets, die
    dieser Lauf nicht angefasst hat, bleiben stehen -- sonst verlöre ein
    ``--set autovermietung`` die Dokumentation aller anderen Sets."""
    kept: list[dict] = []
    if csv_path.is_file():
        try:
            with csv_path.open("r", encoding="utf-8", newline="") as fh:
                for row in csv.DictReader(fh):
                    if row.get("task") not in touched_sets:
                        kept.append(row)
        except (OSError, csv.Error):
            kept = []
    rows = kept + new_rows
    rows.sort(key=lambda r: (r.get("task") or "", r.get("id") or ""))
    return rows


def _write_inventory(csv_path: Path, rows: list[dict]) -> None:
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=INVENTORY_FIELDS)
        writer.writeheader()
        for row in rows:
            writer.writerow({k: row.get(k, "") for k in INVENTORY_FIELDS})


def _merge_summary(target_root: Path, new_blocks: dict, now: datetime) -> dict:
    """Merged die neuen Set-Bloecke in ein bestehendes ``_promote_summary.json``.

    Teil-Promotes duerfen die Bloecke der nicht beteiligten Sets nicht
    verlieren -- sonst wuesste der Export nach einem ``--set autovermietung``
    nicht mehr, was in ``bankfiliale`` liegt."""
    path = target_root / SUMMARY_NAME
    prev: dict = {}
    if path.is_file():
        try:
            loaded = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                prev = loaded
        except (OSError, json.JSONDecodeError):
            prev = {}
    sets = prev.get("sets")
    if not isinstance(sets, dict):
        sets = {}
    sets.update(new_blocks)
    # Sets, die inzwischen nicht mehr auf Platte liegen, fliegen raus -- sonst
    # erklaert der Export Gruende fuer einen Stand, den es nicht mehr gibt.
    sets = {k: v for k, v in sets.items() if (target_root / k).is_dir()}
    return {
        "schema": SUMMARY_SCHEMA,
        "tool": TOOL_NAME,
        "updated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sets": sets,
    }


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(
        description=("Promotet gate-passierte Datensaetze aus 06-jsoned nach "
                     "07-final (kuratierter Eval-Stand)."),
    )
    ap.add_argument("--root", default="data/06-jsoned",
                    help="Quell-Wurzel relativ zum cwd.")
    ap.add_argument("--target", default="data/07-final",
                    help="Ziel-Wurzel relativ zum cwd.")
    ap.add_argument("--index-csv", dest="index_csv",
                    default="data/_index/07_final_inventory.csv",
                    help="Inventar-CSV (eine Zeile pro Quell-Sample), "
                         "relativ zum cwd. Wird versioniert, waehrend "
                         "--target gitignored ist.")
    ap.add_argument("--set", dest="set_names", action="append", default=[],
                    help="Set-Name (Task-Ordner unter --root). Mehrfach "
                         "erlaubt. Ohne Angabe: alle Sets unter --root.")
    ap.add_argument("--state-dir", required=True,
                    help="Absoluter Pfad zum dashboard-state-Verzeichnis "
                         "(Manifeste).")
    ap.add_argument("--log-root", required=True,
                    help="Absoluter Pfad zur Wurzel der Promote-Logs. Logs "
                         "landen unter <log-root>/<YYYY-MM-DD>/<stamp>/.")
    ap.add_argument("--comparator", default="http://localhost:8000")
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args(argv)

    t0 = time.monotonic()
    try:
        root = Path(args.root).resolve()
        if not root.is_dir():
            _emit({"ok": False, "error_type": "RootNotFound",
                   "error": f"--root nicht gefunden: {root}"}, exit_code=2)

        # Ohne --set alle Sets nehmen. Dedupen unter Erhalt der Reihenfolge.
        raw_sets = [s.strip() for s in (args.set_names or []) if s.strip()]
        if not raw_sets:
            raw_sets = sorted(
                p.name for p in root.iterdir()
                if p.is_dir() and TASK_RE.match(p.name)
            )
            if not raw_sets:
                _emit({"ok": False, "error_type": "NoSets",
                       "error": f"Keine Sets unter {root}"}, exit_code=2)
        set_names: list[str] = []
        seen: set[str] = set()
        for s in raw_sets:
            if not TASK_RE.match(s):
                _emit({"ok": False, "error_type": "InvalidSetName",
                       "error": f"Set-Name nicht erlaubt: {s!r}"}, exit_code=2)
            if s not in seen:
                seen.add(s)
                set_names.append(s)

        # Erst alle Pfade pruefen, dann erst schreiben -- ein fehlendes Set
        # soll nicht auffliegen, nachdem schon halb promotet wurde.
        set_specs: list[dict] = []
        warnings: list[str] = []
        for set_name in set_names:
            set_dir = root / set_name
            if not set_dir.is_dir():
                _emit({"ok": False, "error_type": "SetNotFound",
                       "error": f"Set-Verzeichnis fehlt: {set_dir}"},
                      exit_code=2)
            ref_path = set_dir / REFERENCE_JSON
            if not ref_path.is_file():
                warnings.append(
                    f"{set_name}: keine {REFERENCE_JSON} — kein Live-Gate "
                    f"moeglich, Set wird nicht promotet."
                )
                continue
            set_specs.append({"name": set_name, "dir": set_dir,
                              "ref_path": ref_path})

        if not set_specs:
            _emit({"ok": False, "error_type": "NothingPromotable",
                   "error": ("Keines der gewaehlten Sets hat eine "
                             f"{REFERENCE_JSON} — ohne Musterloesung gibt es "
                             "kein Gate."),
                   "warnings": warnings,
                   "elapsed_s": round(time.monotonic() - t0, 3)},
                  exit_code=2)

        manifests = load_manifests(Path(args.state_dir).resolve())
        target_root = Path(args.target).resolve()
        target_root.mkdir(parents=True, exist_ok=True)

        now = datetime.now(timezone.utc)
        stamp = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        workers = max(1, args.workers)

        per_set: list[dict] = []
        summary_blocks: dict = {}
        all_records: list[dict] = []
        all_missing: list[dict] = []
        inventory_rows: list[dict] = []
        with ThreadPoolExecutor(max_workers=workers) as pool:
            for spec in set_specs:
                set_name = spec["name"]
                records = gate_set(set_name, spec["dir"], spec["ref_path"],
                                   manifests, args.comparator, pool=pool)
                uids, missing = _promote_set(
                    set_name, spec["dir"], spec["ref_path"], records,
                    target_root,
                )
                all_missing.extend(missing)
                all_records.extend(records)
                # Nach dem Kopieren, damit has_* den Stand auf Platte meldet
                # und nicht die Absicht.
                inventory_rows.extend(_inventory_rows(
                    set_name, spec["dir"], target_root, records, stamp, root))
                block = summarize(records)
                block["promoted_at"] = stamp
                block["uids"] = uids
                block["records"] = records
                summary_blocks[set_name] = block
                per_set.append({"set": set_name, **summarize(records),
                                "promoted_at": stamp})

        index_csv = Path(args.index_csv).resolve()
        _write_inventory(index_csv, _merge_inventory(
            index_csv, inventory_rows, {s["name"] for s in set_specs}))

        if all_missing:
            warnings.append(
                f"{len(all_missing)} erwartete Datei(en) fehlten beim Kopieren "
                f"— Manifest/Disk-Drift, siehe missing_files im Log."
            )

        merged = _merge_summary(target_root, summary_blocks, now)
        _write_json(target_root / SUMMARY_NAME, merged)

        totals = summarize(all_records)

        log_payload = {
            "schema": SUMMARY_SCHEMA,
            "tool": TOOL_NAME,
            "promoted_at": stamp,
            "source_root": str(root),
            "target": str(target_root),
            "index_csv": str(index_csv),
            "state_dir": str(Path(args.state_dir).resolve()),
            "comparator": args.comparator,
            "sets": [s["name"] for s in set_specs],
            "settings": {"workers": workers},
            "summary": totals,
            "per_set": per_set,
            "warnings": warnings,
            "missing_files": all_missing,
            "datasets": all_records,
            "elapsed_s": round(time.monotonic() - t0, 3),
        }
        log_root = Path(args.log_root).resolve()
        log_dir = log_root / now.strftime("%Y-%m-%d") / now.strftime("%H%M%S")
        log_dir.mkdir(parents=True, exist_ok=True)
        _write_json(log_dir / "summary.json", log_payload)

        _emit({
            "ok": True,
            "target": str(target_root),
            "index_csv": str(index_csv),
            "sets": [s["name"] for s in set_specs],
            "summary": totals,
            "per_set": per_set,
            "warnings": warnings,
            "log_dir": str(log_dir),
            "datasets": all_records,
            "elapsed_s": round(time.monotonic() - t0, 3),
        })
    except SystemExit:
        raise
    except Exception as ex:                              # noqa: BLE001
        _emit({"ok": False, "error_type": type(ex).__name__,
               "error": str(ex), "trace": traceback.format_exc()},
              exit_code=2)


if __name__ == "__main__":
    main()
