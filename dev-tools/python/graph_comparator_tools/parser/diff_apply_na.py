"""Anwendung einer Diff-Op-Liste auf einen Graphen.

Alle Annahmen sind hart verdrahtet.

* Graph: ``{"nodes": [...], "edges": [...]}``
* Node:  ``{"id": ..., "type": ..., <props auf Top-Ebene>}``
* Edge:  ``{"endpoints": [{"id": a}, {"id": b}], "properties"?: {...}}``
* Op:    ``{"op": "add"|"remove"|"modify", "id"?: ..., "endpoints"?: [a,b],
            "type"?: ..., "properties"?: {...}}``

Kanten werden ueber ihr **Endpunktpaar** adressiert -- das ist die einzige
Adressform, die ``erd_diff.json`` kennt (zwei Strings, kein Index, kein Key).
Solange zwischen zwei Knoten hoechstens eine Kante liegen konnte, war das eine
vollstaendige Adresse. Seit ``erd_schlageter`` auf ``graph_class: "MultiGraph"``
steht, ist sie es nicht mehr: eine reflexive Beziehung haengt dieselbe Entitaet
zweimal an dieselbe Raute, also gibt es zwei Kanten mit demselben Paar. Drei
Folgen, die der Aufrufer kennen muss:

* ``add`` legt keine zweite Kante zwischen einem schon verbundenen Paar an --
  eine fehlende reflexive Teilnahme ist ueber dieses Format nicht nachtragbar.
* ``remove`` entfernt **alle** Parallelkanten des Paars, nicht eine davon.
* ``modify`` trifft die erste Kante des Paars in Dateireihenfolge.

Keine dieser Stellen wirft; sie melden es als Warnung, damit die Blindstelle im
Lauf sichtbar ist statt still. Das Verhalten selbst bleibt, wie es war -- eine
echte Kanten-Adressierung waere ein Formatwechsel und gehoert nicht hierher.
"""
from __future__ import annotations
import copy

def _edge_match(edge: dict, pair: list) -> bool:
    """
    Hilfsfunktion, um zu prüfen, ob eine Kante (edge) genau die zwei gesuchten
    Knoten-IDs (pair) verbindet. Die Reihenfolge der IDs spielt dabei keine Rolle.
    """
    eps = edge.get("endpoints") or []
    # Eine gültige Kante muss genau zwei Endpunkte haben
    if len(eps) != 2:
        return False
    # Extrahiere die IDs, sortiere sie und vergleiche sie. 
    # Durch das Sortieren ist (A->B) gleichbedeutend mit (B->A).
    return sorted(ep.get("id") for ep in eps) == sorted(pair)


def _count_matches(edges: list, pair: list) -> int:
    """Wie viele Kanten des Graphen dieses Endpunktpaar tragen.

    Unter einem einfachen Graphen immer 0 oder 1; unter ``MultiGraph`` kann es
    mehr sein, und genau dann ist die Paar-Adresse mehrdeutig. Der Zaehler
    kommt aus dem Wire-dict selbst -- diese Datei arbeitet auf dicts und kennt
    keine ``graph_class``, braucht sie fuer die Frage aber auch nicht: liegen
    zwei Kanten zwischen demselben Paar, ist das eine Tatsache der Daten.
    """
    return sum(1 for e in edges if _edge_match(e, pair))


def apply_diff_na(graph: dict, ops: list) -> tuple[dict, list[str]]:
    """
    Wendet eine Liste von Operationen auf einen Graphen an.
    Gibt den neuen Graphen und eine Liste von Warnungen zurück.
    """
    # Arbeite auf einer tiefen Kopie, um Seiteneffekte auf das Original zu vermeiden
    result = copy.deepcopy(graph)
    
    # Stelle sicher, dass "nodes" und "edges" existieren. Wenn nicht, lege leere Listen an.
    nodes = result.setdefault("nodes", [])
    edges = result.setdefault("edges", [])
    warn: list[str] = [] # Hier sammeln wir alle Warnungen

    # Iteriere über alle Operationen. start=1 ist nützlich für lesbare Warnmeldungen (op[1], op[2]...)
    for pos, op in enumerate(ops or [], start=1):
        if not isinstance(op, dict):
            warn.append(f"op[{pos}]: kein dict")
            continue
        
        # Extrahiere die Kernbestandteile der aktuellen Operation
        verb = op.get("op")            # "add", "remove" oder "modify"
        nid = op.get("id")             # Knoten-ID (falls es um einen Knoten geht)
        eps = op.get("endpoints")      # Kanten-Endpunkte (falls es um eine Kante geht)
        props = op.get("properties") or {} # Zusätzliche Eigenschaften
        
        # Basis-String für Warnmeldungen, damit man weiß, wo der Fehler passierte
        label = f"op[{pos}] {verb} {nid or eps}"

        # ---------------------------------------------------------
        # OPERATION: ADD (HINZUFÜGEN)
        # ---------------------------------------------------------
        
        # Fall 1: Neuen Knoten hinzufügen
        if verb == "add" and nid:
            # Prüfen, ob Knoten-ID schon existiert
            if any(n.get("id") == nid for n in nodes):
                warn.append(f"{label}: node existiert bereits")
                continue
            # Neuen Knoten zusammenbauen
            node = {"id": nid}
            if op.get("type") is not None:
                node["type"] = op["type"]
            node.update(props) # Eigenschaften auf Top-Ebene hinzufügen
            nodes.append(node)

        # Fall 2: Neue Kante hinzufügen
        elif verb == "add" and eps:
            # Prüfen, ob diese Verbindung schon existiert.
            # Der Zusatz nennt die Grenze des Formats: unter MultiGraph waere
            # eine zweite Kante zwischen demselben Paar darstellbar (reflexive
            # Beziehung), aber ein Op kann sie nicht von "nochmal dieselbe"
            # unterscheiden -- die Adresse ist nur das Paar. Darum bleibt es
            # bei der Ablehnung, aber nicht mehr ohne Begruendung.
            if _count_matches(edges, eps) > 0:
                warn.append(
                    f"{label}: edge existiert bereits -- eine zweite Kante "
                    f"zwischen demselben Paar (Parallelkante) ist ueber das "
                    f"endpoints-Format nicht anlegbar"
                )
                continue
            # Kanten-Struktur aufbauen: endpoints ist eine Liste aus zwei Dicts
            edge = {"endpoints": [{"id": eps[0]}, {"id": eps[1]}]}
            if props:
                edge["properties"] = dict(props)
            edges.append(edge)

        # ---------------------------------------------------------
        # OPERATION: REMOVE (LÖSCHEN)
        # ---------------------------------------------------------
        
        # Fall 3: Knoten löschen
        elif verb == "remove" and nid:
            before = len(nodes)
            # Behalte nur die Knoten, die NICHT die gesuchte ID haben
            nodes[:] = [n for n in nodes if n.get("id") != nid]
            if len(nodes) == before:
                warn.append(f"{label}: node nicht vorhanden")
                continue
            # A removed node takes its edges with it -- the same rule as
            # tal_der_traenen (lib/report/apply_ops.py), under which data/
            # was curated. A later explicit edge remove then just finds
            # nothing ("edge nicht vorhanden"), which is harmless.
            edges[:] = [e for e in edges
                        if nid not in (ep.get("id") for ep in e.get("endpoints") or [])]

        # Fall 4: Kante löschen
        elif verb == "remove" and eps:
            before = len(edges)
            # Behalte alle Kanten, außer denen, die die gesuchten Endpunkte
            # verbinden -- Plural: liegen mehrere Parallelkanten dazwischen,
            # gehen sie alle. Eine einzelne davon kann das Op nicht meinen.
            edges[:] = [e for e in edges if not _edge_match(e, eps)]
            entfernt = before - len(edges)
            if entfernt == 0:
                warn.append(f"{label}: edge nicht vorhanden")
            elif entfernt > 1:
                warn.append(
                    f"{label}: {entfernt} Parallelkanten entfernt -- das Op "
                    f"adressiert nur das Endpunktpaar und kann keine einzelne "
                    f"davon meinen"
                )

        # ---------------------------------------------------------
        # OPERATION: MODIFY (ÄNDERN)
        # ---------------------------------------------------------
        
        # Fall 5: Knoten ändern
        elif verb == "modify" and nid:
            # Suche den Knoten. next() gibt das erste Element zurück oder None.
            node = next((n for n in nodes if n.get("id") == nid), None)
            if node is None:
                warn.append(f"{label}: node nicht vorhanden")
                continue
            
            # Eigenschaften aktualisieren
            for k, v in props.items():
                if v is None:
                    node.pop(k, None) # Wenn Wert None ist, lösche die Eigenschaft ganz
                else:
                    node[k] = v       # Ansonsten überschreibe/setze den Wert
            
            # Typ aktualisieren, falls mitgegeben
            if op.get("type") is not None:
                node["type"] = op["type"]

        # Fall 6: Kante ändern
        elif verb == "modify" and eps:
            # Index statt nur der Kante: er geht in die Meldung unten ein.
            # Ueber ``enumerate`` und nicht ueber ``edges.index(edge)`` --
            # letzteres sucht nach Gleichheit, und zwei property-identische
            # Parallelkanten sind gleich.
            treffer = [i for i, e in enumerate(edges) if _edge_match(e, eps)]
            if not treffer:
                warn.append(f"{label}: edge nicht vorhanden")
                continue
            edge = edges[treffer[0]]

            # Liegen mehrere Parallelkanten dazwischen, ist gerade eine Auswahl
            # gefallen, die das Op nicht getroffen hat -- sie haengt allein an
            # der Reihenfolge im edges-Array. Die Position steht mit in der
            # Meldung, damit nachvollziehbar ist, welche es wurde.
            if len(treffer) > 1:
                warn.append(
                    f"{label}: {len(treffer)} Parallelkanten zwischen diesem "
                    f"Paar -- geaendert wurde die erste (edges[{treffer[0]}]); "
                    f"welche das ist, entscheidet die Dateireihenfolge"
                )

            # Bei Kanten liegen die Eigenschaften im Sub-Dictionary "properties"
            bucket = edge.setdefault("properties", {})
            for k, v in props.items():
                if v is None:
                    bucket.pop(k, None)
                else:
                    bucket[k] = v

        # ---------------------------------------------------------
        # FEHLERBEHANDLUNG
        # ---------------------------------------------------------
        else:
            # Greift, wenn verb unbekannt ist oder weder nid noch eps vorhanden sind
            warn.append(f"{label}: ungueltige Op-Kombination")

    return result, warn