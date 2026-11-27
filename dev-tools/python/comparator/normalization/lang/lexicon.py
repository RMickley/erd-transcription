"""Der Lemmabestand einer Sprache -- Pruefmenge, keine Formtabelle.

``lemma`` fuehrt einen Bezeichner nicht per Tabelle auf sein Lemma zurueck,
sondern schneidet Endungen ab und **prueft den Kandidaten gegen diesen
Bestand**. Was hier nicht drinsteht, war die falsche Regel; das Token bleibt
dann unveraendert. Der Bestand ist damit das, was die Rueckfuehrung ueberhaupt
entscheidbar macht -- die Regeln allein raten.

**Warum das hier eine Wortliste ist und keine Abhaengigkeit.** ``stopwords``,
``suffixes`` und ``char_map`` liegen aus demselben Grund in diesem Paket:
sprachgebundene Daten, getrennt vom Code, austauschbar ohne Programmaenderung.
Der Bestand ist dieselbe Kategorie, nur groesser. Erzeugt wird er von
``scripts/build_lemma_data.py`` aus OdeNet -- **zur Build-Zeit**. Zur Laufzeit
liest dieses Modul eine JSON-Datei und sonst nichts: kein ``wn``, kein
Netzaufruf, keine Kopplung an ``pipeline_modules/synonyms`` (REQ-N01/C01).
Welcher Erzeuger die Datei fuellt, ist damit eine Eigenschaft der Datei und
keine des Entwurfs.

**Gehasht wird ueber den Fingerabdruck, nicht ueber den Inhalt.** ``Language``
ist ``frozen`` und hashbar, weil der ``lru_cache`` auf ``_normalize_cached``
daran haengt (siehe ``profiles.py``). Ein ``frozenset`` mit 86.000 Eintraegen im
Vergleichsfeld wuerde bei **jedem** ``normalize()``-Aufruf neu gehasht -- die
Menge steht deshalb mit ``compare=False`` ausserhalb von ``__eq__``/``__hash__``,
und ``digest`` traegt die Identitaet. Zwei Bestaende mit gleichem Digest sind
derselbe Bestand; das ist genau die Zusicherung, die der Cache braucht.

**Lizenz des mitgelieferten Bestands.** ``data/lemmas-de.json`` ist aus OdeNet
abgeleitet und steht unter derselben Lizenz -- CC BY-SA 4.0, also mit
Share-Alike-Bindung:

    Open German WordNet (OdeNet) 1.4
    Melanie Siegel and Francis Bond (2021), OdeNet: Compiling a German Wordnet
    from other Resources, 11th International Global Wordnet Conference (GWC2021)
    https://ikum.mediencampus.h-da.de/projekt/open-de-wordnet-initiative/

Die vollstaendige Angabe steht im ``meta``-Kopf jeder Bestandsdatei und wird
von ``load()`` mitgelesen; ``summary()`` gibt sie nicht weiter, weil sie in
jeden Ergebnisbericht nicht hineingehoert. Dass der Auszug ueberhaupt im Repo
liegt, waehrend ``.wn-data/`` ignoriert wird, ist eine bewusste Abweichung --
begruendet im Kopf von ``scripts/build_lemma_data.py``.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path

#: Wir liegen in ``lang/``, also ist ``data/`` daneben die Wurzel der
#: mitgelieferten Bestaende. Aufgeloest wird ueber den Namen und nicht ueber
#: einen Pfad -- ein Pfad bedeutet in der Shell etwas anderes als im Container.
DATA_DIR = Path(__file__).resolve().parent / "data"


class LexiconError(ValueError):
    """Der Bestand laesst sich nicht laden oder haelt nicht, was er verspricht."""


@dataclass(frozen=True)
class Lexicon:
    """Ein Lemmabestand: Identitaet aussen, Menge innen.

    ``words`` steht mit ``compare=False`` ausserhalb des generierten
    ``__eq__``/``__hash__``. Verglichen und gehasht wird ueber ``(name,
    digest)`` -- siehe Modulkopf.
    """

    name: str
    digest: str
    words: frozenset[str] = field(compare=False, repr=False)

    def __contains__(self, wort: str) -> bool:
        return wort in self.words

    def __len__(self) -> int:
        return len(self.words)

    def summary(self) -> dict:
        """Der Vermerk fuer ``provenance`` -- Identitaet, nicht Inhalt.

        Die Menge bleibt draussen: 86.000 Eintraege in jedem Ergebnisbericht
        waeren keine Nachvollziehbarkeit mehr, sondern deren Gegenteil. Der
        Digest leistet dasselbe in einer Zeile (REQ-N01).
        """
        return {"name": self.name, "digest": self.digest, "entries": len(self.words)}


def _digest(lemmas: list[str]) -> str:
    """Muss zeichengleich zu ``scripts/build_lemma_data.py`` rechnen."""
    return f"sha256:{hashlib.sha256(chr(10).join(lemmas).encode('utf-8')).hexdigest()}"


def load(name: str) -> Lexicon:
    """Lade den mitgelieferten Bestand ``name`` aus ``lang/data/``.

    Der Digest aus dem Kopf der Datei wird **nachgerechnet**. Eine Datei, deren
    Inhalt nicht zu ihrem eigenen Fingerabdruck passt, ist der eine Fall, in dem
    der Vermerk in ``provenance`` luege -- und ein Lauf, der von sich behauptet,
    reproduzierbar zu sein, ohne es zu sein, ist schlimmer als einer, der
    abbricht.
    """
    pfad = DATA_DIR / f"{name}.json"
    try:
        daten = json.loads(pfad.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise LexiconError(
            f"Lemmabestand {name!r} nicht gefunden ({pfad}). Erzeugen mit:\n"
            f"    python scripts/build_lemma_data.py --dir .wn-data"
        ) from None
    except json.JSONDecodeError as exc:
        raise LexiconError(f"Lemmabestand {pfad} ist kein gueltiges JSON: {exc}") from None

    lemmas = daten.get("lemmas")
    meta = daten.get("meta") or {}
    if not isinstance(lemmas, list) or not lemmas:
        raise LexiconError(f"Lemmabestand {pfad} enthaelt keine Liste 'lemmas'.")

    gerechnet = _digest(lemmas)
    vermerkt = meta.get("digest")
    if vermerkt and vermerkt != gerechnet:
        raise LexiconError(
            f"Lemmabestand {pfad} passt nicht zu seinem Fingerabdruck.\n"
            f"  im Kopf vermerkt: {vermerkt}\n"
            f"  nachgerechnet   : {gerechnet}\n"
            "Die Datei wurde nach dem Erzeugen veraendert. Neu erzeugen mit "
            "scripts/build_lemma_data.py."
        )

    return Lexicon(
        name=meta.get("name") or name,
        digest=gerechnet,
        words=frozenset(lemmas),
    )
