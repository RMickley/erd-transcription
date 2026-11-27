"""Labelfreie Faerbung nach struktureller Position -- Weisfeiler-Lehman.

Die Verfeinerung lag frueher als privates ``_wl_refine`` in
``isomorph/compute.py`` und wurde von ``mapping`` und ``ged_aware`` von dort
importiert. Das band die interne Strategie eines Steps an zwei fremde Steps:
``isomorph`` konnte sein Verfahren nicht aendern, ohne die beiden mitzureissen.
Zwischenstation war ``pipeline_modules/_structure.py``; seit es ``src/structure/``
gibt, liegt sie als Bibliothek neben ``normalization/`` und ``semantics/`` --
ein Werkzeug mit eigenem Vertrag statt ein geliehener Interna-Zugriff.

Was WL ist und was nicht
------------------------
WL faerbt Knoten nach ihrer strukturellen Position, labelfrei: zwei Knoten
teilen genau dann eine Farbe, wenn die Verfeinerung sie nicht unterscheiden
kann. Das ist eine **notwendige** Bedingung fuer Korrespondenz -- ein
Isomorphismus erhaelt WL-Farben, also koennen nur gleichfarbige Knoten
aufeinander abgebildet werden. Es ist **keine hinreichende**: gleiche Farbe
heisst nicht, dass eine Abbildung existiert (WL ist unvollstaendig, klassisch
bei regulaeren Graphen). Als Vorfilter und Partitionierung ist WL darum
richtig; als Beweis einer Zuordnung nicht.
"""
from __future__ import annotations

import networkx as nx

from ..schemata.model import DomainSchema
from ..schemata.props import (canonical, edge_props_for_pair, node_props,
                              node_type)


def initial_color(g: nx.Graph, nid, schema: DomainSchema):
    """Startfarbe eines Knotens: Typ + normalisierte Schema-Properties.

    Das Label geht nie ein -- das ist der ganze Zweck der labelfreien
    Faerbung.
    """
    props = node_props(g.nodes[nid], schema)
    return (
        node_type(g.nodes[nid]),
        tuple((p, canonical(v)) for p, v in sorted(props.items())),
    )


def edge_color(g: nx.Graph, u, v, d: dict, schema: DomainSchema):
    """Normalisierte Kantenfarbe fuer das Typpaar der beiden Endpunkte.

    ``d`` ist das Attribut-dict **dieser** Kante und wird hereingereicht statt
    hier ueber ``g.edges[u, v]`` geholt: unter ``MultiGraph`` gibt es zwischen
    zwei Knoten mehrere Kanten, der Indexzugriff wirft dort, und "die Kante
    zwischen u und v" ist gar nicht mehr eindeutig. Der Aufrufer iteriert
    ohnehin schon ueber die einzelnen Kanten und weiss, welche gemeint ist.

    Die Specs kommen aus ``edge_props_for_pair``, also aus den Regeln, die
    genau dieses Typpaar zulassen -- nicht aus der schemaweiten Tabelle. Der
    Unterschied war der Ausloeser des bekannten Sortier-Crashs: schemaweit bekam
    jede Kante eine ``cardinality``, auch eine attribute-Kante, die gar keine
    tragen kann. Fehlte der Wert, lieferte ``_norm`` den Skalarzweig
    (``frozenset``), bei gesetzter Kardinalitaet den Tupelzweig -- und beide
    Formen landeten an derselben Stelle einer zu sortierenden Signatur.

    Die Partition aendert sich dadurch nicht: die schemaweiten Extra-Properties
    waren pro Kantenart konstant (jede attribute-Kante ``cardinality=None``,
    jede entity-relationship-Kante ``supertype=False``) und trugen darum nichts
    zur Unterscheidung bei.
    """
    tu, tv = node_type(g.nodes[u]), node_type(g.nodes[v])
    props = edge_props_for_pair(tu, tv, d, schema)
    return tuple((p, canonical(val)) for p, val in sorted(props.items()))


def wl_refine(ref: nx.Graph, sub: nx.Graph, schema: DomainSchema):
    """Gemeinsame WL-Verfeinerung ueber beide Graphen bis die Partition steht.

    Gemeinsam und nicht je Graph einzeln: die Farben sollen ueber die
    Graphgrenze hinweg vergleichbar sein. Wer in beiden Graphen dieselbe Farbe
    traegt, steht in strukturell ununterscheidbarer Position -- unabhaengig von
    den Knoten-IDs, die aus verschiedenen Quellen stammen duerfen.

    Liefert ``(wl_ref, wl_sub)``, je ``{nid: farbe}``. Die Farbwerte selbst sind
    Implementierungsdetail (verschachtelte Tupel); fachlich zaehlt allein die
    Partition, die sie induzieren.

    Mutiert die Eingabegraphen nicht.

    Verhaltensaenderung gegenueber ``isomorph.compute._wl_refine``
    -------------------------------------------------------------
    Der Wechsel auf typpaar-genaue Kantenproperties ist partitionsneutral
    (nachgemessen ueber alle autovermietung-Datensaetze). ``canonical`` ist es
    NICHT: die alte Faerbung sortierte rohe ``frozenset``-Werte, und weil ``<``
    dort die Teilmengen-Relation ist, liess ``sorted`` unvergleichbare Paare
    einfach in Eingabereihenfolge stehen. Gleiche Nachbarschafts-Multimengen
    konnten so in verschiedene Reihenfolgen und damit verschiedene Farben
    fallen -- die Faerbung hat **ueber-verfeinert** und strukturell
    austauschbare Knoten getrennt.

    Nachweisbar falsch, nicht bloss anders: in den betroffenen Faellen gibt es
    einen Automorphismus zwischen den getrennten Knoten, und WL-Farben sind
    isomorphie-invariant -- solche Knoten *muessen* eine Farbe teilen. Auf den
    autovermietung-Daten betraf das einen von 76 Datensaetzen (032, 21 statt 16
    Klassen). Die neue Partition ist dort echt groeber und korrekt.

    Fuer ``mapping`` heisst das: die ``structure``-Phase sieht seltener
    scheinbar eindeutige Klassen, die in Wahrheit aus einer Symmetrie stammen.

    Parallelkanten und Self-Loops
    -----------------------------
    Die Nachbarschaft laeuft ueber ``g.edges(nid, data=True)``, also ueber
    Kanten und nicht ueber Nachbarn. Unter ``MultiGraph`` steht ein zweimal
    angebundener Nachbar damit zweimal in der Signatur -- genau das macht eine
    reflexive Beziehung von einer einfachen unterscheidbar.

    Ein Self-Loop erschiene in ``g.edges(nid)`` einmal statt zweimal und waere
    damit unterzaehlt. Das bleibt bewusst ohne Sonderbehandlung: Schlageter
    kennt keine erlaubte Entity--Entity-Kante, ein Self-Loop kann dort also gar
    nicht auftreten (der Semantik-Check weist ihn vorher ab). Eine Notation, die
    Self-Loops zulaesst, muesste diese Stelle mitbringen -- ein Sonderfall im
    Code fuer eine unerreichbare Form waere ungetesteter Code.
    """
    color: dict = {}
    for nid in ref.nodes:
        color[("r", nid)] = initial_color(ref, nid, schema)
    for nid in sub.nodes:
        color[("s", nid)] = initial_color(sub, nid, schema)

    max_iter = max(len(ref.nodes), len(sub.nodes), 1) + 1
    prev_classes = len(set(color.values()))
    for _ in range(max_iter):
        new_color: dict = {}
        for tag, g in (("r", ref), ("s", sub)):
            for nid in g.nodes:
                # Sortiertes Multiset der Nachbarschaft. Dass hier ueberhaupt
                # sortiert werden kann, haengt an ``canonical`` in den beiden
                # Farbfunktionen -- rohe ``frozenset``-Werte sind untereinander
                # nur halbgeordnet und gegen Tupel gar nicht vergleichbar.
                #
                # Ueber ``edges`` und nicht ueber ``neighbors``: letzteres
                # liefert jeden Nachbarn genau einmal, unabhaengig davon, ueber
                # wie viele Kanten er erreichbar ist. Eine reflexive Beziehung
                # (zwei Kanten Entitaet--Beziehung) saehe damit aus wie eine
                # einfache.
                neighbour_sig = tuple(sorted(
                    (color[(tag, n)], edge_color(g, nid, n, d, schema))
                    for _u, n, d in g.edges(nid, data=True)
                ))
                new_color[(tag, nid)] = (color[(tag, nid)], neighbour_sig)
        classes = len(set(new_color.values()))
        color = new_color
        if classes == prev_classes:
            break
        prev_classes = classes

    wl_ref = {nid: color[("r", nid)] for nid in ref.nodes}
    wl_sub = {nid: color[("s", nid)] for nid in sub.nodes}
    return wl_ref, wl_sub
