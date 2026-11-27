"""The module contract -- minimal on purpose.

A step subclasses ``PipelineStep``, sets ``name`` (+ optional ``ConfigModel`` /
``needs_schema``) and implements ``run()``. Defining the class registers it
(``__init_subclass__``), so ``discover()`` only has to import each ``step.py``.

Naming: the object handed to ``run()`` is a ``DomainSchema`` and is called
``schema`` everywhere inside the service -- in the runner, in every step, in
every ``compute()``. The word "notation" is reserved for the domain concept at
the outer edge (``spec.notation``, ``--notation``, ``provenance["notation"]``)
and for user-facing text. A third name, ``instance_schema``, always means the
draft-2020-12 JSON Schema of the wire form -- never the ``DomainSchema``.

``StepResult`` is intentionally tiny. The runner relies on exactly two things:
a ``passed`` flag (uniform across modules, so a caller can read
``result["steps"][name]["passed"]`` regardless of the module) and ``to_dict()``
for serialisation. Everything richer is owned by the individual module: each
step subclasses ``StepResult`` and adds whatever fields its output needs. core/
therefore never learns about any module's result shape -- a new module is a new
key under ``ComparisonResult.steps`` and touches nothing here.

``passed`` is ``Optional[bool]``: a verdict step (identical / isomorph /
validate) sets True or False; a future non-verdict step (e.g. a feedback
aggregator) leaves it None. The runner does NOT use ``passed`` for control flow
-- there is deliberately no short-circuiting, every listed step runs.

``trace`` is a shared dev-only audit channel that every step inherits. The
runner passes ``dev=<spec.dev>`` into ``run()``; when ``dev`` is True a step
may append structured records describing internal matching/normalisation
decisions that are otherwise invisible (e.g. "this label only matched after
relaxed normalisation"). Convention for entries::

    {"event": "<kebab-case-name>", ...event-specific fields...}

Entries stay empty by default, so dev=False is free.
"""
from __future__ import annotations

import functools
import inspect
import warnings
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from typing import Any, ClassVar, Optional

from pydantic import BaseModel

from ..normalization.lang import Language
from ..schemata.model import DomainSchema
from . import registry


class EmptyConfig(BaseModel):
    """Default config for steps that take no options."""

    model_config = {"extra": "forbid"}


@dataclass
class StepResult:
    """Minimal base result. Modules subclass it and add their own fields.

    ``to_dict`` uses ``asdict`` so subclass fields -- including nested
    dataclasses such as a list of mismatch records -- serialise automatically.
    A module overrides ``to_dict`` only if it needs non-trivial encoding.

    ``trace`` is the shared dev-only audit channel (see module docstring for
    the entry convention). Empty unless the step's ``run()`` was called with
    ``dev=True`` and the step actually has something to log.
    """

    passed: Optional[bool] = None
    trace: list[dict] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def _adapt_legacy_notation(cls: type) -> None:
    """Keep steps written against the old ``notation`` spelling working.

    Until 0.5.0 the contract passed the ``DomainSchema`` as ``notation=`` and
    gated it on ``needs_notation``. Both were renamed to ``schema`` /
    ``needs_schema`` so the object stops changing its name halfway down the call
    stack. Every in-repo step was migrated, so this adapter is dead code here --
    it exists for steps defined outside this package.

    Runs at class-definition time, so the ``DeprecationWarning`` fires once per
    class rather than once per comparison.
    """
    if "needs_notation" in cls.__dict__ and "needs_schema" not in cls.__dict__:
        warnings.warn(
            f"{cls.__name__}: 'needs_notation' is deprecated, use 'needs_schema'.",
            DeprecationWarning,
            stacklevel=3,
        )
        cls.needs_schema = cls.__dict__["needs_notation"]

    run = cls.__dict__.get("run")
    if run is None:
        return
    try:
        params = inspect.signature(run).parameters
    except (TypeError, ValueError):  # exotic callables -- nothing to adapt
        return
    if "notation" not in params or "schema" in params:
        return

    warnings.warn(
        f"{cls.__name__}.run(): the 'notation' keyword is deprecated, "
        "rename the parameter to 'schema'.",
        DeprecationWarning,
        stacklevel=3,
    )

    @functools.wraps(run)
    def _shim(self, ref, sub, *, schema=None, **kw):
        return run(self, ref, sub, notation=schema, **kw)

    cls.run = _shim


class PipelineStep(ABC):
    name: ClassVar[str] = ""
    ConfigModel: ClassVar[type[BaseModel]] = EmptyConfig
    # Whether this step consumes the notation's DomainSchema. False for steps
    # that carry their own model of the domain (feedi) or none at all.
    needs_schema: ClassVar[bool] = True
    # Comparison steps need both graphs; validate-style steps work on the
    # reference alone. The runner consults this to reject specs that omit
    # `submission` while listing a step that requires it.
    needs_submission: ClassVar[bool] = True

    def __init_subclass__(cls, **kw: Any) -> None:
        super().__init_subclass__(**kw)
        _adapt_legacy_notation(cls)
        # Only concrete steps (with a name) register; abstract intermediates
        # without a name stay out of the registry.
        if getattr(cls, "name", ""):
            registry.register(cls)

    @abstractmethod
    def run(self, ref, sub, *, schema: Optional[DomainSchema], lang: Language,
            config, results, dev: bool = False) -> StepResult:
        """Compare ref/sub and return this step's result.

        ``schema`` is the resolved ``DomainSchema`` of the run's notation, or
        None when ``needs_schema`` is False.

        ``lang`` is the resolved ``Language`` of the run -- word lists, umlaut
        table, minimum stem length -- built once by the runner from
        ``PipelineSpec.language``/``language_overlay`` and handed to every step
        alike. A step that does not normalise labels ignores it. There is no
        ``needs_lang`` counterpart to ``needs_schema``: resolving a language is
        a dict lookup, not work worth avoiding.

        Every step gets it, and it is never optional, because the alternative
        was worse: the language used to live in the normalize step's config,
        where a caller setting ``en`` moved that step's report and nothing else
        while the comparison steps went on normalising in German. Results looked
        right and were computed against the wrong word list. Passing it down
        one rail makes that failure unrepresentable.

        ``results`` is a read-only mapping
        ``{step_name: StepResult}`` of the steps already run in this pipeline,
        in order. Verdict steps ignore it; an aggregator step (e.g. a future
        feedback module) reads prior results from it -- and does so defensively,
        since a given step may not have been listed this run. The mapping is
        append-only and owned by the runner: it is a live read-only view, so
        entries appear as steps finish, and a step can neither add nor drop a
        key. The view is *shallow* -- the ``StepResult`` objects behind it stay
        mutable because a step builds its own during ``run()`` -- so the rule
        that a step never touches another step's result is a convention here,
        not something the type enforces.

        ``provenance`` is deliberately NOT a parameter. It is the runner's
        record of the call (notation, language, validated step configs, wall
        times, nx version) and is written there and nowhere else; a step that
        could reach it could falsify the log of its own run. Whatever a step has
        to say about how it ran belongs in its own ``StepResult`` -- see
        ``NormalizeResult.resolved_config``, which carries exactly the kind of
        note that used to be aimed at ``provenance``. Run-level facts are the
        runner's to record: the resolved word-list fingerprint of an overlay run
        sits in ``provenance["language_resolved"]``, not in any step's result.

        ``dev`` toggles the structured trace channel on ``StepResult.trace``;
        steps that have nothing to log may ignore it.
        """
        ...
