"""
``case`` -- Kleinschreibung.
"""
from __future__ import annotations

from ..lang import Language


def op_case(s: str, lang: Language) -> str:
    """``Kunde`` -> ``kunde``."""
    return s.lower()
