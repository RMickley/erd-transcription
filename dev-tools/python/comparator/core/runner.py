"""Orchestrierung -- Der zentrale Ort für die Domänenlogik.

Die Funktion ``run(spec)`` verarbeitet die übergebene Spezifikation (``spec``). 
Sie löst die verwendete Notation auf, lädt und prüft die Referenzlösung (und 
die Einreichung, falls vorhanden), plant die auszuführenden Schritte, führt 
diese aus und sammelt die Ergebnisse in einem ``ComparisonResult``.
"""
from __future__ import annotations

import time
from types import MappingProxyType
from typing import Any

import networkx as nx

from ..errors import GraphInputError, UnknownStepError
from ..normalization import language_fingerprint, resolve_language
from ..pipeline_modules import registry
from ..pipeline_modules.base import StepResult
from ..schemata import load_instance_schema, nx_from_dict, resolve_wire
from ..schemata.model import DomainSchema
from .report import ComparisonResult
from .spec import DEFAULT_STEP, PipelineSpec, Source, StepEntry


def _load_source(src: Source, schema: DomainSchema) -> nx.Graph:
    """Wandelt ein ``Source``-Objekt in einen validierten ``nx.Graph`` um."""
    data = dict(src.inline)

    # Phase 1: Strukturprüfung der Daten gegen das JSON-Schema
    instance_schema = load_instance_schema(schema.name)
    if instance_schema is not None:
        from ..pipeline_modules.validate.schema_check import assert_structure_valid
        assert_structure_valid(data, instance_schema)

    # Phase 2: Inhaltliche Prüfungen und Aufbau des NetworkX-Graphen
    return nx_from_dict(data, schema)


def _plan_steps(spec: PipelineSpec, has_submission: bool) -> list[StepEntry]:
    """Ermittelt und validiert die Liste der auszuführenden Pipeline-Schritte."""
    user_steps = list(spec.steps)
    user_has_validate = any(s.name == "validate" for s in user_steps)
    is_default_steps = len(user_steps) == 1 and user_steps[0].name == DEFAULT_STEP \
        and not user_steps[0].config

    if not has_submission and is_default_steps:
        user_steps = []

    if not has_submission:
        available = registry.steps()
        offenders = [
            s.name for s in user_steps
            if s.name in available and available[s.name].needs_submission
        ]
        if offenders:
            raise GraphInputError(
                "Schritt(e) " + ", ".join(repr(n) for n in offenders)
                + " benötigen eine Einreichung, aber es wurde keine übergeben."
            )

    if user_has_validate:
        return user_steps

    target = "both" if has_submission else "reference"
    implicit = StepEntry(name="validate", config={"target": target})
    return [implicit, *user_steps]


def run(spec: PipelineSpec) -> ComparisonResult:
    """Führt die in ``spec`` definierten Schritte aus und gibt das Gesamtergebnis zurück."""
    schema = resolve_wire(spec.notation)
    lang = resolve_language(spec.language, spec.language_overlay)
    ref = _load_source(spec.reference, schema)
    sub = _load_source(spec.submission, schema) if spec.submission is not None else None

    effective_steps = _plan_steps(spec, has_submission=sub is not None)

    available = registry.steps()
    provenance: dict[str, Any] = {
        "notation": schema.name,
        "language": spec.language,
        "steps": [],
        "networkx_version": nx.__version__,
    }
    if spec.language_overlay is not None:
        provenance["language_resolved"] = language_fingerprint(lang)

    done: dict[str, StepResult] = {}
    for entry in effective_steps:
        if entry.name not in available:
            raise UnknownStepError(entry.name, available)
        step_cls = available[entry.name]
        
        config = step_cls.ConfigModel.model_validate(entry.config or {})
        step_prov: dict[str, Any] = {"name": entry.name, "config": config.model_dump()}
        provenance["steps"].append(step_prov)
        
        t0 = time.monotonic()
        result = step_cls().run(
            ref, sub,
            schema=schema if step_cls.needs_schema else None,
            lang=lang,
            config=config,
            results=MappingProxyType(done),
            dev=spec.dev,
        )
        step_prov["wall_seconds"] = time.monotonic() - t0
        done[entry.name] = result

    warnings: list[str] = []
    validate_result = done.get("validate")
    if validate_result is not None:
        warnings = list(getattr(validate_result, "problems", []) or [])

    return ComparisonResult(
        steps={name: res.to_dict() for name, res in done.items()},
        provenance=provenance,
        warnings=warnings,
    )