"""Core of the graph-comparator: the run contract, the orchestrator, the
canonical errors and the result type. Adapters import everything they need
from here.

    spec.py     PipelineSpec / Source / StepEntry  -- the single input surface
    runner.py   run(spec) -- the only place with domain logic
    report.py   ComparisonResult (+ render_text) -- the module-agnostic output

``GraphInputError`` / ``UnknownStepError`` are re-exported here for adapters,
but they live in ``src/errors.py``: the lower layers (``schemata.guards``, the
``validate`` step) raise them too, and reaching them through this package would
pull the runner into those layers. See that module's docstring.

**Kein Dateizugriff unterhalb dieser Zeile.** ``load_spec`` stand einmal hier
(als ``core/spec_io.py``) und ist nach ``src/cli_files.py`` gezogen: eine Datei
zu lesen heisst, einen Pfad gegen ein Arbeitsverzeichnis aufzuloesen, und das
kennt nur der Aufrufer. Der Kern nimmt Inhalte.
"""
from ..errors import GraphInputError, UnknownStepError
from .report import ComparisonResult, render_text
from .runner import run
from .spec import PipelineSpec, Source, StepEntry

__all__ = [
    "ComparisonResult",
    "GraphInputError",
    "PipelineSpec",
    "Source",
    "StepEntry",
    "UnknownStepError",
    "render_text",
    "run",
]
