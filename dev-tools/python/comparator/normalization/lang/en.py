"""Englisch -- klein und handgeschrieben.

**Das ist NICHT das Englisch von Jayal & Shepperd (2009).** Das Paper
dokumentiert weder seine Stopwortliste (nur ein Wikipedia-Verweis von 2008)
noch seinen Stemmer (er wird nie benannt) noch seine Interpunktionsmenge (nur
der Unterstrich wird erwaehnt). Eine Baseline laesst sich daraus nicht
rekonstruieren, und diese Datei versucht es auch nicht.

Ihr Zweck ist ein anderer: zu belegen, dass ``lang/`` ein **echter**
Erweiterungspunkt ist -- eine weitere Sprache ist eine Wortliste und keine
Programmaenderung. Bewusst keine neue Abhaengigkeit: kein Porter, kein
Snowball. Das Paket haengt ausser an ``pydantic`` an nichts, und das bleibt so.

Die Suffixliste ist entsprechend grob und macht eine Abwaegung, die
``lang/de.py`` bewusst anders trifft: ``-s`` steht **drin**, weil der s-Plural
im Englischen die Regel ist (im Deutschen die Ausnahme, siehe DESIGN.md). Der
Preis ist derselbe wie dort beschrieben -- ``address`` -> ``addres``; ``-ses``
davor faengt wenigstens ``addresses`` auf denselben Stamm, statt die beiden
Formen auseinander zu treiben.
"""
from __future__ import annotations

from . import Language

#: Artikel, haeufigste Praepositionen, Konjunktionen. Dieselbe Knappheit wie im
#: Deutschen: jedes weitere Wort ist ein Kollisionsrisiko.
STOPWORDS: frozenset[str] = frozenset({
    "a", "an", "the",
    "of", "for", "to", "in", "on", "at", "by", "with", "from",
    "and", "or",
})

#: Laengstes zuerst, nur das erste passende wird gestrippt.
SUFFIXES: tuple[str, ...] = ("ations", "ation", "ings", "ing", "ies", "ses", "es", "s")

#: Wie im Deutschen: kuerzer wird ein Stamm nicht.
MIN_STEM = 4

#: Leer -- die NFKD-Zerlegung in ``fold`` genuegt fuer englische Diakritika
#: (``café`` -> ``cafe``). Ein Ausschreiben wie ``ue`` fuer ``ü`` hat im
#: Englischen keine Entsprechung.
CHAR_MAP: tuple[tuple[str, str], ...] = ()

EN = Language(
    name="en",
    stopwords=STOPWORDS,
    suffixes=SUFFIXES,
    min_stem=MIN_STEM,
    char_map=CHAR_MAP,
)
