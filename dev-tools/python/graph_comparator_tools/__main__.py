"""Smoke-CLI fuer ``graph_comparator_tools``.

Ein direkter Pfad zu ``call_comparator()`` ohne Umweg ueber die Eval-Pipeline.
Brauchbar fuer Smoke-Tests gegen den Service oder zum Pruefen einer Call-Config.

Aufruf::

    python -m graph_comparator_tools --ref REF.json --sub SUB.json \\
        [--config CONFIG_PATH_OR_INLINE_JSON] [--comparator URL] \\
        [--notation NAME] [--label-mode warn|strict|ignore] \\
        [--ged-timeout S] [--ged-hard-timeout S] [--ezd-hard-timeout S] [--dev] \\
        [--comment "freitext"]

Step-Liste kommt aus der Call-Config (Feld ``fast_steps``); fehlt sie, wird
``configs/fast.json`` geladen. Output ist das Step-Result-Dict als JSON auf
stdout. Logger schreibt eine JSONL-Zeile nach
``$SINDBAD_ROOT/tools/comparator-runs/<YYYY-MM-DD>.jsonl``.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

# Vor dem Package-Import den Sindbad-Default setzen, analog zu
# data-prep/src/evaluate/run.py. parents[2] vom __main__.py:
#   <repo>/graph-comparator-tools/graph_comparator_tools/__main__.py
# -> parents[2] = <repo>/. setdefault, damit externer Override greift.
os.environ.setdefault(
    "SINDBAD_ROOT",
    str(Path(__file__).resolve().parents[2] / "sindbad"),
)

from . import (  # noqa: E402  (after SINDBAD_ROOT bootstrap)
    FROZEN_SPEC,
    ComparatorCall,
    ComparatorError,
    call_comparator,
    load_call_config,
    load_mode,
)


def _load_json(path_str: str, label: str) -> dict:
    path = Path(path_str)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as ex:
        raise ValueError(f"{label} {str(path)!r}: {ex}") from ex


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        prog="python -m graph_comparator_tools",
        description=__doc__.splitlines()[0],
    )
    ap.add_argument("--ref", required=True, metavar="REF.json",
                    help="Reference-Graph als node-link JSON.")
    ap.add_argument("--sub", required=True, metavar="SUB.json",
                    help="Submission-Graph als node-link JSON.")
    ap.add_argument("--config", default=None, metavar="PATH_OR_JSON",
                    help="Call-Config als JSON-Datei oder Inline-JSON-String. "
                         "Fehlende Felder fallen auf FROZEN_SPEC; CLI-Flags "
                         "ueberschreiben die Config.")
    # argparse.SUPPRESS, damit "nicht gesetzt" von "explizit Default" trennbar
    # bleibt -- sonst koennte die Config-Schicht keine Werte beitragen.
    ap.add_argument("--comparator", default=argparse.SUPPRESS,
                    help="Base-URL des graph-comparator-service "
                         f"(default: {FROZEN_SPEC['comparator']}).")
    ap.add_argument("--notation", default=argparse.SUPPRESS,
                    help=f"Notation-Profil (default: {FROZEN_SPEC['notation']}).")
    ap.add_argument("--label-mode", choices=("strict", "warn", "ignore"),
                    default=argparse.SUPPRESS,
                    help="Label-Toleranz im identical-Step "
                         f"(default: {FROZEN_SPEC['label_mode']}).")
    ap.add_argument("--ged-timeout", type=float, default=argparse.SUPPRESS,
                    help="GED improve-Budget in Sekunden (default: aus FROZEN_SPEC).")
    ap.add_argument("--ged-hard-timeout", type=float, default=argparse.SUPPRESS,
                    help="Hard-Timeout fuer GED in Sekunden.")
    ap.add_argument("--ezd-hard-timeout", type=float, default=argparse.SUPPRESS,
                    help="Hard-Timeout fuer ezdistance in Sekunden.")
    ap.add_argument("--dev", action="store_true", default=argparse.SUPPRESS,
                    help="trace-Eintraege pro Step sammeln.")
    ap.add_argument("--comment", default="", metavar="TEXT",
                    help="Freitext-Kommentar, wandert ins JSONL-Log.")
    args = ap.parse_args(argv)

    try:
        ref = _load_json(args.ref, "Reference")
        sub = _load_json(args.sub, "Submission")
    except ValueError as ex:
        print(str(ex), file=sys.stderr)
        return 1

    try:
        file_cfg = load_call_config(args.config) if args.config else {}
    except ValueError as ex:
        print(str(ex), file=sys.stderr)
        return 1

    # argparse-Namespace -> nur explizit gesetzte Overlay-Felder. argparse
    # nutzt im Namespace den Underscore-Namen, nicht das CLI-Hyphen-Format.
    overlay_keys = ("comparator", "notation", "label_mode", "ged_timeout",
                    "ged_hard_timeout", "ezd_hard_timeout", "dev")
    cli_overrides = {k: getattr(args, k) for k in overlay_keys
                     if hasattr(args, k)}
    merged = {**FROZEN_SPEC, **file_cfg, **cli_overrides}

    try:
        # is-None statt or: "fast_steps": [] heisst "bewusst leer" und darf
        # nicht stillschweigend auf configs/fast.json zurueckfallen
        # (Konsistenz zu run.py:485-488).
        fast_cfg = merged.get("fast_steps")
        steps = load_mode("fast") if fast_cfg is None else fast_cfg
    except ComparatorError as ex:
        print(str(ex), file=sys.stderr)
        return 1

    call = ComparatorCall(
        comparator_url=merged["comparator"],
        reference=ref,
        submission=sub,
        notation=merged["notation"],
        steps=steps,
        label_mode=merged["label_mode"],
        ged_timeout=merged["ged_timeout"],
        ged_hard_timeout=merged["ged_hard_timeout"],
        ezd_hard_timeout=merged["ezd_hard_timeout"],
        dev=merged["dev"],
        timeout_s=None,
        config_source=args.config if args.config else "(defaults)",
        config_explicit={**file_cfg, **cli_overrides},
        comment=args.comment,
    )

    try:
        result = call_comparator(call)
    except ComparatorError as ex:
        json.dump({"error": "ComparatorError", "message": str(ex)},
                  sys.stderr, ensure_ascii=False)
        sys.stderr.write("\n")
        return 1

    json.dump(result, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
