// Freigabe & Export. Zwei Schritte auf einer Seite, weil sie dieselbe
// Set-Auswahl teilen:
//
//   1. Promote -- faehrt das Kuratierungs-Gate (alle Stages greenlit + der
//      re-gerechnete Gesamtgraph isomorph zur Musterloesung) und schreibt die
//      Gewinner nach data/07-final. Braucht den comparator-service. Gegen
//      diesen Stand laufen die Eval-Laeufe.
//   2. Export -- packt das ZIP: Sample-Ordner + PNGs aus 06-jsoned fuer
//      *alle* Datensaetze, die JSONs nur fuer die promoteten. Reine
//      Dateioperation, kein Comparator noetig.
//
// Die Vorschau-Tabelle zeigt vor dem Promote die statische Prognose (nur
// Manifest-Status) und danach das echte Gate-Ergebnis inkl. match_failed/
// match_error.
import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Download, RefreshCw, AlertTriangle,
         CheckCircle2, XCircle, PackageCheck } from "lucide-react";
import { fetchExportInventory, fetchPromoteStatus, runPromote,
         runExport } from "../api.js";
import { SHORT_ID_RE, reasonLabel } from "../domain/exportPage.js";


const panel = {
  border: "1px solid #d0d7de", borderRadius: 6, background: "white",
  padding: "10px 12px",
};
const panelTitle = {
  fontWeight: 700, fontSize: 12, color: "#57606a",
  textTransform: "uppercase", letterSpacing: 0.4,
  borderBottom: "1px solid #eaeef2", paddingBottom: 4, marginBottom: 8,
};
const btnBase = {
  display: "inline-flex", alignItems: "center", gap: 6,
  padding: "4px 10px", borderRadius: 6, border: "1px solid #d0d7de",
  background: "white", cursor: "pointer", fontSize: 12,
};
const btnPrimary = {
  ...btnBase, border: "1px solid #1f883d", background: "#1f883d", color: "white",
  fontWeight: 600,
};
const stepBadge = {
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  width: 18, height: 18, borderRadius: 9, background: "#57606a",
  color: "white", fontSize: 11, fontWeight: 700, marginRight: 6,
};


// Liste aller Samples *eines* Sets. Pro Sample: Gate-Chip und ggf. die
// Reason-Labels. Vor dem Promote stammen die aus den Manifesten (statisch),
// danach aus dem Gate-Lauf -- dann sind auch match_failed/match_error dabei.
// Gate-Passierer landen in 07-final und bekommen im ZIP ihre JSONs; alle
// anderen sind trotzdem mit Ordner + PNGs im ZIP.
function SampleTable({ samples, recordsByUid, task }) {
  return (
    <div style={{
      maxHeight: 320, overflowY: "auto",
      border: "1px solid #eaeef2", borderRadius: 4,
    }}>
      <table style={{ width: "100%", borderCollapse: "collapse",
                      fontSize: 12, fontFamily: "ui-monospace, Menlo, Consolas, monospace" }}>
        <thead>
          <tr style={{ background: "#f6f8fa", color: "#57606a",
                       textAlign: "left" }}>
            <th style={{ padding: "4px 8px", width: 70 }}>ID</th>
            <th style={{ padding: "4px 8px", width: 110 }}>Gate</th>
            <th style={{ padding: "4px 8px" }}>Grund (blockiert)</th>
            <th style={{ padding: "4px 8px", width: 70, textAlign: "center" }}>+add</th>
          </tr>
        </thead>
        <tbody>
          {samples.length === 0 ? (
            <tr><td colSpan={4} style={{ padding: 12, color: "#999",
                                         textAlign: "center" }}>
              Keine Datensaetze.
            </td></tr>
          ) : samples.map((s) => {
            const uid = `${task}/${s.id}`;
            const rec = recordsByUid ? recordsByUid.get(uid) : null;
            // Lauf-Reasons haben Vorrang -- sie sind frischer und enthalten
            // match_failed/match_error, die das Inventory nie kennt.
            const reasons = rec
              ? (rec.reasons || [])
              : (s.static_reasons || []);
            const ok = rec ? rec.eligible : s.static_eligible;
            const bg = ok ? "#dafbe1" : (reasons.length ? "#ffebe9" : "#fff4d6");
            const fg = ok ? "#1f883d" : (reasons.length ? "#cf222e" : "#9a6700");
            return (
              <tr key={s.id}
                  style={{ borderTop: "1px solid #eaeef2", background: ok ? "#f6fbf7" : "white" }}>
                <td style={{ padding: "4px 8px", fontWeight: 600 }}>{s.id}</td>
                <td style={{ padding: "4px 8px" }}>
                  <span style={{ display: "inline-block",
                                 background: bg, color: fg,
                                 padding: "1px 6px", borderRadius: 3,
                                 fontWeight: 600 }}>
                    {ok ? "passiert" : (reasons.length ? "blockiert" : "—")}
                  </span>
                </td>
                <td style={{ padding: "4px 8px", color: "#57606a" }}>
                  {reasons.length === 0
                    ? (ok ? "alles greenlit + isomorph passed" : "")
                    : reasons.map((r) => reasonLabel(r)).join(", ")}
                </td>
                <td style={{ padding: "4px 8px", textAlign: "center",
                             color: s.has_additive ? "#1f883d" : "#999" }}>
                  {s.has_additive ? "✓" : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}


// Naming-Vorschau analog zum CLI (export_set.py): bei einem Set ``<name>``,
// bei mehreren joinen mit ``+`` solange handlich, sonst ``<N>sets``. Doppelt
// gepflegt, damit der Reviewer im UI sieht, was rauskommt -- die einzige
// Quelle der Wahrheit bleibt das CLI.
function previewBaseName(sets) {
  if (sets.length === 0) return "<sets>";
  if (sets.length === 1) return sets[0];
  const joined = sets.join("+");
  if (sets.length <= 3 && joined.length <= 60) return joined;
  return `${sets.length}sets`;
}


// "2026-08-05T14:12:03Z" -> "05.08. 14:12". Kurz genug fuer die Chip-Zeile;
// das volle ISO steht im title-Attribut.
function shortStamp(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}. ${p(d.getHours())}:${p(d.getMinutes())}`;
}


export default function ExportPage({ onBack } = {}) {
  const [inventory, setInventory] = useState(null);
  const [invError, setInvError] = useState(null);
  // Auswahl als Set<string> -- Toggle pro Set-Klick. Initialisiert leer, das
  // erste Inventory fuellt sie weiter unten mit dem ersten exportfaehigen Set.
  const [selectedSets, setSelectedSets] = useState(() => new Set());
  const [shortId, setShortId] = useState("");
  const [promoteState, setPromoteState] = useState(null);
  const [promoting, setPromoting] = useState(false);
  const [promoteResult, setPromoteResult] = useState(null);
  const [promoteError, setPromoteError] = useState(null);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState(null);
  const [runError, setRunError] = useState(null);

  const loadPromoteState = () => {
    fetchPromoteStatus()
      .then(setPromoteState)
      .catch(() => setPromoteState(null));
  };

  const loadInventory = () => {
    setInvError(null);
    fetchExportInventory()
      .then((body) => {
        setInventory(body);
        setSelectedSets((prev) => {
          // Inventorische Drift abfangen: nur Sets behalten, die noch
          // existieren. Sets ohne reference.json bleiben waehlbar -- sie
          // koennen zwar kein Gate fahren, wandern aber als Ordner+PNG-Paket
          // ins ZIP. Bei initial leerer Auswahl: erstes Set mit
          // reference.json vorbelegen, damit der Klick-Pfad "Set auswaehlen
          // -> Promote -> Export" unveraendert bleibt.
          const valid = new Set();
          const byName = new Map();
          for (const s of body?.sets || []) byName.set(s.name, s);
          for (const name of prev) {
            if (byName.has(name)) valid.add(name);
          }
          if (valid.size === 0) {
            const first = (body?.sets || []).find((s) => s.has_reference)
              || (body?.sets || [])[0];
            if (first) valid.add(first.name);
          }
          return valid;
        });
      })
      .catch((ex) => setInvError(ex.message || String(ex)));
  };

  useEffect(() => { loadInventory(); loadPromoteState(); }, []);

  const shortIdValid = !shortId || SHORT_ID_RE.test(shortId);

  // Alle Sets in 06-jsoned sind waehlbar.
  const selectableSets = useMemo(() => {
    if (!inventory?.sets) return [];
    return inventory.sets;
  }, [inventory]);

  const selectedList = useMemo(() => {
    // Reihenfolge wie im Inventory (alphabetisch), nicht in Klick-Reihenfolge --
    // dann ist die Naming-Vorschau stabil.
    if (!inventory?.sets) return [];
    return inventory.sets
      .filter((s) => selectedSets.has(s.name))
      .map((s) => s.name);
  }, [inventory, selectedSets]);

  // Stand in 07-final, nach Set-Namen indiziert.
  const promotedByName = useMemo(() => {
    const m = new Map();
    for (const s of promoteState?.sets || []) m.set(s.name, s);
    return m;
  }, [promoteState]);

  const clearResults = () => {
    setPromoteResult(null);
    setPromoteError(null);
    setRunResult(null);
    setRunError(null);
  };

  const toggleSet = (name) => {
    setSelectedSets((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
    // Ergebnisse gehoeren zur vorigen Auswahl -- beim Toggle verwerfen, damit
    // die Vorschau-Tabellen wieder auf statische Reasons zurueckfallen.
    clearResults();
  };

  const selectAll = () => {
    setSelectedSets(new Set(selectableSets.map((s) => s.name)));
    clearResults();
  };
  const selectNone = () => {
    setSelectedSets(new Set());
    clearResults();
  };

  // Sets ohne reference.json koennen kein Gate fahren -- ein Promote darauf
  // wuerde am CLI abprallen. Der Button laeuft nur mit den gate-faehigen.
  const promotableList = useMemo(() => {
    if (!inventory?.sets) return [];
    return inventory.sets
      .filter((s) => selectedSets.has(s.name) && s.has_reference)
      .map((s) => s.name);
  }, [inventory, selectedSets]);

  const canPromote = promotableList.length > 0 && !promoting && !running;
  const canRun = selectedList.length > 0 && shortIdValid && !running && !promoting;

  const onPromote = async () => {
    setPromoting(true);
    setPromoteResult(null);
    setPromoteError(null);
    setRunResult(null);
    setRunError(null);
    try {
      const body = await runPromote({ sets: promotableList });
      setPromoteResult(body);
    } catch (ex) {
      setPromoteError(ex.message || String(ex));
      if (ex.body) setPromoteResult(ex.body);
    } finally {
      setPromoting(false);
      loadPromoteState();
    }
  };

  const onRun = async () => {
    setRunning(true);
    setRunResult(null);
    setRunError(null);
    try {
      const body = await runExport({ sets: selectedList, short_id: shortId });
      setRunResult(body);
    } catch (ex) {
      // jpost wirft bei !ok mit ex.body = geparster JSON-Body. Den nehmen wir
      // gerne mit, damit der Fehler-Branch unten Summary + Reasons anzeigen
      // kann.
      setRunError(ex.message || String(ex));
      if (ex.body) setRunResult(ex.body);
    } finally {
      setRunning(false);
    }
  };

  // Records nach uid (task/id) indexieren, damit jede Set-Tabelle nur ihre
  // eigenen Eintraege bekommt. Der Promote-Lauf hat Vorrang: seine Reasons
  // kommen aus dem echten Gate, die des Exports sind nur abgeschrieben.
  const recordsByUid = useMemo(() => {
    const m = new Map();
    const source = promoteResult || runResult;
    if (!source) return m;
    for (const r of source.datasets || []) {
      const uid = r.uid || (r.task && r.id ? `${r.task}/${r.id}` : null);
      if (uid) m.set(uid, r);
    }
    return m;
  }, [promoteResult, runResult]);

  return (
    <div style={{
      fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
      padding: 16, background: "#fff", color: "#1f2328",
      maxWidth: 1200, margin: "0 auto",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12,
                    marginBottom: 16 }}>
        <button onClick={onBack} style={btnBase}>
          <ArrowLeft size={14} /> Overview
        </button>
        <h1 style={{ margin: 0, fontSize: 22 }}>Freigabe &amp; Export</h1>
        <span style={{ color: "#57606a", fontSize: 12,
                       fontFamily: "monospace" }}>
          06-jsoned → 07-final → export/
        </span>
        <button onClick={() => { loadInventory(); loadPromoteState(); }}
                style={btnBase} title="Inventory + 07-Stand neu laden">
          <RefreshCw size={12} /> reload
        </button>
      </div>

      {invError ? (
        <div style={{ padding: 12, border: "1px solid #cf222e", borderRadius: 6,
                      background: "#ffebe9", color: "#cf222e", marginBottom: 12 }}>
          Inventory-Fehler: {invError}
        </div>
      ) : null}

      {/* Set-Wahl (Multi-Select per Toggle) -- gilt fuer beide Schritte */}
      <div style={{ ...panel, marginBottom: 12 }}>
        <div style={{ ...panelTitle, display: "flex",
                      justifyContent: "space-between", alignItems: "center" }}>
          <span>Sets · {selectedList.length} gewaehlt</span>
          {selectableSets.length > 0 ? (
            <span style={{ display: "flex", gap: 6 }}>
              <button onClick={selectAll} style={btnBase}
                      disabled={selectedList.length === selectableSets.length}>
                alle
              </button>
              <button onClick={selectNone} style={btnBase}
                      disabled={selectedList.length === 0}>
                keine
              </button>
            </span>
          ) : null}
        </div>
        {!inventory ? (
          <div style={{ color: "#57606a", fontSize: 12 }}>laedt …</div>
        ) : (inventory.sets || []).length === 0 ? (
          <div style={{ color: "#999", fontSize: 12 }}>
            Keine Sets in data/06-jsoned.
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {inventory.sets.map((s) => {
              const on = selectedSets.has(s.name);
              const promoted = promotedByName.get(s.name);
              return (
                <button key={s.name}
                        onClick={() => toggleSet(s.name)}
                        title={s.has_reference
                          ? `${s.static_eligible}/${s.total} statisch gate-faehig`
                          : "ohne reference.json – kein Gate moeglich, nur Ordner + PNGs ins ZIP"}
                        style={{
                          ...btnBase,
                          border: on ? "1px solid #1f883d" : "1px solid #d0d7de",
                          background: on ? "#dafbe1" : "white",
                          color: "#1f2328",
                          fontWeight: on ? 600 : 400,
                          cursor: "pointer",
                        }}>
                  <strong style={{ fontFamily: "monospace" }}>{s.name}</strong>
                  <span style={{ color: on ? "#1f883d" : "#57606a",
                                 fontSize: 11 }}>
                    {s.static_eligible}/{s.total}
                  </span>
                  {promoted ? (
                    <span style={{ color: "#1f883d", fontSize: 11 }}
                          title={`in 07-final seit ${promoted.promoted_at}`}>
                      · 07: {promoted.eligible}
                    </span>
                  ) : null}
                  {!s.has_reference ? (
                    <span style={{ color: "#9a6700", fontSize: 11 }}>
                      ohne reference · nur PNGs
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Schritt 1: Promote nach 07-final */}
      <div style={{ ...panel, marginBottom: 12 }}>
        <div style={panelTitle}>
          <span style={stepBadge}>1</span> Freigabe nach 07-final
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center",
                      flexWrap: "wrap", marginBottom: 8 }}>
          <button onClick={onPromote} disabled={!canPromote}
                  title={"Faehrt das Gate (greenlit + isomorph gegen die "
                         + "Musterloesung) und schreibt die Gewinner nach "
                         + "data/07-final. Braucht den comparator-service."}
                  style={{ ...btnPrimary,
                           opacity: canPromote ? 1 : 0.5,
                           cursor: canPromote ? "pointer" : "not-allowed" }}>
            {promoting ? <RefreshCw size={14} className="spin" />
                       : <PackageCheck size={14} />}
            {promoting ? "prueft und schreibt …" : "Nach 07-final schicken"}
          </button>
          <span style={{ color: "#57606a", fontSize: 12 }}>
            {promotableList.length === 0
              ? "Kein gate-faehiges Set gewaehlt (reference.json noetig)."
              : `${promotableList.join(", ")} — ersetzt den bisherigen Stand dieser Sets.`}
          </span>
        </div>

        {/* Aktueller Stand in 07-final */}
        <div style={{ fontSize: 12, color: "#57606a" }}>
          {!promoteState || (promoteState.sets || []).length === 0 ? (
            <span style={{ color: "#9a6700" }}>
              <AlertTriangle size={12} style={{ verticalAlign: "-2px" }} />{" "}
              07-final ist noch leer — Eval und Export haben keine Datenbasis.
            </span>
          ) : (
            <span style={{ display: "flex", gap: 12, flexWrap: "wrap",
                           fontFamily: "monospace" }}>
              {promoteState.sets.map((s) => (
                <span key={s.name} title={s.promoted_at || ""}>
                  <strong>{s.name}</strong>: {s.eligible}/{s.total}{" "}
                  <span style={{ color: "#8c959f" }}>
                    ({shortStamp(s.promoted_at)})
                  </span>
                </span>
              ))}
            </span>
          )}
        </div>

        {promoteError && !promoteResult ? (
          <div style={{ marginTop: 8, padding: "6px 8px", borderRadius: 4,
                        background: "#ffebe9", border: "1px solid #cf222e",
                        color: "#cf222e", fontSize: 12 }}>
            <strong>Promote fehlgeschlagen:</strong> {promoteError}
          </div>
        ) : null}
        {promoteResult && promoteResult.ok ? (
          <div style={{ marginTop: 8, padding: "6px 8px", borderRadius: 4,
                        background: "#dafbe1", border: "1px solid #1f883d",
                        fontSize: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6,
                          color: "#1f883d", fontWeight: 700 }}>
              <CheckCircle2 size={14} /> 07-final aktualisiert
            </div>
            <div style={{ color: "#57606a", marginTop: 2 }}>
              {(promoteResult.sets || []).join(", ")} ·{" "}
              {promoteResult.summary?.eligible ?? "?"} von{" "}
              {promoteResult.summary?.total ?? "?"} promotet ·{" "}
              {promoteResult.elapsed_s ? `${promoteResult.elapsed_s}s` : ""}
            </div>
            <div style={{ color: "#57606a", fontFamily: "monospace",
                          fontSize: 11 }}>
              Log: {promoteResult.log_dir}/summary.json
            </div>
          </div>
        ) : promoteResult && !promoteResult.ok ? (
          <div style={{ marginTop: 8, padding: "6px 8px", borderRadius: 4,
                        background: "#ffebe9", border: "1px solid #cf222e",
                        fontSize: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6,
                          color: "#cf222e", fontWeight: 700 }}>
              <XCircle size={14} /> {promoteResult.error_type || "Fehler"}
            </div>
            <div style={{ marginTop: 2 }}>{promoteResult.error}</div>
          </div>
        ) : null}

        {promoteResult?.warnings?.length ? (
          <div style={{ marginTop: 8, padding: "6px 8px", borderRadius: 4,
                        background: "#fff4d6", border: "1px solid #d4a72c",
                        color: "#9a6700", fontSize: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6,
                          fontWeight: 600 }}>
              <AlertTriangle size={12} /> Warnings
            </div>
            <ul style={{ margin: "4px 0 0 18px", padding: 0 }}>
              {promoteResult.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          </div>
        ) : null}
      </div>

      {/* Gate-Vorschau pro gewaehltem Set */}
      {selectedList.length > 0 ? (
        <div style={{ ...panel, marginBottom: 12 }}>
          <div style={{ ...panelTitle, display: "flex",
                        justifyContent: "space-between", alignItems: "center" }}>
            <span>Gate-Vorschau</span>
            <span style={{ fontSize: 11, color: "#57606a" }}>
              {promoteResult
                ? `${promoteResult.summary?.eligible ?? "?"}/${promoteResult.summary?.total ?? "?"} nach Live-Gate`
                : `${selectedList.reduce((acc, name) => {
                    const s = inventory.sets.find((x) => x.name === name);
                    return acc + (s?.static_eligible ?? 0);
                  }, 0)}/${selectedList.reduce((acc, name) => {
                    const s = inventory.sets.find((x) => x.name === name);
                    return acc + (s?.total ?? 0);
                  }, 0)} statisch (nur Manifeste)`}
            </span>
          </div>
          {selectedList.map((name) => {
            const setObj = inventory.sets.find((x) => x.name === name);
            if (!setObj) return null;
            return (
              <div key={name} style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#1f2328",
                              marginBottom: 4, fontFamily: "monospace" }}>
                  {name}{" "}
                  <span style={{ color: "#57606a", fontWeight: 400 }}>
                    · {setObj.static_eligible}/{setObj.total} statisch
                  </span>
                </div>
                <SampleTable samples={setObj.samples}
                             recordsByUid={recordsByUid}
                             task={name} />
              </div>
            );
          })}
          <div style={{ fontSize: 11, color: "#57606a", marginTop: 6 }}>
            Gate-Passierer landen in 07-final (Eval-Datenbasis) und bekommen im
            ZIP ihre JSONs. Ordner + PNGs werden fuer alle Datensaetze gepackt,
            auch fuer blockierte.
          </div>
        </div>
      ) : null}

      {/* Schritt 2: Export */}
      <div style={{ ...panel, marginBottom: 12 }}>
        <div style={panelTitle}>
          <span style={stepBadge}>2</span> ZIP-Export
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center",
                      flexWrap: "wrap", marginBottom: 10 }}>
          <input
            type="text" value={shortId}
            onChange={(e) => setShortId(e.target.value)}
            placeholder="Short-ID, optional — z.B. kurs23"
            spellCheck={false}
            style={{
              padding: "6px 10px",
              border: `1px solid ${
                shortId && !shortIdValid ? "#cf222e" :
                shortId ? "#1f883d" : "#d0d7de"
              }`,
              borderRadius: 6, fontSize: 14, fontFamily: "monospace",
              minWidth: 280, outline: "none",
            }}
          />
          <span style={{ fontSize: 12, color: "#57606a",
                         fontFamily: "monospace" }}>
            → {previewBaseName(selectedList)}_YYYY-MM-DD_HHMMSS
            {shortId && shortIdValid ? `_${shortId}` : ""}.zip
          </span>
          {shortId && !shortIdValid ? (
            <span style={{ color: "#cf222e", fontSize: 12 }}>
              <AlertTriangle size={12} style={{ verticalAlign: "-2px" }} />{" "}
              nur a–z, 0–9, _ und – (Start: a–z oder 0–9), max 64 Zeichen
            </span>
          ) : null}
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center",
                      flexWrap: "wrap" }}>
          <button onClick={onRun} disabled={!canRun}
                  style={{ ...btnPrimary,
                           opacity: canRun ? 1 : 0.5,
                           cursor: canRun ? "pointer" : "not-allowed" }}>
            {running ? <RefreshCw size={14} className="spin" /> : <Download size={14} />}
            {running ? "exportiert …" : "Exportieren"}
          </button>
          {selectedList.length === 0 ? (
            <span style={{ color: "#57606a", fontSize: 12 }}>
              Mindestens ein Set waehlen.
            </span>
          ) : !shortIdValid ? (
            <span style={{ color: "#cf222e", fontSize: 12 }}>
              Short-ID ungueltig.
            </span>
          ) : (
            <span style={{ color: "#57606a", fontSize: 12 }}>
              Nimmt die JSONs aus dem aktuellen 07-Stand — kein Comparator noetig.
            </span>
          )}
        </div>
      </div>
      <style>{`@keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }
              .spin { animation: spin 1s linear infinite; }`}</style>

      {/* Run-Result */}
      {runError && !runResult ? (
        <div style={{ ...panel, borderColor: "#cf222e",
                      background: "#ffebe9", color: "#cf222e", marginBottom: 12 }}>
          <strong>Export fehlgeschlagen:</strong> {runError}
        </div>
      ) : null}
      {runResult && runResult.ok ? (
        <div style={{ ...panel, borderColor: "#1f883d",
                      background: "#dafbe1", marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8,
                        color: "#1f883d", fontWeight: 700 }}>
            <CheckCircle2 size={16} /> Export erstellt
          </div>
          <div style={{ fontSize: 12, marginTop: 4, fontFamily: "monospace",
                        color: "#1f2328" }}>
            ZIP: {runResult.zip_path}
          </div>
          <div style={{ fontSize: 12, fontFamily: "monospace",
                        color: "#57606a" }}>
            Log: {runResult.log_dir}/summary.json
          </div>
          <div style={{ fontSize: 12, color: "#57606a", marginTop: 4 }}>
            {(runResult.sets || []).join(", ")} ·{" "}
            {runResult.summary?.folders_copied ?? "?"} Ordner ·{" "}
            {runResult.summary?.jsons_eligible ?? "?"} mit JSONs ·{" "}
            {runResult.summary?.skipped ?? "?"} nur PNGs ·{" "}
            {runResult.file_count ?? "?"} Dateien ·{" "}
            {runResult.elapsed_s ? `${runResult.elapsed_s}s` : ""}
          </div>
          {runResult.per_set && runResult.per_set.length > 1 ? (
            <div style={{ fontSize: 11, color: "#57606a", marginTop: 6,
                          fontFamily: "monospace" }}>
              {runResult.per_set.map((p) =>
                `${p.set}: ${p.jsons_eligible}/${p.total} mit JSONs`
              ).join("  ·  ")}
            </div>
          ) : null}
          {runResult.warnings && runResult.warnings.length > 0 ? (
            <div style={{ marginTop: 8, padding: "6px 8px",
                          borderRadius: 4, background: "#fff4d6",
                          border: "1px solid #d4a72c", color: "#9a6700",
                          fontSize: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6,
                            fontWeight: 600 }}>
                <AlertTriangle size={12} /> Warnings
              </div>
              <ul style={{ margin: "4px 0 0 18px", padding: 0 }}>
                {runResult.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : runResult && !runResult.ok ? (
        <div style={{ ...panel, borderColor: "#cf222e",
                      background: "#ffebe9", marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8,
                        color: "#cf222e", fontWeight: 700 }}>
            <XCircle size={16} /> {runResult.error_type || "Fehler"}
          </div>
          <div style={{ fontSize: 12, marginTop: 4 }}>{runResult.error}</div>
          {runResult.summary ? (
            <div style={{ fontSize: 12, color: "#57606a", marginTop: 4 }}>
              {runResult.summary.total} geprueft ·{" "}
              {runResult.summary.jsons_eligible} mit JSONs ·{" "}
              {runResult.summary.skipped} nur PNGs ·{" "}
              Reasons:{" "}
              {Object.entries(runResult.summary.skip_reasons || {})
                .map(([k, v]) => `${reasonLabel(k)}: ${v}`)
                .join(" · ")}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
