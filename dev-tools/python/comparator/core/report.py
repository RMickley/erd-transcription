"""Das gesammelte Ergebnis eines Vergleichsdurchlaufs.

Speichert die Einzelergebnisse der ausgeführten Schritte und Metadaten 
(Provenance) des Gesamtdurchlaufs.
"""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class ComparisonResult:
    steps: dict = field(default_factory=dict)        # {schritt_name: schritt_ergebnis_dict}
    provenance: dict = field(default_factory=dict)
    # Direkte Kopie der Warnungen aus dem 'validate'-Schritt auf der obersten Ebene.
    warnings: list = field(default_factory=list)     # list[str]

    def to_dict(self) -> dict:
        return {
            "steps": {name: dict(res) for name, res in self.steps.items()},
            "provenance": dict(self.provenance),
            "warnings": list(self.warnings),
        }


def render_text(r: ComparisonResult) -> str:
    """Erzeugt eine einfache, menschenlesbare Textübersicht für die CLI."""
    mark = {True: "PASS", False: "FAIL", None: "----"}
    out = ["=" * 60]
    if r.warnings:
        out.append("Warnings:")
        for line in r.warnings:
            out.append(f"  ! {line}")
        out.append("-" * 60)
    if not r.steps:
        out.append("(no steps ran)")
    for name, res in r.steps.items():
        out.append(f"[{mark.get(res.get('passed'), '?')}] {name}")
        for line in res.get("messages", []):
            out.append(f"       - {line}")
    out.append("=" * 60)
    return "\n".join(out)