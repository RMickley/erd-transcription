"""
``join`` -- Entfernt alle Leerzeichen innerhalb eines Strings ersatzlos.

Diese Operation basiert auf Jayal & Shepperd (2009, siehe Abb. 1 / Tab. III).
Sie wurde für Fälle eingeführt, in denen getrennte Wörter wieder zusammengeführt 
werden müssen (z. B. wird ``invalid beep`` zu ``invalidbeep``).

Wichtiger Hinweis zur Ausführungsreihenfolge:
Da diese Operation die Wortgrenzen löscht, auf die andere Token-Operationen 
zwingend angewiesen sind, muss ``join`` in jedem Ausführungsprofil immer ganz 
am Ende stehen. Aus demselben Grund verlangt die Validierungsfunktion 
``check_ops``, dass ``join`` überall dort eingesetzt wird, wo auch ``punct`` steht.
"""
from __future__ import annotations

from ..lang import Language
from ._separators import _WHITESPACE


def op_join(s: str, lang: Language) -> str:
    """Fügt durch Leerzeichen getrennte Wörter zusammen (z. B. ``kunden nr`` -> ``kundennr``)."""
    return _WHITESPACE.sub("", s)