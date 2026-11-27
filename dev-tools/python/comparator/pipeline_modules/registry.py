"""Step registry + auto-discovery.

Convention: every step lives in ``pipeline_modules/<name>/step.py`` and
subclasses ``PipelineStep``. Defining the class registers it (see base.py).
``discover()`` imports each ``step.py`` exactly once, so there is never a list
of steps to maintain by hand.

This module imports NOTHING from the step packages or from base at runtime
(only under TYPE_CHECKING), which keeps it free of import cycles.
"""
from __future__ import annotations

import importlib
import importlib.util
import pkgutil
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # for type hints only -- no runtime import
    from .base import PipelineStep

_REGISTRY: dict[str, "type[PipelineStep]"] = {}
_discovered = False


def register(step_cls: "type[PipelineStep]") -> None:
    """Record a step class. A duplicate name is an error (we never overwrite)."""
    name = step_cls.name
    existing = _REGISTRY.get(name)
    if existing is not None and existing is not step_cls:
        raise ValueError(
            f"Duplicate step name {name!r}: {existing!r} vs {step_cls!r}"
        )
    _REGISTRY[name] = step_cls


def discover() -> None:
    """Import every ``<subpackage>/step.py`` under pipeline_modules/.

    Subpackages without a ``step.py`` are skipped (they are not steps). A
    present-but-broken ``step.py`` fails LOUDLY with its package name -- a
    module never disappears silently.
    """
    global _discovered
    if _discovered:
        return
    pkg = importlib.import_module(__package__)
    for info in pkgutil.iter_modules(pkg.__path__):
        if not info.ispkg:
            continue
        if info.name.startswith("_"):
            continue  # helpers / graveyard (e.g. _deprecated) are never steps
        modname = f"{__package__}.{info.name}.step"
        try:
            spec = importlib.util.find_spec(modname)
        except ModuleNotFoundError:
            spec = None
        if spec is None:
            continue  # subpackage without a step.py -> not a step
        importlib.import_module(modname)  # import errors surface here
    _discovered = True


def steps() -> dict[str, "type[PipelineStep]"]:
    """All registered steps (triggers discover() on first call)."""
    discover()
    return dict(_REGISTRY)
