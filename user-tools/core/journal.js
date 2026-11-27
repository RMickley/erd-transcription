// journal.jsonl — das Aktionsprotokoll (Konzept 4.3).
//
// Chronologisch, eine Zeile pro Aktion, inklusive Rückgängig-Machen und
// Umwegen. Der Erfasser sieht davon nichts; die Datei entsteht beim
// Speichern. Wo jemand gezögert hat, sind erfahrungsgemäß die mehrdeutigen
// Stellen im Diagramm.

// `participants` und `etype` stehen nicht in der Liste aus Konzept 4.3,
// aus demselben Grund, aus dem das Diff sie kennt (design.md §2): ohne sie
// wären die Änderung einer Teilnehmermenge und der Wechsel stark/schwach
// die einzigen Bedienhandlungen ohne Spur im Protokoll.
export const EVENTS = [
  "open", "seed", "confirm", "remove", "restore", "rename", "add", "delete",
  "attr_add", "attr_remove", "pk_change", "cardinality", "participants",
  "etype", "isa_member", "uncertain", "undo", "defer", "finish",
];

const EVENT_SET = new Set(EVENTS);

export function isEvent(ev) {
  return EVENT_SET.has(ev);
}

// Eine Journalzeile. `t` kommt vom Server, nicht vom Browser — die Uhr des
// Clients ist keine verlässliche Quelle für eine Auswertung, die später
// Zögern messen soll.
export function journalLine(ev, fields = {}, now = new Date()) {
  if (!isEvent(ev)) throw new Error(`unbekannte Ereignisart: ${ev}`);
  const clean = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null && k !== "t" && k !== "ev") clean[k] = v;
  }
  return JSON.stringify({ t: now.toISOString().replace(/\.\d{3}Z$/, "Z"), ev, ...clean });
}

export function parseJournal(text) {
  return (text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

// Auswertung fürs Journal: wo wurde zurückgenommen, wie lange gedauert.
export function summarizeJournal(entries) {
  const undos = entries.filter((e) => e.ev === "undo");
  const finish = entries.find((e) => e.ev === "finish");
  const touched = new Map();
  for (const e of entries) {
    if (!e.id) continue;
    touched.set(e.id, (touched.get(e.id) || 0) + 1);
  }
  return {
    events: entries.length,
    undos: undos.length,
    duration_s: finish?.duration_s ?? null,
    // Elemente, an denen mehr als dreimal gerührt wurde: Kandidaten für
    // "hier war das Bild nicht eindeutig".
    hesitated: [...touched.entries()].filter(([, n]) => n > 3).map(([id]) => id).sort(),
  };
}
