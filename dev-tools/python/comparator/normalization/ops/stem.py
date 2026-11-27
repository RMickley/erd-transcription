"""``stem`` -- Entfernt Wortendungen (Suffixe) für jedes einzelne Wort (Token).
Basierend auf den Methoden von Jayal & Shepperd (2009), Abb. 1 / Tab. III.

Dieser Vorgang (Stemming) wird für jedes Wort einzeln durchgeführt, nicht für den
gesamten Text auf einmal. Wenn man den ganzen Text als einen Block behandeln würde,
würde bei ``"kunden nummer"`` nur die allerletzte Endung am Ende des Satzes entfernt werden.
Die Aufteilung in einzelne Wörter nutzt dieselben Trennzeichen wie die Funktion ``punct``
(siehe ``_separators``). Dadurch wird sichergestellt, dass die Endungen entfernt werden,
bevor Leerzeichen im Text gelöscht werden (was einer Bedingung aus dem oben genannten Paper entspricht).

Welche Endungen entfernt werden und wie kurz der verbleibende Wortstamm sein darf,
ist in den sprachspezifischen Dateien unter ``lang/`` definiert. Dort wird auch
erklärt, warum bestimmte Endungen absichtlich nicht entfernt werden.
"""
from __future__ import annotations

from ..lang import Language
from ._separators import _tokens


def _stem_token(token: str, lang: Language) -> str:
    """Entfernt die längste passende Endung des Wortes. Es wird maximal eine Endung entfernt."""
    for suffix in lang.suffixes:
        if token.endswith(suffix) and len(token) - len(suffix) >= lang.min_stem:
            return token[: -len(suffix)]
    return token


def op_stem(s: str, lang: Language) -> str:
    """Wendet das Stemming auf alle Wörter im Text an (z. B. ``kunden nummer`` -> ``kund nummer``)."""
    return " ".join(_stem_token(t, lang) for t in _tokens(s))