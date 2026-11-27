"""Labelfreie Strukturverfahren -- eine Graphbibliothek, kein Step.

Kein Wissen ueber Pipeline-Schritte, keine Bezeichner. Ein- und Ausgabe sind
Graphen und Knoten-IDs; das Label geht in keines der beiden Verfahren ein. Das
Paket liegt deshalb **neben** ``schemata/``, ``normalization/`` und
``semantics/`` und nicht unter ``pipeline_modules/``: mehrere Steps greifen
darauf zu, unter einem von ihnen abgelegt waere es falsch verortet.

Es kennt genau eine andere Schicht -- ``schemata/``. Nicht ``pipeline_modules``,
nicht ``core``: eine Bibliothek, die die Step-Schicht importiert, ist keine
Bibliothek mehr. ``tests/arch/test_import_layering.py`` haelt die Richtung fest.

Zwei Verfahren, die zusammengehoeren, weil sie dieselbe Frage von zwei Seiten
angehen -- "welche Knoten koennen einander entsprechen?":

    coloring.py    Weisfeiler-Lehman. Eine **notwendige** Bedingung: nur
                   gleichfarbige Knoten sind aufeinander abbildbar. Billig, als
                   Vorfilter und Partitionierung richtig, als Beweis untauglich.
    probe.py       Die verankerte VF2-Probe. Der **Beweis**: gibt es unter den
                   feststehenden Ankern ueberhaupt noch einen anderen Partner?
                   Teuer, dafuer hinreichend.

Wer beides mischt, bekommt eine Zuordnung, die praezise aussieht und keine ist.
Der Vertrag der beiden steht in ``DESIGN.md``.
"""
from .coloring import edge_color, initial_color, wl_refine
from .probe import SIG, erzwungen, probe, signatur_gleich, signatur_kopie

__all__ = [
    "SIG",
    "edge_color",
    "erzwungen",
    "initial_color",
    "probe",
    "signatur_gleich",
    "signatur_kopie",
    "wl_refine",
]
