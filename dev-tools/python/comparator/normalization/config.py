"""Zentrale Konfiguration für die Normalisierung.
(definiert vor allem den Vertrag, wie man die Normalisierung konfigurieren darf und welche Profile es gibt)

Dieses Pydantic-Modell integriert sich in die Step-Konfigurationen des Repositories
und steuert die Normalisierung sowohl über die CLI als auch über die API (PipelineSpec).
"""
from __future__ import annotations

import re
from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator

from .profiles import CASCADE, check_profiles
from .similarity import SimilarityConfig, parse_switch

_LIST_SPLIT = re.compile(r"[|;,\s]+")


class NormalizationConfig(BaseModel):
    """Definiert, wie die Daten normalisiert werden sollen.

    Eine leere Profilliste (``profiles: []``) oder ``enabled: False`` deaktivieren 
    die Normalisierung, sodass auf den unberührten Original-Labels gearbeitet wird.
    """

    model_config = {"extra": "forbid"}

    enabled: bool = Field(
        default=True,
        description="Aktiviert oder deaktiviert die Normalisierung insgesamt.",
    )
    profiles: list[str] = Field(
        default_factory=lambda: list(CASCADE),
        description="Liste der Normalisierungsprofile (geordnet von strikt zu tolerant).",
    )
    similarity_probe: Optional[SimilarityConfig] = Field(
        default=None,
        description="Vorschau-Modus für das Ähnlichkeitsmaß (reines Analysewerkzeug, kein echtes Matching).",
    )

    @field_validator("profiles", mode="before")
    @classmethod
    def _split_profiles(cls, v: Any) -> Any:
        """Wandelt String-Eingaben (z. B. aus der CLI) in Listen um."""
        if isinstance(v, str):
            return [p for p in _LIST_SPLIT.split(v.strip()) if p]
        return v

    @field_validator("profiles", mode="after")
    @classmethod
    def _known_profiles(cls, v: list[str]) -> list[str]:
        """Prüft, ob die übergebenen Profile existieren."""
        check_profiles(v)
        return v

    @field_validator("similarity_probe", mode="before")
    @classmethod
    def _probe_switch(cls, v: Any) -> Any:
        return parse_switch(v)

    # ------------------------------------------------------------------ #

    @property
    def active_profiles(self) -> tuple[str, ...]:
        """Gibt die Liste der aktiven Profile zurück (leer, falls deaktiviert)."""
        return tuple(self.profiles) if self.enabled else ()


#: Standardkonfiguration, wenn keine expliziten Parameter übergeben werden.
DEFAULT_CONFIG = NormalizationConfig()