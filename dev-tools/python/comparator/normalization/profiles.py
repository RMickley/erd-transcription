"""Normalisierungsprofile - Benannte Gruppen von Text-Transformationen.

Dieses Modul definiert drei Arten von Profilen:

1. Kaskaden-Profile (CASCADE):
   Wandeln Texte schrittweise um - von streng ("eng") bis locker.
   Die Reihenfolge ist wichtig: Wendet man eine lockere Regel zu früh an,
   geht die Eindeutigkeit verloren. Wendet man sie erst auf den verbleibenden
   Rest an, funktioniert die Zuordnung zuverlässig.

2. Vergleichs-Profile (MEASUREMENT):
   Profile, die NIEMALS automatisch im Matching verwendet werden und nur als
   Vergleichsgrößen für Auswertungen dienen. Darin die Messreihen TS1 bis TS3
   aus der Forschung (Jayal & Shepperd 2009, Abb. 1) und ``stemmed``.
   Sie können bei Bedarf explizit aufgerufen werden (z. B. via Command Line:
   --step "normalize:profiles=ts1|ts2|ts3").

3. Eingangs-Profile (INPUT):
   Vorverarbeitung für die semantischen Steps (``synonyms``, ``semantic``),
   die vor dem Nachschlagen in einem Wortnetz läuft. Sie paaren ebenfalls nie.

Siehe DESIGN.md, Abschnitt "Profile" für weitere Hintergründe.
"""
from __future__ import annotations

from functools import lru_cache
from typing import Iterable, Union

from .lang import Language
from .lang import get as _get_lang
from .ops import apply_ops, check_ops

#: Standard-Kaskade für das Matching – geordnet von streng/genau bis locker/weich.
#:
#: Letzte Stufe ist ``lemmatized`` und nicht ``stemmed``: für deutsche
#: Bezeichner ist die Suffixtilgung ein stumpfes Werkzeug, und die Liste der
#: Endungen, die ``SUFFIXES`` mit Bedacht auslässt, ist der Beleg dafür. Beide
#: nehmen Flexion zurück; nur eine von beiden liefert dabei ein Wort. Siehe
#: DESIGN.md, Abschnitt "Warum die Kaskade lemmatisiert statt zu stemmen".
CASCADE: tuple[str, ...] = (
    "exact", "whitespace", "relaxed", "diacritics", "stopwords", "lemmatized",
)

#: Reine Vergleichsprofile. Nutzen eigene Regeln, sind kein Teil der normalen
#: Kaskade und werden im Standard-Matching nie automatisch ausgeführt.
#:
#: ``stemmed`` steht hier, weil es genau das geworden ist: die Größe, gegen die
#: sich der Wechsel auf ``lemmatized`` messen lässt. Es ist damit nicht
#: verschwunden, sondern an den Platz gerückt, den ``ts3`` -- Stemming nach
#: J&S-Regeln -- schon besetzt.
MEASUREMENT: tuple[str, ...] = ("ts1", "ts2", "ts3", "stemmed")

#: Eingangsprofile der semantischen Steps. Sie paaren nie und stehen deshalb
#: nicht in CASCADE; sie sind aber auch keine Messgrößen.
#:
#: ``whitespace_lemma`` ist der bisherige Vorgabewert ``whitespace`` plus
#: Lemmatisierung. Ungefaltet und ungefügt, weil ein Wortnetz seine Suchformen
#: selbst normalisiert: ``fold`` schriebe ``ae`` aus, wo ``wn`` auf ``a``
#: faltet, und ``join`` machte aus einem Mehrwortbezeichner ein Wort, das
#: nirgends steht.
INPUT: tuple[str, ...] = ("whitespace_lemma",)

#: Zentrale Registrierung aller verfügbaren Profile und ihrer Operationsabfolgen.
PROFILES: dict[str, tuple[str, ...]] = {
    # -- Kaskaden-Profile ---------------------------------------------- #
    "exact":      ("nfc", "trim", "case"),
    "whitespace": ("nfc", "trim", "case", "ws"),
    "relaxed":    ("nfc", "trim", "case", "ws", "punct", "join"),
    "diacritics": ("nfc", "trim", "case", "ws", "punct", "fold", "join"),
    "stopwords":  ("nfc", "trim", "case", "ws", "punct", "fold", "stop", "join"),
    "lemmatized": ("nfc", "trim", "case", "ws", "punct", "fold", "stop", "lemma", "join"),
    # -- Vergleichsprofile --------------------------------------------- #
    # Opgleich mit "lemmatized" bis auf die vorletzte Stelle: dort steht die
    # Suffixtilgung statt der Rückführung auf eine belegte Grundform.
    "stemmed":    ("nfc", "trim", "case", "ws", "punct", "fold", "stop", "stem", "join"),
    # Mess-Profile (Jayal & Shepperd, 2009).
    # TS1 entspricht inhaltlich "exact" (eigener Name für Messbarkeit im Paper).
    # NFC wird als technische Voraussetzung immer mitgeführt.
    "ts1":        ("nfc", "trim", "case"),
    "ts2":        ("nfc", "trim", "case", "punct", "stop_js", "join"),
    "ts3":        ("nfc", "trim", "case", "punct", "stop_js", "stem", "join"),
    # -- Eingangsprofile ------------------------------------------------ #
    "whitespace_lemma": ("nfc", "trim", "case", "ws", "lemma"),
}

#: Rückwärtskompatibler Alias für CASCADE.
LEVELS: tuple[str, ...] = CASCADE

# Beim Import wird direkt jedes Profil validiert:
# Überprüft z. B. auf bekannte Operationen, korrekte Reihenfolge und Duplikate.
for _name, _ops in PROFILES.items():
    check_ops(_ops)
del _name, _ops


class ProfileError(ValueError):
    """Wird geworfen, wenn eine Profilliste ungültig konfiguriert ist."""


class UnknownProfileError(ProfileError):
    """Wird geworfen, wenn ein abgefragtes Profil nicht existiert."""


def _check_registration() -> None:
    """Prüft beim Start, ob alle Profile genau einer Liste zugeordnet sind.

    Jedes Profil gehört in genau eine der drei Listen. Die Zuordnung entscheidet
    darüber, ob es paart -- ein Profil in zwei Listen wäre kein Sortierfehler,
    sondern eine offene Frage darüber, was es tut.
    """
    genannt = CASCADE + MEASUREMENT + INPUT
    fehlend = [p for p in genannt if p not in PROFILES]
    doppelt = sorted({p for p in genannt if genannt.count(p) > 1})
    unregistriert = sorted(set(PROFILES) - set(genannt))
    if fehlend or doppelt or unregistriert:
        raise RuntimeError(
            "profiles: Registry und Listen laufen auseinander. "
            f"Genannt, aber nicht in PROFILES: {fehlend or '-'}. "
            f"In mehr als einer Liste: {doppelt or '-'}. "
            f"In PROFILES, aber in keiner Liste: {unregistriert or '-'}."
        )


_check_registration()


def ops_for(profile: str) -> tuple[str, ...]:
    """Gibt die Liste der Einzel-Operationen für ein Profil zurück.

    Wirft 'UnknownProfileError', falls der Profilname nicht existiert.
    """
    try:
        return PROFILES[profile]
    except KeyError:
        raise UnknownProfileError(
            f"Unbekanntes Normalisierungsprofil {profile!r}. "
            f"Bekannt: {', '.join(sorted(PROFILES))}."
        ) from None


def check_profiles(profiles: Iterable[str]) -> tuple[str, ...]:
    """Prüft eine Liste von Profilnamen auf Korrektheit und gibt sie als Tupel zurück.

    Regeln für die Validierung:
    1. Alle angegebenen Profilnamen müssen existieren.
    2. Es dürfen keine doppelten Profile vorkommen.
    3. Die Kaskaden-Profile müssen in der korrekten Reihenfolge (streng -> locker) stehen.

    Hinweis: Vergleichs- und Eingangsprofile (MEASUREMENT, INPUT) sind von der
    Reihenfolgeregel ausgenommen -- sie laufen nicht aufeinander auf.
    """
    seq = tuple(profiles)
    for p in seq:
        ops_for(p)

    doppelt = sorted({p for p in seq if seq.count(p) > 1})
    if doppelt:
        raise ProfileError(
            f"Profil doppelt in {seq}: {doppelt}. Jedes Profil laeuft auf dem "
            "Rest des vorigen -- ein zweiter Durchlauf desselben Profils findet "
            "nichts mehr."
        )

    stellen = [CASCADE.index(p) for p in seq if p in CASCADE]
    if stellen != sorted(stellen):
        raise ProfileError(
            f"Profilliste {seq} steht nicht in Kaskadenreihenfolge "
            f"({' -> '.join(CASCADE)}). Die Reihenfolge ist tragend: jedes "
            "Profil laeuft nur auf dem, was das vorige uebrig gelassen hat. "
            f"Von der Regel ausgenommen sind die Vergleichs- und "
            f"Eingangsprofile ({', '.join(MEASUREMENT + INPUT)})."
        )
    return seq


@lru_cache(maxsize=200_000)
def _normalize_cached(s: str, profile: str, lang: Language) -> str:
    return apply_ops(s, ops_for(profile), lang)


def normalize(s: str, profile: str, lang: Union[str, Language]) -> str:
    """Wendet ein bestimmtes Normalisierungsprofil auf den Text 's' an.

    ``lang`` ist Pflicht. Nur ``fold``, ``stop`` und ``stem`` lesen die
    Wortliste ueberhaupt -- gerade deshalb: ein vergessenes ``lang`` faellt bei
    ``exact``/``relaxed`` nicht auf und aendert weiter unten in der Kaskade
    stillschweigend das Ergebnis.

    Ergebnisse werden im Arbeitsspeicher zwischengespeichert (gecacht), um die
    Performance bei wiederkehrenden Begriffen zu optimieren.
    """
    return _normalize_cached(s, profile, _get_lang(lang))


def normalize_all(
    s: str,
    profiles: Iterable[str] = CASCADE,
    *,
    lang: Union[str, Language],
) -> dict[str, str]:
    """Wendet mehrere Profile auf einen Text 's' an.

    Rückgabe ist ein Dictionary im Format: { 'profilname': 'normalisierter_text' }.

    ``lang`` ist Pflicht und steht hinter ``*``: ``profiles`` traegt einen
    Default, ein dritter Positionsparameter koennte danach keiner mehr sein.
    """
    resolved = _get_lang(lang)
    return {p: _normalize_cached(s, p, resolved) for p in profiles}
