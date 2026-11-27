"""Generische node-link-Konvertierung dict <-> networkx.

Orchestrierung der Input-Grenze. Die einzelnen Guards leben in `guards.py`
(benannt, einzeln testbar). Hier wird nur entschieden, in welcher Reihenfolge
sie laufen.

- Trifft keine Annahme ueber gerichtet/ungerichtet oder ueber Parallelkanten;
  das entscheidet `schema.graph_class` ("Graph" | "DiGraph" | "MultiGraph").
- Kanonisches Wire-Format ist die endpoints-Form: jede Kante traegt
  `endpoints: [{id}, {id}]` plus optional `properties: {...}`. Der
  Knotentyp lebt am Knoten, nicht am Endpoint -- Endpoint-Eintraege
  tragen nur die ID, die fuer den Lookup ausreicht.
  `source`/`target` und der `links`-Legacy-Key sind weg -- wer das alte
  Format reichen will, muss vorher konvertieren (step6 ist der einzige
  legitime Ort dafuer).
- Liegt im schemata/-Paket, weil hier der Input in die Repraesentation
  ueberfuehrt wird, mit der die nachfolgenden Schritte rechnen.
- Der Code ist selbst schema-frei: nur `graph_class` wird abgefragt, ein
  vollstaendiges `DomainSchema` ist nicht noetig.

Hier sitzen die harten Input-Guards (Top-Level-Typ, ID-Pflicht, String-IDs,
doppelte IDs, doppelte Kanten auf einfachen Graphen, Phantom-Endpunkte).
Dadurch koennen sich alle nachfolgenden Schritte (Schema-Validierung, GED,
Alignment, Findings) auf konsistente Knoten- und Kantendaten verlassen, ohne
erneut zu pruefen.

Bewusst NICHT geprueft:
    * Self-Loops (a -> a). Ob die zulaessig sind, entscheidet die
      Domaenenschicht mit Domaenenwissen, nicht die I/O-Grenze.
    * Parallelkanten unter `graph_class: "MultiGraph"`. Dort ist die zweite
      Kante zwischen demselben Knotenpaar die Darstellung einer reflexiven
      Beziehung, und der Dupe-Guard greift nicht -- Begruendung in
      `guards.reject_dupe_edge`. Auf einfachen Graphen bleibt er scharf.
    * Schema-Konformitaet (Knotentypen, Property-Enums, erlaubte Kanten).
      Laeuft spaeter in `pipeline_modules/validate`.
"""
from __future__ import annotations

from typing import TYPE_CHECKING, Any

import networkx as nx

if TYPE_CHECKING:  # nur fuer die Annotation -- kein Runtime-Import noetig
    from .model import DomainSchema

from .guards import (
    GraphInputError,
    make_graph,
    reject_dupe_edge,
    reject_dupe_node,
    require_known_endpoint,
    require_mapping,
    require_str_id,
)

__all__ = ["GraphInputError", "dict_from_nx", "nx_from_dict"]


def _require_endpoints_pair(raw_edge: dict) -> list:
    """Holt `endpoints` aus dem Edge-Eintrag und stellt sicher, dass es
    eine Liste der Laenge 2 mit dict-Eintraegen ist. Strukturelle Vorpruefung
    vor dem ID/Type-Check -- ohne diese wuerde z.B. `endpoints: "a-b"` als
    kryptischer KeyError durchschlagen.
    """
    if "endpoints" not in raw_edge:
        raise GraphInputError(f"Kante ohne 'endpoints': {raw_edge!r}")
    endpoints = raw_edge["endpoints"]
    if not isinstance(endpoints, list) or len(endpoints) != 2:
        raise GraphInputError(
            f"Kante: 'endpoints' muss Liste der Laenge 2 sein, ist "
            f"{type(endpoints).__name__}={endpoints!r}"
        )
    return endpoints


def _require_properties_dict(raw_edge: dict) -> dict:
    """Holt `properties` (optional) und prueft, dass es ein dict ist.
    Default leer, damit Edges ohne Properties unauffaellig durchlaufen.
    """
    props = raw_edge.get("properties", {})
    if not isinstance(props, dict):
        raise GraphInputError(
            f"Kante: 'properties' muss dict sein, ist "
            f"{type(props).__name__}={props!r}"
        )
    return dict(props)


def nx_from_dict(data: Any, schema: DomainSchema | None = None) -> nx.Graph:
    """JSON-dict im endpoints-Wire-Format -> networkx.Graph.

    ``schema`` ist das ``DomainSchema`` der Notation, nicht das JSON-Schema
    der Wire-Form -- letzteres hat der Loader schon vorher geprueft. Genutzt
    wird davon hier nur ``graph_class`` (siehe Modul-Docstring).

    Drei Schritte:
        1. Leeren Graph anlegen (Klasse laut schema.graph_class).
        2. Knoten anlegen -- mit ID-Pflicht, String-Typ und Dupe-Guard.
        3. Kanten anlegen -- mit Endpoint-Struktur-, Phantom-, Dupe- und
           Endpoint-Type-Guards. Properties werden aus dem `properties`-
           Subdict auf die nx-Edge-Attribute ausgepackt, damit die nachfolgende
           Pipeline ihre flache Attributzugriffe (`g.edges[u, v][p]`)
           unveraendert behalten kann.

    Alle Guards brechen hart mit `GraphInputError` ab (Unterklasse von
    `ValueError`):

        Top-Level:    `data` ist kein dict.
        Konstruktor:  unbekannte `graph_class` (nur "Graph"/"DiGraph"/
                      "MultiGraph").
        Knoten:       Eintrag kein dict; fehlende "id"; "id" nicht str;
                      leere "id"; doppelte ID.
        Kanten:       Eintrag kein dict; fehlende/falsch geformte "endpoints";
                      endpoint-Eintrag kein dict; fehlende/nicht-str "id";
                      Phantom-Endpunkt; doppelte Kante; `properties` kein dict.

    ID-Handling: "id" ist Pflichtfeld und zugleich der networkx-Handle, unter
    dem der Knoten im Graphen liegt. Kein Label-Fallback -- ein fehlendes
    "id" ist ein Eingabefehler, kein zu interpretierender Sonderfall.
    """
    # (0) Top-Level-Guard: ohne diesen schluege `data.get(...)` mit z.B.
    # data=None als AttributeError durch -- kein klarer Input-Fehler.
    if not isinstance(data, dict):
        raise GraphInputError(
            f"Erwarte dict im endpoints-Wire-Format, bekomme "
            f"{type(data).__name__}: {data!r}"
        )

    # (1) Konstruktion -- ungerichtet vs. gerichtet kommt aus dem Schema.
    g = make_graph(schema)

    # Graph-weite Attribute (z.B. name, Layout-Hints) liegen in nx unter g.graph.
    graph_attrs = data.get("graph", {})
    if not isinstance(graph_attrs, dict):
        raise GraphInputError(
            f"'graph' muss dict sein, ist {type(graph_attrs).__name__}: "
            f"{graph_attrs!r}"
        )
    g.graph.update(graph_attrs)

    # (2) Knoten -- ID raus, Rest als Attribute.
    for raw_node in data.get("nodes", []):
        n = require_mapping(raw_node, where="Knoten-Eintrag")
        nid = require_str_id(n, "id", where="Knoten")
        reject_dupe_node(g, nid)
        # "id" raus, damit der Strukturschluessel nicht zusaetzlich als
        # Attribut landet. Rest sind Knotenattribute.
        n.pop("id")
        g.add_node(nid, **n)

    # (3) Kanten -- endpoints raus, properties auspacken auf nx-Edge-Attribute.
    for raw_edge in data.get("edges", []):
        e = require_mapping(raw_edge, where="Kanten-Eintrag")
        endpoints = _require_endpoints_pair(e)
        ep0 = require_mapping(endpoints[0], where="Kanten-Endpoint[0]")
        ep1 = require_mapping(endpoints[1], where="Kanten-Endpoint[1]")
        u = require_str_id(ep0, "id", where="Kanten-Endpoint[0]")
        v = require_str_id(ep1, "id", where="Kanten-Endpoint[1]")
        require_known_endpoint(g, u, role="endpoint[0]", u=u, v=v)
        require_known_endpoint(g, v, role="endpoint[1]", u=u, v=v)
        # No-op unter MultiGraph: dort haengt `add_edge` einen weiteren Key an,
        # statt still zu mergen -- es gibt nichts zu schuetzen.
        reject_dupe_edge(g, u, v)
        # Self-Loops (a -> a) werden hier bewusst NICHT abgelehnt -- ob sie
        # zulaessig sind, entscheidet das Schema im naechsten Pipeline-Schritt.
        props = _require_properties_dict(e)
        g.add_edge(u, v, **props)

    return g


def dict_from_nx(g: nx.Graph) -> dict:
    """Umkehrung von `nx_from_dict`: serialisiert den Graphen zurueck ins
    endpoints-Wire-Format.

    Die ID wandert zurueck ins "id"-Feld; die Endpunkte werden als
    `endpoints: [{id}, {id}]` rekonstruiert. Edge-Attribute landen
    geschlossen unter `properties: {...}` -- das ist die im Spec
    (erd_schlageter.instance.schema.json) festgeschriebene Form, und sie
    schuetzt davor, Editor-Noise (z.B. Layout-Hints) versehentlich auf
    Top-Level der Edge zu schreiben.

    Der Round-Trip ist graph-aequivalent, aber nicht zwingend dict-identisch:
    Schluesselreihenfolge kann abweichen, und ob der Graph gerichtet ist oder
    Parallelkanten traegt, steckt nicht im dict -- das entscheidet erst wieder
    die `graph_class` beim naechsten `nx_from_dict`.

    Parallelkanten: `g.edges(data=True)` liefert unter MultiGraph jede einzeln,
    also landen auch alle einzeln im `edges`-Array. Der nx-Key steht bewusst
    NICHT im Wire-Format -- die Identitaet einer Kante ist ihre Position im
    Array. Wer eine Parallelkante gezielt adressieren will (z.B. eine
    Korrektur-Op), muss sich auf diese Reihenfolge stuetzen.

    Hier laufen keine Guards: angenommen wird, dass `g` bereits durch
    `nx_from_dict` gelaufen oder programmatisch korrekt aufgebaut ist.

    Reihenfolge der Schluessel im Knoten-dict: erst die Attribute (`**d`),
    danach `id`. Damit gewinnt der Strukturschluessel, falls ein Attribut
    zufaellig "id" heisst -- der Handle ist autoritativ.
    """
    return {
        "graph": dict(g.graph),
        "nodes": [{**d, "id": n} for n, d in g.nodes(data=True)],
        "edges": [
            {
                "endpoints": [{"id": u}, {"id": v}],
                "properties": dict(d),
            }
            for u, v, d in g.edges(data=True)
        ],
    }
