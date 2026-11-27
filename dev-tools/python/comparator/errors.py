"""The single, canonical home for the pipeline's exception types.

Before, three different modules each defined their own ``GraphInputError`` /
``UnknownStepError`` with unrelated base classes, so an error raised in one
layer could not be caught in another. Everything now lives here.

The contract is simple:

* ``GraphInputError`` means "the *input* to a run was wrong" -- a malformed
  graph, an unreadable/invalid file, an unknown step name, a graph that fails
  an input guard, ... Adapters translate it into their transport's
  client-error: the CLI exits with code 1, the API responds with HTTP 422.
* A bug *inside* a step (an unexpected exception) is deliberately NOT a
  ``GraphInputError``. It propagates as a real error so it stays visible
  (CLI traceback / HTTP 500) instead of being silently downgraded to a
  "your input was bad" message.

``GraphInputError`` inherits from ``ValueError`` so that any plain
``except ValueError`` caller keeps working, while callers that want to single
out input errors can still catch the specific type.

Why this sits at ``src/`` level and not inside ``core/``: every layer needs
this vocabulary -- ``core`` raises it, ``schemata.guards`` raises it, the
``validate`` step raises it. It therefore has to be importable from anywhere
without dragging anything along, and that means two things: this module
imports nothing itself, and the package above it (``src/__init__.py``) is a
plain docstring with no imports either. Parking it in ``core/`` broke the
second condition -- reaching ``core.errors`` first ran ``core/__init__``,
which pulls in the runner and with it ``pipeline_modules``, so the low-level
layers ended up importing the high-level one. ``core`` re-exports both names,
so ``from src.core import GraphInputError`` keeps working for adapters.
"""
from __future__ import annotations


class GraphInputError(ValueError):
    """Something about the input to a run was invalid. Adapters map this to a
    client error (CLI exit 1, API HTTP 422)."""


class UnknownStepError(GraphInputError):
    """The spec referenced a step name that the registry does not know.

    Subclass of ``GraphInputError`` on purpose: asking for a step that does not
    exist is a user/input mistake, so it is mapped exactly like other input
    errors. The list of available steps is included for a helpful message.
    """

    def __init__(self, name: str, available) -> None:
        self.name = name
        self.available = list(available)
        listing = ", ".join(sorted(self.available)) or "(none)"
        super().__init__(f"Unknown step {name!r}. Available: {listing}")
