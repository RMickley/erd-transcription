"""
Modul zur Verwaltung von Text-Normalformen in einem Index.

Hauptprinzip: Das Original-Label wird NIEMALS überschrieben, sondern
zusammen mit den erzeugten Normalformen gespeichert.

Der Index ist unabhängig von Datenstrukturen wie Graphen. Er verarbeitet
einfach Paare aus Schlüssel/ID und Text: ``Iterable[tuple[key, str]]``.
"""
from __future__ import annotations

from collections import defaultdict
from typing import Hashable, Iterable, Mapping, Optional, Sequence, Tuple, Union

from .lang import Language
from .lang import get as _get_lang
from .profiles import CASCADE, check_profiles, normalize

#: Feldname für das Original-Label im exportierten Dictionary.
#: Steht auf derselben Ebene wie die Profilnamen, weshalb kein Profil
#: so heißen darf wie dieser Wert.
LABEL_FIELD = "label"


class Index:
    """
    Verwaltet die Zuordnung von Schlüssel-IDs zu ihren Normalformen und Originalen.

    Speichert die Daten im Format ``schlüssel -> {profil: normalform}`` und
    bietet einen gecachten Zugriff auf die Umkehrung (Buckets): Welche IDs
    teilen sich dieselbe Normalform?
    """

    __slots__ = ("_by_key", "_labels", "profiles", "_buckets")

    def __init__(self, by_key: Mapping[Hashable, Mapping[str, str]],
                 profiles: Sequence[str],
                 labels: Optional[Mapping[Hashable, str]] = None) -> None:
        self.profiles = tuple(profiles)
        if LABEL_FIELD in self.profiles:
            raise ValueError(
                f"Profilname {LABEL_FIELD!r} kollidiert mit dem Originallabel "
                "im serialisierten Index."
            )
        self._by_key = {k: dict(v) for k, v in by_key.items()}
        self._labels = dict(labels or {})
        self._buckets: dict[str, dict[str, list]] = {}

    # -- Lesezugriffe --------------------------------------------------- #

    def __len__(self) -> int:
        return len(self._by_key)

    def __contains__(self, key: Hashable) -> bool:
        return key in self._by_key

    def keys(self):
        return self._by_key.keys()

    def label(self, key: Hashable) -> str:
        """Gibt das unveränderte Original-Label für einen Schlüssel zurück."""
        return self._labels.get(key, "")

    def forms(self, key: Hashable) -> dict[str, str]:
        """Gibt alle berechneten Normalformen eines Eintrags als Dictionary zurück."""
        return dict(self._by_key[key])

    def form(self, key: Hashable, profile: str) -> str:
        """Gibt die Normalform eines Eintrags für ein bestimmtes Profil zurück."""
        return self._by_key[key][profile]

    def buckets(self, profile: str) -> dict[str, list]:
        """Gruppiert Schlüssel-IDs nach ihrer Normalform für ein Profil (gecacht).

        Rückgabe-Format: ``{normalform: [schlüssel_id_1, schlüssel_id_2, ...]}``.
        So lassen sich Kollisionen (wenn mehrere Einträge dieselbe Normalform haben)
        schnell erkennen.
        """
        if profile not in self._buckets:
            out: dict[str, list] = defaultdict(list)
            for key, forms in self._by_key.items():
                out[forms[profile]].append(key)
            self._buckets[profile] = dict(out)
        return self._buckets[profile]

    def to_dict(self) -> dict:
        """Konvertiert den Index in ein JSON-kompatibles Dictionary.

        Sämtliche Schlüssel werden in Strings umgewandelt. Das Original-Label
        wird unter dem Schlüssel ``LABEL_FIELD`` neben den Profilen abgelegt.
        """
        return {
            str(k): {LABEL_FIELD: self.label(k), **v}
            for k, v in self._by_key.items()
        }


def build_index(
    items: Iterable[Tuple[Hashable, str]],
    profiles: Sequence[str] = CASCADE,
    *,
    lang: Union[str, Language],
) -> Index:
    """Erstellt und befüllt einen neuen Index aus Paaren von ``(schlüssel, label)``.

    Berechnet für jedes Label die entsprechenden Normalformen für alle
    angegebenen Profile.

    ``lang`` ist Pflicht und steht hinter ``*``: ``profiles`` traegt einen
    Default, ein dritter Positionsparameter koennte danach keiner mehr sein.
    """
    profiles = check_profiles(profiles)
    resolved = _get_lang(lang)
    by_key: dict[Hashable, dict[str, str]] = {}
    labels: dict[Hashable, str] = {}
    for key, label in items:
        by_key[key] = {p: normalize(label, p, resolved) for p in profiles}
        labels[key] = label
    return Index(by_key, profiles, labels)
