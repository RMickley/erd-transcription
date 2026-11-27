// Reine Overview-Logik: Kennzahl-Aggregation, Qualitaets-Buckets und
// abgeleitete Warnungen. Kein React/JSX.

// Vier Datei-Slots im Files-Block. Reihenfolge: submission, correction,
// additive, meta. Pro Slot vier MicroLamps (Praesenz / Input / Schema / Notation).
export const FILE_SLOTS = [
  { key: "submission.json", short: "sub.json",
    tip: "submission.json: präsent · input · schema · notation. Schema = erd_schlageter.instance.schema.json, Notation = comparator-validate (target=submission)." },
  { key: "correction.json", short: "corr.json",
    tip: "correction.json: präsent · input · schema · notation. Schema = erd_diff.json. Notations-Lampe grau bis Comparator-Phase-A." },
  { key: "correction_additive.json", short: "add.json",
    tip: "correction_additive.json: präsent · input · schema · notation. Schema = erd_diff.json. Notations-Lampe grau bis Comparator-Phase-A." },
  { key: "meta.json", short: "meta.json",
    tip: "meta.json: präsent · input · schema · notation. Schema-Lampe grau, solange im comparator-service kein SHARED_FIELDS-Schema existiert; Notation N/A." },
];

// Kompakte Punkte-Reihe fuers OFF-Detail-Mode. Drei Paare a zwei Dateien,
// durch "|" getrennt: sub.json+sub.png | corr.json+corr.png | add.json+meta.json.
// Tooltip listet die Datei-Namen in derselben Reihenfolge.
export const COMPACT_FILE_KEYS = [
  "submission.json", "submission.png",
  "correction.json", "correction.png",
  "correction_additive.json", "meta.json",
];

export function compactFilesDots(files) {
  const ch = (k) => (files[k] ? "●" : "·");
  return COMPACT_FILE_KEYS
    .map(ch)
    .reduce((acc, c, i) => acc + (i > 0 && i % 2 === 0 ? " | " : "") + c, "");
}

// Vollstaendig kuratiert -- entscheidet, ob der "Kuratierte ausblenden"-
// Filter das Item versteckt. Pflichtlampen: meta.notation_set,
// meta.einsendungsqualitaet_set, schema_ok, notation_ok, sub-Stage greenlit,
// corr-Stage greenlit, match.ok && match.passed (Reference-Match grün).
// Additive ist konditional: existiert correction_additive.json, MUSS die
// add-Stage greenlit sein. Fehlt die Datei (kein Nachtrag noetig), zaehlt das
// als "kuratiert" -- "keine additive" ist der natuerliche Final-Zustand.
// Fehlt der Match-Eintrag (Reference-Match noch nicht gelaufen), gilt das Item
// als NICHT kuratiert -- ohne Match-Lauf ist die letzte Lampe nicht grün.
export function isFullyCurated(item, match) {
  const meta = item.meta || {};
  if (!meta.notation_set) return false;
  if (!meta.einsendungsqualitaet_set) return false;
  if (item.schema_ok !== true) return false;
  if (item.notation_ok !== true) return false;
  const s = item.stages || {};
  if (s.submission?.status !== "greenlit") return false;
  if (s.correction?.status !== "greenlit") return false;
  const addExists = !!(item.files && item.files["correction_additive.json"]);
  if (addExists && s.additive?.status !== "greenlit") return false;
  if (!match || !match.ok || !match.passed) return false;
  return true;
}

// Per-Task-Aggregation aus der flachen Item-Liste. Pure Funktion, damit sie
// in useMemo trivial cachebar bleibt. Liefert die Reihe in der UI-Anzeige-
// Reihenfolge: erst "gesamt", dann jeder Task alphabetisch.
export function computeStats(data) {
  const empty = (label) => ({
    label, items: 0,
    sub_present: 0, sub_greenlit: 0,
    corr_present: 0, corr_greenlit: 0,
    add_present: 0, add_greenlit: 0,
    fully_greenlit: 0,
    schema_fail: 0, notation_fail: 0,
    notation_err: 0,
  });
  const add = (acc, it) => {
    acc.items++;
    if (it.files["submission.json"]) acc.sub_present++;
    if (it.files["correction.json"]) acc.corr_present++;
    if (it.files["correction_additive.json"]) acc.add_present++;
    const s = it.stages.submission;
    if (s && s.status === "greenlit") acc.sub_greenlit++;
    const c = it.stages.correction;
    if (c && c.status === "greenlit") acc.corr_greenlit++;
    const a = it.stages.additive;
    if (a && a.status === "greenlit") acc.add_greenlit++;
    if (it.stages.fully_greenlit) acc.fully_greenlit++;
    if (it.schema_ok === false) acc.schema_fail++;
    if (it.notation_ok === false) acc.notation_fail++;
    if (it.notation_error) acc.notation_err++;
  };
  const total = empty("gesamt");
  const byTask = new Map();
  for (const it of data.items) {
    if (!byTask.has(it.task)) byTask.set(it.task, empty(it.task));
    add(byTask.get(it.task), it);
    add(total, it);
  }
  return { total, perTask: [...byTask.values()].sort((a, b) => a.label.localeCompare(b.label)) };
}

// Mapping von einsendungsqualitaet-Tags auf zwei Buckets: handschriftlich vs
// gedruckt. Ein Item kann in beiden landen (gemischter Graph mit
// handschriftlichen Labels + gedrucktem Graph).
export const QUALITAET_BUCKETS = [
  { key: "handschriftlich", label: "handschriftlich",
    tags: ["handschriftlicher Graph", "handschriftliche Labels"],
    tip: "Items mit Tag 'handschriftlicher Graph' oder 'handschriftliche Labels' in meta.einsendungsqualitaet." },
  { key: "gedruckt", label: "gedruckt",
    tags: ["gedruckter Graph", "gedruckte Labels"],
    tip: "Items mit Tag 'gedruckter Graph' oder 'gedruckte Labels' in meta.einsendungsqualitaet." },
];

export function aggregateStats(items) {
  // Korrektur-Matrix: korrigiert = greenlit (Summe). voll/additive splitten
  // das nach Praesenz von correction_additive.json -- additive = Korrektur war
  // nicht vollstaendig und musste ergaenzt werden. Items ohne greenlit-corr
  // fliessen nirgendwo ein -- der Block zeigt nur den Stand der korrigierten.
  const matrix = { korrigiert: 0, voll: 0, additive: 0 };
  const ablehnungen = [];   // {uid, grund, kommentar}
  const notationCounts = new Map();
  const qualitaetCounts = Object.fromEntries(
    QUALITAET_BUCKETS.map((b) => [b.key, 0]),
  );
  const fkAgg = new Map(); // label -> {count, punkte}

  for (const it of items) {
    const corr = it.stages?.correction;
    if (corr && corr.status === "greenlit") {
      matrix.korrigiert++;
      if (it.files?.["correction_additive.json"]) matrix.additive++;
      else matrix.voll++;
    }

    // "Rotes Licht" in der Submission-Spalte: Status=geblockt. Begruendung
    // (ausschlusskriterien) und allgemeiner Kommentar erscheinen im Block.
    const sub = it.stages?.submission;
    if (sub && sub.status === "geblockt") {
      ablehnungen.push({
        uid: it.uid,
        status: sub.status,
        grund: (sub.ausschlusskriterien || "").trim(),
        kommentar: (it.meta?.kommentar || "").trim(),
      });
    }

    const meta = it.meta || {};
    const not = (meta.notation || "").trim();
    if (not) notationCounts.set(not, (notationCounts.get(not) || 0) + 1);

    const tags = new Set(meta.einsendungsqualitaet || []);
    for (const bucket of QUALITAET_BUCKETS) {
      if (bucket.tags.some((t) => tags.has(t))) {
        qualitaetCounts[bucket.key]++;
      }
    }

    const fkList = meta.fehlerklassen || [];
    const fkPkt = meta.fehlerklassen_punkte || {};
    for (const fk of fkList) {
      const cur = fkAgg.get(fk) || { count: 0, punkte: 0 };
      cur.count++;
      const p = fkPkt[fk];
      if (typeof p === "number" && Number.isFinite(p)) cur.punkte += p;
      fkAgg.set(fk, cur);
    }
  }

  const notationRows = [...notationCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label, count]) => ({ label, count }));
  const fkRows = [...fkAgg.entries()]
    .sort((a, b) => b[1].count - a[1].count || b[1].punkte - a[1].punkte)
    .map(([label, v]) => ({ label, count: v.count, punkte: v.punkte }));

  return {
    matrix,
    ablehnungen,
    notation: notationRows,
    qualitaet: qualitaetCounts,
    fehlerklassen: fkRows,
    total: items.length,
  };
}

export function buildWarnings(data) {
  const out = [];
  for (const r of data.references) {
    if (!r.present) {
      out.push({
        text: `reference.json fehlt bei Task „${r.task}" → Items dieses Tasks haben keine vergleichbare Referenz.`,
        tip: "step6_jsons.py / process_task_reference schreibt sie nur, wenn 05-migration/<task>/reference.json existiert.",
      });
    } else if (r.schema_ok === false || r.notation_ok === false) {
      out.push({
        text: `reference.json bei „${r.task}" hat Probleme: ${(r.problems || []).join("; ")}`,
        tip: null,
      });
    }
  }
  const errorItems = data.items.filter((it) => it.notation_error);
  if (errorItems.length) {
    out.push({
      text: `Comparator-Fehler bei ${errorItems.length} Item(s): ${errorItems.slice(0, 3).map((x) => x.uid).join(", ")}${errorItems.length > 3 ? ", …" : ""}`,
      tip: errorItems[0]?.notation_error || null,
    });
  }
  return out;
}
