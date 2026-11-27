"""Input-Guards fuer die node-link-Grenze.

Hier sitzen alle benannten Einzel-Checks, die `graph_io.nx_from_dict` an der
Aussengrenze fahren muss, damit sich alle nachfolgenden Pipeline-Schritte auf
konsistente Knoten- und Kantendaten verlassen koennen.

Leitsatz: Lieber harter Abbruch mit klarer Rueckmeldung als stilles
Weiterlaufen mit verfaelschten Daten. Jede stille Korrektur (Merge, Fallback,
Default) ist ein Bug, weil sie flussabwaerts die Diagnose verfaelscht (z.B.
GED steigt/sinkt unbemerkt).

Jede Funktion macht genau einen Check und wirft `GraphInputError` mit dem
betroffenen Eintrag im Klartext.
"""
from __future__ import annotations

from typing import Any

import networkx as nx

from ..errors import GraphInputError

# GraphInputError is re-exported here so existing callers (graph_io, schemata)
# can keep importing it from this module unchanged.


# --------------------------------------------------------------------------- #
# Graph-Konstruktion
# --------------------------------------------------------------------------- #

def make_graph(schema: Any) -> nx.Graph:
    """schema.graph_class -> leerer nx.Graph, nx.DiGraph oder nx.MultiGraph.

    Annahme (durch `registry.resolve` gewaehrleistet): `schema` ist ein
    `DomainSchema`-Objekt mit dem Attribut `.graph_class`. Wird das Modul
    direkt mit einem Dummy ohne Attribut aufgerufen, faellt `getattr` auf
    "Graph" zurueck -- ein Mapping/Dict wuerde hier ebenfalls still als
    ungerichtet behandelt. Direkte Aufrufer (z.B. Tests) muessen daher ein
    Objekt mit `.graph_class` durchreichen, kein nacktes dict.

    `MultiGraph` ist die Form, in der eine reflexive Beziehung ueberhaupt
    darstellbar ist: "Mitarbeiter leitet Mitarbeiter" braucht zwei Kanten
    zwischen derselben Entitaet und derselben Beziehung.

    Unbekannte Werte (Tippfehler, "Digrpah", ...) brechen ab statt
    stillschweigend auf ungerichtet zurueckzufallen.
    """
    graph_class = getattr(schema, "graph_class", "Graph")
    if graph_class == "DiGraph":
        return nx.DiGraph()
    if graph_class == "MultiGraph":
        return nx.MultiGraph()
    if graph_class == "Graph":
        return nx.Graph()
    raise GraphInputError(
        f"Unbekannte graph_class: {graph_class!r} "
        f"(unterstuetzt: 'Graph', 'DiGraph', 'MultiGraph')"
    )


# --------------------------------------------------------------------------- #
# Top-Level- und Eintrags-Typsicherheit
# --------------------------------------------------------------------------- #

def require_mapping(value: Any, *, where: str) -> dict:
    """Stellt sicher, dass `value` ein dict ist. Liefert eine flache Kopie,
    damit nachfolgendes `pop()` den Originaleintrag nicht veraendert.

    Ohne diesen Guard wuerde ein Listen-/None-Eintrag (`"nodes": ["a"]`)
    weiter unten als kryptisches `ValueError: dictionary update sequence
    element #0 ...` durchschlagen.
    """
    if not isinstance(value, dict):
        raise GraphInputError(
            f"{where}: erwarte dict, bekomme {type(value).__name__}: {value!r}"
        )
    return dict(value)


# --------------------------------------------------------------------------- #
# ID-Pflicht und String-Typ
# --------------------------------------------------------------------------- #

def require_str_id(entry: dict, key: str, *, where: str) -> str:
    """Holt `entry[key]` als nichtleere String-ID heraus.

    Erzwingt `str` (nicht `int`, `bool`, `None`, ...) -- Begruendung:
    Interop ueber JSON/XML/GraphML kennt faktisch nur String-IDs; das
    eliminiert eine ganze Edge-Case-Klasse (0 == False == 0.0
    Hash-Kollision, int-vs-string-Mismatch). Numerisches Fremd-JSON muss an
    *seiner* Grenze stringifizieren, nicht hier.

    Drei Fehlerfaelle:
        fehlt           -> "ohne {key}"
        nicht str       -> Typname und Wert
        leer/whitespace -> Eintrag im Klartext
    """
    if key not in entry:
        raise GraphInputError(f"{where} ohne {key!r}: {entry!r}")
    value = entry[key]
    if not isinstance(value, str):
        raise GraphInputError(
            f"{where}: {key!r} muss str sein, ist "
            f"{type(value).__name__}: {value!r}"
        )
    if not value.strip():
        raise GraphInputError(f"{where} mit leerem {key!r}: {entry!r}")
    return value


# --------------------------------------------------------------------------- #
# Knoten- und Kanten-Eindeutigkeit
# --------------------------------------------------------------------------- #

def reject_dupe_node(g: nx.Graph, nid: str) -> None:
    """`add_node` mit existierender ID merged stillschweigend (spaetere
    Attribute ueberschreiben fruehere). Flussabwaerts verlassen wir uns auf
    eindeutige Knoten, also hier abbrechen.
    """
    if nid in g.nodes:
        raise GraphInputError(f"Doppelte Knoten-ID: {nid!r}")


def reject_dupe_edge(g: nx.Graph, u: str, v: str) -> None:
    """`add_edge` auf nicht-Multi-Graphen merged stillschweigend, das zweite
    Attribut-Set gewinnt. Verifiziert (networkx 3.6.1):

        gerichtet:    a->b {w:1}, dann a->b {w:99}  -> 1 Kante, w == 99
        ungerichtet:  a-b, dann b-a {w:99}          -> kollabiert zu 1 Kante

    `has_edge` deckt beide Richtungstypen korrekt ab: ungerichtet matcht
    `(u,v)` und `(v,u)` als dieselbe Kante; im DiGraph bleiben `a->b` und
    `b->a` als zwei distinkte Kanten erhalten. Darum reicht ein einziger
    `has_edge`-Aufruf vor `add_edge`.

    Auf einem MultiGraph greift der Guard NICHT, und zwar nicht als Ausnahme,
    sondern weil sein Grund dort entfaellt: `add_edge` merged nicht, es vergibt
    einen weiteren Key. Es gibt also keinen stillen Datenverlust, vor dem zu
    schuetzen waere -- die zweite Kante bleibt als zweite Kante stehen.

    Das ist zugleich eine fachliche Entscheidung und kein blosser Nebeneffekt:
    unter MultiGraph laufen auch zwei *property-identische* Parallelkanten
    durch. Sie sind die Darstellung einer reflexiven Beziehung mit gleicher
    Kardinalitaet auf beiden Seiten ("n:n leitet"), und die von einem
    Erfassungs-Doppler zu unterscheiden ist an dieser Grenze nicht moeglich --
    beides sieht identisch aus. Multiplizitaet gilt deshalb als Fachaussage
    der Einsendung und wird bewertet, nicht abgelehnt.
    """
    if g.is_multigraph():
        return
    if g.has_edge(u, v):
        raise GraphInputError(f"Doppelte Kante: {u!r} -> {v!r}")


# --------------------------------------------------------------------------- #
# Phantom-Endpunkte
# --------------------------------------------------------------------------- #

def require_known_endpoint(
    g: nx.Graph, endpoint: str, *, role: str, u: str, v: str
) -> None:
    """`add_edge` legt unbekannte Endpunkte stillschweigend als typlose
    Knoten an. Eine Tippfehler-ID waere damit ein zusaetzlicher Knoten im
    Vergleich -- die GED stiege unbemerkt, die Diagnose waere irrefuehrend.
    Daher hier abbrechen, mit Kante UND fehlendem Endpunkt im Klartext.
    """
    if endpoint not in g.nodes:
        raise GraphInputError(
            f"Kante {u!r} -> {v!r}: {role} {endpoint!r} ist kein bekannter Knoten"
        )
