"""Zentrale Definition von Trennzeichen für die Textverarbeitung.

Dieses Modul stellt das einheitliche Trennzeichen-Muster bereit. 
Es dient als gemeinsame Basis für die Zerlegung von Texten (Tokenisierung) 
und stellt sicher, dass alle Operationen (Bereinigung, Stoppwort-Filter, 
Stemming) dieselben Wortgrenzen verwenden.
"""

from __future__ import annotations

import re

#: Die Trennzeichenmenge, als Ausdruck. Sie steht genau einmal im Baum: sie ist
#: **Ziel** von ``punct`` und **Wortgrenze** der Token-Operationen -- laufen die
#: beiden Mengen auseinander, findet ``stop`` keine Wortgrenzen mehr und
#: normalisiert still Unsinn. Die beiden Muster darunter werden deshalb aus
#: derselben Zeichenklasse gebaut und nicht zweimal geschrieben.
_SEPARATOR_CLASS = r"[-\s._/]+"

#: Trennzeichen für die Tokenisierung: Folgen von Bindestrichen,
#: Leerzeichen/Tabs, Punkten, Unterstrichen oder Schrägstrichen.
_SEPARATORS = re.compile(_SEPARATOR_CLASS)

#: Dasselbe Muster, aber als Gruppe: ``re.split`` gibt die Trennzeichen dann mit
#: heraus, statt sie zu verschlucken. Siehe ``_map_tokens``.
_SEPARATORS_KEEP = re.compile(f"({_SEPARATOR_CLASS})")

#: Reiner Whitespace (Leerzeichen, Tabs, Umbrüche). 
#: Wird verwendet, wenn ausschließlich Whitespace bereinigt oder 
#: zusammengefügt werden soll, ohne Sonderzeichen zu löschen.
_WHITESPACE = re.compile(r"\s+")


def _tokens(s: str) -> list[str]:
    """Zerlegt einen Text an den definierten Trennzeichen in einzelne Wörter (Tokens).

    Leere Fragmente werden automatisch herausgefiltert.

    Beispiel:
        >>> _tokens("Hallo_Welt / foo-bar")
        ['Hallo', 'Welt', 'foo', 'bar']
    """
    return [t for t in _SEPARATORS.split(s) if t]


def _map_tokens(s: str, fn) -> str:
    """Wendet ``fn`` auf jedes Wort an und laesst die Trennzeichen stehen.

    Der Unterschied zu ``" ".join(fn(t) for t in _tokens(s))``: dort wird jedes
    Trennzeichen zu einem Space. Fuer ``stop`` und ``stem`` faellt das nicht
    auf, weil sie nur in Profilen vorkommen, in denen ``punct`` die Trennzeichen
    ohnehin schon zu Spaces gemacht hat und ``join`` sie danach entfernt.

    Ausserhalb dieser Profile ist es ein Schaden: ``lemma`` steht auch in
    ``whitespace_lemma``, wo weder ``punct`` noch ``join`` laufen, und dort
    wuerde aus ``E-Mail`` ein ``e mail`` und aus ``Tel-Nr.`` ein ``tel nr`` --
    eine Wortgrenzenaenderung, die dieses Profil gerade nicht vornehmen soll.

    Beispiel:
        >>> _map_tokens("Tel-Nr.", str.upper)
        'TEL-NR.'
    """
    # ``re.split`` mit Gruppe liefert abwechselnd Wort, Trennzeichen, Wort, ...
    # Die ungeraden Stellen sind die Trennzeichen und bleiben unangetastet.
    teile = _SEPARATORS_KEEP.split(s)
    return "".join(teil if i % 2 else fn(teil) for i, teil in enumerate(teile))