"""Dashboard-Helper: rendert einen schlageter-nx.v1-Graphen als Graphviz-DOT.

Liest den Graphen aus stdin, ruft graph_to_dot() aus render/dot.py, gibt
{ok, dot} als Single-Line-JSON auf stdout aus.

Aufruf:
    echo '<nx-json>' | python -m graph_comparator_tools.cli.render_dot

Wird vom nx-Dashboard (vite-Middleware /api/render-dot) per child_process
gespawnt; das Frontend bekommt DOT zurueck und rendert via wasm-graphviz im
Browser. Hier ausschliesslich DOT-Erzeugung -- kein graphviz-Binary noetig.
"""
from __future__ import annotations

import argparse
import json
import sys
import traceback

from ..render.dot import graph_to_dot


def _emit(payload: dict, *, exit_code: int = 0) -> None:
    # Roh-UTF-8 via stdout.buffer (s. overview_scan._emit fuer Begruendung).
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") + b"\n"
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    sys.exit(exit_code)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--title", default="",
                    help="Optionaler Graph-Titel (label oben).")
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
        dot = graph_to_dot(graph, title=args.title)
    except Exception as ex:  # noqa: BLE001
        _emit({"ok": False, "error_type": type(ex).__name__,
               "error": str(ex), "trace": traceback.format_exc()}, exit_code=2)

    _emit({"ok": True, "dot": dot})


if __name__ == "__main__":
    main()
