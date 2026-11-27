"""``stop``/``stop_js`` -- Stoppwörter entfernen.

**Zwei Varianten in einer Implementierung**, die sich nur in einem Detail
unterscheiden -- dem Fallback-Verhalten:

``stop_js``
    Entfernt Stoppwörter immer und bedingungslos (wie im ursprünglichen
    Paper von J&S beschrieben). Wird in den Profilen ``ts2``/``ts3`` verwendet.

``stop``
    Eine angepasste Version mit Fallback: Wenn durch das Filtern alle Wörter 
    gelöscht würden, wird der ursprüngliche Text beibehalten. Wird im 
    Profil ``stopwords`` verwendet.

Warum dieser Fallback wichtig ist:
In ER-Diagrammen gibt es oft Beziehungsnamen, die nur aus einem einzigen
Stoppwort bestehen (z. B. ``in``, ``an``, ``fuer``, ``bei``). Würden wir diese
strikt filtern, wäre das Ergebnis ein leerer String. Dadurch ließen sie sich 
nicht mehr voneinander unterscheiden. J&S hatten dieses Problem nicht, da 
sie mit längeren, mehrwortigen Texten gearbeitet haben.

Warum wir beide Varianten behalten:
Um die Ergebnisse des ursprünglichen Papers (J&S) exakt nachmessen zu können,
brauchen wir eine strikte Variante ohne Fallback - andernfalls verfälschen 
wir die Vergleichsbasis (Baseline). Die Konstante ``EXCLUSIVE_OPS`` stellt 
sicher, dass nicht beide Filter versehentlich in derselben Operationsfolge landen.
"""
from __future__ import annotations

from ..lang import Language
from ._separators import _tokens


def _split(s: str, lang: Language) -> tuple[list[str], list[str]]:
    """Teilt den Text auf und gibt zwei Listen zurück: ``(alle Wörter, Wörter ohne Stoppwörter)``."""
    toks = _tokens(s)
    return toks, [t for t in toks if t not in lang.stopwords]


def op_stop(s: str, lang: Language) -> str:
    """Entfernt Stoppwörter mit Fallback: Wenn der Text danach leer wäre, wird der Originaltext behalten."""
    toks, kept = _split(s, lang)
    return " ".join(kept or toks)


def op_stop_js(s: str, lang: Language) -> str:
    """Entfernt Stoppwörter strikt ohne Fallback: Ein reiner Stoppwort-Text wie ``"der die"`` wird zu ``""``."""
    _, kept = _split(s, lang)
    return " ".join(kept)


def fallback_tokens(s: str, lang: Language) -> list[str]:
    """Gibt die Wörter zurück, die durch den Fallback in ``op_stop`` gerettet wurden, andernfalls ``[]``.

    Diese Funktion dient nur der Analyse: Sie hilft dabei, unsichtbare Fallbacks
    beim Anpassen der Stoppwort-Liste aufzuspüren. Im System wird dies protokolliert
    und kann bei der Fehlerbehebung (unter ``dev`` als ``normalize-stopword-fallback``)
    eingesehen werden.
    """
    toks, kept = _split(s, lang)
    return toks if toks and not kept else []
