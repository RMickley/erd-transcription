"""``Mismatch`` -- der leichte Detailsatz der Diff-Steps.

Bis 0.5.0 wohnte hier zusaetzlich das schema-bewusste Element-Vokabular
(``node_type``, ``node_props``, ``_norm``, ``canonical``, ``group_key``,
``edge_props_for_pair``, ...). Es ist nach ``src/schemata/props.py`` gezogen, als
``src/structure/`` entstand: eine Bibliothek auf ``src/``-Ebene, die dasselbe
Vokabular braucht. Haette sie es von hier gezogen, importierte eine Bibliothek die
Step-Schicht. Die Begruendung des Umzugs steht im Docstring des neuen Orts.

``Mismatch`` ersetzt bewusst das GED-zeitliche ``core.Finding``: Abweichungsdetail
lebt auf der Modulseite, nicht in core.

**Befund, nicht Absicht:** ``Mismatch`` hat heute keinen Leser mehr -- kein Modul
unter ``src/`` und kein Test importiert den Typ. Er steht hier stehen geblieben und
nicht geloescht, weil Totes zu entfernen eine eigene Entscheidung ist und nicht in
eine Umzugsphase gehoert.

Der fuehrende Unterstrich haelt das Modul aus der Step-Discovery heraus (es ist ein
Helfer, kein Step). Es ist ohnehin ein einfaches Modul und kein Paket, wuerde also
auch so uebersprungen.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Optional


@dataclass
class Mismatch:
    """One concrete deviation. ``kind`` is a short machine tag; ``message`` is
    the human line; ``ref``/``sub`` point back into the two graphs (a node id
    or an edge tuple)."""

    kind: str
    message: str
    ref: Optional[Any] = None
    sub: Optional[Any] = None
