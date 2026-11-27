"""Sprachregistry -- die sprachgebundenen Daten der Normalisierung.

Wortlisten, Umlauttabelle und Mindeststammlaenge sind das Einzige an der
Normalisierung, das an eine Sprache gebunden ist. Sie liegen deshalb hier und
nicht bei den Operationen: ein anderer Sprachraum braucht eine weitere
Wortliste, keine Codeaenderung.

``Language`` ist bewusst ``frozen`` und traegt nur hashbare Felder -- damit
laesst sich ``normalize()`` cachen (siehe ``profiles.py``).

Zwei Wege, eine Wortliste zu waehlen: eine **registrierte** Sprache ueber
ihren Namen (``de``, ``en``) oder ein **Overlay**, das eine registrierte
Sprache punktuell ueberschreibt, ohne sie zu veraendern (``overlay.py``).

Siehe DESIGN.md, Abschnitt "Wortlisten".
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Union

from .lexicon import Lexicon, LexiconError


@dataclass(frozen=True)
class Language:
    """Die sprachgebundenen Daten einer Normalisierung.

    ``char_map`` ist eine *geordnete* Folge von Ersetzungen, die VOR der
    NFKD-Zerlegung laufen (``ae``/``oe``/``ue``/``ss`` im Deutschen). Die
    Reihenfolge ist tragend, siehe DESIGN.md, Abschnitt "Warum ``fold`` die
    Umlaute erst ausschreibt".

    ``suffixes`` steht laengstes zuerst; ``stem`` strippt nur das erste
    passende. ``min_stem`` ist die Untergrenze, unter die ein Stamm nicht
    fallen darf -- sie gilt fuer ``stem`` und ``lemma`` gleichermassen.

    Die drei Felder darunter gehoeren zu ``lemma`` und sind alle drei optional:
    eine Sprache ohne Lemmabestand ist zulaessig, ein Profil mit ``lemma`` auf
    ihr nicht. ``lemma_rules`` steht laengste Endung zuerst und bildet Endung
    auf die moeglichen Ersetzungen ab (``"et" -> ("en",)``); ``demutation``
    nimmt den Umlaut zurueck, den der Plural gesetzt hat (``vertraeg`` ->
    ``vertrag``). Beides sind Daten wie ``suffixes`` und damit ueber das Overlay
    austauschbar, siehe ``ops/lemma.py`` fuer die Anwendung.
    """

    name: str
    stopwords: frozenset[str]
    suffixes: tuple[str, ...]
    min_stem: int
    char_map: tuple[tuple[str, str], ...] = ()
    lemmas: Optional[Lexicon] = None
    lemma_rules: tuple[tuple[str, tuple[str, ...]], ...] = ()
    demutation: tuple[tuple[str, str], ...] = ()


# Die Registry wird unten gefuellt, nachdem ``Language`` definiert ist -- die
# Sprachmodule importieren den Typ von hier.
_LANGUAGES: dict[str, Language] = {}


def register(language: Language) -> None:
    """Trage eine Sprache unter ihrem Namen ein."""
    _LANGUAGES[language.name] = language


def get(language: Union[str, Language]) -> Language:
    """Loese einen Sprachnamen auf.

    Ein ``Language``-Objekt wird durchgereicht, damit Aufrufer eine eigene
    Wortliste einsetzen koennen, ohne sie registrieren zu muessen. Ein
    unbekannter Name knallt -- ein Tippfehler in einer Config darf nicht still
    auf Deutsch zurueckfallen.

    ``None`` knallt ebenso: **es gibt keine Vorgabesprache.** Ein stiller
    Rueckfall hat Ergebnisse erzeugt, die richtig aussahen und mit der falschen
    Wortliste gerechnet waren. Die Sprache ist eine Eigenschaft des Laufs und
    wird am Aufruf-Rand gesetzt (``PipelineSpec.language``); ``DEFAULT_LANGUAGE``
    ist nur noch dort der Vorgabewert.
    """
    if isinstance(language, Language):
        return language
    if language is None:
        raise ValueError(
            f"Sprache muss angegeben werden. Bekannt: {', '.join(sorted(_LANGUAGES))}."
        )
    try:
        return _LANGUAGES[language]
    except KeyError:
        raise ValueError(
            f"Unbekannte Sprache {language!r}. Bekannt: {', '.join(sorted(_LANGUAGES))}."
        ) from None


def known() -> tuple[str, ...]:
    return tuple(sorted(_LANGUAGES))


#: Der Vorgabewert von ``PipelineSpec.language`` -- und nur der. In dieser
#: Bibliothek wird er von nichts mehr gelesen: ein Default gehoert an den
#: Aufruf-Rand, wo er deklariert ist und im Bericht steht, nicht in eine
#: Funktion, die stillschweigend einspringt.
DEFAULT_LANGUAGE = "de"

# Erst nach der Typdefinition importierbar -- die Sprachmodule holen sich
# ``Language`` von hier. Dieselbe Stelle ist der Erweiterungspunkt: eine
# weitere Sprache ist ein Modul plus eine ``register``-Zeile.
from .de import DE  # noqa: E402
from .en import EN  # noqa: E402

register(DE)
register(EN)

# Das Overlay haengt an ``Language`` und wird deshalb ebenfalls erst hier
# importiert. Es aendert keine registrierte Sprache, es leitet eine neue ab.
from .overlay import (LanguageOverlay, fingerprint, parse_overlay,  # noqa: E402
                      resolve_language)

__all__ = [
    "DE",
    "DEFAULT_LANGUAGE",
    "EN",
    "Language",
    "LanguageOverlay",
    "Lexicon",
    "LexiconError",
    "fingerprint",
    "get",
    "known",
    "parse_overlay",
    "register",
    "resolve_language",
]
