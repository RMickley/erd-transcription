"""
``fold`` - Umlaut-Aufloesung, dann Diakritikafaltung.
"""
from __future__ import annotations

import unicodedata

from ..lang import Language


def op_fold(s: str, lang: Language) -> str:
    """``Rückgabe`` -> ``rueckgabe`` (nach ``case``), ``Café`` -> ``cafe``."""
    for src, dst in lang.char_map:
        s = s.replace(src, dst)
    decomposed = unicodedata.normalize("NFKD", s)
    return "".join(c for c in decomposed if not unicodedata.combining(c))
