"""Normalisierung von Bezeichnern -- eine reine Textbibliothek.

Kein ``networkx``, kein Schema, kein Wissen ueber Pipeline-Schritte. Ein- und
Ausgabe sind Zeichenketten bzw. Mengen von Zeichenketten. Das Paket liegt
deshalb **neben** ``schemata/`` und ``core/`` und nicht unter
``pipeline_modules/``: ``pipeline_modules/`` traegt notationsabhaengige Logik,
``core/`` bleibt schemafrei -- Normalisierung ist beides nicht. Mehrere
Verfahren greifen darauf zu; unter einem von ihnen abgelegt waere sie falsch
verortet.

Geloest wird **lexikalische** Varianz: Schreibweise, Trennzeichen, Umlaute,
Fuellwoerter, Flexion, Tippfehler. NICHT geloest wird semantische Varianz --
"Kunde" und "Auftraggeber" fallen hier nicht zusammen und sollen es nicht.

Aufbau:

    ops/           die atomaren Operationen, ein Modul je Operation,
                   kanonische Reihenfolge in ops/__init__.py
    profiles.py    CASCADE (fuehrt das Matching) + MEASUREMENT (ts1-ts3,
                   stemmed) + INPUT (Eingang der semantischen Steps)
    similarity.py  das Aehnlichkeitspraedikat
    index.py       Normalformen getrennt vom Original
    config.py      NormalizationConfig
    lang/          sprachgebundene Wortlisten, Lemmabestand + Overlay

Was hier bewusst NICHT liegt: **Kennzahlen**. Reduktionsraten und
Wachstumskurven beschreiben einen Korpus, nicht einen Vergleich. Das Paket
liefert die Normalformen -- auch die der Messsequenzen ts1-ts3 von Jayal &
Shepperd, damit die Auswertung sie abholen statt nachbauen kann --, es zaehlt
sie aber nicht. Der Service normalisiert, das Werkzeug misst.

Die Begruendungen stehen in DESIGN.md, hier im Paket. Der Code traegt nur noch
kurze Verweise dorthin.
"""
from __future__ import annotations

from .config import DEFAULT_CONFIG, NormalizationConfig
from .index import LABEL_FIELD, Index, build_index
from .lang import DEFAULT_LANGUAGE, Language, LanguageOverlay, Lexicon
from .lang import fingerprint as language_fingerprint
from .lang import get as get_language
from .lang import resolve_language
from .ops import (CANONICAL_ORDER, EXCLUSIVE_OPS, MANDATORY_OPS, OPS,
                  MissingLexiconError, OpError, apply_ops, check_ops)
from .profiles import (CASCADE, INPUT, LEVELS, MEASUREMENT, PROFILES,
                       ProfileError, UnknownProfileError, check_profiles,
                       normalize, normalize_all, ops_for)
from .similarity import SimilarityConfig, parse_switch, similar

__all__ = [
    "CANONICAL_ORDER",
    "CASCADE",
    "DEFAULT_CONFIG",
    "DEFAULT_LANGUAGE",
    "EXCLUSIVE_OPS",
    "INPUT",
    "Index",
    "LABEL_FIELD",
    "LEVELS",
    "MANDATORY_OPS",
    "MEASUREMENT",
    "Lexicon",
    "MissingLexiconError",
    "NormalizationConfig",
    "OPS",
    "OpError",
    "PROFILES",
    "ProfileError",
    "SimilarityConfig",
    "UnknownProfileError",
    "Language",
    "LanguageOverlay",
    "apply_ops",
    "build_index",
    "check_ops",
    "check_profiles",
    "get_language",
    "language_fingerprint",
    "normalize",
    "normalize_all",
    "ops_for",
    "parse_switch",
    "resolve_language",
    "similar",
]
