"""``lemma`` -- Fuehrt jedes Wort auf seine Grundform zurueck, sofern es eine
bekannte gibt. Eigene Ergaenzung, nicht bei Jayal & Shepperd (2009).

Die Alternative zu ``stem`` und aus demselben Grund an derselben Stelle der
Kette: beide nehmen Flexion zurueck. Der Unterschied liegt darin, was sie
liefern. ``stem`` schneidet die laengste passende Endung ab und glaubt sich --
aus ``kunden`` wird ``kund``, ein Gebilde, das in keinem Wortnetz steht.
``lemma`` schneidet ebenfalls ab, **prueft den Kandidaten aber gegen den
Lemmabestand der Sprache** und behaelt ihn nur, wenn er ein Wort ist. Aus
``kunden`` wird ``kunde``.

Das ist der ganze Entwurf, und er hat zwei Folgen:

* Die Regelliste darf grosszuegiger sein als ``SUFFIXES``. Dort fehlen ``-s``
  und ``-n`` mit Bedacht, weil ``Preis`` -> ``prei`` und ``Termin`` -> ``termi``
  mehr zerstoeren als sie holen. Hier stehen sie drin: die beiden Kandidaten
  treffen den Bestand nicht und fallen von selbst durch.
* Die Ausgabe bleibt nachschlagbar. ``destroys_lemma`` in ``synonyms`` und
  ``semantics`` fragt genau danach -- ein Profil mit ``lemma`` statt ``stem``
  ist erstmals auch als Eingang der semantischen Steps brauchbar.

Wortweise wie ``stem``, an denselben Trennzeichen (``_separators``): ein
Lemmatisierer kann zusammengezogene Woerter nicht behandeln, und ``kunden
nummer`` als ein Stueck traefe den Bestand nie.

**Die Trennzeichen bleiben dabei stehen** (``_map_tokens``), anders als bei
``stop`` und ``stem``, die mit Spaces zusammenfuegen. Fuer die beiden faellt das
nicht auf, weil sie nur in Profilen vorkommen, in denen ``punct`` vorher und
``join`` nachher laeuft. ``lemma`` steht auch in ``whitespace_lemma``, wo
keines von beiden laeuft -- dort machte das Zusammenfuegen aus ``E-Mail`` ein
``e mail``, also genau die Wortgrenzenaenderung, die dieses Profil vermeiden
soll.

Regeln (``lemma_rules``), Umlautruecknahme (``demutation``) und Bestand
(``lemmas``) liegen sprachgebunden in ``lang/`` -- eine weitere Sprache ist eine
Wortliste, keine Codeaenderung. Siehe DESIGN.md, Abschnitt "Operationen".
"""
from __future__ import annotations

from ..lang import Language
from ._separators import _map_tokens


class MissingLexiconError(ValueError):
    """Die Sprache fuehrt keinen Lemmabestand, das Profil verlangt aber ``lemma``.

    Knallt statt still nichts zu tun. Ein No-op saehe im Ergebnis aus wie
    "Lemmatisierung wirkungslos" -- dieselbe Falle, die ``lang.get()`` fuer
    einen unbekannten Sprachnamen und ``LanguageOverlay`` mit ``extra='forbid'``
    schliesst.
    """


def _entumlautet(stamm: str, lang: Language) -> str:
    """Nimmt den Pluralumlaut zurueck: ``vertraeg`` -> ``vertrag``."""
    for umlaut, grund in lang.demutation:
        stamm = stamm.replace(umlaut, grund)
    return stamm


def _kandidaten(token: str, lang: Language):
    """Die moeglichen Grundformen eines Tokens, in Pruefreihenfolge.

    Regeln stehen laengste Endung zuerst, und je Regel kommt die unveraenderte
    Form vor der entumlauteten: ``steuern`` soll ``steuer`` treffen und nicht
    erst ueber eine Ruecknahme stolpern, die es gar nicht braucht.
    """
    for endung, ersetzungen in lang.lemma_rules:
        if not token.endswith(endung):
            continue
        stamm = token[: -len(endung)]
        if len(stamm) < lang.min_stem:
            # Dieselbe Untergrenze wie beim Stemming, aus demselben Grund:
            # was darunter uebrig bleibt, ist Verstuemmelung.
            continue
        ohne_umlaut = _entumlautet(stamm, lang)
        for ersatz in ersetzungen:
            yield stamm + ersatz
            if ohne_umlaut != stamm:
                yield ohne_umlaut + ersatz


def _lemma_token(token: str, lang: Language) -> str:
    """Die erste Grundform, die der Bestand kennt -- sonst das Token selbst."""
    bestand = lang.lemmas
    if token in bestand:
        # Steht das Token selbst im Bestand, ist es bereits eine Grundform. Die
        # Pruefung steht vor den Regeln und nicht nach ihnen: ohne sie wuerde
        # 'ende' ueber die Regel "e" -> "" zu 'end' und 'preis' ueber "s" -> ""
        # zu 'prei' -- beides Woerter, die es zurueckzufuehren nichts gibt.
        return token
    for kandidat in _kandidaten(token, lang):
        if kandidat in bestand:
            return kandidat
    return token


def op_lemma(s: str, lang: Language) -> str:
    """Fuehrt alle Woerter auf ihre Grundform zurueck (``mietet`` -> ``mieten``)."""
    if lang.lemmas is None:
        raise MissingLexiconError(
            f"Sprache {lang.name!r} fuehrt keinen Lemmabestand, das Profil "
            "verlangt aber die Operation 'lemma'. Entweder ein Profil ohne "
            "'lemma' waehlen oder der Sprache einen Bestand geben (siehe "
            "lang/lexicon.py und scripts/build_lemma_data.py)."
        )
    return _map_tokens(s, lambda t: _lemma_token(t, lang))
