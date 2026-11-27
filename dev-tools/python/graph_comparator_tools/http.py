"""Client for the comparator.

Low layer: build the spec, apply overlays, run it, parse the body, per-step
fallback. No logging. Used by ``call_comparator()``.

In erd-transcription the comparator is no longer a separate HTTP service:
``post_spec`` runs the vendored subset in ``dev-tools/python/comparator``
(validate, identical, isomorph) in-process. The function keeps its old name
and signature so that every caller stays untouched; ``base_url`` is ignored.
"""
from __future__ import annotations

from copy import deepcopy
import json
import traceback

NOTATION = "erd_schlageter"
# Die Vorgabesprache des Service (``PipelineSpec.language``). Bewusste
# Duplikation wie ``NOTATION``: der Service ist nicht pip-installierbar. Der
# Fehlerfall ist harmlos -- ein unbekannter Name wird drueben abgelehnt.
DEFAULT_LANGUAGE = "de"
# Kein Improve-Budget per Default: GED laeuft nur noch wenn ezdistance != 0,
# und in dem Fall soll er bis zum Optimum durchrechnen statt einen suboptimalen
# Anytime-Pfad zurueckzugeben.
DEFAULT_GED_TIMEOUT: float | None = None
# Watchdog als Sanity-Backstop -- nach diesen Sekunden faehrt die compute-
# Thread-Logik hart raus und liefert den besten bisher gefundenen Pfad. 7200 =
# 2h pro Dataset reicht fuer Overnight und verhindert ewig haengende Worker.
DEFAULT_GED_HARD_TIMEOUT: float | None = 7200.0
# ezdistance hat einen analogen Daemon-Worker-Watchdog. Default None = "rechne
# durch" (Messlauf-Modus).
DEFAULT_EZD_HARD_TIMEOUT: float | None = None
# Puffer zwischen Server-Hard-Timeout und HTTP-Client-Timeout. Nach dem Hard-
# Timeout laeuft der daemon-Worker im Server noch weiter und kann den GIL fuer
# die Result-Serialisierung blockieren -- 30s reichen nicht, 300s schon.
_HTTP_TIMEOUT_BUFFER_SECONDS = 300.0

# Fallback fuer fehlende ged-v2-Antworten vom Server (defensiv, falls der
# Step mal nicht zurueckkommt). Orthogonal zur Mode-Logik.
_STEP_FALLBACK = {
    "ged-v2": {"passed": False, "operations": [], "distance": None,
               "node_map": {}, "messages": [], "trace": []},
    "ged-aware": {"passed": False, "operations": [], "distance": None,
                  "node_map": {}, "messages": [], "trace": [],
                  "applied_layers": {}},
}


class ComparatorError(RuntimeError):
    pass


def apply_overlays(steps_spec: list[dict], *, label_mode: str,
                   ged_timeout: float | None,
                   ged_hard_timeout: float | None,
                   ezd_hard_timeout: float | None) -> list[dict]:
    """CLI-Overlays drueber: spezifische Argumente landen in den passenden
    Step-Configs. Tiefe Kopie, damit eine geladene Mode-Default nicht in-place
    mutiert wird (load_mode wird mehrfach aufgerufen)."""
    out = deepcopy(steps_spec)
    for entry in out:
        name = entry.get("name")
        cfg = entry.setdefault("config", {})
        if name == "identical" and label_mode != "strict":
            cfg["label_mode"] = label_mode
        elif name == "ezdistance":
            cfg["hard_timeout"] = ezd_hard_timeout
        elif name in ("ged-v2", "ged-aware"):
            cfg["timeout"] = ged_timeout
            cfg["hard_timeout"] = ged_hard_timeout
    return out


def http_timeout_from_spec(overlaid: list[dict]) -> float | None:
    """HTTP-Client-Timeout aus den Step-Hard-Timeouts ableiten.

    Invariante: ``httpx`` darf nie *vor* dem laengsten Server-Hard-Timeout
    aufgeben -- sonst sehen wir nur ``POST /run timed out`` statt das geplante
    Step-Result. Hat irgendein Step kein hartes Limit, warten wir unbegrenzt.
    """
    hards: list[float] = []
    for entry in overlaid:
        cfg = entry.get("config") or {}
        if "hard_timeout" not in cfg:
            continue
        h = cfg["hard_timeout"]
        if h is None:
            return None
        hards.append(float(h))
    if not hards:
        return None
    return max(hards) + _HTTP_TIMEOUT_BUFFER_SECONDS


def build_spec(reference_nl: dict, submission_nl: dict,
               steps: list[dict], *, notation: str, dev: bool,
               language: str = DEFAULT_LANGUAGE,
               language_overlay: dict | str | None = None) -> dict:
    """Baut den POST-Body fuer ``/run``.

    ``language``/``language_overlay`` stehen **neben** ``steps`` und nicht
    darin. Die Sprache ist eine Eigenschaft des Laufs: der Service loest sie
    einmal auf und reicht sie an jeden Step. Im Step-Block abgelegt wirkte sie
    frueher nur auf den Bericht des ``normalize``-Steps, waehrend die
    Vergleichs-Steps weiter auf Deutsch normalisierten -- heute lehnt der
    Service sie dort ab (``NormalizationConfig`` steht auf ``extra="forbid"``).

    ``language_overlay=None`` wird weggelassen statt als ``null`` geschickt:
    ein Feld, das nicht da ist, faellt im Service auf seinen Default, und der
    Body bleibt lesbar.
    """
    spec = {
        "reference": {"inline": reference_nl},
        "submission": {"inline": submission_nl},
        "notation": notation,
        "language": language,
        "steps": steps,
        "dev": dev,
    }
    if language_overlay is not None:
        spec["language_overlay"] = language_overlay
    return spec


def post_spec(spec: dict, base_url: str, timeout: float | None) -> dict:
    """Run the finished spec locally and return the body as a dict (including
    provenance), in the same shape the old ``POST /run`` returned. Raises
    ``ComparatorError`` on bad input (the old HTTP 422) or a crash (the old
    HTTP 500). ``base_url`` and ``timeout`` are ignored."""
    from pydantic import ValidationError

    from comparator.core import GraphInputError, PipelineSpec, run

    try:
        result = run(PipelineSpec.model_validate(spec))
    except (GraphInputError, ValidationError) as ex:
        raise ComparatorError(f"HTTP 422: {ex}") from ex
    except Exception as ex:  # the old service answered 500 with a traceback
        raise ComparatorError(
            f"HTTP 500: {ex}\n--- traceback ---\n{traceback.format_exc().rstrip()}"
        ) from ex
    # JSON round trip, like the HTTP transport did: tuples become lists etc.
    return json.loads(json.dumps(result.to_dict(), default=str))


#: Die Lauf-Ebene der Provenance: was fuer den GANZEN Aufruf galt, nicht fuer
#: einen Step. ``steps`` (die per-Step-Configs samt ``wall_seconds``) steht
#: bewusst nicht drin -- die verteilt ``merge_step_provenance`` auf die Steps.
_RUN_PROVENANCE_KEYS = ("notation", "language", "language_resolved",
                        "networkx_version")


def run_provenance(body: dict) -> dict:
    """Die Lauf-Ebene der Provenance aus dem Server-Body.

    ``language_resolved`` ist der vollstaendige Wortlistenstand und steht nur
    da, wenn der Lauf ein Overlay hatte -- ohne ihn ist ein Overlay-Lauf nicht
    reproduzierbar, weil die Ausgabe nicht mehr sagt, welche Liste sie erzeugt
    hat (REQ-N01). Fehlende Schluessel werden weggelassen und nicht auf None
    gesetzt: "nicht berichtet" und "war None" sind hier nicht dasselbe.
    """
    prov = (body.get("provenance") or {})
    return {k: prov[k] for k in _RUN_PROVENANCE_KEYS if k in prov}


def merge_step_provenance(body: dict, step_names: list) -> dict:
    """Aus dem Server-Body (``{"steps": {...}, "provenance": {...}}``) das
    Step-Ergebnis pro Step-Name extrahieren, fehlende per ``_STEP_FALLBACK``
    auffuellen, und ``wall_seconds`` aus der Provenance in jeden Step mergen.

    ``step_names`` darf entweder die rohe Step-Liste (dicts mit ``name``-Feld)
    oder eine reine Namens-Liste sein.
    """
    got = body.get("steps") or {}
    for prov_step in (body.get("provenance") or {}).get("steps") or []:
        name = prov_step.get("name")
        wall = prov_step.get("wall_seconds")
        if name and wall is not None and isinstance(got.get(name), dict):
            got[name]["wall_seconds"] = wall
    default_fb = {"passed": False, "mismatches": [], "trace": []}
    names = [e["name"] if isinstance(e, dict) else e for e in step_names]
    return {name: got.get(name) or _STEP_FALLBACK.get(name, default_fb)
            for name in names}


def compare(reference_nl: dict, submission_nl: dict, base_url: str,
            steps_spec: list[dict],
            timeout: float | None = None,
            label_mode: str = "strict",
            ged_timeout: float | None = DEFAULT_GED_TIMEOUT,
            ged_hard_timeout: float | None = DEFAULT_GED_HARD_TIMEOUT,
            ezd_hard_timeout: float | None = DEFAULT_EZD_HARD_TIMEOUT,
            dev: bool = False) -> dict:
    """Convenience: apply_overlays + build_spec + post_spec + merge_step_provenance
    in einem Aufruf. Interner Helper -- Production-Aufrufer nutzen
    ``call_comparator()`` (loggt zusaetzlich nach
    ``sindbad/tools/comparator-runs/``).
    """
    overlaid = apply_overlays(
        steps_spec,
        label_mode=label_mode,
        ged_timeout=ged_timeout,
        ged_hard_timeout=ged_hard_timeout,
        ezd_hard_timeout=ezd_hard_timeout,
    )
    if timeout is None:
        timeout = http_timeout_from_spec(overlaid)
    spec = build_spec(reference_nl, submission_nl, overlaid,
                      notation=NOTATION, dev=dev)
    body = post_spec(spec, base_url, timeout)
    return merge_step_provenance(body, overlaid)
