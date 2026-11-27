"""
Deutsch
    Wortlisten
    Umlauttabelle
    Mindeststammlaenge
    Lemmaregeln und Lemmabestand
"""
from __future__ import annotations

from . import Language
from .lexicon import load as _load_lexicon

#: Deutsche Umlaute VOR der NFKD-Zerlegung ausschreiben. Reines NFKD machte aus
#: "Rueckgabe"/"Rückgabe" ein "ruckgabe" und verfehlte damit gerade die
#: Ausweichschreibweise, um die es geht.
UMLAUTS: tuple[tuple[str, str], ...] = (
    ("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss"),
    ("Ä", "ae"), ("Ö", "oe"), ("Ü", "ue"),
)

#: Artikel, haeufigste Praepositionen, "und"/"oder". Bewusst kurz -- jedes
#: weitere Wort ist ein Kollisionsrisiko. "Anzahl"/"Nummer" gehoeren NICHT rein,
#: die unterscheiden echte Attribute. Eintraege stehen gefaltet ("fuer"), weil
#: ``stop`` nach ``fold`` laeuft.
STOPWORDS: frozenset[str] = frozenset({
    "der", "die", "das", "den", "dem", "des",
    "ein", "eine", "einen", "einem", "eines", "einer",
    "von", "vom", "zu", "zum", "zur",
    "fuer", "bei", "mit", "im", "in", "am", "an",
    "und", "oder",
})

#: Laengste zuerst, nur das erste passende wird gestrippt: Flexion plus die
#: Nominalisierung ``-ung(en)``. Nicht drin und warum: DESIGN.md.
SUFFIXES: tuple[str, ...] = ("ungen", "ung", "ern", "er", "en", "es", "e")

#: Kuerzer darf ein Stamm nicht werden ("Ort" -> "Or", "Name" -> "Nam").
MIN_STEM = 4

#: Rueckfuehrungsregeln fuer ``lemma``: Endung -> moegliche Ersetzungen,
#: laengste Endung zuerst. Gelesen als "wer so endet, koennte so heissen".
#:
#: Der Unterschied zu SUFFIXES ist nicht die Liste, sondern was danach
#: passiert: ``stem`` schneidet ab und glaubt sich; ``lemma`` schlaegt jeden
#: Kandidaten im Bestand nach und verwirft ihn, wenn er kein Wort ist. Deshalb
#: darf diese Liste grosszuegig sein, wo SUFFIXES vorsichtig sein muss --
#: ``-s`` und ``-n`` stehen hier drin, obwohl sie dort mit Bedacht fehlen:
#: ``Preis`` -> ``prei`` und ``Termin`` -> ``termi`` sind keine Woerter und
#: fallen von selbst durch. Genau das ist der Gewinn gegenueber dem Stemming.
#:
#: Verbendungen zuerst, weil ERD-Beziehungen in der 3. Person Singular
#: beschriftet werden ("mietet", "verwaltet") und das die Form ist, die kein
#: Wortnetz kennt.
LEMMA_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("est", ("en",)),           # verwaltest -> verwalten
    ("et",  ("en",)),           # verwaltet  -> verwalten
    ("st",  ("en",)),           # buchst     -> buchen
    ("ern", ("er", "")),        # kindern    -> kinder / kind
    ("er",  ("",)),             # kinder     -> kind
    ("en",  ("", "e")),         # rechnungen -> rechnung, kunden -> kunde
    ("es",  ("",)),             # vertrages  -> vertrag
    ("e",   ("",)),             # fahrzeuge  -> fahrzeug, vertraege -> vertrag
    ("n",   ("",)),             # kunden     -> kunde
    ("s",   ("",)),             # autos      -> auto
    # "ten" fuer starke Verben mit stammauslautendem t: bei ``erhaelt`` und
    # ``haelt`` gehoert das t zum Stamm und nicht zur Endung, das Abschneiden
    # trifft also einen Buchstaben zuviel. Ueber die Umlautruecknahme wird
    # daraus ``erhal`` + ``ten``. Bei ``traegt`` -> ``tragen`` reicht "en",
    # deshalb steht es vorne.
    ("t",   ("en", "n", "ten")),  # bucht -> buchen, sammelt -> sammeln,
                                  # erhaelt -> erhalten
)

#: Ruecknahme des Pluralumlauts, angewandt auf den Stamm nach dem Abschneiden:
#: "vertraege" -> "vertraeg" -> "vertrag". Beide Schreibweisen, weil ``lemma``
#: in der Kaskade nach ``fold`` laeuft und im Eingangsprofil davor.
#:
#: Falsche Ruecknahmen sind ungefaehrlich und brauchen deshalb keine
#: Ausnahmeliste: der Kandidat muss den Bestand treffen, sonst zaehlt er nicht.
DEMUTATION: tuple[tuple[str, str], ...] = (
    ("ä", "a"), ("ö", "o"), ("ü", "u"),
    ("ae", "a"), ("oe", "o"), ("ue", "u"),
)

#: Der Lemmabestand, erzeugt von ``scripts/build_lemma_data.py``. Beim Import
#: geladen: eine fehlende oder veraenderte Datei soll beim Start auffallen und
#: nicht erst mitten in einem Vergleich.
#:
#: Quelle: Open German WordNet (OdeNet) 1.4, Siegel & Bond (2021),
#: CC BY-SA 4.0. Der Auszug ist ein abgeleitetes Werk und traegt dieselbe
#: Lizenz samt Share-Alike; die vollstaendige Angabe steht im ``meta``-Kopf der
#: Datei und in ``lexicon.py``.
LEMMAS = _load_lexicon("lemmas-de")

DE = Language(
    name="de",
    stopwords=STOPWORDS,
    suffixes=SUFFIXES,
    min_stem=MIN_STEM,
    char_map=UMLAUTS,
    lemmas=LEMMAS,
    lemma_rules=LEMMA_RULES,
    demutation=DEMUTATION,
)
