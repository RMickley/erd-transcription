"""Pipeline steps (flat layout).

Each subpackage is one step. Steps declare themselves via ``PipelineStep``
(see base.py) and are found at runtime by ``registry.discover()`` -- the
runner never needs to know their names.

To add a step: create ``pipeline_modules/<name>/step.py``, subclass
``PipelineStep``, set ``name`` + ``ConfigModel`` and implement ``run()``.
Defining the subclass registers it automatically.
"""
from .base import EmptyConfig, PipelineStep, StepResult
from .registry import discover, register, steps

__all__ = [
    "EmptyConfig",
    "PipelineStep",
    "StepResult",
    "discover",
    "register",
    "steps",
]
