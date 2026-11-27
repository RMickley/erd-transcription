// Umbenennungen als eigener Ertrag.
//
// Im Diff bleibt eine umbenannte Beziehung eine `rename`-Operation und ein
// umbenanntes Attribut ein `attr_remove` + `attr_add` — das Vokabular der
// Korrektur wird hier NICHT erweitert (Entscheidung: `modify` deckt den Fall
// im Hauptrepo ab und kommt selten genug vor, dass die Korrektur davon nicht
// unruhig werden soll).
//
// Was dabei sonst verloren ginge, ist aber wertvoll: das Paar aus dem Wort
// der Musterlösung und dem Wort des Studenten. Über hundert Einsendungen
// entsteht daraus eine Sammlung echter Bezeichnervarianten — `Ort`/`Standort`,
// `Telefon`/`Tel`, `Modell`/`Model`, `betreibt`/`Betreiben`. Deshalb läuft
// sie als eigene Spur mit.
//
// Abgrenzung zum Journal: das Journal hält den *Weg* fest (auch Umwege und
// Rückgängiges, jede einzelne Tipp-Korrektur). Diese Liste hält das
// *Ergebnis* — ein Eintrag je Element, Musterlösung gegen Endstand.

import { isLive, liveAttributes } from "./model.js";

const byId = (list) => new Map((list || []).map((i) => [i.id, i]));

// Nur Elemente, die aus der Musterlösung stammen, können umbenannt sein.
// Ergänzungen haben kein Gegenstück und tauchen hier nicht auf — ihr Name
// ist eine Neuschöpfung, keine Variante.
export function collectRenames(referenceState, finalState, { uid, user, task, t } = {}) {
  const stamp = t || new Date().toISOString();
  const out = [];

  const groups = [
    ["entity", referenceState.entities, finalState.entities],
    ["relationship", referenceState.relationships, finalState.relationships],
    ["isa", referenceState.isa, finalState.isa],
  ];

  for (const [kind, refList, finList] of groups) {
    const finById = byId(finList);
    for (const r of refList || []) {
      const f = finById.get(r.id);
      if (!f || !isLive(f)) continue;   // gestrichen: keine Umbenennung

      const from = r.name ?? "";
      const to = f.name ?? "";
      if (from !== to && to !== "") {
        out.push({ t: stamp, uid, user, task, kind, id: r.id, from, to });
      }

      // Attribute über die ID paaren, nicht über das Label — die ID stammt
      // aus der Musterlösung und überlebt das Umbenennen (siehe
      // assignCanonicalIds: nur Ergänzungen bekommen eine neue ID).
      const finAttrs = byId(liveAttributes(f));
      for (const a of r.attributes || []) {
        const b = finAttrs.get(a.id);
        if (!b) continue;              // Attribut gestrichen
        const aFrom = a.name ?? "";
        const aTo = b.name ?? "";
        if (aFrom !== aTo && aTo !== "") {
          out.push({
            t: stamp, uid, user, task,
            kind: "attribute", id: a.id, owner: r.id, owner_label: f.name ?? "",
            from: aFrom, to: aTo,
          });
        }
      }
    }
  }

  return out.sort((x, y) =>
    String(x.owner ?? "").localeCompare(String(y.owner ?? ""), "en")
    || String(x.id).localeCompare(String(y.id), "en"));
}

// Auswertung über die gesammelte Spur: wie oft wurde aus welchem Wort
// welches andere. Das ist der eigentliche Zweck der Sammlung.
export function summarizeRenames(entries) {
  const paare = new Map();
  for (const e of entries || []) {
    const key = `${e.kind}\u0000${e.from}\u0000${e.to}`;
    const hit = paare.get(key) || { kind: e.kind, from: e.from, to: e.to, n: 0, uids: [] };
    hit.n += 1;
    if (!hit.uids.includes(e.uid)) hit.uids.push(e.uid);
    paare.set(key, hit);
  }
  return [...paare.values()].sort((a, b) =>
    b.n - a.n
    || a.from.localeCompare(b.from, "de")
    || a.to.localeCompare(b.to, "de"));
}
