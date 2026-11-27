"""validate -- notation-conformance check, prepended by default.

Checks one or both graphs against the DomainSchema (node types, property
enums/types, allowed edges + required edge properties). It is NOT a comparison
between the two graphs -- it answers "is this a well-formed model in the
notation?".

The runner prepends a ``validate(target=...)`` entry to every run that does not
already include one; its ``problems`` are mirrored into
``ComparisonResult.warnings`` so callers see them up-front without spelunking
the step tree. Adding ``validate`` explicitly to ``spec.steps`` (e.g. with
``fail_hard=True``) suppresses the implicit prepend.

This is the ONLY place graph-vs-schema conformance is checked; it reuses the
existing ``schema_check`` (no second validator). Hard input guards (duplicate
IDs, phantom endpoints, ...) are a different thing entirely and live at the I/O
boundary in ``schemata/graph_io.py`` -- they always run and are not this step.

Two modes (ValidateConfig.fail_hard):
    False  problems become a soft verdict (passed=False + the problem list)
    True   any problem raises GraphInputError -- the run aborts (a gate)

``sub`` may be ``None`` when the spec omits a submission; targets that ask for
it are silently skipped (missing submission is a mode, not a conformance bug).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

import networkx as nx
from pydantic import BaseModel

from ...errors import GraphInputError
from ...normalization.lang import Language
from ...schemata.model import DomainSchema
from ..base import PipelineStep, StepResult
from .schema_check import validate_semantic


class ValidateConfig(BaseModel):
    target: Literal["submission", "reference", "both"] = "both"
    fail_hard: bool = False

    model_config = {"extra": "forbid"}


@dataclass
class ValidateResult(StepResult):
    """passed == "conforms to the notation". ``problems`` is the machine list,
    ``messages`` its human rendering."""

    problems: list = field(default_factory=list)   # list[str]
    messages: list = field(default_factory=list)    # list[str]


class ValidateStep(PipelineStep):
    name = "validate"
    ConfigModel = ValidateConfig
    needs_submission = False

    def run(self, ref: nx.Graph, sub: nx.Graph | None, *, schema: DomainSchema,
            lang: Language, config: ValidateConfig, results,
            dev: bool = False) -> ValidateResult:
        problems: list[str] = []
        if config.target in ("reference", "both"):
            problems += [f"[reference] {p}" for p in validate_semantic(ref, schema)]
        # sub may be None when the spec omits submission -- skip silently, do not
        # synthesise a problem (the missing-submission case is gated upstream by
        # the runner; here it is just an absence).
        if config.target in ("submission", "both") and sub is not None:
            problems += [f"[submission] {p}" for p in validate_semantic(sub, schema)]

        if config.fail_hard and problems:
            raise GraphInputError(
                f"Notation {schema.name}:\n  - " + "\n  - ".join(problems)
            )

        messages = problems or [f"Konform zur Notation {schema.name}."]
        return ValidateResult(passed=not problems, problems=problems, messages=messages)
