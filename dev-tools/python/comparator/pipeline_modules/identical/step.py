"""The 'identical' pipeline step -- thin wrapper around compute().

Algorithm lives in compute.py; this file only wires it to the PipelineStep
contract. Needs the notation to know which properties count.

``label_mode`` controls how label differences are handled:
    strict   labels are part of the match key as before; any difference is a
             missing+extra pair. Default; bit-for-bit compatible with prior runs.
    warn     labels are matched through the ``relaxed`` profile of
             ``src/normalization``; a match that only succeeded thanks to the
             normalisation surfaces as a non-blocking ``label_warning`` mismatch
             so ``passed`` is True if nothing else differs.
    ignore   same matching as ``warn`` but the label difference is silenced
             entirely; only visible via the dev trace.

``similarity`` schaltet zusaetzlich den Fuzzy-Residual-Pass: was die
Normalisierung nicht gepaart hat, wird noch einmal gegen das
Aehnlichkeitspraedikat gehalten (Tippfehler, abgeschnittene Formen). Aus per
Vorgabe -- das Praedikat ist eine eigene Stufe ueber der Normalisierung
(Vachharajani et al. 2012) und soll bewusst zugeschaltet werden, damit sein
Beitrag messbar bleibt. Ohne ``label_mode in (warn, ignore)`` laeuft er nie,
denn im ``strict``-Modus ist das Label Teil des Schluessels.
"""
from __future__ import annotations

from typing import Any, Literal, Optional

import networkx as nx
from pydantic import BaseModel, Field, field_validator

from ...normalization import SimilarityConfig, parse_switch
from ...normalization.lang import Language
from ...schemata.model import DomainSchema
from ..base import PipelineStep
from .compute import IdenticalResult, compute


class IdenticalConfig(BaseModel):
    label_mode: Literal["strict", "warn", "ignore"] = "strict"
    similarity: Optional[SimilarityConfig] = Field(
        default=None,
        description=(
            "Fuzzy-Residual-Pass ueber das Aehnlichkeitspraedikat. "
            "'off'/leer = aus (Vorgabe), 'on' = Vorgabeschranken, Objekt = "
            "eigene Schranken. Wirkt nur bei label_mode 'warn' oder 'ignore'."
        ),
    )

    model_config = {"extra": "forbid"}

    @field_validator("similarity", mode="before")
    @classmethod
    def _predicate_switch(cls, v: Any) -> Any:
        return parse_switch(v)


class IdenticalStep(PipelineStep):
    name = "identical"
    ConfigModel = IdenticalConfig

    def run(self, ref: nx.Graph, sub: nx.Graph, *, schema: DomainSchema,
            lang: Language, config: IdenticalConfig, results,
            dev: bool = False) -> IdenticalResult:
        return compute(ref, sub, schema=schema, lang=lang,
                       label_mode=config.label_mode,
                       similarity=config.similarity, dev=dev)
