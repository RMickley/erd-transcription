// MetaEditBlock — einheitlicher Meta- und Kommentar-Block. Wird in Submission,
// Correction, Additive und Final-Greenlight an genau einer Stelle definiert und
// überall identisch eingebunden, damit die Felder pro Datensatz kumuliert und
// stage-übergreifend konsistent sind.
//
// Felder (alle optional, View entscheidet via `value`/`onChange`):
//   notation                      — Dropdown gegen /api/notation + AddNotation
//   notationsabweichungen         — Freitext (Konventions-Abweichungen)
//   ausschlusskriterien           — Freitext (ausgefüllt = Datensatz fliegt raus)
//   einsendungsqualitaet          — Multi-Select Chips (z.B. handschriftliche Labels)
//   einsendungsqualitaet_text     — Freitext (Sonstiges zur Einsendungsqualität)
//   fehlerklassen                 — Multi-Select Chips gegen /api/fehlerklassen
//   fehlerklassen_text            — Freitext (konkrete Fehlerbeschreibung)
//   fehlerklassen_punkte          — Map {label -> number}, Punktabzug pro
//                                   angehakter Klasse. Wird außerhalb des
//                                   Dashboards ausgewertet, daher hier nur
//                                   erfassen, nicht summieren.
//   fehlerklassen_haeufigkeit     — Map {label -> number}, wie oft der Fehler
//                                   im Datensatz vorkommt. Steht neben Punkte,
//                                   damit Reviewer Häufigkeit × Abzug auf einen
//                                   Blick sieht.
//   kommentar                     — Freitext (allgemein)
//
// Props:
//   value      — aktueller State
//   onChange   — (patch) => void, mergt patch in value
//   onLog      — (action, payload) => void  (optional)
//   notations  — [{label,text}] aktuelle Lib
//   onSaveNotations    — async (list) => savedList
//   bausteine          — [{label,text}] aktuelle Fehlerklassen-Bausteine
//   onSaveBausteine    — async (list) => savedList
//   show       — Set<string> der sichtbaren Feld-Keys; default: alle. So kann
//                eine View ein Feld weglassen, ohne den Block zu forken.
//   section    — "notation" | "korrektur" | undefined. Convenience-Filter:
//                "notation" zeigt Notation+Ausschluss+Einsendungsqualität (Top-
//                Block der Verifikations-Seiten), "korrektur" zeigt Fehler-
//                klassen+Kommentar (Bottom-Block). undefined zeigt alles
//                (Standard, z.B. Final-Greenlight). `show` überschreibt
//                `section`, falls beides gesetzt ist.
import { useEffect, useState } from "react";
import {
  Check, Plus, X, ChevronRight,
} from "lucide-react";

const ALL_FIELDS = new Set([
  "notation", "notationsabweichungen", "ausschlusskriterien",
  "einsendungsqualitaet", "fehlerklassen", "kommentar",
]);

// Section-Filter: was rendert die Notation-Spalte vs. die Korrektur-Spalte.
// Wird verwendet, wenn die View den Block oben (notation) und unten (korrektur)
// getrennt rendert. Siehe sub/corr/corr-add-Views.
const SECTION_FIELDS = {
  notation: new Set([
    "notation", "notationsabweichungen", "ausschlusskriterien",
    "einsendungsqualitaet",
  ]),
  korrektur: new Set(["fehlerklassen", "kommentar"]),
};

// Vorgabe-Chips für Einsendungsqualität. Freitext-Feld fängt alles Weitere.
const EINSENDUNGSQUALITAET_OPTIONS = [
  "handschriftliche Labels",
  "handschriftlicher Graph",
  "gedruckte Labels",
  "gedruckter Graph",
  "digital",
  "fotografiert",
];

const CSS = `
.meb{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
  color:#1a1a18;margin-top:14px}
.meb *{box-sizing:border-box}
.meb-title{font-size:13px;font-weight:700;color:#5f5e5a;letter-spacing:.04em;
  text-transform:uppercase;margin:0 0 6px}
.meb-grid{display:grid;gap:14px}
.meb-grid-1{grid-template-columns:1fr}
.meb-grid-2{grid-template-columns:1fr 1fr}
.meb-grid-3{grid-template-columns:1fr 1fr 1fr}
.meb-grid-4{grid-template-columns:1fr 1fr 1fr 1fr}
@media(max-width:900px){
  .meb-grid-2,.meb-grid-3,.meb-grid-4{grid-template-columns:1fr}
}
.meb-col h4{margin:0 0 4px;font-size:12.5px;color:#5f5e5a;font-weight:700;
  letter-spacing:.04em;text-transform:uppercase}
.meb-field{display:block;font-size:12px;color:#5f5e5a;margin-top:6px}
.meb-mini{font-size:11.5px;color:#888780;margin:2px 0 4px}
.meb-input,.meb-select,.meb-textarea{
  width:100%;font-family:inherit;font-size:13px;padding:6px 8px;
  border:.5px solid rgba(0,0,0,.22);border-radius:8px;background:#fff;color:#1a1a18}
.meb-textarea{resize:vertical;line-height:1.4;min-height:100px}
.meb-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.meb-multi{display:flex;flex-wrap:wrap;gap:5px;padding:6px;background:#fff;
  border:.5px solid rgba(0,0,0,.22);border-radius:8px;min-height:42px}
.meb-chip{padding:3px 8px;border-radius:6px;background:#e6f1fb;color:#0c447c;
  font-size:12px;display:inline-flex;gap:5px;align-items:center;cursor:pointer}
.meb-chip.is-off{background:#f2f0ea;color:#888780}
.meb-pkt{display:flex;align-items:center;gap:6px;padding:4px 8px;border:.5px solid rgba(0,0,0,.12);
  border-radius:6px;background:#faf9f5;font-size:12px;margin-top:4px;flex-wrap:wrap}
.meb-pkt input{width:64px;font-family:inherit;font-size:12px;padding:3px 6px;
  border:.5px solid rgba(0,0,0,.22);border-radius:6px;background:#fff}
.meb-pkt-lbl{font-size:11px;color:#888780;margin-right:-2px}
.meb-pkt-total{font-size:11px;color:#5f5e5a;background:#e6f1fb;
  padding:2px 6px;border-radius:5px;font-weight:600}
.meb-btn{font-family:inherit;background:#fff;border:.5px solid rgba(0,0,0,.22);
  border-radius:6px;padding:4px 8px;font-size:12px;color:#1a1a18;cursor:pointer;
  display:inline-flex;align-items:center;gap:5px}
.meb-btn:hover{background:#f2f0ea}
.meb-btn-pri{background:#e6f1fb;color:#0c447c;border-color:#185fa5;font-weight:600}
.meb-disclosure summary{cursor:pointer;font-size:12.5px;color:#5f5e5a;padding:6px 0;
  display:flex;align-items:center;gap:6px}
.meb-baust-row{display:grid;grid-template-columns:1.4fr 3fr auto;gap:6px;
  align-items:start;margin-bottom:4px}
.meb-inline{font:inherit;font-size:13px;color:inherit;border:none;
  border-bottom:1.5px solid #185fa5;background:transparent;padding:1px 2px;
  outline:none;min-width:80px}
`;

function AddNotation({ onAdd }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState("");
  if (!open) {
    return (
      <button className="meb-btn" onClick={() => setOpen(true)} title="Notation hinzufügen">
        <Plus size={12} /> neu
      </button>
    );
  }
  return (
    <input
      autoFocus className="meb-inline" placeholder="Notation…" value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { const t = v.trim(); if (t) onAdd(t); setOpen(false); setV(""); }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") { setOpen(false); setV(""); }
      }}
    />
  );
}

function NotationenEditor({ notations, onSave, onLog }) {
  const [list, setList] = useState(notations);
  useEffect(() => setList(notations), [notations]);
  const updateAt = (i, k, v) => setList((l) => l.map((b, j) => j === i ? { ...b, [k]: v } : b));
  const removeAt = (i) => setList((l) => l.filter((_, j) => j !== i));
  const add = () => setList((l) => [...l, { label: "", text: "" }]);
  const save = async () => {
    onLog?.("meta.notation_save", { count: list.length });
    const saved = await onSave(list);
    if (saved) setList(saved);
  };
  return (
    <details className="meb-disclosure">
      <summary><ChevronRight size={13} /> Notations-Typen verwalten ({list.length})</summary>
      <div style={{ marginTop: 6, padding: 10, background: "#fff",
                    border: ".5px solid rgba(0,0,0,.22)", borderRadius: 8 }}>
        {list.map((b, i) => (
          <div className="meb-baust-row" key={i}>
            <input className="meb-input" placeholder="Label" value={b.label}
                   onChange={(e) => updateAt(i, "label", e.target.value)} />
            <input className="meb-input" placeholder="Beschreibung" value={b.text}
                   onChange={(e) => updateAt(i, "text", e.target.value)} />
            <button className="meb-btn" title="Zeile entfernen" onClick={() => removeAt(i)}>
              <X size={12} />
            </button>
          </div>
        ))}
        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          <button className="meb-btn" onClick={add}><Plus size={12} /> Zeile</button>
          <button className="meb-btn meb-btn-pri" onClick={save}>Notations-Liste speichern</button>
        </div>
      </div>
    </details>
  );
}

function BausteineEditor({ bausteine, onSave, onLog }) {
  const [list, setList] = useState(bausteine);
  useEffect(() => setList(bausteine), [bausteine]);
  const updateAt = (i, k, v) => setList((l) => l.map((b, j) => j === i ? { ...b, [k]: v } : b));
  const removeAt = (i) => setList((l) => l.filter((_, j) => j !== i));
  const add = () => setList((l) => [...l, { label: "", text: "" }]);
  const save = async () => {
    onLog?.("meta.bausteine_save", { count: list.length });
    const saved = await onSave(list);
    if (saved) setList(saved);
  };
  return (
    <details className="meb-disclosure">
      <summary><ChevronRight size={13} /> Fehlerklassen-Bausteine verwalten ({list.length})</summary>
      <div style={{ marginTop: 6, padding: 10, background: "#fff",
                    border: ".5px solid rgba(0,0,0,.22)", borderRadius: 8 }}>
        {list.map((b, i) => (
          <div className="meb-baust-row" key={i}>
            <input className="meb-input" placeholder="Label" value={b.label}
                   onChange={(e) => updateAt(i, "label", e.target.value)} />
            <input className="meb-input" placeholder="Beschreibung" value={b.text}
                   onChange={(e) => updateAt(i, "text", e.target.value)} />
            <button className="meb-btn" title="Zeile entfernen" onClick={() => removeAt(i)}>
              <X size={12} />
            </button>
          </div>
        ))}
        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          <button className="meb-btn" onClick={add}><Plus size={12} /> Zeile</button>
          <button className="meb-btn meb-btn-pri" onClick={save}>Bausteine speichern</button>
        </div>
      </div>
    </details>
  );
}

export default function MetaEditBlock({
  value, onChange, onLog,
  notations = [], onSaveNotations,
  bausteine = [], onSaveBausteine,
  show, section,
}) {
  const visible = show instanceof Set
    ? show
    : (section && SECTION_FIELDS[section]) || ALL_FIELDS;
  const v = value || {};
  const patch = (p) => onChange?.(p);

  // Optionen für Multi-Selects -- stale Werte (im Datensatz, nicht mehr in Lib)
  // bleiben sichtbar, damit alte Eintraege nicht still verschwinden.
  const notationOptions = Array.from(new Set([
    "", ...notations.map((n) => n.label),
    ...(v.notation ? [v.notation] : []),
  ]));
  const fkOptions = Array.from(new Set([
    ...bausteine.map((b) => b.label),
    ...(Array.isArray(v.fehlerklassen) ? v.fehlerklassen : []),
  ]));
  const eqSelected = Array.isArray(v.einsendungsqualitaet) ? v.einsendungsqualitaet : [];
  const fkSelected = Array.isArray(v.fehlerklassen) ? v.fehlerklassen : [];
  const fkPunkte = (v.fehlerklassen_punkte && typeof v.fehlerklassen_punkte === "object")
                   ? v.fehlerklassen_punkte : {};
  const fkHaeufigkeit = (v.fehlerklassen_haeufigkeit && typeof v.fehlerklassen_haeufigkeit === "object")
                       ? v.fehlerklassen_haeufigkeit : {};

  const toggleEq = (opt) => {
    const on = eqSelected.includes(opt);
    onLog?.(on ? "meta.einsendungsqualitaet_off" : "meta.einsendungsqualitaet_on", { label: opt });
    patch({ einsendungsqualitaet: on ? eqSelected.filter((x) => x !== opt) : [...eqSelected, opt] });
  };
  const toggleFk = (opt) => {
    const on = fkSelected.includes(opt);
    onLog?.(on ? "meta.fehlerklasse_off" : "meta.fehlerklasse_on", { label: opt });
    const nextSel = on ? fkSelected.filter((x) => x !== opt) : [...fkSelected, opt];
    const nextPkt = { ...fkPunkte };
    const nextHae = { ...fkHaeufigkeit };
    if (on) { delete nextPkt[opt]; delete nextHae[opt]; }
    patch({
      fehlerklassen: nextSel,
      fehlerklassen_punkte: nextPkt,
      fehlerklassen_haeufigkeit: nextHae,
    });
  };
  const setPunkte = (label, raw) => {
    const next = { ...fkPunkte };
    const s = String(raw).trim().replace(",", ".");
    if (s === "") delete next[label];
    else {
      const n = Number(s);
      if (!Number.isFinite(n)) return;
      next[label] = n;
    }
    patch({ fehlerklassen_punkte: next });
  };
  const setHaeufigkeit = (label, raw) => {
    const next = { ...fkHaeufigkeit };
    const s = String(raw).trim();
    if (s === "") delete next[label];
    else {
      // Häufigkeit ist eine Anzahl -- positive Ganzzahl. Negative oder leere
      // Eingaben werden verworfen, damit ein versehentliches Minus den
      // Reviewer nicht spaeter verwirrt.
      const n = Number(s);
      if (!Number.isFinite(n) || n < 0) return;
      next[label] = Math.round(n);
    }
    patch({ fehlerklassen_haeufigkeit: next });
  };

  // Spalten dynamisch zusammenstellen -- pro Spalte wird nur gerendert, wenn
  // mindestens ein Feld der Spalte sichtbar ist. So skaliert das Grid sauber
  // von 1 (z.B. nur Kommentar) bis 4 Spalten (Final-Greenlight).
  const showNotationCol = visible.has("notation")
    || visible.has("notationsabweichungen")
    || visible.has("ausschlusskriterien");
  const showEinsendungCol = visible.has("einsendungsqualitaet");
  const showFehlerCol = visible.has("fehlerklassen");
  const showKommentarCol = visible.has("kommentar");
  const colCount = [showNotationCol, showEinsendungCol, showFehlerCol, showKommentarCol]
    .filter(Boolean).length;
  const gridClass = "meb-grid meb-grid-" + Math.max(1, Math.min(4, colCount));

  // Überschrift hängt am Section: oben "Notation & Einsendung", unten
  // "Fehlerklassen & Kommentar" -- so weiss der Reviewer, wo welcher Block hin
  // gehört, ohne dass beide den generischen Titel "Metadaten & Kommentar" tragen.
  const blockTitle = section === "notation"
    ? "Notation & Einsendungsqualität"
    : section === "korrektur"
      ? "Fehlerklassen & Kommentar"
      : "Metadaten & Kommentar";

  return (
    <div className="meb">
      <style>{CSS}</style>
      <div className="meb-title">{blockTitle}</div>
      <div className={gridClass}>

        {/* ----- Spalte: Notation + Ausschluss ----- */}
        {showNotationCol && (
          <div className="meb-col">
            {visible.has("notation") && (
              <>
                <h4>Notation</h4>
                <label className="meb-field">Notations-Typ</label>
                <div className="meb-row" style={{ marginTop: 2 }}>
                  <select
                    className="meb-select"
                    style={{ flex: 1 }}
                    value={v.notation || ""}
                    onChange={(e) => {
                      onLog?.("meta.set_notation", { notation: e.target.value });
                      patch({ notation: e.target.value });
                    }}
                  >
                    {notationOptions.map((x) => (
                      <option key={x} value={x}>{x || "— (keine Angabe) —"}</option>
                    ))}
                  </select>
                  <AddNotation onAdd={async (n) => {
                    onLog?.("meta.add_notation", { notation: n });
                    patch({ notation: n });
                    if (onSaveNotations) {
                      try {
                        const merged = notations.some((b) => b.label === n)
                          ? notations
                          : [...notations, { label: n, text: "" }];
                        await onSaveNotations(merged);
                      } catch (ex) {
                        onLog?.("meta.add_notation_save_failed", { error: ex?.message || "?" });
                      }
                    }
                  }} />
                </div>
              </>
            )}
            {visible.has("notationsabweichungen") && (
              <>
                <label className="meb-field">Notationsabweichungen (Freitext)</label>
                <div className="meb-mini">Was weicht über den Typ hinaus von der internen Konvention ab?</div>
                <textarea
                  className="meb-textarea"
                  rows={5}
                  value={v.notationsabweichungen || ""}
                  onChange={(e) => patch({ notationsabweichungen: e.target.value })}
                  onBlur={(e) => onLog?.("meta.edit_notationsabweichungen", { len: e.target.value.length })}
                  placeholder="z.B. „Kardinalitäten als (min,max) statt Crow's-Foot“…"
                />
              </>
            )}
            {visible.has("ausschlusskriterien") && (
              <>
                <label className="meb-field">Ausschlusskriterien</label>
                <div className="meb-mini">ausgefüllt = Datensatz fliegt raus; leer = abgesegnet.</div>
                <textarea
                  className="meb-textarea"
                  rows={4}
                  value={v.ausschlusskriterien || ""}
                  onChange={(e) => patch({ ausschlusskriterien: e.target.value })}
                  onBlur={(e) => onLog?.("meta.edit_ausschluss", { len: e.target.value.length })}
                  placeholder="Begründung für Ausschluss (leer lassen wenn ok)…"
                />
              </>
            )}
            {visible.has("notation") && onSaveNotations && (
              <div style={{ marginTop: 8 }}>
                <NotationenEditor notations={notations} onSave={onSaveNotations} onLog={onLog} />
              </div>
            )}
          </div>
        )}

        {/* ----- Spalte: Einsendungsqualität ----- */}
        {showEinsendungCol && (
          <div className="meb-col">
            <h4>Einsendungsqualität</h4>
            <label className="meb-field">Auffälligkeiten an der Einsendung</label>
            <div className="meb-mini">
              Beobachtungen zur Beschaffenheit der Einsendung — handschriftlich, gedruckt, digital, etc.
            </div>
            <div className="meb-multi">
              {EINSENDUNGSQUALITAET_OPTIONS.map((opt) => {
                const on = eqSelected.includes(opt);
                return (
                  <span key={opt}
                    className={"meb-chip" + (on ? "" : " is-off")}
                    onClick={() => toggleEq(opt)}>
                    {on ? <Check size={11} /> : <Plus size={11} />}{opt}
                  </span>
                );
              })}
              {eqSelected.filter((x) => !EINSENDUNGSQUALITAET_OPTIONS.includes(x)).map((opt) => (
                <span key={opt} className="meb-chip" onClick={() => toggleEq(opt)}>
                  <Check size={11} />{opt}
                </span>
              ))}
            </div>
            <label className="meb-field">Sonstiges (Freitext)</label>
            <textarea
              className="meb-textarea"
              rows={3}
              value={v.einsendungsqualitaet_text || ""}
              onChange={(e) => patch({ einsendungsqualitaet_text: e.target.value })}
              onBlur={(e) => onLog?.("meta.edit_einsendungsqualitaet_text", { len: e.target.value.length })}
              placeholder="z.B. „Tinte verwischt“, „nur Teilausschnitt abgegeben“…"
            />
          </div>
        )}

        {/* ----- Spalte: Fehlerklassen ----- */}
        {showFehlerCol && (
          <div className="meb-col">
            <h4>Fehlerklassen</h4>
            <label className="meb-field">Bausteine</label>
            <div className="meb-multi">
              {fkOptions.length === 0 && (
                <span className="meb-mini">noch keine Bausteine angelegt</span>
              )}
              {fkOptions.map((opt) => {
                const on = fkSelected.includes(opt);
                return (
                  <span key={opt}
                    className={"meb-chip" + (on ? "" : " is-off")}
                    onClick={() => toggleFk(opt)}>
                    {on ? <Check size={11} /> : <Plus size={11} />}{opt}
                  </span>
                );
              })}
            </div>
            {fkSelected.length > 0 && (
              <div style={{ marginTop: 6 }}>
                <div className="meb-mini">Häufigkeit & Punktabzug pro Klasse (optional)</div>
                {fkSelected.map((lbl) => {
                  const b = bausteine.find((x) => x.label === lbl);
                  // Pro-Inzidenz-Anzeige: der Punkt-Wert ist bereits der Abzug
                  // pro Vorkommen, also kein Produkt mit Häufigkeit bilden --
                  // sonst suggeriert es einen Gesamt-Abzug, der nirgends so
                  // berechnet wird. Häufigkeit bleibt fuer sich stehen.
                  const pkt = fkPunkte[lbl];
                  const perInc = Number.isFinite(pkt) ? pkt : null;
                  return (
                    <div className="meb-pkt" key={lbl}>
                      <b style={{ minWidth: 110 }}>{lbl}</b>
                      <span className="meb-pkt-lbl">Häufigkeit</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="—"
                        title="Wie oft kommt dieser Fehler im Datensatz vor?"
                        value={fkHaeufigkeit[lbl] != null ? String(fkHaeufigkeit[lbl]) : ""}
                        onChange={(e) => setHaeufigkeit(lbl, e.target.value)}
                        onBlur={(e) => onLog?.("meta.set_haeufigkeit", { label: lbl, value: e.target.value })}
                      />
                      <span className="meb-pkt-lbl">Punkte</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="—"
                        title="Punktabzug pro Vorkommen."
                        value={fkPunkte[lbl] != null ? String(fkPunkte[lbl]) : ""}
                        onChange={(e) => setPunkte(lbl, e.target.value)}
                        onBlur={(e) => onLog?.("meta.set_punkte", { label: lbl, value: e.target.value })}
                      />
                      {perInc != null && (
                        <span className="meb-pkt-total" title="Punktabzug pro Vorkommen dieser Fehlerklasse (kein Gesamt-Abzug).">
                          −{perInc} pro Inzidenz
                        </span>
                      )}
                      {b?.text && (
                        <span style={{ color: "#888780", flexBasis: "100%", marginTop: 2 }}>
                          {b.text}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <label className="meb-field">Konkrete Fehlerbeschreibung (Freitext)</label>
            <textarea
              className="meb-textarea"
              rows={4}
              value={v.fehlerklassen_text || ""}
              onChange={(e) => patch({ fehlerklassen_text: e.target.value })}
              onBlur={(e) => onLog?.("meta.edit_fehlerklassen_text", { len: e.target.value.length })}
            />
            {onSaveBausteine && (
              <div style={{ marginTop: 8 }}>
                <BausteineEditor bausteine={bausteine} onSave={onSaveBausteine} onLog={onLog} />
              </div>
            )}
          </div>
        )}

        {/* ----- Spalte: Kommentar ----- */}
        {showKommentarCol && (
          <div className="meb-col">
            <h4>Allgemeiner Kommentar</h4>
            <div className="meb-mini">Freitext fürs Manifest — Beobachtungen, Hinweise für die nächste Stage.</div>
            <textarea
              className="meb-textarea"
              rows={14}
              value={v.kommentar || ""}
              onChange={(e) => patch({ kommentar: e.target.value })}
              onBlur={(e) => onLog?.("meta.edit_kommentar", { len: e.target.value.length })}
              placeholder="z.B. „PNG schwer lesbar“, „Notation gemischt“, „ISA fehlt vermutlich“…"
            />
          </div>
        )}
      </div>
    </div>
  );
}
