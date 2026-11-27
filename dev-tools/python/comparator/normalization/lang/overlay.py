"""Wortlisten-Overlay -- die registrierte Sprache punktuell ueberschreiben.

``min_stem``, ``stopwords`` und ``suffixes`` sind die Entscheidungen, die
DESIGN.md am ausfuehrlichsten begruendet -- und waren damit ausgerechnet die,
die sich in einer Auswertung nicht variieren liessen: ``lang.get()`` nimmt zwar
ein fertiges ``Language``-Objekt entgegen, ueber CLI oder Spec kam man da aber
nicht hin.

Das Overlay ist eine Eigenschaft des **Laufs**, nicht eines Steps: es steht in
``PipelineSpec.language_overlay``, der Runner loest es einmal auf und reicht
das Ergebnis an alle Steps durch.

Das Overlay schliesst die Luecke, ohne ``lang/de.py`` anzufassen: die
registrierte Sprache bleibt die Vorgabe, das Overlay leitet daraus eine **neue**
``Language`` ab. Dasselbe Muster, das im Repo fuer Notation und Fehlerkatalog
schon gilt -- Daten getrennt vom Code, austauschbar ohne Programmaenderung.

Drei Randbedingungen, die den Entwurf festlegen:

* ``Language`` bleibt ``frozen`` und hashbar. Der ``lru_cache`` auf
  ``_normalize_cached`` haengt daran; das Overlay **mutiert nichts**, es baut
  eine neue Instanz.
* Unbekannte Feldnamen knallen (``extra="forbid"``). Ein vertippter Schluessel
  in einer Wortlistendatei darf nicht still ignoriert werden -- er saehe im
  Ergebnis aus wie "Overlay wirkungslos".
* Ueber die CLI erreichbar ist nur der **Pfad**. Verschachtelte Objekte
  gehoeren in eine Spec-Datei -- dieselbe Trennung, die schon fuer die
  Schranken des Praedikats gilt.

Siehe DESIGN.md, Abschnitt "Wortlisten".
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any, Optional

from pydantic import BaseModel, Field

from . import Language
from . import get as _get_lang


class LanguageOverlay(BaseModel):
    """Punktuelle Ueberschreibung einer registrierten Sprache.

    Jedes Feld ist optional; was ``None`` bleibt, kommt unveraendert aus der
    Basissprache. Ein leeres Overlay ist erlaubt und aendert nichts -- das ist
    der Messpunkt "Overlay-Mechanik an, Daten unveraendert".

    ``stopwords`` und ``suffixes`` stehen hier als **Listen** und nicht als
    ``frozenset``/``tuple``: das Modell steht in ``PipelineSpec`` und wird nach
    ``provenance`` serialisiert, muss also JSON-faehig bleiben. In die
    ``Language`` gehen sie hashbar hinein, siehe ``derive()``.
    """

    model_config = {"extra": "forbid"}

    stopwords: Optional[list[str]] = Field(
        default=None,
        description=(
            "Ersetzt die Stopwortliste vollstaendig. Eintraege in gefalteter "
            "Form ('fuer'), weil 'stop' nach 'fold' laeuft."
        ),
    )
    suffixes: Optional[list[str]] = Field(
        default=None,
        description="Ersetzt die Suffixliste vollstaendig. Laengstes zuerst.",
    )
    min_stem: Optional[int] = Field(
        default=None, ge=1,
        description="Untergrenze, unter die ein Stamm nicht fallen darf.",
    )
    char_map: Optional[list[tuple[str, str]]] = Field(
        default=None,
        description=(
            "Ersetzt die Zeichentabelle von 'fold' vollstaendig. Geordnete "
            "Paare, laufen VOR der NFKD-Zerlegung."
        ),
    )
    lemma_rules: Optional[list[tuple[str, list[str]]]] = Field(
        default=None,
        description=(
            "Ersetzt die Rueckfuehrungsregeln von 'lemma' vollstaendig. "
            "Endung und moegliche Ersetzungen, laengste Endung zuerst."
        ),
    )
    demutation: Optional[list[tuple[str, str]]] = Field(
        default=None,
        description=(
            "Ersetzt die Umlautruecknahme von 'lemma' vollstaendig. Geordnete "
            "Paare, laufen auf dem Stamm nach dem Abschneiden."
        ),
    )
    source: Optional[str] = Field(
        default=None,
        description=(
            "Herkunftsvermerk. Wird beim Laden aus einer Datei automatisch auf "
            "deren Pfad gesetzt und landet so in provenance (REQ-N01)."
        ),
    )

    # ------------------------------------------------------------------ #

    @classmethod
    def from_path(cls, path: str) -> "LanguageOverlay":
        """Lade eine Wortlistendatei (JSON) und vermerke ihren Pfad.

        Eine fehlende oder kaputte Datei knallt: eine Auswertung, die still
        ohne ihre Wortliste weiterlaeuft, misst etwas anderes als bestellt.
        """
        p = Path(path).expanduser()
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except FileNotFoundError:
            raise ValueError(f"Wortlistendatei nicht gefunden: {p}") from None
        except json.JSONDecodeError as exc:
            raise ValueError(f"Wortlistendatei {p} ist kein gueltiges JSON: {exc}") from None
        if not isinstance(data, dict):
            raise ValueError(
                f"Wortlistendatei {p} muss ein Objekt enthalten, nicht "
                f"{type(data).__name__}."
            )
        return cls.model_validate({**data, "source": str(p)})

    def derive(self, base: Language) -> Language:
        """Leite aus ``base`` eine neue ``Language`` ab. Mutiert nichts.

        **Jedes Feld von ``Language`` muss hier stehen.** Ein vergessenes fiele
        auf seinen Vorgabewert zurueck, und das hiesse fuer ``lemmas``: ein Lauf
        mit Overlay -- also gerade ein Auswertungslauf -- verlöre den
        Lemmabestand still und lemmatisierte nichts mehr.
        """
        return Language(
            name=f"{base.name}+overlay",
            stopwords=(base.stopwords if self.stopwords is None
                       else frozenset(self.stopwords)),
            suffixes=(base.suffixes if self.suffixes is None
                      else tuple(self.suffixes)),
            min_stem=base.min_stem if self.min_stem is None else self.min_stem,
            char_map=(base.char_map if self.char_map is None
                      else tuple((a, b) for a, b in self.char_map)),
            # Der Bestand selbst ist eine Datei und wird nicht ueber das Overlay
            # getauscht -- er reist unveraendert mit.
            lemmas=base.lemmas,
            lemma_rules=(base.lemma_rules if self.lemma_rules is None
                         else tuple((e, tuple(r)) for e, r in self.lemma_rules)),
            demutation=(base.demutation if self.demutation is None
                        else tuple((a, b) for a, b in self.demutation)),
        )


def parse_overlay(value: Any) -> Any:
    """Config-Eingabe zu Overlay-Daten -- Pfad **oder** verschachteltes Objekt.

    Ein String ist ein Dateipfad, ein Objekt sind die Felder selbst. ``None``
    heisst "kein Overlay".

    Aufrufer ist die Datei-Ebene der CLI (``cli_files.materialize``), nicht
    ``PipelineSpec``: der Wire kennt nur das Objekt. Diese Funktion liest
    Dateien und gehoert damit auf die Aufrufer-Seite der Grenze -- siehe den
    Docstring von ``core/spec.py``.
    """
    if value is None or isinstance(value, LanguageOverlay):
        return value
    if isinstance(value, str):
        token = value.strip()
        if not token:
            return None
        return LanguageOverlay.from_path(token)
    return value


def resolve_language(language: Any,
                     overlay: Optional[LanguageOverlay] = None) -> Language:
    """Die registrierte Sprache, ggf. durch das Overlay abgewandelt.

    ``language`` ist Pflicht -- es gibt keine Vorgabesprache, siehe ``get()``.
    """
    base = _get_lang(language)
    return base if overlay is None else overlay.derive(base)


def fingerprint(lang: Language) -> dict:
    """Der aufgeloeste Stand einer Sprache, serialisierbar und vergleichbar.

    Geht bei aktivem Overlay nach ``provenance``: sonst ist ein Lauf mit
    Overlay nicht reproduzierbar, weil die Ausgabe nicht mehr verraet, mit
    welcher Wortliste sie entstanden ist (REQ-N01). Die Listen sind klein genug,
    um sie vollstaendig mitzugeben; der ``digest`` daneben macht zwei Laeufe in
    einem Blick vergleichbar.
    """
    daten = {
        "name": lang.name,
        "min_stem": lang.min_stem,
        "stopwords": sorted(lang.stopwords),
        "suffixes": list(lang.suffixes),
        "char_map": [list(pair) for pair in lang.char_map],
        "lemma_rules": [[endung, list(ersatz)] for endung, ersatz in lang.lemma_rules],
        "demutation": [list(pair) for pair in lang.demutation],
        # Vom Lemmabestand nur die Identitaet: 86.000 Eintraege in jedem
        # Bericht waeren keine Nachvollziehbarkeit mehr, sondern deren
        # Gegenteil. Der Digest leistet dasselbe in einer Zeile.
        "lemmas": lang.lemmas.summary() if lang.lemmas is not None else None,
    }
    roh = json.dumps(daten, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return {**daten, "digest": f"sha256:{hashlib.sha256(roh).hexdigest()[:16]}"}
