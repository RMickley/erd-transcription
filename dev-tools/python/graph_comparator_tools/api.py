"""Public API: ``call_comparator(ComparatorCall)`` als sauberer Entry-Point
gegen den graph-comparator-service.

Was der Wrapper macht:

1. Wendet die Run-Overlays (label_mode, *_timeout) auf die Step-Liste an.
2. Baut die Spec, sendet HTTP, parst den Body inkl. per-Step-Provenance.
3. Materialisiert die User-Eingaben mit ``FROZEN_SPEC``-Defaults -- im Log
   steht damit immer die explizite Vollkonfig.
4. Schreibt einen JSONL-Eintrag in
   ``sindbad/tools/comparator-runs/<YYYY-MM-DD>.jsonl``.
5. Gibt das Step-Result-Dict zurueck (gleiche Form wie das alte ``compare()``).
"""
from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any

from .config import materialize_call_config
from .http import (
    DEFAULT_LANGUAGE,
    ComparatorError,
    apply_overlays,
    build_spec,
    http_timeout_from_spec,
    merge_step_provenance,
    post_spec,
    run_provenance,
)
from .logger import ComparatorRunLogger, short_run_id


@dataclass(frozen=True)
class ComparatorCall:
    """Alles was ein Comparator-Call braucht. ``config_explicit`` traegt die
    User-Eingabe roh fuer das Log; alle anderen Felder sind bereits aufgeloest
    (Step-Liste schon via ``load_mode`` geladen, comparator_url schon
    entschieden).

    ``timeout_s=None`` -> aus den Step-Hard-Timeouts ableiten.
    ``ged_timeout`` / ``ged_hard_timeout`` / ``ezd_hard_timeout`` / ``label_mode``
    sind Overlays auf die Step-Configs (gleiche Semantik wie das alte
    ``compare()``).
    """
    comparator_url: str
    reference: dict
    submission: dict
    notation: str
    steps: list[dict]
    label_mode: str
    ged_timeout: float | None
    ged_hard_timeout: float | None
    ezd_hard_timeout: float | None
    dev: bool
    timeout_s: float | None
    config_source: str
    config_explicit: dict
    comment: str = ""
    # Sprache und Wortlisten-Overlay gehoeren dem LAUF, nicht einem Step --
    # dieselbe Ebene wie ``notation``. Sie stehen deshalb hier und nicht in
    # ``steps``; der Service loest sie einmal auf und reicht sie an alle Steps.
    language: str = DEFAULT_LANGUAGE
    language_overlay: dict | str | None = None


def call_comparator(call: ComparatorCall,
                    logger: ComparatorRunLogger | None = None,
                    *, provenance_out: dict | None = None) -> dict:
    """Fuehrt einen Comparator-Call aus und loggt ihn als JSONL-Zeile.

    ``logger=None`` -> Default-Logger nach ``sindbad/tools/comparator-runs/``.
    Aufrufer koennen einen eigenen Logger uebergeben (z.B. fuer Tests in tmp).

    ``provenance_out`` ist ein optionales Ausgabe-Dict fuer die **Lauf**-Ebene
    der Provenance (``notation``, ``language``, ``language_resolved``,
    ``networkx_version``). Der Rueckgabewert traegt sie nicht: er ist nach
    Step-Namen geschluesselt, und ein Lauf-Vermerk gehoert dort nicht hinein.
    Ein zusaetzlicher Rueckgabewert haette dagegen alle vier Aufrufer
    angefasst, von denen drei die Provenance nicht wollen. Wer sie braucht --
    heute nur ``eval.run``, das sie einmal je Lauf ins Log schreibt -- reicht
    ein Dict herein.

    Returns: das Step-Result-Dict (``{step_name: step_result}``).
    Raises: ``ComparatorError`` -- der Fehler wird vorher geloggt.
    """
    log = logger or ComparatorRunLogger()
    run_id = short_run_id()

    overlaid = apply_overlays(
        call.steps,
        label_mode=call.label_mode,
        ged_timeout=call.ged_timeout,
        ged_hard_timeout=call.ged_hard_timeout,
        ezd_hard_timeout=call.ezd_hard_timeout,
    )
    timeout = (call.timeout_s if call.timeout_s is not None
               else http_timeout_from_spec(overlaid))
    spec = build_spec(call.reference, call.submission, overlaid,
                      notation=call.notation, dev=call.dev,
                      language=call.language,
                      language_overlay=call.language_overlay)

    # Materialisierte Config: was wirklich galt -- ohne reference/submission
    # (zu gross fuers Log), aber inkl. der overlaid steps und HTTP-Timeout.
    materialized = materialize_call_config({
        "comparator": call.comparator_url,
        "notation": call.notation,
        "language": call.language,
        "language_overlay": call.language_overlay,
        "label_mode": call.label_mode,
        "ged_timeout": call.ged_timeout,
        "ged_hard_timeout": call.ged_hard_timeout,
        "ezd_hard_timeout": call.ezd_hard_timeout,
        "dev": call.dev,
    })
    materialized["steps"] = overlaid
    materialized["timeout_s"] = timeout

    # Request fuers Log: ohne die beiden Inline-Graphen, sonst blaeht jede
    # Zeile auf MB. Wir behalten Endpoint + Overlay-Steps + dev + Timeout.
    request_for_log = {
        "url": f"{call.comparator_url.rstrip('/')}/run",
        "notation": call.notation,
        "language": call.language,
        "language_overlay": call.language_overlay,
        "steps": overlaid,
        "dev": call.dev,
        "timeout_s": timeout,
    }

    t0 = time.monotonic()
    status = "ok"
    error: dict[str, Any] | None = None
    body: dict | None = None
    result: dict | None = None
    try:
        body = post_spec(spec, call.comparator_url, timeout)
        result = merge_step_provenance(body, overlaid)
        if provenance_out is not None:
            provenance_out.update(run_provenance(body))
    except ComparatorError as ex:
        status = "error"
        error = {"type": type(ex).__name__, "message": str(ex)}
        raise
    finally:
        elapsed_s = round(time.monotonic() - t0, 3)
        log.log_call(
            run_id=run_id,
            config_source=call.config_source,
            config_explicit=call.config_explicit,
            config_materialized=materialized,
            request=request_for_log,
            response=body,
            status=status,
            elapsed_s=elapsed_s,
            error=error,
            comment=call.comment,
        )

    return result
