"""The 'isomorph' pipeline step -- thin wrapper around compute().

Algorithm lives in compute.py. Needs the notation to know which properties
count toward "structure".
"""
from __future__ import annotations

from typing import Literal, Optional

import networkx as nx
from pydantic import BaseModel, Field, model_validator

from ...normalization.lang import Language
from ...schemata.model import DomainSchema
from ..base import PipelineStep
from .compute import (
    CORRESPONDENCE_BOUNDED,
    CORRESPONDENCE_EXACT,
    DEFAULT_CORRESPONDENCE_MODE,
    DEFAULT_PROPERTY_MODE,
    PROPERTY_MODE_CUSTOM,
    SUGGESTED_MAX_PROBES,
    IsomorphResult,
    compute,
)


class IsomorphConfig(BaseModel):
    """Der Strukturbegriff des Laufs -- vollstaendig und reproduzierbar.

    ``property_mode`` waehlt, was ausser Topologie und Knotentyp noch zaehlt:

    ``none``     nichts weiter. Reine typisierte Strukturisomorphie;
                 ``weak``/``key``/``cardinality`` sind egal.
    ``schema``   alle schema-deklarierten Node- und Edge-Properties, mit
                 Defaults und Aequivalenzgruppen. **Vorgabe.**
    ``custom``   genau die beiden unten aufgezaehlten Listen.

    Warum ``schema`` und nicht die schwaechere Stufe die Vorgabe ist, steht in
    ``design.md`` §18 (E1): ``config: {}`` ist der Pfad, den das
    Kuratierungs-Gate nach ``data/07-final`` benutzt.

    Der Name ist ``property_mode`` und nicht ``profile``, weil ``profile`` in
    derselben Pipeline schon das Normalisierungsprofil bezeichnet -- und weil
    ``none`` so sichtbar *keine Properties* heisst und nicht *keine Struktur*.

    ``node_properties``/``edge_properties`` sind bei ``custom`` **beide**
    Pflicht -- auch als leere Liste. Eine weggelassene Liste waere sonst
    zweideutig ("alle" oder "keine"), und beide Lesarten waeren still: die
    Eval-Zahl aendert sich, ohne dass irgendwo etwas rot wird. Unbekannte
    Namen weist der Lauf gegen das ``DomainSchema`` hart ab.

    Der Knotentyp ist in jedem Modus aktiv und nicht abschaltbar; das Label
    ist in keinem aktiv. Dieser Step liest ueberhaupt keine Labels und keine
    Ergebnisse frueherer Steps -- er liefert Evidenz, entschieden wird in
    ``mapping`` (``design.md`` §19).

    ``correspondence_mode`` bestimmt, wie weit die verankerten Proben gehen:

    ``exact``    ohne Schranke (**Vorgabe**). Jede ausgewiesene Kandidatenliste
                 ist damit bewiesen vollstaendig.
    ``bounded``  mit ``max_probes`` als Worst-Case-Sicherung fuer
                 hochsymmetrische Graphen. Reicht das Budget einer Gruppe
                 nicht, bleibt sie ungeprueft und wird als
                 ``unprobed_due_to_budget`` markiert -- der Lauf raet nicht
                 und bricht nicht ab.
    """

    model_config = {"extra": "forbid"}

    property_mode: Literal["none", "schema", "custom"] = DEFAULT_PROPERTY_MODE
    node_properties: Optional[list[str]] = None
    edge_properties: Optional[list[str]] = None
    correspondence_mode: Literal["exact", "bounded"] = DEFAULT_CORRESPONDENCE_MODE
    max_probes: Optional[int] = Field(default=None, ge=0)

    @model_validator(mode="after")
    def _listen_passen_zum_modus(self):
        """Schema-freier Teil der Validierung -- schlaegt schon beim Pruefen der
        Spec zu, nicht erst im Lauf. Ob die *Namen* existieren, kann erst
        ``compute`` sagen: dafuer braucht es das ``DomainSchema``."""
        if self.property_mode == PROPERTY_MODE_CUSTOM:
            if self.node_properties is None or self.edge_properties is None:
                raise ValueError(
                    "property_mode='custom' verlangt node_properties UND "
                    "edge_properties explizit; eine leere Liste ist die Art, "
                    "eine Seite abzuwaehlen."
                )
        elif self.node_properties is not None or self.edge_properties is not None:
            raise ValueError(
                "node_properties/edge_properties gelten nur fuer "
                f"property_mode='custom', nicht fuer {self.property_mode!r}."
            )
        return self

    @model_validator(mode="after")
    def _schranke_passt_zum_modus(self):
        """Beide Richtungen sind ein Fehler, und die zweite ist die
        gefaehrlichere.

        ``bounded`` ohne ``max_probes`` waere identisch zu ``exact``, nur ohne
        dessen Zusage der Vollstaendigkeit. ``max_probes`` neben ``exact``
        saehe aus wie eine gesetzte Schranke und waere keine -- genau die
        stille Sorte Konfigurationsfehler, die dieser Step sonst ueberall
        hart abweist.
        """
        if self.correspondence_mode == CORRESPONDENCE_BOUNDED:
            if self.max_probes is None:
                raise ValueError(
                    f"correspondence_mode='{CORRESPONDENCE_BOUNDED}' verlangt "
                    f"max_probes. Ohne Schranke waere der Modus identisch zu "
                    f"'{CORRESPONDENCE_EXACT}', nur ohne dessen Zusage der "
                    f"Vollstaendigkeit. Vorschlag: {SUGGESTED_MAX_PROBES}."
                )
        elif self.max_probes is not None:
            raise ValueError(
                f"max_probes gilt nur fuer "
                f"correspondence_mode='{CORRESPONDENCE_BOUNDED}'. Unter "
                f"'{CORRESPONDENCE_EXACT}' wird ohne Schranke sondiert, die "
                f"Angabe waere wirkungslos."
            )
        return self


class IsomorphStep(PipelineStep):
    name = "isomorph"
    ConfigModel = IsomorphConfig

    def run(self, ref: nx.Graph, sub: nx.Graph, *, schema: DomainSchema,
            lang: Language, config: IsomorphConfig, results,
            dev: bool = False) -> IsomorphResult:
        # ``results`` bleibt im Vertrag von ``PipelineStep``, wird hier aber
        # bewusst nicht weitergereicht: dieser Step konsumiert keine fremde
        # Evidenz. Er produziert welche, und ``mapping`` aggregiert sie
        # zusammen mit ``normalize`` und ``semantic`` (``design.md`` §19).
        return compute(
            ref, sub,
            schema=schema,
            property_mode=config.property_mode,
            node_properties=config.node_properties,
            edge_properties=config.edge_properties,
            correspondence_mode=config.correspondence_mode,
            max_probes=config.max_probes,
            dev=dev,
        )
