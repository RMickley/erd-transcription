"""``ws`` -- Whitespace-Folgen zu EINEM Space. Eigene Ergaenzung (nicht bei J&S).

Schwaecher als ``join``: vereinheitlicht nur die *Form* des Trennzeichens und
erhaelt es als Trennzeichen.
"""
from __future__ import annotations

from ..lang import Language
from ._separators import _WHITESPACE


def op_ws(s: str, lang: Language) -> str:
    """``"Kunden\\nNr"`` -> ``"Kunden Nr"``."""
    return _WHITESPACE.sub(" ", s).strip()
