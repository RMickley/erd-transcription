"""Prüft die Ähnlichkeit zwischen zwei Strings.

Ein Tippfehler lässt sich nicht als klassische Normalform (O(1) Lookup) abbilden.
Daher berechnet dieses Modul ein Ähnlichkeitsprädikat, das direkt als 
Beziehung zwischen zwei konkreten Strings fungiert.
"""
from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field

#: Schreibweisen, die "aus" bzw. "an mit Vorgabeschranken" bedeuten.
_OFF = {"", "off", "none", "no", "false", "0"}
_ON = {"on", "default", "yes", "true", "1"}


def parse_switch(v: Any) -> Any:
    """Wandelt Konfigurations-Parameter in die internen Typen um.
    
    'off' -> None
    'on' -> {}
    Objekt -> unveraendert
    """
    if isinstance(v, str):
        token = v.strip().lower()
        if token in _OFF:
            return None
        if token in _ON:
            return {}
        raise ValueError(
            f"similarity: {v!r} nicht verstanden. Erlaubt: 'on', 'off' "
            f"oder ein Objekt mit Schranken."
        )
    return v


class SimilarityConfig(BaseModel):
    """Parameter zur Konfiguration des Ähnlichkeitsprädikats."""

    model_config = {"extra": "forbid"}

    prefix_min_len: int = Field(
        default=3, ge=0,
        description="Mindestlaenge des kuerzeren Strings fuer den Praefix-Zweig.",
    )
    prefix_max_abs: int = Field(
        default=2, ge=0,
        description="Absolute Obergrenze des Laengenunterschieds im Praefix-Zweig.",
    )
    prefix_max_rel: float = Field(
        default=0.3, ge=0.0,
        description=(
            "Relative Obergrenze des Laengenunterschieds im Praefix-Zweig, "
            "bezogen auf den kuerzeren String. Es gilt das Maximum aus "
            "absoluter und relativer Schranke."
        ),
    )
    edit_min_len: int = Field(
        default=4, ge=0,
        description="Mindestlaenge des kuerzeren Strings fuer den Editierdistanz-Zweig.",
    )
    edit_max_distance: int = Field(
        default=1, ge=0,
        description="Groesste noch als aehnlich geltende Editierdistanz.",
    )


DEFAULT = SimilarityConfig()


def _bounded_levenshtein(short: str, long: str, k: int) -> int:
    """Levenshtein-Distanz, vorzeitig abgebrochen bei der Schranke ``k``.

    Liefert die exakte Distanz, oder ``k + 1``, sobald feststeht, dass der 
    Grenzwert ``k`` ueberschritten wird. Die Bandbegrenzung optimiert 
    den Berechnungsaufwand auf O(len * (2k+1)).
    """
    n, m = len(short), len(long)
    if m - n > k:
        return k + 1
    previous = list(range(m + 1))
    for i in range(1, n + 1):
        current = [i] + [0] * m
        lo = max(1, i - k)
        hi = min(m, i + k)
        # Ausserhalb des Bandes kann nichts mehr unter der Schranke liegen.
        for j in range(1, lo):
            current[j] = k + 1
        for j in range(lo, hi + 1):
            cost = 0 if short[i - 1] == long[j - 1] else 1
            current[j] = min(
                previous[j] + 1,        # Loeschen
                current[j - 1] + 1,     # Einfuegen
                previous[j - 1] + cost,  # Ersetzen / Treffer
            )
        for j in range(hi + 1, m + 1):
            current[j] = k + 1
        if min(current[lo:hi + 1] or [k + 1]) > k:
            return k + 1
        previous = current
    return min(previous[m], k + 1)


def similar(a: str, b: str, cfg: Optional[SimilarityConfig] = None) -> tuple[bool, str]:
    """Prueft, ob zwei normalisierte Strings als aehnlich gelten.

    Liefert ein Tupel ``(matched, reason)``. 
    
    Wichtig: Die Reihenfolge der Pruefungen ist massgeblich, da der Praefix-Zweig 
    vor den Laengenschranken des Editierdistanz-Zweigs greifen muss.
    """
    cfg = cfg or DEFAULT

    if a == b:
        return True, "equal"

    short, long = (a, b) if len(a) <= len(b) else (b, a)
    diff = len(long) - len(short)

    prefix_bound = max(cfg.prefix_max_abs, len(short) * cfg.prefix_max_rel)
    if len(short) >= cfg.prefix_min_len and diff <= prefix_bound and long.startswith(short):
        return True, "prefix"

    k = cfg.edit_max_distance
    if len(short) < cfg.edit_min_len:
        return False, "length-too-short"
    if diff > k:
        return False, "length-diff-too-large"

    if _bounded_levenshtein(short, long, k) <= k:
        return True, f"edit-distance<={k}"
    return False, f"edit-distance>{k}"