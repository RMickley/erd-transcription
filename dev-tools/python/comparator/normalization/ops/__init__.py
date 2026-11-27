"""Die atomaren Operationen, ihre kanonische Reihenfolge und die Pruefung.

    nfc -> trim -> case -> ws -> punct -> fold -> stop/stop_js -> stem/lemma -> join

Zehn Operationen, zwoelf Namen: zwei Paare teilen sich je einen Platz in der
Reihenfolge, weil sie dieselbe Frage verschieden beantworten. ``stop`` und
``stop_js`` sind die Stoppwortfilterung mit und ohne Ruecknahme (siehe
``stop.py``). ``stem`` und ``lemma`` nehmen beide die Flexion zurueck --
``stem`` durch Abschneiden, ``lemma`` durch Abschneiden mit Pruefung gegen
einen Wortbestand. ``EXCLUSIVE_OPS`` haelt beide Paare auseinander.

Ein Modul je Operation, mit der Herkunft im Dateikopf: das Ordnerlisting ist
damit die Zuordnung zum Paper (Jayal & Shepperd 2009, Abb. 1 / Tab. III) --
``trim``, ``case``, ``punct``, ``stop``, ``stem``, ``join`` stammen von dort,
``nfc``, ``ws``, ``fold`` und ``lemma`` sind eigene Ergaenzungen.

``stop``/``stop_js``, ``stem`` und ``lemma`` arbeiten auf Tokens, alle anderen
auf der Zeichenkette. Die Wortgrenze der Token-Operationen ist genau das
Trennzeichen, das ``join`` beseitigt -- deshalb steht ``join`` in jedem Profil
am Ende, und deshalb erzwingt ``check_ops`` das auch.

**Die Reihenfolge ist tragend und steht deshalb hier, an genau einer Stelle.**
Die Op-Module werden unten explizit importiert und explizit in ``OPS``
eingetragen. Bewusst keine Decorator-Selbstregistrierung, kein Auto-Discovery
ueber das Verzeichnis, keine Import-Nebenwirkungen: die Reihenfolge darf nicht
von der Importreihenfolge abhaengen.

Siehe DESIGN.md, Abschnitt "Operationen".
"""
from __future__ import annotations

from typing import Callable, Iterable

from ..lang import Language
from .case import op_case
from .fold import op_fold
from .join import op_join
from .lemma import MissingLexiconError, op_lemma
from .nfc import op_nfc
from .punct import op_punct
from .stem import op_stem
from .stop import fallback_tokens, op_stop, op_stop_js
from .trim import op_trim
from .ws import op_ws

#: Kanonische Reihenfolge. Ein Profil ist eine Teilmenge davon, angewandt in
#: genau dieser Ordnung. ``stop``/``stop_js`` und ``stem``/``lemma`` stehen
#: jeweils direkt hintereinander; welche der beiden vorne steht, ist
#: bedeutungslos -- zusammen vorkommen duerfen sie ohnehin nicht
#: (``EXCLUSIVE_OPS``).
CANONICAL_ORDER: tuple[str, ...] = (
    "nfc", "trim", "case", "ws", "punct", "fold", "stop", "stop_js",
    "stem", "lemma", "join",
)

#: Nicht abschaltbar: technische Vorbedingung, keine inhaltliche Entscheidung.
#: Ohne Komposition laeuft ein zerlegtes "ü" schon auf der ersten Stufe an
#: seinem eigenen Zwilling vorbei. Siehe DESIGN.md.
MANDATORY_OPS: frozenset[str] = frozenset({"nfc"})

#: Gruppen, aus denen hoechstens eine Operation in derselben Folge stehen darf.
#: ``stop``/``stop_js`` sind dieselbe Operation mit und ohne Ruecknahme -- beide
#: zusammen waere keine Reihenfolgefrage, sondern ein Denkfehler.
#:
#: ``stem``/``lemma`` sind zwei Verfahren fuer dieselbe Aufgabe, und ihre
#: Kombination waere in beiden Richtungen unsinnig: ``lemma`` nach ``stem``
#: faende ``kund`` in keinem Bestand, ``stem`` nach ``lemma`` zerschnitte die
#: Grundform, die eben gewonnen wurde.
EXCLUSIVE_OPS: tuple[frozenset[str], ...] = (
    frozenset({"stop", "stop_js"}),
    frozenset({"stem", "lemma"}),
)

#: Operationen, die auf Tokens statt auf der Zeichenkette arbeiten. Nur zur
#: Dokumentation -- die Implementierungen zerlegen selbst.
TOKEN_OPS: frozenset[str] = frozenset({"stop", "stop_js", "stem", "lemma"})

#: Die Registry. Explizit eingetragen, damit sie neben ``CANONICAL_ORDER``
#: lesbar bleibt und ein fehlender Eintrag sofort auffaellt.
OPS: dict[str, Callable[[str, Language], str]] = {
    "nfc": op_nfc,
    "trim": op_trim,
    "case": op_case,
    "ws": op_ws,
    "punct": op_punct,
    "fold": op_fold,
    "stop": op_stop,
    "stop_js": op_stop_js,
    "stem": op_stem,
    "lemma": op_lemma,
    "join": op_join,
}


class OpError(ValueError):
    """Unbekannte Operation oder eine Folge, die eine Regel verletzt."""


def _check_registration() -> None:
    """Reihenfolge und Registry muessen deckungsgleich sein.

    Beim Import geprueft, mit lesbarem Text statt eines nackten ``assert``: ein
    Op-Modul, das jemand anlegt und in ``OPS`` eintraegt, ohne es in
    ``CANONICAL_ORDER`` einzuordnen, haette sonst keine definierte Stelle in
    der Kette -- und umgekehrt waere ein Name in der Reihenfolge ohne
    Implementierung erst zur Laufzeit aufgefallen.
    """
    ohne_implementierung = [o for o in CANONICAL_ORDER if o not in OPS]
    ohne_platz = sorted(set(OPS) - set(CANONICAL_ORDER))
    if ohne_implementierung or ohne_platz:
        raise RuntimeError(
            "ops: Reihenfolge und Registry laufen auseinander. "
            f"In CANONICAL_ORDER, aber nicht in OPS: {ohne_implementierung or '-'}. "
            f"In OPS, aber nicht in CANONICAL_ORDER: {ohne_platz or '-'}. "
            "Beides muss in ops/__init__.py eingetragen werden -- es gibt "
            "bewusst keine Selbstregistrierung."
        )
    unbekannt = sorted((set(MANDATORY_OPS) | set().union(*EXCLUSIVE_OPS)) - set(OPS))
    if unbekannt:
        raise RuntimeError(
            f"ops: MANDATORY_OPS/EXCLUSIVE_OPS nennen unbekannte Operationen {unbekannt}."
        )


_check_registration()


def check_ops(ops: Iterable[str]) -> tuple[str, ...]:
    """Pruefe eine Operationsfolge und liefere sie als Tupel zurueck.

    Fuenf Zusicherungen, alle hart:

    * jede Operation ist bekannt,
    * keine kommt doppelt vor,
    * die Folge steht in kanonischer Reihenfolge,
    * ``nfc`` ist enthalten (``MANDATORY_OPS``),
    * aus jeder Gruppe in ``EXCLUSIVE_OPS`` steht hoechstens eine drin,
    * enthaelt die Folge ``punct``, enthaelt sie auch ``join``.

    Die letzte Regel schliesst die zweite Stolperstelle am Erweiterungspunkt:
    ``punct`` macht aus Trennzeichen Spaces, und ohne ``join`` bleiben die
    stehen -- ``apply_ops("-Kunden-Nr-", ("nfc","trim","case","punct"), DE)``
    lieferte ``" kunden nr "`` samt Randspaces. Dass ``join`` in jedem Profil
    am Ende steht, war bisher dokumentiert, aber nicht erzwungen.
    """
    seq = tuple(ops)
    unknown = [o for o in seq if o not in OPS]
    if unknown:
        raise OpError(
            f"Unbekannte Operation(en) {unknown}. Bekannt: {', '.join(CANONICAL_ORDER)}."
        )
    if len(set(seq)) != len(seq):
        raise OpError(f"Operation doppelt in {seq}.")
    positions = [CANONICAL_ORDER.index(o) for o in seq]
    if positions != sorted(positions):
        raise OpError(
            f"Operationsfolge {seq} steht nicht in kanonischer Reihenfolge "
            f"({' -> '.join(CANONICAL_ORDER)})."
        )
    missing = MANDATORY_OPS - set(seq)
    if missing:
        raise OpError(
            f"Operationsfolge {seq} laesst die nicht abschaltbare(n) Operation(en) "
            f"{sorted(missing)} aus."
        )
    for gruppe in EXCLUSIVE_OPS:
        beide = sorted(gruppe & set(seq))
        if len(beide) > 1:
            raise OpError(
                f"Operationsfolge {seq} enthaelt {beide} -- die schliessen "
                f"einander aus, es darf hoechstens eine davon drinstehen."
            )
    if "punct" in seq and "join" not in seq:
        raise OpError(
            f"Operationsfolge {seq} enthaelt 'punct', aber kein 'join'. "
            "'punct' macht aus Trennzeichen Spaces; ohne 'join' bleiben die "
            "stehen und die Normalform traegt Rand- und Binnenspaces."
        )
    return seq


def apply_ops(s: str, ops: Iterable[str], lang: Language) -> str:
    """Wende ``ops`` der Reihe nach an. Erwartet eine bereits gepruefte Folge."""
    for op in ops:
        s = OPS[op](s, lang)
    return s


__all__ = [
    "CANONICAL_ORDER",
    "EXCLUSIVE_OPS",
    "MANDATORY_OPS",
    "OPS",
    "TOKEN_OPS",
    "MissingLexiconError",
    "OpError",
    "apply_ops",
    "check_ops",
    "fallback_tokens",
]
