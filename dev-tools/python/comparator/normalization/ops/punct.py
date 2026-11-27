"""``punct`` -- Trennzeichen zu einem Space. Jayal & Shepperd (2009), Abb. 1 / Tab. III.

Trennt bewusst nicht gleich zusammen: das *Entfernen* des Trennzeichens ist
``join`` und eine eigene Stufe. Dazwischen ist Platz fuer alles, was Wortgrenzen
braucht.

Die Zeichenmenge kommt aus ``_separators`` und ist dieselbe, an der die
Token-Operationen zerlegen -- nicht abschreiben, importieren.

Begruendung: DESIGN.md, Abschnitt "Warum ``punct`` und ``join`` getrennt sind".
"""
from __future__ import annotations

from ..lang import Language
from ._separators import _SEPARATORS


def op_punct(s: str, lang: Language) -> str:
    """``mit_arbeiter`` -> ``mit arbeiter``."""
    return _SEPARATORS.sub(" ", s)
