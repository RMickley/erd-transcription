"""Spezifikation und Datenmodelle für einen Pipeline-Durchlauf (Wire-Format)."""

from __future__ import annotations

from typing import Any, Optional, Union

from pydantic import BaseModel, Field, field_validator, model_validator

from ..normalization.lang import DEFAULT_LANGUAGE, LanguageOverlay
from ..normalization.lang import get as _get_lang
from ..normalization.lang import known as _known_languages

DEFAULT_NOTATION = "erd_schlageter"
DEFAULT_STEP = "identical"


#: Fehlermeldung bei Übergabe von Dateipfaden anstelle von Daten.
_NO_PATHS = "{was} akzeptiert keine Dateipfade. Bitte Inhalte direkt als Datenstruktur übergeben."


class Source(BaseModel):
    """Repräsentiert eine Graph-Quelle mit Inline-Daten."""

    inline: dict = Field(..., description="Graph als Node-Link-Dictionary.")
    model_config = {"extra": "forbid"}

    @model_validator(mode="before")
    @classmethod
    def _reject_path(cls, data: Any) -> Any:
        if isinstance(data, dict) and "path" in data:
            raise ValueError(_NO_PATHS.format(was="Eine Graph-Quelle"))
        return data


class StepEntry(BaseModel):
    """Definiert einen einzelnen Pipeline-Schritt mit ungeprüfter Roh-Konfiguration."""

    name: str = Field(..., description="Name eines registrierten Schritts.")
    config: dict = Field(default_factory=dict, description="Roh-Konfiguration für den Schritt.")
    model_config = {"extra": "forbid"}


class PipelineSpec(BaseModel):
    """Vollständige Spezifikation für einen Pipeline-Durchlauf."""

    reference: Source = Field(..., description="Referenz- / Musterlösung (Inline-Graph).")
    submission: Optional[Source] = Field(
        default=None,
        description=(
            "Einreichung (Inline-Graph). Optional: Weglassen, um nur die "
            "Notations-Validierung gegen die Referenz auszuführen."
        ),
    )
    notation: Union[str, dict] = Field(
        default=DEFAULT_NOTATION,
        description=(
            f"Notation: Name einer integrierten Notation oder das Schema-Objekt selbst. "
            f"Standard: {DEFAULT_NOTATION}."
        ),
    )
    language: str = Field(
        default=DEFAULT_LANGUAGE,
        description=(
            f"Sprachgebundene Wortlisten. Bekannt: {', '.join(_known_languages())}. "
            f"Standard: {DEFAULT_LANGUAGE}."
        ),
    )
    language_overlay: Optional[LanguageOverlay] = Field(
        default=None,
        description=(
            "Überschreibt Teile der gewählten Sprache: die Felder selbst "
            "(stopwords, suffixes, min_stem, char_map)."
        ),
    )
    steps: list[StepEntry] = Field(
        default_factory=lambda: [StepEntry(name=DEFAULT_STEP)],
        description=f"Schritte in Reihenfolge. Standard: {DEFAULT_STEP}.",
    )
    dev: bool = Field(
        default=False,
        description=(
            "Gibt Pro-Schritt-Trace-Einträge auf StepResult.trace aus, die interne "
            "Matching-/Normalisierungsentscheidungen beschreiben. Standard: aus."
        ),
    )
    model_config = {"extra": "forbid"}

    @field_validator("language", mode="after")
    @classmethod
    def _known_language(cls, v: str) -> str:
        """Prüft, ob die Sprache unterstützt wird."""
        _get_lang(v)
        return v

    @field_validator("language_overlay", mode="before")
    @classmethod
    def _overlay_object_only(cls, v: Any) -> Any:
        """Stellt sicher, dass das Overlay als Datenobjekt übergeben wird."""
        if isinstance(v, str):
            raise ValueError(_NO_PATHS.format(was="'language_overlay'"))
        return v