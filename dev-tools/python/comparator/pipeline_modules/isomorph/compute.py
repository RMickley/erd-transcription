"""'isomorph' -- typisierte Graphisomorphie ohne Labels: Verdikt **und**
Korrespondenz.

Der Step beantwortet zwei getrennte Fragen (``design.md`` §1):

1. **Verdikt** -- sind Referenz und Einsendung unter dem konfigurierten
   Strukturbegriff isomorph? Das ist ``passed``, und nur die Struktur
   entscheidet darueber: Labels nie, spaetere Resolver nie.
2. **Korrespondenz** -- welche Knoten erzwingt dieser Strukturbegriff
   aufeinander, und wo bleibt echte strukturelle Indifferenz?

Was hier NICHT passiert: bei ``passed=False`` wird kein Teil-Diff erfunden.
Frueher leitete dieser Step ``missing_node``/``extra_node``/``missing_edge``
aus WL-Farbklassen ab -- eine einzelne fehlende Kante kaskadiert durch die
Verfeinerung und erzeugt dutzende Pseudo-Befunde. Solche Diagnosen gehoeren
nach ``mapping`` bzw. spaeter GED (``design.md`` §3.5, §10).

Property-Modi
-------------
``none``     Knotentyp + Topologie (+ Richtung bei ``DiGraph``, + Vielfachheit
             der Kanten bei ``MultiGraph``). Properties liegen gar nicht erst
             im Pfad.
``schema``   zusaetzlich alle schema-deklarierten Node-/Edge-Properties, mit
             Defaults und Aequivalenzgruppen. **Vorgabe** -- Begruendung in
             ``design.md`` §18 (E1).
``custom``   explizite Property-Listen fuer Ablationen in der Eval.

Der Knotentyp ist in jedem Modus aktiv und nicht abschaltbar; das Label ist in
keinem aktiv. ``none`` heisst *keine Properties*, nicht *keine Struktur*.

Verfahren
---------
**Arbeitskopien mit vorberechneten Signaturen.** Pro Lauf bekommt jeder Knoten
und jede Kante einer Kopie ein ``sig``-Attribut: ein kanonisches, hashbares,
deterministisch sortierbares Tupel mit genau dem, was der Modus beruecksichtigt.
Das Match-Praedikat ist danach ein ``==``.

Gebaut wird die Kopie von ``structure.probe.signatur_kopie``, verglichen von
``structure.probe.signatur_gleich``. Dieser Step reicht ihnen nur seine
Property-Auswahl herein -- was ``property_mode`` bedeutet, ist seine Sache; wie
eine Signatur aussieht, ist die der Bibliothek. Warum vorberechnet statt
Praedikat-Funktionen und warum das fachlich zulaessig ist, steht dort im
Modul-Docstring.

**Verdikt:** ``nx.is_isomorphic`` auf den Arbeitskopien. Richtung *und*
Kantenvielfachheit zaehlen dabei automatisch als Topologie, ohne Sonderfall
hier -- aber aus zwei verschiedenen Gruenden, die man nicht verwechseln sollte:

* Die Richtung entscheidet die *Matcher-Wahl*: ``nx.is_isomorphic`` nimmt den
  ``DiGraphMatcher``, wenn beide Graphen gerichtet sind, sonst den
  ``GraphMatcher``. Die Graphklasse jenseits von gerichtet/ungerichtet spielt
  dabei keine Rolle -- fuer einen ``MultiGraph`` faellt dieselbe Wahl wie fuer
  einen ``Graph``.
* Die Vielfachheit entscheidet der Matcher *intern*: ``syntactic_feasibility``
  vergleicht je Knotenpaar ``number_of_edges``, und das ist auf einem
  ``MultiGraph`` die Zahl der Parallelkanten. Eine reflexive Beziehung ist
  deshalb nicht isomorph zur einfachen, auch wenn beide dieselben Knoten
  tragen, und zwar schon ohne ``edge_match``.

Unter ``MultiGraph`` reicht der Matcher dem ``edge_match`` allerdings **alle**
Parallelkanten eines Knotenpaars auf einmal, als ``{key: attrdict}`` statt eines
einzelnen Attribut-dicts. ``signatur_gleich`` vergleicht darum die sortierte
**Multimenge** der ``sig``-Werte beider Seiten -- ein Mengenvergleich wuerde
zwei property-identische Parallelkanten auf eine einebnen und genau den
Unterschied verlieren, um den es geht. Das ``node_match`` der Probe bleibt davon
unberuehrt; Knoten haben keine Vielfachheit. Fuer die verankerte Probe (unten)
gilt beides genauso -- sie benennt ihren Matcher nur selbst, statt ihn
``nx.is_isomorphic`` waehlen zu lassen.

**Korrespondenz:** pro Kandidatenpaar ``(r, s)`` eine *verankerte* Probe --
``structure.probe.probe``, aufgerufen mit dem einen Anker ``{r: s}``. Beide
Knoten bekommen kurzzeitig ein ``anchor``-Attribut, das ``node_match``
mitvergleicht; damit ist ``r`` nur noch auf ``s`` abbildbar und ``s`` nur noch
von ``r`` erreichbar. Ein ``GraphMatcher``-Lauf beantwortet dann exakt:
"existiert ein vollstaendiger Isomorphismus mit r ↦ s?". Ein Paar geht nur dann
in ``structural_map``, wenn ``r`` unter allen zulaessigen Isomorphismen nur auf
``s`` abgebildet werden kann -- alles andere bleibt mehrdeutig und wird
*ausgewiesen, nicht geraten*.

Verankert statt Enumeration, weil alle Isomorphismen aufzuzaehlen im
Symmetriefall faktoriell ist; die verankerte Probe beantwortet dieselbe Frage
pro Paar in einem VF2-Lauf.

**WL nur als Vorfilter.** Isomorphismen erhalten WL-Farben, Farbgleichheit ist
also eine *notwendige* Bedingung -- der Filter kann kein moegliches Paar
verwerfen. Er ist nie die Quelle einer Korrespondenz (``design.md`` §6.1).

Warum dieser Step ``results`` nicht liest
-----------------------------------------
``isomorph`` produziert **Evidenz**; die Zuordnung entscheidet ``mapping``, und
zwar dort einmal und mit allen drei Quellen (``normalize``, ``isomorph``,
``semantic``) nebeneinander. Frueher loeste eine Resolver-Kaskade in diesem Step
strukturelle Indifferenz selbst auf, indem sie ``results["normalize"]`` las --
eine zweite Entscheidungsinstanz, eine Stufe zu frueh und mit unvollstaendiger
Evidenz. Sie ist entfallen (``design.md`` §19).

Der tragende Grund ist nicht Aufraeumen, sondern Symmetrie: ein semantischer
Matcher liefert Scores und Schwellwerte, ``isomorph`` kennt aber nur *bewiesen*
und *nicht bewiesen*. Duerfte ``normalize`` als einzige der drei Quellen hier
hinein, beantwortete dieselbe Frage -- "welcher der zulaessigen Partner ist
gemeint?" -- an zwei Orten mit unterschiedlicher Evidenzlage.

Was dieser Step stattdessen liefert, kann sonst niemand liefern: welche Paare
die Struktur **erzwingt**, und welche Knoten strukturell frei gegeneinander
austauschbar sind (``structural_ambiguous`` mit ``group``). Genau dieser
Freiheitsgrad ist das, was ``mapping`` mit Labels und Semantik fuellen darf.

Pure ``compute(ref, sub, *, schema, ...) -> IsomorphResult``. Die Eingabegraphen
werden nicht mutiert.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Iterable, Optional

import networkx as nx

from ...errors import GraphInputError
from ...schemata.model import DomainSchema
from ...schemata.props import (declared_edge_properties,
                               declared_node_properties)
from ...structure.probe import SIG, probe, signatur_gleich, signatur_kopie
from ..base import StepResult

#: Die drei Property-Modi. Namen sind Teil des oeffentlichen Config-Vertrags.
#: Sie heissen ``property_mode`` und nicht ``profile``, weil ``profile`` im
#: selben Vertrag schon das Normalisierungsprofil bezeichnet -- und weil der
#: Name jetzt sagt, worueber er entscheidet: ``none`` schaltet die *Properties*
#: ab, nicht die Struktur.
PROPERTY_MODE_NONE = "none"
PROPERTY_MODE_SCHEMA = "schema"
PROPERTY_MODE_CUSTOM = "custom"
PROPERTY_MODES = (PROPERTY_MODE_NONE, PROPERTY_MODE_SCHEMA, PROPERTY_MODE_CUSTOM)

#: Vorgabe. Bewusst der property-aware Modus -- siehe ``design.md`` §18 (E1):
#: ``isomorph.passed`` mit ``config: {}`` ist heute das Kuratierungs-Gate nach
#: ``data/07-final``. Ein Topologie-Default wuerde dieses Gate still aufweichen,
#: und kein Test wuerde rot, weil ein schwaecheres Kriterium nie einen Test
#: bricht. ``none`` ist die fachlich interessantere Stufe -- aber opt-in.
DEFAULT_PROPERTY_MODE = PROPERTY_MODE_SCHEMA

#: Wie weit die Korrespondenz sondiert wird.
#:
#: ``exact``    ohne Schranke. Jede Symmetriegruppe wird vollstaendig geprueft,
#:              die ausgewiesenen Kandidaten sind also **bewiesen moeglich**.
#: ``bounded``  mit ``max_probes`` als Worst-Case-Sicherung. Reicht das Budget
#:              fuer eine Gruppe nicht, bleibt sie ungeprueft und wird als
#:              solche markiert -- der Lauf raet nicht und bricht nicht ab.
CORRESPONDENCE_EXACT = "exact"
CORRESPONDENCE_BOUNDED = "bounded"
CORRESPONDENCE_MODES = (CORRESPONDENCE_EXACT, CORRESPONDENCE_BOUNDED)

#: Vorgabe. ``exact``, weil bei ERD-Groessenordnung (~20-60 Knoten) und den
#: ueblichen kleinen Symmetriegruppen der reale Verbrauch weit unter jeder
#: sinnvollen Schranke liegt -- und weil nur dann "diese Kandidaten sind
#: moeglich" auch wirklich heisst, was es sagt. Hochsymmetrische Graphen sind
#: der Grund, dass es ``bounded`` ueberhaupt gibt; sie sind hier nicht der
#: Regelfall, also ist die Schranke opt-in.
DEFAULT_CORRESPONDENCE_MODE = CORRESPONDENCE_EXACT

#: Vorschlagswert fuer ``max_probes`` im Modus ``bounded`` -- **kein** Default.
#: Wer ``bounded`` waehlt, nennt seine Schranke selbst; eine stille Vorgabe
#: waere eine Zahl, die niemand bewusst gesetzt hat und die trotzdem darueber
#: entscheidet, welche Gruppen ungeprueft bleiben.
SUGGESTED_MAX_PROBES = 2000

#: Status eines Ambiguitaets-Eintrags. Die Unterscheidung ist der Kern der
#: Ehrlichkeit dieses Steps: ohne sie sehen ungeprueft zurueckgegebene
#: Kandidaten genauso aus wie bewiesene.
STATUS_PROVEN = "proven"
STATUS_UNPROBED = "unprobed_due_to_budget"

@dataclass
class IsomorphResult(StepResult):
    """Korrespondenz-Sprache statt Diff-Sprache (``design.md`` §9).

    Das Praefix ``structural_`` ist kein Fuellwort. Im Zielbild liefern drei
    Module Evidenz an ``mapping``; der Name sagt, welche Sorte hier liegt --
    reproduzierbar aus Property-Modus und Graphen, ohne jede weitere Quelle.

    Kein ``node_map``/``ambiguous``/``resolver_summary`` mehr: das waren die
    Felder der Resolver-Kaskade, und ohne sie waren sie exakt Kopien von
    ``structural_map``/``structural_ambiguous`` mit konstantem
    ``via="structure"``. Ein Feld, das nur eine Kopie eines anderen ist, ist
    ein Feld, das irgendwann auseinanderlaeuft.

    Kein ``mismatches``: die alten ``missing_node``/``extra_node``/
    ``missing_edge``/``extra_edge``-Eintraege waren aus WL-Farbklassen
    abgeleitete Pseudo-Befunde und sind ersatzlos entfallen. Kein aktiver
    Consumer las sie; ein leeres Deprecated-Feld waere ein Vertrag, den
    niemand liest, den aber jeder kuenftige Leser erst als tot erkennen muss.
    """

    #: Der tatsaechlich verwendete Strukturbegriff -- aufgeloest, nicht als
    #: Preset-Name. ``property_mode: "custom"`` plus die beiden Listen
    #: reproduziert den Lauf, auch wenn sich die Bedeutung eines Presets
    #: spaeter aendert.
    resolved_config: dict = field(default_factory=dict)
    #: ref nid -> sub nid, nur strukturell erzwungene Paare.
    structural_map: dict = field(default_factory=dict)
    #: [{"ref", "candidates", "group", "status"}] -- verbleibende strukturelle
    #: Indifferenz. ``status`` unterscheidet bewiesene Kandidaten von solchen,
    #: die das Budget nicht mehr pruefen konnte.
    structural_ambiguous: list = field(default_factory=list)
    #: Wurde jede Symmetriegruppe vollstaendig sondiert? ``None`` bei
    #: ``passed=False`` -- dann wurde gar keine Korrespondenz berechnet, und
    #: ``True`` waere eine Aussage ueber etwas, das es nicht gibt. Dasselbe
    #: "None heisst kein Urteil" wie bei ``NormalizeResult.passed``.
    correspondence_complete: Optional[bool] = None
    #: kurze methodische Hinweise.
    messages: list = field(default_factory=list)


# --------------------------------------------------------------------------- #
# Property-Modus -> effektive Auswahl
# --------------------------------------------------------------------------- #

def _resolve_selection(
    schema: DomainSchema,
    property_mode: str,
    node_properties: Optional[Iterable[str]],
    edge_properties: Optional[Iterable[str]],
) -> tuple[frozenset, frozenset]:
    """Property-Modus -> (aktive Node-Properties, aktive Edge-Properties).

    Unbekannte Namen im ``custom``-Modus sind ein harter Fehler. Ein Tippfehler
    in einer Ablation wuerde sonst still eine Property aus dem Vergleich nehmen
    und die Eval-Zahl unbemerkt verfaelschen -- und weil ein schwaecherer
    Vergleich nie einen Test bricht, faellt das nirgends auf.
    """
    if property_mode == PROPERTY_MODE_NONE:
        return frozenset(), frozenset()

    if property_mode == PROPERTY_MODE_SCHEMA:
        return (frozenset(declared_node_properties(schema)),
                frozenset(declared_edge_properties(schema)))

    if property_mode != PROPERTY_MODE_CUSTOM:
        raise GraphInputError(
            f"isomorph: unbekannter property_mode {property_mode!r}. "
            f"Erlaubt: {', '.join(PROPERTY_MODES)}."
        )

    node_sel = frozenset(node_properties or ())
    edge_sel = frozenset(edge_properties or ())
    unknown_nodes = sorted(node_sel - declared_node_properties(schema))
    unknown_edges = sorted(edge_sel - declared_edge_properties(schema))
    if unknown_nodes or unknown_edges:
        teile = []
        if unknown_nodes:
            teile.append(
                f"node_properties {unknown_nodes} -- bekannt: "
                f"{sorted(declared_node_properties(schema))}"
            )
        if unknown_edges:
            teile.append(
                f"edge_properties {unknown_edges} -- bekannt: "
                f"{sorted(declared_edge_properties(schema))}"
            )
        raise GraphInputError(
            f"isomorph: unbekannte Property-Namen fuer Notation "
            f"{schema.name!r}: " + "; ".join(teile)
        )
    return node_sel, edge_sel


def _resolve_budget(correspondence_mode: str,
                    max_probes: Optional[int]) -> Optional[int]:
    """Modus + Schranke -> Probenbudget, wobei ``None`` "unbegrenzt" heisst.

    Die beiden Kombinationsfehler knallen hier ein zweites Mal, obwohl die
    Config sie schon abweist: ``compute`` soll ohne das Config-Modell aufrufbar
    bleiben (Tests, Notebooks, kuenftige Aufrufer), und die gefaehrlichere der
    beiden Richtungen -- ``max_probes`` neben ``exact`` -- waere sonst still.
    Sie saehe aus wie eine gesetzte Schranke und waere keine.
    """
    if correspondence_mode == CORRESPONDENCE_EXACT:
        if max_probes is not None:
            raise GraphInputError(
                f"isomorph: correspondence_mode='exact' sondiert ohne "
                f"Schranke, max_probes={max_probes!r} waere wirkungslos. Wer "
                f"eine Schranke will, nimmt correspondence_mode='bounded'."
            )
        return None

    if correspondence_mode != CORRESPONDENCE_BOUNDED:
        raise GraphInputError(
            f"isomorph: unbekannter correspondence_mode "
            f"{correspondence_mode!r}. Erlaubt: "
            f"{', '.join(CORRESPONDENCE_MODES)}."
        )

    if max_probes is None:
        raise GraphInputError(
            f"isomorph: correspondence_mode='bounded' verlangt max_probes. "
            f"Ohne Schranke waere der Modus identisch zu 'exact', nur ohne "
            f"dessen Zusage der Vollstaendigkeit. Vorschlag: "
            f"{SUGGESTED_MAX_PROBES}."
        )
    if max_probes < 0:
        raise GraphInputError(
            f"isomorph: max_probes={max_probes!r} ist negativ."
        )
    return max_probes


# --------------------------------------------------------------------------- #
# WL-Vorfilter -- profilkonsistent, darum lokal
# --------------------------------------------------------------------------- #

def _neighbour_sig(g: nx.Graph, nid, color: dict, tag: str):
    """Sortiertes Multiset der Nachbarschaft: (Nachbarfarbe, Kantensignatur).

    Bei gerichteten Graphen getrennt nach aus- und eingehend, sonst ginge die
    Richtung im Vorfilter verloren und er waere unnoetig grob.

    Iteriert wird ueber Kanten, nicht ueber Nachbarn: unter ``MultiGraph``
    liefert ``neighbors`` jeden Nachbarn genau einmal, egal ueber wie viele
    Parallelkanten er haengt. Der Vorfilter saehe eine reflexive Beziehung dann
    wie eine einfache -- was ihn nicht falsch, aber unnoetig grob machte, und
    was schlimmer ist: die Farben waeren nicht mehr die des Modus, den
    ``signatur_gleich`` als Multimenge vergleicht.
    """
    if g.is_directed():
        return (
            tuple(sorted((color[(tag, n)], d[SIG])
                         for _u, n, d in g.out_edges(nid, data=True))),
            tuple(sorted((color[(tag, n)], d[SIG])
                         for n, _v, d in g.in_edges(nid, data=True))),
        )
    return tuple(sorted((color[(tag, n)], d[SIG])
                        for _u, n, d in g.edges(nid, data=True)))


def _prefilter_colors(ref_w: nx.Graph, sub_w: nx.Graph) -> tuple[dict, dict]:
    """Gemeinsame WL-Verfeinerung ueber beide Arbeitskopien.

    Warum nicht ``structure.coloring.wl_refine``: der Helfer faerbt fest nach Typ +
    *allen* Schema-Properties, also nach dem Begriff von ``property_mode='schema'``.
    Unter ``'none'`` waere diese Faerbung **feiner** als der Modus --
    zwei Knoten mit verschiedenem ``key`` bekaemen verschiedene Farben, obwohl
    der Modus sie aufeinander abbilden darf. Ein Vorfilter, der ein moegliches
    Paar verwirft, ist kein Vorfilter, sondern ein Fehler. Hier faerbt darum
    genau das, was der Modus auch vergleicht: die vorberechneten Signaturen.

    Damit bleibt die Schutzeigenschaft erhalten: ein Isomorphismus unter diesem
    Modus erhaelt Signaturen und Nachbarschaft, also auch diese Farbe. Gleiche
    Farbe ist eine **notwendige** Bedingung fuer ein Paar -- nie eine
    hinreichende, und nie eine Korrespondenzquelle.
    """
    color: dict = {}
    for tag, g in (("r", ref_w), ("s", sub_w)):
        for nid in g.nodes:
            color[(tag, nid)] = g.nodes[nid][SIG]

    max_iter = max(len(ref_w), len(sub_w), 1) + 1
    prev_classes = len(set(color.values()))
    for _ in range(max_iter):
        new_color: dict = {}
        for tag, g in (("r", ref_w), ("s", sub_w)):
            for nid in g.nodes:
                new_color[(tag, nid)] = (color[(tag, nid)],
                                         _neighbour_sig(g, nid, color, tag))
        classes = len(set(new_color.values()))
        color = new_color
        if classes == prev_classes:
            break
        prev_classes = classes

    return ({nid: color[("r", nid)] for nid in ref_w.nodes},
            {nid: color[("s", nid)] for nid in sub_w.nodes})


def _correspondence(ref_w: nx.Graph, sub_w: nx.Graph, *,
                    budget: Optional[int], dev: bool, trace: list):
    """Strukturell erzwungene Paare und echte Indifferenz.

    Liefert ``(forced, candidates, unprobed, messages)``; ``unprobed`` ist die
    Menge der Referenzknoten, deren Gruppe am Budget haengen blieb.

    ``budget=None`` heisst unbegrenzt (Modus ``exact``) -- dann ist ``unprobed``
    per Konstruktion leer und jeder ausgewiesene Kandidat ist bewiesen.

    Vorgehen je Vorfilter-Klasse:

    * Genau ein Knoten je Seite -> das Paar ist erzwungen, ohne Probe. Jeder
      Isomorphismus erhaelt die Farbe, also bleibt fuer diesen Referenzknoten
      genau dieser eine Partner uebrig.
    * Mehrere -> jedes Paar der Klasse wird verankert geprueft. Bleibt fuer
      einen Referenzknoten genau ein moeglicher Partner, ist er erzwungen;
      sonst bleibt die Mehrdeutigkeit stehen.

    Zwei ergebnisneutrale Beschleuniger: der Vorfilter (Farbgleichheit ist
    notwendig, kann also kein Paar verlieren) und ein Cache -- jede erfolgreiche
    Probe liefert eine vollstaendige Isomorphismus-Zeile, und *alle* Paare darin
    sind damit als moeglich bewiesen. Der Cache markiert nur bewiesene Paare;
    jedes nicht gecachte Paar wird weiter explizit geprueft. Die Ergebnismenge
    ist also exakt ``{(r,s) : es gibt einen Isomorphismus mit r -> s}``,
    unabhaengig von der Probe-Reihenfolge.
    """
    wl_ref, wl_sub = _prefilter_colors(ref_w, sub_w)
    by_ref: dict = defaultdict(list)
    by_sub: dict = defaultdict(list)
    for nid, c in wl_ref.items():
        by_ref[c].append(nid)
    for nid, c in wl_sub.items():
        by_sub[c].append(nid)

    # Die Reihenfolge teilt ausschliesslich das Budget zu und entscheidet nie
    # eine Paarung -- die Ergebnismenge einer Gruppe haengt nicht davon ab,
    # wann sie an die Reihe kommt. Kleine Gruppen zuerst, damit ein knappes
    # Budget moeglichst viele Gruppen klaert statt einer grossen. Unter ``exact``
    # ist die Sortierung ergebnisneutral und haelt nur den ``trace`` stabil.
    gruppen = sorted(
        ((sorted(R, key=str), sorted(by_sub.get(c, []), key=str))
         for c, R in by_ref.items()),
        key=lambda g: (len(g[0]), tuple(str(n) for n in g[0])),
    )

    forced: dict = {}
    candidates: dict = {}
    unprobed: set = set()
    messages: list = []
    moeglich: set = set()
    uebrig = budget          # None == unbegrenzt
    verbraucht_gesamt = 0

    for R, S in gruppen:
        if len(R) == 1 and len(S) == 1:
            forced[R[0]] = S[0]
            continue

        noetig = len(R) * len(S)
        if uebrig is not None and noetig > uebrig:
            # "Weiss ich nicht" ist eine gueltige Aussage; ein geratenes Paar
            # oder ein abgebrochener Lauf nicht. Diese Kandidaten sind aber
            # ausdruecklich NICHT bewiesen -- ``unprobed`` traegt genau das
            # bis in die Ausgabe.
            for r in R:
                candidates[r] = list(S)
                unprobed.add(r)
            messages.append(
                f"Sondierungs-Budget erschoepft: Gruppe mit {len(R)} Referenz- "
                f"und {len(S)} Einsendungs-Knoten braeuchte bis zu {noetig} "
                f"Proben, {uebrig} sind uebrig -- die Gruppe bleibt "
                f"vollstaendig mehrdeutig und ungeprueft "
                f"({STATUS_UNPROBED})."
            )
            if dev:
                trace.append({
                    "event": "isomorph-budget-exceeded",
                    "refs": list(R), "candidates": list(S),
                    "needed": noetig, "remaining": uebrig,
                })
            continue

        verbraucht = 0
        for r in R:
            for s in S:
                if (r, s) in moeglich:
                    continue
                verbraucht += 1
                zeile = probe(ref_w, sub_w, {r: s})
                if zeile is not None:
                    moeglich.update(zeile.items())
        verbraucht_gesamt += verbraucht
        if uebrig is not None:
            uebrig -= verbraucht

        for r in R:
            offen = [s for s in S if (r, s) in moeglich]
            if len(offen) == 1:
                forced[r] = offen[0]
            else:
                candidates[r] = offen

    if dev:
        trace.append({
            "event": "isomorph-probes",
            "used": verbraucht_gesamt, "budget": budget,
        })
    return forced, candidates, unprobed, messages


def _ambiguity_groups(candidates: dict) -> dict:
    """Referenzknoten -> Index seiner Symmetriegruppe.

    Gruppe heisst: Zusammenhangskomponente der Kandidatenrelation. Zwei
    Referenzknoten, die sich einen moeglichen Partner teilen, sind nicht
    unabhaengig voneinander mehrdeutig -- sie bilden **eine** Symmetrie, und
    genau so gehoert das ausgewiesen (``design.md`` §6.3).
    """
    b = nx.Graph()
    for r, cands in candidates.items():
        b.add_node(("r", r))
        for s in cands:
            b.add_edge(("r", r), ("s", s))

    komponenten = sorted(nx.connected_components(b),
                         key=lambda comp: sorted(str(n) for n in comp))
    group_of: dict = {}
    for i, comp in enumerate(komponenten):
        for kind, nid in comp:
            if kind == "r":
                group_of[nid] = i
    return group_of


def _ambiguous_records(candidates: dict, group_of: dict,
                       unprobed: set) -> list:
    """Deterministisch sortierte Ausgabeform der Indifferenz.

    Form wie ``mapping.ambiguous`` (``{"ref", "candidates"}``), plus die
    Gruppenzugehoerigkeit und den Status. Innerhalb einer Gruppe entsteht
    dadurch **keine** 1:1-Reihenfolge -- die Sortierung ist Serialisierung,
    keine Zuordnung.

    ``status`` trennt zwei Aussagen, die ohne ihn identisch aussehen:

    ``proven``   diese Kandidaten sind bewiesen moeglich, und es fehlt keiner.
    ``unprobed_due_to_budget``
                 ich habe nicht geprueft, welche davon moeglich sind. Die Liste
                 ist die *Obermenge* aus dem WL-Vorfilter, kein Befund.
    """
    return [
        {
            "ref": r,
            "candidates": list(candidates[r]),
            "group": group_of[r],
            "status": STATUS_UNPROBED if r in unprobed else STATUS_PROVEN,
        }
        for r in sorted(candidates, key=str)
    ]


# --------------------------------------------------------------------------- #
# compute
# --------------------------------------------------------------------------- #

def _method_note(property_mode: str, correspondence_mode: str) -> str:
    return (
        f"Verfahren: typisierte Graphisomorphie ohne Labels, property_mode "
        f"{property_mode!r}. Verdikt ueber networkx-VF2 auf "
        f"Signatur-Arbeitskopien; Korrespondenz ueber verankerte "
        f"Isomorphie-Proben ({correspondence_mode}). Weisfeiler-Lehman dient "
        f"nur als Vorfilter, nie als Korrespondenzquelle."
    )


def compute(ref: nx.Graph, sub: nx.Graph, *, schema: DomainSchema,
            property_mode: str = DEFAULT_PROPERTY_MODE,
            node_properties: Optional[list[str]] = None,
            edge_properties: Optional[list[str]] = None,
            correspondence_mode: str = DEFAULT_CORRESPONDENCE_MODE,
            max_probes: Optional[int] = None,
            dev: bool = False) -> IsomorphResult:
    """Verdikt und Korrespondenz unter dem gewaehlten Strukturbegriff.

    ``node_properties``/``edge_properties`` gelten nur fuer
    ``property_mode="custom"`` und werden gegen das ``DomainSchema`` validiert.

    ``max_probes`` gilt nur fuer ``correspondence_mode="bounded"``; unter
    ``exact`` wird ohne Schranke sondiert und ``correspondence_complete`` ist
    immer ``True``.

    Kein ``results``-Parameter: dieser Step liest keine fremden Ergebnisse.
    Warum, steht im Modul-Docstring.

    Richtung der Korrespondenz ueberall: **reference -> submission**.
    """
    node_sel, edge_sel = _resolve_selection(
        schema, property_mode, node_properties, edge_properties)
    budget = _resolve_budget(correspondence_mode, max_probes)

    resolved_config: dict[str, Any] = {
        "property_mode": property_mode,
        "node_properties": sorted(node_sel),
        "edge_properties": sorted(edge_sel),
        # Die beiden Invarianten explizit im Ergebnis, damit ein Eval-Lauf sie
        # nicht aus dem Modulwissen rekonstruieren muss.
        "node_type_matched": True,
        "labels_matched": False,
        "correspondence_mode": correspondence_mode,
        "max_probes": max_probes,
    }

    trace: list = []
    if dev:
        trace.append({
            "event": "isomorph-config",
            "property_mode": property_mode,
            "node_properties": sorted(node_sel),
            "edge_properties": sorted(edge_sel),
            "correspondence_mode": correspondence_mode,
            "max_probes": max_probes,
        })

    ref_w = signatur_kopie(ref, schema,
                           node_properties=node_sel, edge_properties=edge_sel)
    sub_w = signatur_kopie(sub, schema,
                           node_properties=node_sel, edge_properties=edge_sel)

    passed = nx.is_isomorphic(ref_w, sub_w,
                              node_match=signatur_gleich,
                              edge_match=signatur_gleich)

    if not passed:
        # Kein Pseudo-Diff. Aus lokalen Strukturklassen abgeleitete Missing-/
        # Extra-Befunde sahen praezise aus und waren es nie; Teilzuordnungen
        # fuer nicht-isomorphe Graphen sind Sache von ``mapping``.
        return IsomorphResult(
            passed=False,
            resolved_config=resolved_config,
            # ``correspondence_complete`` bleibt ``None``: es wurde keine
            # Korrespondenz berechnet, also gibt es auch nichts, das
            # vollstaendig oder unvollstaendig sein koennte.
            correspondence_complete=None,
            messages=[
                _method_note(property_mode, correspondence_mode),
                f"Nicht isomorph unter property_mode {property_mode!r} -- daher "
                f"keine Korrespondenz und kein struktureller Diff. "
                f"Teilzuordnungen und Fehlerdiagnose sind Sache von 'mapping' "
                f"bzw. GED.",
            ],
            trace=trace,
        )

    forced, candidates, unprobed, budget_messages = _correspondence(
        ref_w, sub_w, budget=budget, dev=dev, trace=trace)

    structural_map = {r: forced[r] for r in sorted(forced, key=str)}
    group_of = _ambiguity_groups(candidates)
    structural_ambiguous = _ambiguous_records(candidates, group_of, unprobed)

    messages = [_method_note(property_mode, correspondence_mode),
                *budget_messages]
    if candidates:
        messages.append(
            f"{len(candidates)} Referenzknoten bleiben strukturell mehrdeutig "
            f"in {len(set(group_of.values()))} Symmetriegruppe(n) -- "
            f"ausgewiesen, nicht geraten. Welcher Partner gemeint ist, "
            f"entscheidet 'mapping' anhand von Labels und Semantik."
        )

    return IsomorphResult(
        passed=True,
        resolved_config=resolved_config,
        structural_map=structural_map,
        structural_ambiguous=structural_ambiguous,
        correspondence_complete=not unprobed,
        messages=messages,
        trace=trace,
    )
