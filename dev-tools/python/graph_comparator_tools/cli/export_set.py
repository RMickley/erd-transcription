"""Dashboard-Helper: paketiert ein oder mehrere Sets (z.B. ``autovermietung``)
als ein gemeinsames ZIP unter ``data-prep/export/<name>.zip`` und schreibt
einen ausfuehrlichen Lauf-Log nach
``sindbad/dataprep/export/<YYYY-MM-DD>/<zip-stem>/``.

Zwei Quellen (das ist der Kern):

* ``--root`` (``data/06-jsoned``) liefert die Sample-*Ordner* und die PNGs --
  also den vollstaendigen Bestand, auch von Datensaetzen, die nie fertig
  kuratiert wurden.
* ``--json-root`` (``data/07-final``) liefert die JSONs. Dort liegt nur, was
  das Kuratierungs-Gate passiert hat.

Packverhalten (zweistufig):

1. **Immer**: jeder Sample-Ordner ``<set>/<NNN>/`` mit allen vorhandenen PNGs
   (``submission.png``, ``correction.png``) aus ``--root``. Auf Set-Ebene
   zusaetzlich ``reference.png`` aus ``--root`` und ``reference.json`` aus
   ``--json-root``, sofern vorhanden.
2. **Zusaetzlich**: ``submission.json`` + ``correction.json`` (+
   ``correction_additive.json``, falls vorhanden) nur fuer die Datensaetze,
   die in ``--json-root`` liegen -- also promotet wurden.

Das Gate selbst laeuft hier *nicht* mehr. Frueher rechnete jeder Export den
Gesamtgraphen jedes Samples live gegen die Musterloesung nach; das brauchte
einen laufenden comparator-service und dauerte entsprechend. Seit es
``data/07-final`` gibt, ist diese Entscheidung schon beim Promote gefallen
(``cli/promote_final.py``), und der Export ist eine reine Dateioperation. Die
*Gruende*, warum ein Sample keine JSONs bekommt, liest er aus dem
``_promote_summary.json``, das der Promote hinterlaesst -- damit bleibt die
Erklaerung im Dashboard erhalten.

Mehrere Sets landen einfach als parallele Top-Level-Ordner im ZIP --
``<set1>/...``, ``<set2>/...``. Sets, die in ``--root`` liegen, aber nie
promotet wurden (z.B. ``krankenhaus``, das ohne Musterloesung gar kein Gate
fahren kann), wandern mit Soft-Warning als reine Ordner+PNG-Pakete ins ZIP.

``meta.json`` wird bewusst nie eingepackt -- enthaelt Reviewer-Notizen.

Wird vom nx-Dashboard (vite-Middleware ``/api/export/run``) per child_process
aufgerufen.

Aufruf:
    python -m graph_comparator_tools.cli.export_set \\
        --root data/06-jsoned \\
        --json-root data/07-final \\
        --out export \\
        --set autovermietung [--set kundenverwaltung ...] \\
        --log-root <abs path>/sindbad/dataprep/export \\
        [--id <short-suffix>]

Erfolgs-Output (single-line JSON):
    {"ok": true, "zip_path": "...", "zip_name": "...",
     "log_dir": "...", "sets": ["autovermietung", ...],
     "summary": {"total": N, "folders_copied": N, "jsons_eligible": K,
                 "skipped": N-K,
                 "skip_reasons": {"submission_not_greenlit": ...}},
     "warnings": ["<set>: nicht promotet -- ...", ...],
     "elapsed_s": float}
Fehler-Output:
    {"ok": false, "error_type": "...", "error": "..."}
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
import traceback
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

TASK_RE = re.compile(r"^[a-z]+$")
ID_RE = re.compile(r"^\d{3}$")
SHORT_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")

# PNGs werden fuer *jeden* Sample-Ordner gepackt, wenn auf Platte vorhanden.
ALWAYS_PNG_NAMES = ("submission.png", "correction.png")
# JSONs kommen aus --json-root und nur fuer promotete Samples.
JSON_GATE_FILES = ("submission.json", "correction.json")
JSON_GATE_ADDITIVE = "correction_additive.json"
# meta.json bleibt explizit draussen -- Reviewer-Notizen sollen nicht raus.
REFERENCE_JSON = "reference.json"
REFERENCE_PNG = "reference.png"

PROMOTE_SUMMARY_NAME = "_promote_summary.json"
SUMMARY_NAME = "_export_summary.json"
SUMMARY_SCHEMA = "export-summary.v1"
TOOL_NAME = "graph_comparator_tools.cli.export_set"


def _emit(payload: dict, *, exit_code: int = 0) -> None:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") + b"\n"
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    sys.exit(exit_code)


def _load_json_or_empty(p: Path) -> dict:
    if not p.is_file():
        return {}
    try:
        obj = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return obj if isinstance(obj, dict) else {}


def _promote_reasons(json_root: Path) -> dict[str, list[str]]:
    """uid -> Gruende, warum das Sample beim Promote durchgefallen ist.

    Quelle ist das ``_promote_summary.json``, das ``promote_final.py``
    hinterlaesst. Fehlt es (oder ist es aelter als der Stand auf Platte), faellt
    der Export auf den generischen Grund ``not_promoted`` zurueck -- das ZIP
    stimmt trotzdem, nur die Erklaerung im Dashboard ist dann grober."""
    summary = _load_json_or_empty(json_root / PROMOTE_SUMMARY_NAME)
    sets = summary.get("sets")
    if not isinstance(sets, dict):
        return {}
    out: dict[str, list[str]] = {}
    for block in sets.values():
        if not isinstance(block, dict):
            continue
        for rec in block.get("records") or []:
            if not isinstance(rec, dict):
                continue
            uid = rec.get("uid")
            if uid and not rec.get("eligible"):
                out[uid] = list(rec.get("reasons") or [])
    return out


def _collect_records(
    set_name: str, set_dir: Path, json_set_dir: Path | None,
    reasons_by_uid: dict[str, list[str]],
) -> list[dict]:
    """Ein Record pro Sample-Ordner in ``--root``. ``eligible`` heisst hier
    schlicht: das Sample liegt in ``--json-root``, wurde also promotet."""
    records: list[dict] = []
    for child in sorted(set_dir.iterdir()):
        if not child.is_dir() or not ID_RE.match(child.name):
            continue
        ds_id = child.name
        uid = f"{set_name}/{ds_id}"
        promoted_dir = (json_set_dir / ds_id) if json_set_dir else None
        eligible = bool(
            promoted_dir
            and (promoted_dir / JSON_GATE_FILES[0]).is_file()
        )
        if eligible:
            reasons: list[str] = []
            has_additive = (promoted_dir / JSON_GATE_ADDITIVE).is_file()
        else:
            reasons = reasons_by_uid.get(uid) or ["not_promoted"]
            has_additive = (child / JSON_GATE_ADDITIVE).is_file()
        records.append({
            "uid": uid,
            "task": set_name,
            "id": ds_id,
            "has_additive": has_additive,
            "eligible": eligible,
            "reasons": reasons,
        })
    return records


def _pack_zip(
    zip_path: Path,
    set_blocks: list[dict],
    include_reference: bool,
    summary_payload: dict,
) -> tuple[list[str], list[dict]]:
    """Schreibt das ZIP atomisch (.zip.tmp -> rename) und liefert die
    Arc-Liste plus skipped-Eintraege (Dateien, die laut Erwartung dabei sein
    sollten, aber auf Platte fehlen).

    ``set_blocks`` ist die Liste der Sets, die ins ZIP wandern. Jeder Block:
    ``{"name": str, "dir": Path, "json_dir": Path|None, "records": [...]}``.
    Ordner und PNGs kommen aus ``dir`` (06), die JSONs aus ``json_dir`` (07)."""
    arcs: list[str] = []
    skipped: list[dict] = []
    tmp_path = zip_path.with_suffix(zip_path.suffix + ".tmp")
    with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for block in set_blocks:
            set_name = block["name"]
            set_dir = block["dir"]
            json_set_dir = block["json_dir"]
            records = block["records"]

            if include_reference:
                # reference.json aus 07 (das ist die kuratierte Musterloesung,
                # gegen die auch evaluiert wird), reference.png aus 06.
                for src, arc in (
                    ((json_set_dir / REFERENCE_JSON) if json_set_dir else None,
                     f"{set_name}/{REFERENCE_JSON}"),
                    (set_dir / REFERENCE_PNG, f"{set_name}/{REFERENCE_PNG}"),
                ):
                    if src is not None and src.is_file():
                        zf.write(src, arc)
                        arcs.append(arc)
                    else:
                        skipped.append({"path": arc, "reason": "not_present"})

            for rec in records:
                ds_id = rec["id"]
                sample_dir = set_dir / ds_id
                for fn in ALWAYS_PNG_NAMES:
                    src = sample_dir / fn
                    arc = f"{set_name}/{ds_id}/{fn}"
                    if src.is_file():
                        zf.write(src, arc)
                        arcs.append(arc)
                    else:
                        skipped.append({"path": arc,
                                        "reason": "png_not_present"})

                if not rec["eligible"] or json_set_dir is None:
                    continue

                files = list(JSON_GATE_FILES)
                if rec["has_additive"]:
                    files.append(JSON_GATE_ADDITIVE)
                for fn in files:
                    src = json_set_dir / ds_id / fn
                    arc = f"{set_name}/{ds_id}/{fn}"
                    if src.is_file():
                        zf.write(src, arc)
                        arcs.append(arc)
                    else:
                        # Der Promote schreibt submission+correction immer
                        # gemeinsam -- hier waere 07 zwischen Scan und Packen
                        # veraendert worden.
                        skipped.append({"path": arc,
                                        "reason": "json_not_present"})

        zf.writestr(
            SUMMARY_NAME,
            json.dumps(summary_payload, ensure_ascii=False, indent=2) + "\n",
        )
        arcs.append(SUMMARY_NAME)

    tmp_path.replace(zip_path)
    return arcs, skipped


def _resolve_zip_path(out_dir: Path, base: str) -> Path:
    """Findet einen freien Zielpfad. Bei Konflikt wird _2, _3, ... angehaengt
    (sehr selten, da der Defaultname die Minute enthaelt)."""
    out_dir.mkdir(parents=True, exist_ok=True)
    candidate = out_dir / f"{base}.zip"
    if not candidate.exists():
        return candidate
    i = 2
    while True:
        c = out_dir / f"{base}_{i}.zip"
        if not c.exists():
            return c
        i += 1


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(
        description=("Paketiert ein oder mehrere Sets in ein gemeinsames ZIP: "
                     "Ordner+PNGs aus --root, JSONs aus --json-root."),
    )
    ap.add_argument("--root", default="data/06-jsoned",
                    help="Quelle fuer Sample-Ordner und PNGs, relativ zum cwd.")
    ap.add_argument("--json-root", dest="json_root", default="data/07-final",
                    help="Quelle fuer die JSONs (promoteter Stand), relativ "
                         "zum cwd.")
    ap.add_argument("--out", default="export",
                    help="Ziel-Verzeichnis fuer das ZIP, relativ zum cwd.")
    ap.add_argument("--set", dest="set_names", action="append", default=[],
                    help="Set-Name (Task-Ordner unter --root). Mehrfach "
                         "erlaubt -- alle gewaehlten Sets wandern in ein ZIP.")
    ap.add_argument("--id", default="",
                    help="Optionaler Short-ID-Suffix fuer den ZIP-Namen.")
    ap.add_argument("--log-root", required=True,
                    help="Absoluter Pfad zur Wurzel der Export-Logs. "
                         "Logs landen unter <log-root>/<YYYY-MM-DD>/<stem>/.")
    ap.add_argument("--no-reference", action="store_true",
                    help="Falls gesetzt: reference.json/.png werden NICHT mit "
                         "eingepackt. Default packt sie ein, sofern vorhanden.")
    args = ap.parse_args(argv)

    t0 = time.monotonic()
    try:
        # Eingabe-Sets dedupen unter Erhalt der Reihenfolge -- ein wiederholtes
        # --set autovermietung soll nicht den Set-Inhalt doppelt einpacken.
        raw_sets = [s.strip() for s in (args.set_names or []) if s.strip()]
        if not raw_sets:
            _emit({"ok": False, "error_type": "InvalidSetName",
                   "error": "Mindestens ein --set noetig."}, exit_code=2)
        set_names: list[str] = []
        seen: set[str] = set()
        for s in raw_sets:
            if not TASK_RE.match(s):
                _emit({"ok": False, "error_type": "InvalidSetName",
                       "error": f"Set-Name nicht erlaubt: {s!r}"},
                      exit_code=2)
            if s not in seen:
                seen.add(s)
                set_names.append(s)

        short_id = args.id.strip()
        if short_id and not SHORT_ID_RE.match(short_id):
            _emit({"ok": False, "error_type": "InvalidShortId",
                   "error": f"Short-ID nicht erlaubt: {short_id!r}. "
                            f"Muss zu {SHORT_ID_RE.pattern!r} passen."},
                  exit_code=2)

        root = Path(args.root).resolve()
        if not root.is_dir():
            _emit({"ok": False, "error_type": "RootNotFound",
                   "error": f"--root nicht gefunden: {root}"}, exit_code=2)

        json_root = Path(args.json_root).resolve()
        if not json_root.is_dir() or not any(
                p.is_dir() and TASK_RE.match(p.name)
                for p in json_root.iterdir()):
            _emit({"ok": False, "error_type": "NothingPromoted",
                   "error": (f"--json-root ist leer oder fehlt: {json_root}. "
                             "Erst im Dashboard 'nach 07-final schicken' "
                             "(bzw. promote_final laufen lassen), dann "
                             "exportieren."),
                   "elapsed_s": round(time.monotonic() - t0, 3)},
                  exit_code=2)

        # Pro Set Pfade pruefen, bevor irgendetwas exportiert wird --
        # ein fehlendes Set-Verzeichnis killt weiterhin den ganzen Run.
        # Ein nicht promotetes Set ist Soft-Warning: es wird ohne JSONs
        # gepackt (nur Ordner + PNGs).
        set_specs: list[dict] = []
        warnings: list[str] = []
        for set_name in set_names:
            set_dir = root / set_name
            if not set_dir.is_dir():
                _emit({"ok": False, "error_type": "SetNotFound",
                       "error": f"Set-Verzeichnis fehlt: {set_dir}"},
                      exit_code=2)
            json_set_dir = json_root / set_name
            if not json_set_dir.is_dir():
                warnings.append(
                    f"{set_name}: nicht in {json_root.name} promotet — nur "
                    f"Ordner + PNGs werden gepackt."
                )
                json_set_dir = None
            set_specs.append({"name": set_name, "dir": set_dir,
                              "json_dir": json_set_dir})

        reasons_by_uid = _promote_reasons(json_root)

        set_blocks: list[dict] = []
        per_set_summaries: list[dict] = []
        all_records: list[dict] = []
        for spec in set_specs:
            records = _collect_records(spec["name"], spec["dir"],
                                       spec["json_dir"], reasons_by_uid)
            eligible = [r for r in records if r["eligible"]]
            skipped = [r for r in records if not r["eligible"]]
            skip_reasons = Counter(
                r["reasons"][0] if r["reasons"] else "unknown"
                for r in skipped
            )
            per_set_summaries.append({
                "set": spec["name"],
                "promoted": spec["json_dir"] is not None,
                "total": len(records),
                "folders_copied": len(records),
                "jsons_eligible": len(eligible),
                "skipped": len(skipped),
                "skip_reasons": dict(skip_reasons),
            })
            set_blocks.append({**spec, "records": records})
            all_records.extend(records)

        if not all_records:
            _emit({"ok": False, "error_type": "NothingToExport",
                   "error": ("Keines der gewaehlten Sets hat Sample-Ordner "
                             f"(<NNN>/): {', '.join(set_names)}"),
                   "elapsed_s": round(time.monotonic() - t0, 3)},
                  exit_code=2)

        all_eligible = [r for r in all_records if r["eligible"]]
        all_skipped = [r for r in all_records if not r["eligible"]]
        all_skip_reasons = Counter(
            r["reasons"][0] if r["reasons"] else "unknown"
            for r in all_skipped
        )

        # Naming: bei 1 Set wie bisher ``<set>_<TS>``. Bei mehreren joinen wir
        # die Set-Namen mit "+" -- aber nur solange das Ergebnis im Dateisystem
        # noch komfortabel ist (max 3 Sets, max 60 Zeichen Set-Anteil). Sonst
        # faellt das Naming auf ``<N>sets_<TS>`` zurueck; der vollstaendige
        # Set-Inhalt ist ohnehin in ``_export_summary.json`` dokumentiert.
        now = datetime.now(timezone.utc)
        ts_part = now.strftime("%Y-%m-%d_%H%M%S")
        if len(set_names) == 1:
            base_name = set_names[0]
        else:
            joined = "+".join(set_names)
            if len(set_names) <= 3 and len(joined) <= 60:
                base_name = joined
            else:
                base_name = f"{len(set_names)}sets"
        base = f"{base_name}_{ts_part}"
        if short_id:
            base = f"{base}_{short_id}"

        out_dir = Path(args.out).resolve()
        zip_path = _resolve_zip_path(out_dir, base)

        # Summary-Payload landet sowohl im ZIP (_export_summary.json) als auch
        # als summary.json im Log-Ordner -- letzteres ist die zentrale
        # Recherche-Quelle, ersteres macht das ZIP selbst-erklaerend.
        summary_payload = {
            "schema": SUMMARY_SCHEMA,
            "tool": TOOL_NAME,
            "exported_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "sets": set_names,
            "short_id": short_id or None,
            "source_root": str(root),
            "json_root": str(json_root),
            "settings": {
                "include_reference": not args.no_reference,
            },
            "summary": {
                "total": len(all_records),
                "folders_copied": len(all_records),
                "jsons_eligible": len(all_eligible),
                "skipped": len(all_skipped),
                "skip_reasons": dict(all_skip_reasons),
            },
            "warnings": warnings,
            "per_set": per_set_summaries,
            "datasets": all_records,
        }

        try:
            arcs, file_skipped = _pack_zip(
                zip_path, set_blocks,
                include_reference=not args.no_reference,
                summary_payload=summary_payload,
            )
        except Exception as ex:                          # noqa: BLE001
            _emit({"ok": False, "error_type": "ZipWriteFailed",
                   "error": f"{type(ex).__name__}: {ex}"}, exit_code=1)
            return  # unreachable, fuer mypy

        summary_payload["file_count"] = len(arcs)
        summary_payload["file_list"] = arcs
        summary_payload["zip_skipped_files"] = file_skipped
        summary_payload["zip_path"] = str(zip_path)
        summary_payload["elapsed_s"] = round(time.monotonic() - t0, 3)

        # Log-Verzeichnis: <log-root>/<YYYY-MM-DD>/<zip-stem>/.
        log_root = Path(args.log_root).resolve()
        day_dir = log_root / now.strftime("%Y-%m-%d")
        log_dir = day_dir / zip_path.stem
        # Bei sekundengenauen Stems unwahrscheinlich, aber wenn der Stem
        # bereits durch _resolve_zip_path den _N-Suffix bekommen hat, ist auch
        # der log_dir entsprechend benannt.
        log_dir.mkdir(parents=True, exist_ok=True)
        (log_dir / "summary.json").write_text(
            json.dumps(summary_payload, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

        _emit({
            "ok": True,
            "zip_path": str(zip_path),
            "zip_name": zip_path.name,
            "log_dir": str(log_dir),
            "sets": set_names,
            "short_id": short_id or None,
            "summary": summary_payload["summary"],
            "warnings": warnings,
            "per_set": per_set_summaries,
            "datasets": all_records,
            "file_count": len(arcs),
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
