"""Die verankerte Isomorphie-Probe -- der Beweis, den WL nicht fuehren kann.

``coloring.wl_refine`` liefert eine **notwendige** Bedingung: nur gleichfarbige
Knoten koennen aufeinander abgebildet werden. Hinreichend ist sie nicht. Diese
Datei traegt die Gegenseite -- die Frage, ob ein Paar unter den bereits
feststehenden Ankern der einzig moegliche Partner ist, und zwar beantwortet
durch einen tatsaechlichen VF2-Lauf statt durch eine Farbgleichheit.

Sie lag privat als ``_probe`` in ``isomorph/compute.py`` und ist hierher gezogen,
weil ``mapping`` sie fuer Zelle ``N4-K3`` braucht (``mapping/DESIGN_mapping.md``
Abschnitt 13, Phase 0). Zweimal dieselbe Probe waere zweimal dieselbe Frage mit
moeglicherweise auseinanderlaufenden Antworten -- genau der Defekt, den
``isomorph`` mit dem Ausbau seiner Resolver-Kaskade schon einmal beseitigt hat.

Arbeitskopien mit vorberechneten Signaturen
-------------------------------------------
Die Probe rechnet nicht auf den Eingabegraphen, sondern auf Kopien, deren Knoten
und Kanten nur noch ein ``sig``-Attribut tragen: ein kanonisches, hashbares,
deterministisch sortierbares Tupel mit genau dem, was der Vergleich
beruecksichtigt. Das Match-Praedikat ist danach ein ``==``.

Warum vorberechnet statt Praedikat-Funktionen: ``nx.is_isomorphic`` reicht dem
``edge_match`` nur die Kanten-Attributdicts (unter ``MultiGraph`` gleich alle
Parallelkanten des Paars) -- **nicht** die Endpunkt-Typen. Beim Vorberechnen
steht der Endpunkt-Typ zur Verfuegung, also kann ``edge_props_for_pair`` benutzt
werden statt der schemaweiten Tabelle, die jeder Kante jede Edge-Property
anhaengt, auch eine, die ihr Typpaar gar nicht tragen kann.

Dass das fachlich zulaessig ist, haengt an einem Detail: ``node_match`` erzwingt
Typgleichheit, also haben korrespondierende Kanten unter *jeder* zulaessigen
Abbildung dasselbe Endpunkt-Typpaar und damit dieselbe Spec-Menge. Eine
typpaar-abhaengige Kantensignatur kann darum nie zwei Kanten unterschiedlich
beschreiben, die eine Abbildung aufeinander legen will.

Die Eingabegraphen werden nie mutiert.

Grenze des Verfahrens -- offener Punkt fuer Phase 5
---------------------------------------------------
``erzwungen`` fragt nach einem **vollstaendigen** Isomorphismus. Fehlt in der
Einsendung ein einziger Knoten, existiert keiner, und die Funktion liefert ``{}``
-- also genau in dem Fall nichts, der den Regelfall einer fehlerhaften Einsendung
ausmacht. ``mapping/DESIGN_mapping.md`` Abschnitt 9 sagt, ``N4-K3`` rechne "die
Probe selbst und auf dem Rest"; was "auf dem Rest" strukturell heisst (induzierter
Teilgraph? Monomorphismus? Nachbarschaftsradius?), steht dort nicht und ist hier
bewusst nicht erfunden worden. Das entscheidet Phase 5 mit einer Messung.
``tests/unit/structure/test_probe.py`` haelt die Grenze als Test fest, damit sie
niemand uebersieht.
"""
from __future__ import annotations

from typing import Iterable, Optional

import networkx as nx

from ..schemata.model import DomainSchema
from ..schemata.props import (_norm, canonical, declared_edge_properties,
                              declared_node_properties, edge_props_for_pair,
                              node_type)

#: Attributname der vorberechneten Signatur auf einer Arbeitskopie.
#: Oeffentlich, weil ``isomorph`` seinen eigenen WL-Vorfilter ueber genau diese
#: Signaturen faerbt -- profilkonsistent und darum dort und nicht hier, siehe
#: ``src/structure/DESIGN.md``.
SIG = "sig"

#: Attributname der Verankerung. Kollisionsfrei, weil die Kopien die
#: Original-Attribute gar nicht erst uebernehmen.
_ANCHOR = "anchor"


# --------------------------------------------------------------------------- #
# Arbeitskopien
# --------------------------------------------------------------------------- #

def _node_sig(d: dict, schema: DomainSchema, selected: frozenset):
    """Knotensignatur: Typ + die ausgewaehlten Properties.

    Der Typ steht immer drin und ist nicht abschaltbar -- ein Entity darf nie
    auf ein Attribute abgebildet werden, egal welche Auswahl laeuft. Das Label
    steht nie drin.
    """
    t = node_type(d)
    spec = schema.node_types.get(t)
    if spec is None or not selected:
        return (t, ())
    # ``sorted`` ueber die Property-Namen: die sind eindeutig, der Vergleich
    # erreicht die Werte also nie. Ein Wertvergleich waere hier gefaehrlich --
    # ``_norm`` liefert frozensets, die untereinander nur halbgeordnet sind.
    return (t, tuple(
        (p, canonical(_norm(d.get(p, ps.default), schema, ps)))
        for p, ps in sorted(spec.properties.items()) if p in selected
    ))


def _edge_sig(g: nx.Graph, u, v, d: dict, schema: DomainSchema, selected: frozenset):
    """Kantensignatur: die ausgewaehlten Properties ihres Typpaars.

    Der Endpunkt-Typ selbst geht NICHT ein -- den erzwingt schon ``node_match``.
    Bei leerer Auswahl wird die Property-Tabelle gar nicht erst angefasst.

    ``d`` kommt vom Aufrufer statt aus ``g.edges[u, v]``: unter ``MultiGraph``
    ist "die Kante zwischen u und v" nicht eindeutig, und der Indexzugriff
    verlangt dort ein Tripel.
    """
    if not selected:
        return ()
    tu, tv = node_type(g.nodes[u]), node_type(g.nodes[v])
    props = edge_props_for_pair(tu, tv, d, schema)
    return tuple((p, canonical(val))
                 for p, val in sorted(props.items()) if p in selected)


def signatur_kopie(g: nx.Graph, schema: DomainSchema, *,
                   node_properties: Optional[Iterable[str]] = None,
                   edge_properties: Optional[Iterable[str]] = None) -> nx.Graph:
    """Kopie gleicher Graphklasse, die nur noch Signaturen traegt.

    ``node_properties``/``edge_properties`` waehlen aus, was in die Signatur
    eingeht. ``None`` heisst **alles, was das Schema deklariert** -- der
    Strukturbegriff, den auch ``coloring.wl_refine`` faerbt. Eine leere Menge
    heisst *keine Properties*, nicht *keine Struktur*: Knotentyp und Topologie
    bleiben in jedem Fall im Pfad.

    Zwei Gruende fuer die Kopie: die Eingabegraphen duerfen nicht mutiert werden,
    und die verankerte Probe braucht ein temporaeres Attribut. Eine Kopie pro
    Lauf ist bei ERD-Groessenordnung irrelevant teuer und macht die Regel
    unverletzbar statt nur zugesagt.

    Unter ``MultiGraph`` wird mit ``keys`` iteriert und die Kopie mit demselben
    key angelegt. ``g.edges()`` ohne ``keys`` liefert dort dasselbe Knotenpaar
    einmal je Parallelkante -- ohne den key waere pro Paar nicht entscheidbar,
    welche Kante gerade dran ist, und die Signaturen wuerden reihum derselben
    Kante zugeordnet.
    """
    node_sel = (frozenset(declared_node_properties(schema))
                if node_properties is None else frozenset(node_properties))
    edge_sel = (frozenset(declared_edge_properties(schema))
                if edge_properties is None else frozenset(edge_properties))

    w = g.__class__()
    for nid, d in g.nodes(data=True):
        w.add_node(nid, **{SIG: _node_sig(d, schema, node_sel)})
    if g.is_multigraph():
        for u, v, k, d in g.edges(keys=True, data=True):
            w.add_edge(u, v, key=k, **{SIG: _edge_sig(g, u, v, d, schema, edge_sel)})
    else:
        for u, v, d in g.edges(data=True):
            w.add_edge(u, v, **{SIG: _edge_sig(g, u, v, d, schema, edge_sel)})
    return w


# --------------------------------------------------------------------------- #
# Match-Praedikate
# --------------------------------------------------------------------------- #

def signatur_gleich(a: dict, b: dict) -> bool:
    """``edge_match``/``node_match``-Praedikat ueber die vorberechnete Signatur.

    Zwei Aufrufformen, weil networkx zwei verschiedene Dinge hereinreicht:

    * einfacher Graph -- das Attribut-dict der einen Kante, also mit ``SIG``
      als Schluessel;
    * ``MultiGraph`` -- **alle** Parallelkanten des Knotenpaars auf einmal, als
      ``{key: attrdict}``.

    Im zweiten Fall ist die richtige Frage nicht "haben diese beiden Kanten
    dieselbe Signatur", sondern "tragen beide Paare dieselbe *Multimenge* von
    Signaturen". Nur so zaehlt die Multiplizitaet mit: eine Referenz mit zwei
    Kanten ``1`` und ``n`` ist nicht isomorph zu einer Einsendung mit nur einer
    Kante ``1``, und zwei Kanten ``1``/``n`` sind nicht dasselbe wie zweimal
    ``1``.

    Die Unterscheidung laeuft ueber die Anwesenheit von ``SIG``: die
    Arbeitskopien tragen ausschliesslich dieses eine Attribut, ein Kanten-dict
    hat es also immer und ein ``{key: ...}``-Container nie (keys sind bei uns
    Integer).

    Sortierbar sind die Signaturen, weil ``_edge_sig`` sie ueber ``canonical``
    auf verschachtelte String-Tupel abbildet -- rohe ``frozenset``-Werte waeren
    nur halbgeordnet und ``sorted`` damit von der Eingabereihenfolge abhaengig.
    """
    if SIG in a:
        return a[SIG] == b[SIG]
    return (sorted(d[SIG] for d in a.values())
            == sorted(d[SIG] for d in b.values()))


def _sig_und_anker_gleich(a: dict, b: dict) -> bool:
    return a[SIG] == b[SIG] and a.get(_ANCHOR) == b.get(_ANCHOR)


def _matcher_cls(g: nx.Graph):
    """Die Matcher-Klasse zur Graphform, ausgeschrieben statt geraten.

    In networkx ist ``MultiGraphMatcher`` eine leere Unterklasse von
    ``GraphMatcher`` (``MultiDiGraphMatcher`` ebenso von ``DiGraphMatcher``), und
    die Vielfachheit steckt ohnehin im geteilten ``syntactic_feasibility``.
    ``nx.is_isomorphic`` waehlt darum auch fuer MultiGraphs den einfachen
    ``GraphMatcher`` -- korrekt, nur eben stumm. Hier steht die Klasse
    ausgeschrieben, damit an der Stelle lesbar ist, mit welcher Graphform
    gerechnet wird.
    """
    if g.is_multigraph():
        return (nx.algorithms.isomorphism.MultiDiGraphMatcher
                if g.is_directed()
                else nx.algorithms.isomorphism.MultiGraphMatcher)
    return (nx.algorithms.isomorphism.DiGraphMatcher if g.is_directed()
            else nx.algorithms.isomorphism.GraphMatcher)


# --------------------------------------------------------------------------- #
# Die Probe
# --------------------------------------------------------------------------- #

def probe(ref_w: nx.Graph, sub_w: nx.Graph, anker: dict) -> Optional[dict]:
    """Existiert ein vollstaendiger Isomorphismus, der ``anker`` respektiert?

    ``anker`` sind feststehende Paare ``ref nid -> sub nid``. Liefert die
    Abbildung des gefundenen Isomorphismus (ref -> sub) oder ``None``.

    Die Verankerung laeuft ueber ein temporaeres Attribut, das ``node_match``
    mitprueft. Jedes Ankerpaar bekommt sein **eigenes** Token -- den
    Referenzknoten selbst --, nicht ein gemeinsames ``True``: mit einem
    gemeinsamen Token waeren zwei Anker untereinander vertauschbar, und die
    Probe beantwortete eine schwaechere Frage als die gestellte. Bei genau einem
    Anker ist beides gleichbedeutend (``node_match`` vergleicht nur auf
    Gleichheit, alle uebrigen Knoten tragen ``None``).

    Zwei Anker auf denselben Einsendungsknoten liefern ``None`` statt eines
    Fehlers. Der Fall entsteht regelmaessig und nicht aus Versehen: ``erzwungen``
    probiert einen Kandidaten gegen einen Knoten, der schon vergeben ist. Zwei
    Referenzknoten auf einen Einsendungsknoten ist keine Abbildung, also kann kein
    Isomorphismus es erfuellen -- "nein" ist hier die richtige Antwort und nicht
    "so darfst du nicht fragen".

    Die Attribute werden im ``finally`` wieder entfernt, damit die naechste Probe
    eine saubere Kopie sieht. ``ref_w``/``sub_w`` sind Arbeitskopien aus
    ``signatur_kopie`` -- die Eingabegraphen sieht diese Funktion nie.
    """
    gesetzt_ref: list = []
    gesetzt_sub: list = []
    try:
        for r, s in anker.items():
            if r not in ref_w or s not in sub_w:
                return None
            if s in gesetzt_sub:
                return None
            ref_w.nodes[r][_ANCHOR] = r
            sub_w.nodes[s][_ANCHOR] = r
            gesetzt_ref.append(r)
            gesetzt_sub.append(s)
        gm = _matcher_cls(ref_w)(ref_w, sub_w,
                                 node_match=_sig_und_anker_gleich,
                                 edge_match=signatur_gleich)
        if not gm.is_isomorphic():
            return None
        return dict(gm.mapping)
    finally:
        # Je Knoten genau einmal: ``gesetzt_ref``/``gesetzt_sub`` halten nur, was
        # wirklich gestempelt wurde, und ein Knoten steht dank der
        # Doppelbelegungs-Sperre hoechstens einmal darin.
        for r in gesetzt_ref:
            del ref_w.nodes[r][_ANCHOR]
        for s in gesetzt_sub:
            del sub_w.nodes[s][_ANCHOR]


def erzwungen(ref: nx.Graph, sub: nx.Graph, *, schema: DomainSchema,
              anker: dict, kandidaten: dict) -> dict:
    """Welche Kandidatenpaare erzwingt die Struktur unter den gegebenen Ankern?

    ``anker``      bereits feststehende Paare ref nid -> sub nid.
    ``kandidaten`` offene Referenzknoten -> zulaessige Einsendungsknoten.

    Liefert ``{ref nid: sub nid}`` fuer jedes Paar, fuer das unter Beachtung der
    Anker kein anderer Partner moeglich ist. Bleiben zwei moeglich, bleibt das
    Paar liegen -- "nie raten" (``mapping/DESIGN_mapping.md`` Abschnitt 3,
    Regel 1).

    Der Strukturbegriff ist der volle des Schemas: Knotentyp plus alle
    deklarierten Node- und Edge-Properties. Damit faerbt ``coloring.wl_refine``
    dasselbe, was diese Probe prueft -- die beiden Haelften der Bibliothek
    sprechen eine Sprache, und der billige Vorfilter kann dem teuren Beweis kein
    moegliches Paar wegnehmen.

    **Der Cache ist ergebnisneutral.** Eine erfolgreiche Probe liefert eine
    vollstaendige Isomorphismus-Zeile, und *alle* Paare darin sind unter
    denselben Ankern als moeglich bewiesen -- die Zeile ist ja ein Zeuge fuer
    jedes einzelne von ihnen. Der Cache markiert nur bewiesene Paare; jedes nicht
    gecachte Paar wird weiter explizit geprueft. Die Ergebnismenge ist also exakt
    die Menge der Paare ``(r, s)``, zu denen ein anker-treuer Isomorphismus mit
    ``r -> s`` existiert -- unabhaengig von der Probe-Reihenfolge.

    Die Reihenfolge ist trotzdem festgezurrt (``sorted(..., key=str)``), damit
    zwei Laeufe dieselben Proben in derselben Folge fahren -- Determinismus gilt
    auch fuer das, was ein Aufrufer mitprotokolliert (REQ-N01).

    Zur Grenze bei nicht-isomorphen Graphen siehe den Modul-Docstring.
    """
    if not kandidaten:
        return {}

    ref_w = signatur_kopie(ref, schema)
    sub_w = signatur_kopie(sub, schema)

    moeglich: set = set()
    for r in sorted(kandidaten, key=str):
        for s in sorted(kandidaten[r], key=str):
            if (r, s) in moeglich:
                continue
            zeile = probe(ref_w, sub_w, {**anker, r: s})
            if zeile is not None:
                moeglich.update(zeile.items())

    out: dict = {}
    for r in sorted(kandidaten, key=str):
        offen = [s for s in sorted(kandidaten[r], key=str) if (r, s) in moeglich]
        if len(offen) == 1:
            out[r] = offen[0]
    return out
