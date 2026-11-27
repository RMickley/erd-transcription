from __future__ import annotations

from ..lang import Language


def op_trim(s: str, lang: Language) -> str:
    """Entfernt Whitespace an den Rändern einer Zeichenkette.

    Args:
        s (str): Die zu bereinigende Zeichenkette.
        lang (Language): Das Sprachobjekt (wird hier nicht verwendet, 
            dient lediglich der Einhaltung der einheitlichen Schnittstelle).

    Returns:
        str: Die Zeichenkette ohne führenden oder nachfolgenden Whitespace.
    """
    return s.strip()