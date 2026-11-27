"""``nfc`` -- Unicode-Komposition.

Stellt sicher, dass zerlegte Zeichen (z. B. ein aus mehreren Codepoints 
bestehendes ``ü``) in den nachfolgenden Stufen korrekt als eine Einheit 
behandelt werden.
"""
from __future__ import annotations

import unicodedata

from ..lang import Language


def op_nfc(s: str, lang: Language) -> str:
    """Zerlegtes ``u`` + Combining Diaeresis -> ``ü``."""
    return unicodedata.normalize("NFC", s)