import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw, ShieldCheck, Package } from "lucide-react";
import { fetchOverview, fetchReferenceMatch } from "../api.js";
import {
  Dot, OkBadge, MetaFlag, MicroLamp, JumpButton, spaNavClick,
} from "../ui/cells.jsx";

// Stage-Pille im OkBadge-Stil, aber ohne Text: nur farbiger Block + Tooltip.
// Vier Status: greenlit/grün, in_Arbeit/gelb, geblockt/rot, offen/grau.
function StageBadge({ entry, label }) {
  let bg = "#f6f8fa", border = "#d0d7de", statusText = "—";
  if (entry) {
    const status = entry.status;
    statusText = status || "—";
    if (status === "greenlit")        { bg = "#1f883d"; border = "#1a7f37"; }
    else if (status === "in_Arbeit")  { bg = "#d4a72c"; border = "#9a6700"; }
    else if (status === "geblockt")   { bg = "#cf222e"; border = "#a40e26"; }
    else if (status === "offen")      { bg = "#d0d7de"; border = "#afb8c1"; }
  }
  const tip = [
    label || null,
    entry ? `Status: ${statusText}` : "kein Manifest-Eintrag",
    entry && entry.ausschlusskriterien
      ? `Ausschluss: ${entry.ausschlusskriterien}` : null,
    entry && entry.greenlit_at ? `greenlit_at: ${entry.greenlit_at}` : null,
  ].filter(Boolean).join("\n");
  return (
    <span
      title={tip}
      style={{
        display: "inline-block",
        width: 22, height: 12,
        background: bg,
        border: `1px solid ${border}`,
        borderRadius: 4,
        verticalAlign: "middle",
        cursor: "help",
      }}
    />
  );
}

import { FILE_SLOTS, COMPACT_FILE_KEYS, compactFilesDots, computeStats, QUALITAET_BUCKETS, aggregateStats, buildWarnings, isFullyCurated } from "../domain/overview.js";

// Vier visuelle Bloecke der Item-Zeile. Reihenfolge links-rechts:
// 1. Meta (Notation + Qualität, JumpButton zur Meta-Check-Seite)
// 2. Dateien (Validierungs-Status pro JSON + Schema + Notation)
// 3. Kommentar (allgemeiner Kommentar aus meta.kommentar, Volltext)
// 4. Workflow (Reviewer-Stages sub/corr/add + Reference-Match)
const BLOCK_FILES = {
  bg: "#eef4fb", border: "#5780b5", label: "Dateien",
  tip: "Pro JSON eine Vier-Lampen-Gruppe: präsent · input-konform · schema-konform · notation-konform. Grauer Strich = nicht prüfbar.",
};
const BLOCK_FLOW = {
  bg: "#f4fbf6", border: "#1f883d", label: "Workflow",
  tip: "Reviewer-Stage-Status (sub/corr/add) + Reference-Match-Lampe.",
};
const BLOCK_META = {
  bg: "#fbf3fc", border: "#8250df", label: "Meta",
  tip: "Pflege-Status der meta.json: ist die Notation angegeben? ist die Qualität klassifiziert? Sprung-Button öffnet den Meta-Check.",
};
const BLOCK_COMMENT = {
  bg: "#fffaf2", border: "#bf8700", label: "Kommentar",
  tip: "Ausschluss-Begruendung (meta.ausschlusskriterien, rot) + allgemeiner Kommentar (meta.kommentar). Volltext, wrappt mehrzeilig.",
};

const META_BLOCK_COLS = 2;





const cellStyle = {
  padding: "4px 8px",
  borderBottom: "1px solid #eaeef2",
  fontSize: 12,
  verticalAlign: "middle",
};

const headStyle = {
  ...cellStyle,
  background: "#f6f8fa",
  fontWeight: 600,
  borderBottom: "2px solid #d0d7de",
  textAlign: "left",
};

function blockStart(block, extra = {}) {
  return {
    ...cellStyle,
    background: block.bg,
    borderLeft: `2px solid ${block.border}`,
    ...extra,
  };
}

function blockCell(block, extra = {}) {
  return { ...cellStyle, background: block.bg, ...extra };
}


// Tipps fuer die KPI-Spalten -- einmal definiert, damit Header und ggf.
// spaeter Filter denselben Wortlaut benutzen.
// band: alternierender Hintergrund fuers Auge ("alle 2 Spalten" -- Items
// allein, dann sub-Paar, corr-Paar, add-Paar, 3/3 allein, fail-Paar).
const KPI_BAND_BG = ["white", "#f6f8fb"];
const KPI_COLS = [
  { key: "items",          band: 0, label: "Items",         tip: "Anzahl Datensätze." },
  { key: "sub_present",    band: 1, label: "sub vorh.",     tip: "submission.json vorhanden." },
  { key: "sub_greenlit",   band: 1, label: "sub greenlit",  tip: "submission_check_manifest: status=greenlit." },
  { key: "corr_present",   band: 0, label: "corr vorh.",    tip: "correction.json vorhanden." },
  { key: "corr_greenlit",  band: 0, label: "corr greenlit", tip: "correction_check_manifest: status=greenlit." },
  { key: "add_present",    band: 1, label: "add vorh.",     tip: "correction_additive.json vorhanden." },
  { key: "add_greenlit",   band: 1, label: "add greenlit",  tip: "additive_check_manifest: status=greenlit." },
  { key: "fully_greenlit", band: 0, label: "3/3",           tip: "Alle drei Stages greenlit.", accent: true },
  { key: "schema_fail",    band: 1, label: "Schema fail",   tip: "schema_ok=false (Strukturparser fehlgeschlagen). Fehlende submission.json zählt NICHT als Schema-Fail.", danger: true },
  { key: "notation_fail",  band: 1, label: "Notation fail", tip: "validate-Step liefert passed=false (Notation nicht konform).", danger: true },
];

function StatsRow({ row, isTotal }) {
  // isTotal-Zeile ueberlagert das Banding (durchgehende Akzent-Farbe), damit
  // sie als Summary klar absticht. Sonst greift KPI_BAND_BG pro Spalte.
  return (
    <tr style={{ fontWeight: isTotal ? 700 : 400 }}>
      <td style={{
        ...cellStyle, padding: "6px 10px",
        borderRight: "1px solid #d0d7de",
        fontFamily: isTotal ? "inherit" : "monospace",
        background: isTotal ? "#eef3f8" : "white",
      }}>
        {row.label}
      </td>
      {KPI_COLS.map((col) => {
        const v = row[col.key];
        const denom = col.key === "items" ? null : row.items;
        const isZero = v === 0;
        let color = "#1f2328";
        if (col.danger && v > 0) color = "#cf222e";
        else if (col.accent && v > 0) color = "#1f883d";
        else if (isZero) color = "#999";
        const bg = isTotal ? "#eef3f8" : KPI_BAND_BG[col.band];
        return (
          <td
            key={col.key}
            title={col.tip}
            style={{
              ...cellStyle, textAlign: "right", padding: "6px 10px", color,
              background: bg,
              fontWeight: col.accent ? 700 : (isTotal ? 700 : 500),
              cursor: "help",
            }}
          >
            {v}{denom != null ? <span style={{ color: "#aaa", fontWeight: 400 }}>/{denom}</span> : null}
          </td>
        );
      })}
    </tr>
  );
}

function StatsTable({ stats }) {
  return (
    <div style={{
      border: "1px solid #d0d7de", borderRadius: 6, overflow: "hidden",
      marginBottom: 12, background: "white",
    }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th
              title="Task-Name bzw. Gesamtsumme über alle Tasks."
              style={{
                ...headStyle, padding: "6px 10px",
                borderRight: "1px solid #d0d7de", cursor: "help",
              }}
            >
              Task
            </th>
            {KPI_COLS.map((col) => (
              <th
                key={col.key}
                title={col.tip}
                style={{
                  ...headStyle, padding: "6px 10px", textAlign: "right",
                  fontSize: 11, cursor: "help",
                  background: KPI_BAND_BG[col.band],
                  color: col.danger ? "#cf222e" : (col.accent ? "#1f883d" : "#1f2328"),
                }}
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <StatsRow row={stats.total} isTotal />
          {stats.perTask.map((row) => (
            <StatsRow key={row.label} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

// --------------------------------------------------------- StatsBlocks
//
// Vier Auswertungs-Bloecke unter der KPI-Tabelle. Jeder Block aggregiert die
// flache Item-Liste auf einen anderen Aspekt:
//
//   1. Korrektur-Matrix: Aufschluesselung der korrigierten Einsendungen.
//      Zellen: korrigiert (=corr greenlit insgesamt) / volle Punktzahl
//      (=greenlit + leere fehlerklassen) / mit Abzug (=greenlit + fehlerklassen
//      vorhanden). 'korrigiert' ist die Summen-Zelle, voll+abzug die
//      Aufteilung darunter.
//   2. Ablehnungen: Submissions mit rotem Status (geblockt).
//      Pro Eintrag werden Ausschluss-Begruendung (meta.ausschlusskriterien)
//      UND allgemeiner Kommentar (meta.kommentar) angezeigt, sofern vorhanden.
//   3. Meta-Metadaten: notation-Verteilung + Schrift/Druck-Mix aus
//      meta.einsendungsqualitaet (s. QUALITAET_BUCKETS).
//   4. Fehlerklassen-Aggregat: pro Klasse Count + Punkte-Summe ueber alle
//      Items, in denen sie auftaucht. Punkte = sum(fehlerklassen_punkte[fk]).
//      Die Formel bleibt vorlaeufig (siehe MetaEditBlock-Edit "pro Inzidenz");
//      sobald Haeufigkeit konsequent gepflegt wird, kann der Block sie
//      einbeziehen.



const blockBoxStyle = {
  border: "1px solid #d0d7de", borderRadius: 6, background: "white",
  padding: "8px 12px", fontSize: 12, color: "#1f2328",
  display: "flex", flexDirection: "column", gap: 6, minWidth: 0,
};
const blockTitleStyle = {
  fontWeight: 700, fontSize: 12, color: "#57606a",
  textTransform: "uppercase", letterSpacing: 0.4,
  borderBottom: "1px solid #eaeef2", paddingBottom: 4, marginBottom: 2,
};

function KorrekturMatrix({ matrix, total }) {
  // 3 Zellen: korrigiert (Summen-Zelle, blau) + Aufteilung voll/abzug.
  // korrigiert = voll + abzug. Prozent immer bezogen auf alle Einsendungen,
  // damit der Reviewer den Fortschritt zum Gesamt-Pool sieht.
  const cells = [
    { key: "korrigiert", label: "korrigiert",        value: matrix.korrigiert,
      bg: "#ddf4ff", fg: "#0969da",
      tip: "Items mit correction_check_manifest status=greenlit (Summe aus 'volle Punktzahl' und 'mit additive')." },
    { key: "voll",       label: "volle Punktzahl",   value: matrix.voll,
      bg: "#dafbe1", fg: "#1f883d",
      tip: "Items mit greenlit-Korrektur OHNE correction_additive.json — die Korrektur war vollstaendig." },
    { key: "additive",   label: "mit additive",      value: matrix.additive,
      bg: "#fff8c5", fg: "#9a6700",
      tip: "Items mit greenlit-Korrektur UND vorhandener correction_additive.json — die Korrektur war unvollstaendig und musste ergaenzt werden." },
  ];
  return (
    <div style={blockBoxStyle}>
      <div style={blockTitleStyle} title="Aufschluesselung der korrigierten Einsendungen. korrigiert = voll + Abzug. Prozent bezogen auf alle Einsendungen.">
        Korrektur-Matrix
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
        {cells.map((c) => {
          const pct = total ? Math.round((c.value / total) * 100) : 0;
          return (
            <div key={c.key}
                 title={c.tip}
                 style={{
                   background: c.bg, color: c.fg,
                   border: `1px solid ${c.fg}33`, borderRadius: 4,
                   padding: "6px 8px", textAlign: "center", cursor: "help",
                 }}>
              <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.1 }}>{c.value}</div>
              <div style={{ fontSize: 10, opacity: 0.85 }}>{c.label}</div>
              <div style={{ fontSize: 10, opacity: 0.6 }}>{pct}%</div>
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 10, color: "#999" }}>
        Basis: {total} Einsendungen.
      </div>
    </div>
  );
}

function AblehnungsBlock({ ablehnungen }) {
  const total = ablehnungen.length;
  return (
    <div style={blockBoxStyle}>
      <div style={blockTitleStyle}
           title="Submissions mit Status=geblockt. Pro Eintrag: Ausschluss-Begruendung (meta.ausschlusskriterien) + allgemeiner Kommentar (meta.kommentar), falls vorhanden.">
        Ablehnungen (Submission)
      </div>
      <div style={{ fontSize: 12 }}>
        <strong style={{ fontSize: 18, color: total ? "#cf222e" : "#999" }}>{total}</strong>
        <span style={{ color: "#57606a", marginLeft: 6 }}>
          mit rotem Submission-Status
        </span>
      </div>
      {total ? (
        <ul style={{ margin: 0, padding: 0, listStyle: "none",
                     maxHeight: 220, overflowY: "auto",
                     border: "1px solid #eaeef2", borderRadius: 4 }}>
          {ablehnungen.map((a) => (
            <li key={a.uid}
                style={{
                  padding: "4px 6px",
                  borderBottom: "1px solid #f6f8fa",
                  fontSize: 11,
                  display: "flex", flexDirection: "column", gap: 2,
                }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span style={{
                  width: 8, height: 8, borderRadius: "50%",
                  background: "#cf222e",
                  border: "1px solid #a40e26",
                  flexShrink: 0,
                }} title={`status: ${a.status || "geblockt"}`} />
                <span style={{
                  fontFamily: "monospace", color: "#0969da", fontWeight: 600,
                }}>{a.uid}</span>
                <span style={{ color: "#999", fontSize: 10 }}>
                  {a.status || "geblockt"}
                </span>
              </div>
              {a.grund ? (
                <div style={{ color: "#57606a", paddingLeft: 16 }}
                     title={a.grund}>
                  <span style={{ color: "#cf222e", fontWeight: 600 }}>Ausschluss:</span>{" "}
                  {a.grund}
                </div>
              ) : null}
              {a.kommentar ? (
                <div style={{ color: "#57606a", paddingLeft: 16 }}
                     title={a.kommentar}>
                  <span style={{ color: "#8250df", fontWeight: 600 }}>Kommentar:</span>{" "}
                  {a.kommentar}
                </div>
              ) : null}
              {!a.grund && !a.kommentar ? (
                <div style={{ color: "#bbb", paddingLeft: 16, fontStyle: "italic" }}>
                  keine Begründung, kein Kommentar
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div style={{ color: "#999", fontSize: 11 }}>
          Keine Submissions mit rotem Status.
        </div>
      )}
    </div>
  );
}

function MetaMetadatenBlock({ notation, qualitaet, total }) {
  return (
    <div style={blockBoxStyle}>
      <div style={blockTitleStyle}
           title="meta.notation-Verteilung + meta.einsendungsqualitaet-Buckets (handschriftlich / gedruckt / abfotografiert / digital). Items duerfen in mehreren Quality-Buckets liegen.">
        Meta-Metadaten
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, color: "#57606a", marginBottom: 3 }}>
            Notation
          </div>
          {notation.length === 0 ? (
            <div style={{ color: "#999", fontSize: 11 }}>noch keine notation gesetzt</div>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
              {notation.map((n) => (
                <li key={n.label}
                    title={`${n.count} Items haben meta.notation='${n.label}'.`}
                    style={{
                      display: "flex", justifyContent: "space-between",
                      gap: 6, padding: "1px 0", fontSize: 11,
                    }}>
                  <span>{n.label}</span>
                  <span style={{ fontFamily: "monospace", color: "#57606a" }}>
                    {n.count}
                    <span style={{ color: "#bbb" }}>/{total}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, color: "#57606a", marginBottom: 3 }}>
            Einsendungs-Qualität
          </div>
          <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
            {QUALITAET_BUCKETS.map((b) => (
              <li key={b.key}
                  title={b.tip}
                  style={{
                    display: "flex", justifyContent: "space-between",
                    gap: 6, padding: "1px 0", fontSize: 11,
                  }}>
                <span>{b.label}</span>
                <span style={{ fontFamily: "monospace", color: "#57606a" }}>
                  {qualitaet[b.key]}
                  <span style={{ color: "#bbb" }}>/{total}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function FehlerklassenBlock({ fehlerklassen }) {
  if (!fehlerklassen.length) {
    return (
      <div style={blockBoxStyle}>
        <div style={blockTitleStyle}>Fehlerklassen-Auswertung</div>
        <div style={{ color: "#999", fontSize: 11 }}>
          Noch keine fehlerklassen in meta.json erfasst.
        </div>
      </div>
    );
  }
  return (
    <div style={blockBoxStyle}>
      <div style={blockTitleStyle}
           title="Pro Fehlerklasse: Anzahl Items, in denen sie auftaucht (Häufigkeit), und Summe der erfassten Punkte (sum(meta.fehlerklassen_punkte[fk])). Punkte-Formel ist vorläufig — sobald Häufigkeit pro Inzidenz gepflegt wird, kann der Block sie multiplizieren.">
        Fehlerklassen-Auswertung
      </div>
      <div style={{ maxHeight: 200, overflowY: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left", padding: "3px 4px",
                           borderBottom: "1px solid #d0d7de", color: "#57606a" }}>
                Klasse
              </th>
              <th style={{ textAlign: "right", padding: "3px 4px",
                           borderBottom: "1px solid #d0d7de", color: "#57606a" }}
                  title="Anzahl Items, in denen diese Fehlerklasse mind. einmal auftaucht.">
                Anzahl
              </th>
              <th style={{ textAlign: "right", padding: "3px 4px",
                           borderBottom: "1px solid #d0d7de", color: "#57606a" }}
                  title="Summe von meta.fehlerklassen_punkte[fk] ueber alle Items. Formel vorläufig.">
                Σ Punkte
              </th>
            </tr>
          </thead>
          <tbody>
            {fehlerklassen.map((r) => (
              <tr key={r.label}>
                <td style={{ padding: "2px 4px", borderBottom: "1px solid #f6f8fa" }}>
                  {r.label}
                </td>
                <td style={{ padding: "2px 4px", borderBottom: "1px solid #f6f8fa",
                             textAlign: "right", fontFamily: "monospace" }}>
                  {r.count}
                </td>
                <td style={{ padding: "2px 4px", borderBottom: "1px solid #f6f8fa",
                             textAlign: "right", fontFamily: "monospace",
                             color: r.punkte > 0 ? "#cf222e" : "#999" }}>
                  {r.punkte ? `−${r.punkte}` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatsBlocks({ data }) {
  const agg = useMemo(() => aggregateStats(data.items || []), [data]);
  return (
    <div style={{
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
      gap: 10, marginBottom: 12,
    }}>
      <KorrekturMatrix matrix={agg.matrix} total={agg.total} />
      <AblehnungsBlock ablehnungen={agg.ablehnungen} />
      <MetaMetadatenBlock
        notation={agg.notation}
        qualitaet={agg.qualitaet}
        total={agg.total}
      />
      <FehlerklassenBlock fehlerklassen={agg.fehlerklassen} />
    </div>
  );
}

function WarningsBox({ warnings }) {
  if (!warnings.length) return null;
  return (
    <div style={{
      border: "1px solid #d4a72c", background: "#fff8c5",
      borderRadius: 6, padding: "8px 12px", marginBottom: 12, fontSize: 12,
    }}>
      <div style={{ fontWeight: 700, color: "#7d4e00", marginBottom: 4 }}>
        Hinweise ({warnings.length})
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, color: "#5a4500" }}>
        {warnings.map((w, i) => <li key={i} title={w.tip || undefined}>{w.text}</li>)}
      </ul>
    </div>
  );
}


function ReferenceRow({ entry, details }) {
  // Eine Zeile pro Task -- die *Referenz* gegen die alle Items dieses Tasks
  // verglichen werden. Soll deutlich aus der Item-Liste herausstechen:
  // einheitlicher kraeftiger Hintergrund ueber ALLE Zellen, plus klare
  // Borders oben/unten. Block-Trennstriche bleiben fuer Spaltentreue.
  //
  // Layout: UID + Meta-Block (Notation/Qualitaet/abgenickt/Kommentar)
  // + Files-Block (1 oder 4 Datei-Cols + Schema + Notation) + Workflow (5).
  // reference.json passt nicht in einen Datei-Slot, also colSpan ueber den
  // Files-Block mit Status inline; Workflow- und Meta-Spalten bleiben leer
  // (keine Stages, kein Kommentar fuer Tasks-Referenzen).
  const REF_BG = "#c5d8ed";
  const REF_BORDER = "#3b6fa0";
  const refCell = (extra = {}) => ({
    ...cellStyle,
    ...extra,
    background: REF_BG,
    borderTop: `3px solid ${REF_BORDER}`,
    borderBottom: `3px solid ${REF_BORDER}`,
  });
  const refBlockStart = (block, extra = {}) =>
    refCell({ ...extra, borderLeft: `2px solid ${block.border}` });
  return (
    <tr title={`Task-Reference: ${entry.task}/reference.json`}>
      <td style={refCell({ fontWeight: 700, fontSize: 13, color: "#1d3a5c" })}>
        {entry.task}
      </td>
      <td style={refBlockStart(BLOCK_META)} colSpan={META_BLOCK_COLS}></td>
      <td
        style={refBlockStart(BLOCK_FILES, { fontSize: 11, fontWeight: 600,
                                            color: entry.present ? "#1d3a5c" : "#cf222e" })}
        colSpan={(details ? 4 : 1) + 2}
      >
        <Dot on={entry.present} label={entry.present ? "reference.json vorhanden" : "fehlt"} />
        <span style={{ marginLeft: 6 }}>
          reference.json {entry.present ? "vorhanden" : "·  fehlt"}
        </span>
        {entry.present ? (
          <span style={{ marginLeft: 10 }}>
            <span style={{ color: "#1d3a5c", marginRight: 4 }}>Schema:</span>
            <OkBadge value={entry.schema_ok} problems={entry.problems} />
            <span style={{ color: "#1d3a5c", margin: "0 4px 0 10px" }}>Notation:</span>
            <OkBadge value={entry.notation_ok} problems={entry.problems} />
          </span>
        ) : null}
      </td>
      <td style={refBlockStart(BLOCK_COMMENT)} colSpan={1}></td>
      <td style={refBlockStart(BLOCK_FLOW)} colSpan={4}></td>
    </tr>
  );
}

// Lampe + Tooltip fuer den Reference-Match-Status pro UID. Vier visuelle
// Zustaende:
//   - kein Match-Lauf vorhanden -> grauer Punkt, Tooltip "noch nicht gematcht"
//   - ok=true, passed=true       -> gruener Punkt, Tooltip mit elapsed + corr-Flag
//   - ok=true, passed=false      -> roter Punkt, Tooltip mit warnings + corr-Flag
//   - ok=false                   -> oranger Punkt, Tooltip mit error_type + error
// Tooltip = native title-Attribut; Detail-Info bewusst nicht im DOM (kein
// Aufklappbarer Block -- der Reviewer will den Hover-Blick, fuer mehr geht er
// in die Stage-Seite).
function MatchLamp({ match }) {
  const SIZE = 12;
  if (!match) {
    return (
      <span
        title="Reference-Match: noch nicht gelaufen. Knopf 'Reference-Match' oben startet einen Lauf."
        style={{
          display: "inline-block", width: SIZE, height: SIZE,
          borderRadius: "50%", background: "#e1e4e8",
          border: "1px solid #d0d7de",
        }}
      />
    );
  }
  const isErr = !match.ok;
  const passed = match.ok && match.passed;
  let color, border, label;
  if (isErr) {
    color = "#fb8500"; border = "#9a6700"; label = "ERROR";
  } else if (passed) {
    color = "#1f883d"; border = "#1a7f37"; label = "PASS";
  } else {
    color = "#cf222e"; border = "#a40e26"; label = "FAIL";
  }
  // Tooltip: kompakte Mehrzeiler -- title respektiert Newlines im modernen UA.
  const lines = [`Reference-Match: ${label}`];
  if (!isErr) {
    lines.push(`identical: ${match.identical_passed ? "passed" : "fail"}`);
    lines.push(`isomorph: ${match.passed ? "passed" : "fail"}`);
    lines.push(`correction angewandt: ${match.has_correction ? "ja" : "nein"}`);
    lines.push(`additive angewandt: ${match.has_additive ? "ja" : "nein"}`);
    if (typeof match.elapsed_s === "number") {
      lines.push(`Dauer: ${match.elapsed_s.toFixed(2)}s`);
    }
    if (Array.isArray(match.warnings) && match.warnings.length) {
      lines.push("Warnings:");
      for (const w of match.warnings) lines.push(`  · ${w}`);
    }
  } else {
    lines.push(`Fehler-Typ: ${match.error_type || "?"}`);
    if (match.error) lines.push(`Meldung: ${match.error}`);
  }
  return (
    <span
      title={lines.join("\n")}
      style={{
        display: "inline-block", width: SIZE, height: SIZE,
        borderRadius: "50%", background: color, border: `1px solid ${border}`,
        cursor: "help",
      }}
    />
  );
}

// Vier-Lampen-Gruppe pro Datei-Slot. Liest aus item.validations[key] und
// rendert in Reihenfolge: present · input_ok · schema_ok · notation_ok. Bei
// false werden die jeweiligen problems-Arrays in den Tooltip gehaengt, sodass
// der Reviewer ohne Klick erkennt warum rot leuchtet.
function FileLamps({ slot, val }) {
  const probs = val.problems || {};
  // present-Lampe nutzt das gleiche problems.input-Array (z.B. "submission.json
  // fehlt") als Tooltip-Begruendung -- so steht auch der "fehlt"-Grund am Hover.
  return (
    <span style={{ display: "inline-flex", gap: 2, alignItems: "center" }}>
      <MicroLamp
        value={val.present}
        label={`${slot.key}: ${val.present ? "vorhanden" : "fehlt"}`}
        problems={probs.input}
      />
      <MicroLamp
        value={val.input_ok}
        label={`${slot.key}: Input-Konformität (JSON parsbar)`}
        problems={probs.input}
      />
      <MicroLamp
        value={val.schema_ok}
        label={`${slot.key}: Schema-Konformität`}
        problems={probs.schema}
      />
      <MicroLamp
        value={val.notation_ok}
        label={`${slot.key}: Notations-Konformität (comparator-validate)`}
        problems={probs.notation}
      />
    </span>
  );
}

function ItemRow({ item, match, details,
                   onOpenSubmission, onOpenCorrection,
                   onOpenAdditive, onOpenMeta, hrefFor }) {
  const { stages, meta } = item;
  const validations = item.validations || {};
  const subClickable = typeof onOpenSubmission === "function";
  const corrClickable = typeof onOpenCorrection === "function";
  const addClickable = typeof onOpenAdditive === "function";
  const metaClickable = typeof onOpenMeta === "function";
  // href-Builder ist optional -- fehlt er, degradieren die Links auf reines
  // onClick (kein Neuer-Tab). Klein gehalten, damit die JSX unten lesbar bleibt.
  const linkHref = typeof hrefFor === "function" ? hrefFor : () => undefined;

  const metaGreenlit = stages.meta_check?.status === "greenlit";

  // Detail OFF (Default): UID alleine, Files-Block als kompakte Punkte-Reihe
  // (jsx-Vorgaenger-Look). Detail ON: PNG-Daumen-Lampen unter der UID +
  // 4-Lampen-Gruppe pro JSON-Slot.
  const subPng = !!item.files["submission.png"];
  const corrPng = !!item.files["correction.png"];

  return (
    <tr title={item.uid}>
      <td style={{ ...cellStyle, fontFamily: "monospace" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <a
            href={subClickable ? linkHref("submission", item.uid) : undefined}
            style={{
              cursor: subClickable ? "pointer" : "default",
              color: subClickable ? "#0969da" : "inherit",
              textDecoration: subClickable ? "underline" : "none",
            }}
            onClick={subClickable ? spaNavClick(() => onOpenSubmission(item.uid)) : undefined}
            title={subClickable ? `${item.uid} öffnen` : item.uid}
          >
            {item.uid}
          </a>
          {details ? (
            <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 10 }}>
              <a
                href={subClickable ? linkHref("submission", item.uid) : undefined}
                onClick={subClickable ? spaNavClick(() => onOpenSubmission(item.uid)) : undefined}
                title={`submission.png ${subPng ? "vorhanden" : "fehlt"} — SubmissionCheck öffnen`}
                style={{
                  display: "inline-flex", alignItems: "center", gap: 2,
                  cursor: subClickable ? "pointer" : "default",
                  color: "inherit", textDecoration: "none",
                }}
              >
                <span aria-hidden="true">📸</span>
                <MicroLamp value={subPng} label="submission.png" />
              </a>
              <a
                href={corrClickable ? linkHref("correction", item.uid) : undefined}
                onClick={corrClickable ? spaNavClick(() => onOpenCorrection(item.uid)) : undefined}
                title={`correction.png ${corrPng ? "vorhanden" : "fehlt"} — CorrectionCheck öffnen`}
                style={{
                  display: "inline-flex", alignItems: "center", gap: 2,
                  cursor: corrClickable ? "pointer" : "default",
                  color: "inherit", textDecoration: "none",
                }}
              >
                <span aria-hidden="true">📸</span>
                <MicroLamp value={corrPng} label="correction.png" />
              </a>
            </div>
          ) : null}
        </div>
      </td>

      {/* Block 1 -- Meta (Notation / Qualität). JumpButton zum Meta-Check
          haengt an der Qualitäts-Spalte, da die "abgenickt"-Spalte entfallen ist. */}
      <td
        style={blockStart(BLOCK_META, { textAlign: "center" })}
        title={`meta.json: Feld 'notation' ${meta.notation_set ? "gesetzt" : "leer"}`}
      >
        <MetaFlag on={meta.notation_set} />
      </td>
      <td
        style={blockCell(BLOCK_META, { textAlign: "center" })}
        title={`meta.json: Feld 'einsendungsqualitaet' ${meta.einsendungsqualitaet_set ? "gesetzt" : "leer"}${metaGreenlit ? " · meta_check greenlit" : ""}`}
      >
        <MetaFlag on={meta.einsendungsqualitaet_set} />
        <JumpButton
          onClick={metaClickable ? () => onOpenMeta(item.uid) : undefined}
          href={metaClickable ? linkHref("meta", item.uid) : undefined}
          title={metaGreenlit ? "Meta öffnen (greenlit)" : "Meta öffnen"}
        />
      </td>

      {/* Block 2 -- Dateien. Detail OFF: 1 Cell mit Punkte-String + Tooltip.
          Detail ON: 4 Cells a 4 MicroLamps. Beide Varianten haengen zwei
          OkBadges (Schema/Notation fuer submission.json) rechts dran. */}
      {details ? (
        FILE_SLOTS.map((slot, i) => (
          <td
            key={slot.key}
            style={(i === 0 ? blockStart : blockCell)(BLOCK_FILES,
              { textAlign: "center" })}
            title={slot.tip}
          >
            <FileLamps slot={slot} val={validations[slot.key] || {}} />
          </td>
        ))
      ) : (
        <td
          style={blockStart(BLOCK_FILES, {
            textAlign: "center", fontFamily: "ui-monospace, Menlo, Consolas, monospace",
            fontSize: 13, letterSpacing: 1,
          })}
          title={COMPACT_FILE_KEYS.join(" / ")}
        >
          {compactFilesDots(item.files)}
        </td>
      )}
      <td style={blockCell(BLOCK_FILES, { textAlign: "center" })}>
        <OkBadge
          value={item.schema_ok}
          problems={item.schema_problems}
        />
      </td>
      <td style={blockCell(BLOCK_FILES, { textAlign: "center" })}>
        <OkBadge
          value={item.notation_ok}
          problems={item.notation_problems}
          error={item.notation_error}
        />
      </td>

      {/* Block 3 -- Kommentar (Volltext, wrappt mehrzeilig). Ausschluss-
          Begruendung (meta.ausschlusskriterien) wird oben mit rotem Label
          mit aufgefuehrt -- gleicher Look wie in der geblockt-Liste. */}
      <td
        style={blockStart(BLOCK_COMMENT, {
          padding: "4px 8px", maxWidth: 360,
        })}
      >
        {(meta.ausschlusskriterien || meta.kommentar) ? (
          <div
            style={{
              fontSize: 11, color: "#1f2328",
              background: "white", border: "1px solid #e5d5b2",
              borderRadius: 4, padding: "3px 6px",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              lineHeight: 1.35,
              display: "flex", flexDirection: "column", gap: 3,
            }}
          >
            {meta.ausschlusskriterien ? (
              <div>
                <span style={{ color: "#cf222e", fontWeight: 600 }}>Ausschluss:</span>{" "}
                {meta.ausschlusskriterien}
              </div>
            ) : null}
            {meta.kommentar ? (
              <div>
                {meta.ausschlusskriterien ? (
                  <span style={{ color: "#8250df", fontWeight: 600 }}>Kommentar:</span>
                ) : null}
                {meta.ausschlusskriterien ? " " : null}
                {meta.kommentar}
              </div>
            ) : null}
          </div>
        ) : (
          <span style={{ color: "#bbb", fontSize: 11 }}>—</span>
        )}
      </td>

      {/* Block 4 -- Workflow: Stage-Pille (Farbe-only) + JumpButton, dann Match. */}
      <td style={blockStart(BLOCK_FLOW, { textAlign: "center" })}>
        <StageBadge entry={stages.submission} label="Submission-Stage" />
        <JumpButton
          onClick={subClickable ? () => onOpenSubmission(item.uid) : undefined}
          href={subClickable ? linkHref("submission", item.uid) : undefined}
          title="Submission öffnen"
        />
      </td>
      <td style={blockCell(BLOCK_FLOW, { textAlign: "center" })}>
        <StageBadge entry={stages.correction} label="Correction-Stage" />
        {item.correction_empty ? (
          <span
            title="correction.json ist leer — keine Fehler markiert."
            style={{
              marginLeft: 4, color: "#1f883d", fontWeight: 700,
              fontSize: 14, lineHeight: 1, cursor: "help",
            }}
          >
            ✓
          </span>
        ) : null}
        <JumpButton
          onClick={corrClickable ? () => onOpenCorrection(item.uid) : undefined}
          href={corrClickable ? linkHref("correction", item.uid) : undefined}
          title="Correction öffnen"
        />
      </td>
      <td style={blockCell(BLOCK_FLOW, { textAlign: "center" })}>
        <StageBadge entry={stages.additive} label="Additive-Stage" />
        <JumpButton
          onClick={addClickable ? () => onOpenAdditive(item.uid) : undefined}
          href={addClickable ? linkHref("additive", item.uid) : undefined}
          title="Additive öffnen"
        />
      </td>
      <td style={blockCell(BLOCK_FLOW, { textAlign: "center" })}>
        <MatchLamp match={match} />
      </td>
    </tr>
  );
}

function BlockHeader({ block, span, accent }) {
  // Bewusst KEIN position:sticky -- sticky-Cells ueberdecken beim Scrollen
  // die ersten Pixel der Reference-Zeile darunter (der blaue Top-Border
  // verschwindet unter dem weissen Header-Hintergrund). Jeder Task hat
  // seinen eigenen <h2>-Titel direkt vor der Tabelle, das reicht zur
  // Orientierung.
  return (
    <th
      colSpan={span}
      title={block.tip}
      style={{
        background: block.bg,
        borderBottom: `1px solid ${block.border}`,
        borderLeft: `2px solid ${block.border}`,
        padding: "4px 8px",
        fontSize: 11,
        fontWeight: 700,
        textTransform: "uppercase",
        letterSpacing: 0.5,
        color: accent ? "#1f883d" : "#57606a",
        textAlign: "left",
        cursor: "help",
      }}
    >
      {block.label}
    </th>
  );
}

// Reference-Match-Summary: eine schlanke Zeile mit den Counts und der Dauer
// des letzten Match-Laufs. Item-Detail steckt in der Item-Tabelle (MatchLamp
// pro UID, Detail-Info im Tooltip) -- hier nur der Gesamt-Status.
function ReferenceMatchBox({ data, error, loading }) {
  if (loading && !data && !error) {
    return (
      <div style={{
        margin: "8px 0", padding: "6px 10px", fontSize: 12, color: "#57606a",
        border: "1px solid #d0d7de", borderRadius: 6, background: "#f6f8fa",
      }}>
        Reference-Match läuft …
      </div>
    );
  }
  if (error) {
    return (
      <div style={{
        margin: "8px 0", padding: "6px 10px", fontSize: 12,
        border: "1px solid #cf222e", borderRadius: 6,
        background: "#ffebe9", color: "#cf222e",
      }}>
        Reference-Match fehlgeschlagen: {error}
      </div>
    );
  }
  if (!data) return null;
  const sum = data.summary || {};
  return (
    <div style={{
      margin: "8px 0", padding: "6px 10px", fontSize: 12,
      border: "1px solid #d0d7de", borderRadius: 6, background: "#f6f8fa",
      display: "flex", alignItems: "center", gap: 12,
    }}>
      <strong>Reference-Match</strong>
      <span style={{ color: "#1f883d" }}>{sum.pass ?? 0} pass</span>
      <span style={{ color: "#cf222e" }}>{sum.fail ?? 0} fail</span>
      <span style={{ color: "#9a6700" }}>{sum.error ?? 0} error</span>
      <span style={{ color: "#57606a" }}>· {sum.total ?? 0} Items geprüft</span>
      <span style={{ color: "#57606a", marginLeft: "auto" }}>
        {typeof data.elapsed_s === "number" ? `${data.elapsed_s}s` : ""}
      </span>
    </div>
  );
}

function ColumnHeader({ block, label, tip, accent, compact, first }) {
  return (
    <th
      title={tip}
      style={{
        ...headStyle,
        background: block.bg,
        borderLeft: first ? `2px solid ${block.border}` : undefined,
        textAlign: "center",
        fontSize: compact ? 10 : (accent ? 12 : 11),
        fontWeight: accent ? 700 : 600,
        color: accent ? "#1f883d" : "#1f2328",
        cursor: "help",
      }}
    >
      {label}
    </th>
  );
}

export default function Overview({
  onOpenSubmission, onOpenCorrection, onOpenAdditive, onOpenMeta, onOpenExport,
  hrefFor,
} = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  // Reference-Match-State: parallel zum Overview-State. Bewusst nicht in
  // data zusammengefuehrt -- der Match laeuft auf Button-Klick, ist nicht
  // persistiert und soll nach einem "neu scannen" nicht automatisch
  // mitverschwinden (der Reviewer will den letzten Match-Lauf weiter sehen).
  const [matchData, setMatchData] = useState(null);
  const [matchError, setMatchError] = useState(null);
  const [matchLoading, setMatchLoading] = useState(false);
  // Detail-Toggle: OFF = jsx-Vorgaenger-Look (Files als Punkte-String, keine
  // PNG-Lampen unter der UID). ON = volle Vier-Lampen-Gruppen pro JSON +
  // 📸-MicroLamps unter der UID. Default OFF, damit die Tabelle bei vielen
  // Items luftiger bleibt.
  const [details, setDetails] = useState(false);
  // Kuratierte ausblenden: versteckt Items, bei denen alle acht Lampen gruen
  // sind (siehe isFullyCurated). Stats und Block-Auswertung bleiben auf der
  // vollen Item-Liste -- nur die Item-Tabelle filtert.
  const [hideCurated, setHideCurated] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const body = await fetchOverview();
      setData(body);
    } catch (ex) {
      setError(ex.message || String(ex));
    } finally {
      setLoading(false);
    }
  }

  async function runMatch() {
    setMatchLoading(true);
    setMatchError(null);
    try {
      const body = await fetchReferenceMatch();
      setMatchData(body);
    } catch (ex) {
      setMatchError(ex.message || String(ex));
    } finally {
      setMatchLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const itemsByTask = useMemo(() => {
    if (!data) return new Map();
    const map = new Map();
    for (const it of data.items) {
      if (!map.has(it.task)) map.set(it.task, []);
      map.get(it.task).push(it);
    }
    return map;
  }, [data]);

  const refsByTask = useMemo(() => {
    if (!data) return new Map();
    return new Map(data.references.map((r) => [r.task, r]));
  }, [data]);

  const stats = useMemo(() => (data ? computeStats(data) : null), [data]);
  const warnings = useMemo(() => (data ? buildWarnings(data) : []), [data]);
  // matchByUid: schneller Lookup fuer die Lampe in der Item-Tabelle. Map
  // bleibt leer, solange kein Match gelaufen ist -- ItemRow zeigt dann
  // "noch nicht gematcht" (grauer Dot).
  const matchByUid = useMemo(() => {
    const m = new Map();
    if (matchData && Array.isArray(matchData.items)) {
      for (const it of matchData.items) m.set(it.uid, it);
    }
    return m;
  }, [matchData]);

  return (
    <div style={{
      fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
      padding: 16, background: "#fff", color: "#1f2328",
      maxWidth: 1500, margin: "0 auto",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>schlageter-nx — Übersicht</h1>
        <span style={{ color: "#57606a", fontSize: 12 }}>data/06-jsoned</span>
        <button
          onClick={() => setDetails((v) => !v)}
          title={details
            ? "Detail aus: Files-Spalte als kompakte Punkte-Reihe, keine PNG-Lampen unter der UID."
            : "Detail an: pro JSON die Vier-Lampen-Gruppe (präsent · input · schema · notation) + PNG-Lampen unter der UID."}
          style={{
            marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6,
            padding: "4px 10px", borderRadius: 6,
            border: `1px solid ${details ? "#1f883d" : "#d0d7de"}`,
            background: details ? "#dafbe1" : "white",
            color: details ? "#1f883d" : "#1f2328",
            fontWeight: details ? 600 : 400,
            cursor: "pointer",
          }}
        >
          Detail: {details ? "an" : "aus"}
        </button>
        <button
          onClick={() => setHideCurated((v) => !v)}
          title={hideCurated
            ? "Kuratierte sichtbar: alle Items werden gelistet."
            : "Kuratierte ausblenden: versteckt Items mit grünem Meta-Notation, Meta-Qualität, Files-Schema, Files-Notation, Sub- und Corr-Stage UND grünem Reference-Match. Additive: greenlit nur, wenn correction_additive.json existiert — fehlt sie, gilt das als 'kein Nachtrag noetig' und zählt als kuratiert. Ohne Match-Lauf gilt kein Item als kuratiert."}
          style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            padding: "4px 10px", borderRadius: 6,
            border: `1px solid ${hideCurated ? "#1f883d" : "#d0d7de"}`,
            background: hideCurated ? "#dafbe1" : "white",
            color: hideCurated ? "#1f883d" : "#1f2328",
            fontWeight: hideCurated ? 600 : 400,
            cursor: "pointer",
          }}
        >
          Kuratierte: {hideCurated ? "aus" : "an"}
        </button>
        {typeof onOpenExport === "function" ? (
          <a
            href={typeof hrefFor === "function" ? hrefFor("export") : undefined}
            onClick={spaNavClick(onOpenExport)}
            title="Datensatz-Export-Seite oeffnen: Auswahl von Sets, Samples und Dateitypen als ZIP unter data-prep/export/<short-id>.zip exportieren."
            style={{
              display: "inline-flex", alignItems: "center", gap: 6,
              padding: "4px 10px", borderRadius: 6, border: "1px solid #d0d7de",
              background: "white", cursor: "pointer",
              color: "inherit", textDecoration: "none",
            }}
          >
            <Package size={14} />
            Freigabe &amp; Export
          </a>
        ) : null}
        <button
          onClick={runMatch}
          disabled={matchLoading}
          title="Batch: jede UID mit submission.json wird gegen <task>/reference.json geprüft (identical + isomorph via comparator-service, submission + correction + additive). Stage-unabhängig — auch in_Arbeit/offen-Items werden gematcht. Kein Persistieren — Ergebnis nur in der Anzeige."
          style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            padding: "4px 10px", borderRadius: 6, border: "1px solid #d0d7de",
            background: "white", cursor: matchLoading ? "default" : "pointer",
          }}
        >
          <ShieldCheck size={14} style={matchLoading ? { animation: "spin 1s linear infinite" } : {}} />
          {matchLoading ? "matcht …" : "Reference-Match"}
        </button>
        <button
          onClick={load}
          disabled={loading}
          title="Cache wird genutzt, falls die Item-Dateien unverändert sind. Stale-Einträge mit Comparator-Fehlern werden automatisch neu validiert."
          style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            padding: "4px 10px", borderRadius: 6, border: "1px solid #d0d7de",
            background: "white", cursor: loading ? "default" : "pointer",
          }}
        >
          <RefreshCw size={14} style={loading ? { animation: "spin 1s linear infinite" } : {}} />
          {loading ? "lädt …" : "neu scannen"}
        </button>
      </div>
      <style>{`@keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }`}</style>

      {error ? (
        <div style={{
          padding: 12, border: "1px solid #cf222e", borderRadius: 6,
          background: "#ffebe9", color: "#cf222e", marginBottom: 12,
        }}>
          Fehler beim Laden: {error}
        </div>
      ) : null}

      {data ? (
        <>
          <StatsTable stats={stats} />
          <StatsBlocks data={data} />
          <WarningsBox warnings={warnings} />
          <ReferenceMatchBox
            data={matchData}
            error={matchError}
            loading={matchLoading}
          />
          <div style={{ fontSize: 11, color: "#57606a", marginBottom: 8 }}>
            Lauf {data.generated_at} · {data.elapsed_s}s
          </div>

          {[...itemsByTask.entries()].map(([task, items]) => {
            const visible = hideCurated
              ? items.filter((it) => !isFullyCurated(it, matchByUid.get(it.uid)))
              : items;
            const hiddenCount = items.length - visible.length;
            return (
            <div key={task} style={{ marginBottom: 24 }}>
              <h2 style={{ fontSize: 14, margin: "8px 0", color: "#57606a" }}>
                {task}{" "}
                <span style={{ color: "#999" }}>
                  · {visible.length}
                  {hideCurated ? ` von ${items.length}` : ""} Items
                  {hideCurated && hiddenCount > 0
                    ? ` (${hiddenCount} kuratiert ausgeblendet)`
                    : ""}
                </span>
              </h2>
              <div style={{ overflowX: "auto", border: "1px solid #d0d7de", borderRadius: 6 }}>
                <table style={{ width: "100%", borderCollapse: "collapse", background: "white" }}>
                  <thead>
                    {/* Zeile 1: Block-Labels */}
                    <tr>
                      <th
                        style={{
                          ...headStyle, background: "white",
                          borderBottom: "1px solid #d0d7de",
                          cursor: "help",
                        }}
                        rowSpan={2}
                        title="Identifikator: <task>/<id>"
                      >
                        UID
                      </th>
                      <BlockHeader block={BLOCK_META} span={META_BLOCK_COLS} />
                      <BlockHeader block={BLOCK_FILES} span={(details ? 4 : 1) + 2} />
                      <BlockHeader block={BLOCK_COMMENT} span={1} />
                      <BlockHeader block={BLOCK_FLOW} span={4} accent />
                    </tr>
                    {/* Zeile 2: Spalten-Header pro Block. */}
                    <tr>
                      <ColumnHeader block={BLOCK_META} label="Notation" compact first
                                    tip="meta.json: Feld 'notation' gesetzt (z.B. 'Chen', 'Crow's-Foot')?" />
                      <ColumnHeader block={BLOCK_META} label="Qualität" compact
                                    tip="meta.json: Feld 'einsendungsqualitaet' gesetzt (mind. ein Tag wie 'gescannt')? Sprung-Button öffnet den Meta-Check." />
                      {details ? (
                        FILE_SLOTS.map((slot, i) => (
                          <ColumnHeader
                            key={slot.key}
                            block={BLOCK_FILES}
                            label={slot.short}
                            tip={slot.tip}
                            compact
                            first={i === 0}
                          />
                        ))
                      ) : (
                        <ColumnHeader
                          block={BLOCK_FILES}
                          label="Dateien"
                          tip={`Datei-Präsenz (●=vorhanden, ·=fehlt). Reihenfolge: ${COMPACT_FILE_KEYS.join(" / ")}. „Detail an“ schaltet auf die Vier-Lampen-Gruppe pro JSON.`}
                          compact
                          first
                        />
                      )}
                      <ColumnHeader block={BLOCK_FILES} label="Schema" compact
                                    tip="submission.json: Strukturprüfung (Schema-Konstante + apply_nx_diff lokal). Kein Service-Call." />
                      <ColumnHeader block={BLOCK_FILES} label="Notation" compact
                                    tip="submission.json: comparator-service validate-Step (target=submission). Notations-Konformität gegen DomainSchema." />
                      <ColumnHeader block={BLOCK_COMMENT} label="Kommentar" compact first
                                    tip="Ausschluss-Begruendung (meta.ausschlusskriterien, rot) + allgemeiner Kommentar (meta.kommentar). Volltext, mehrzeilig." />
                      <ColumnHeader block={BLOCK_FLOW} label="Sub" accent first
                                    tip="Submission-Stage aus submission_check_manifest.json. Farbige Pille (greenlit=grün, in_Arbeit=gelb, geblockt=rot, offen=grau). Sprung-Button daneben öffnet SubmissionCheck." />
                      <ColumnHeader block={BLOCK_FLOW} label="Corr" accent
                                    tip="Correction-Stage aus correction_check_manifest.json. Sprung-Button öffnet CorrectionCheck." />
                      <ColumnHeader block={BLOCK_FLOW} label="Add" accent
                                    tip="Additive-Stage aus additive_check_manifest.json. Sprung-Button öffnet AdditiveCheck." />
                      <ColumnHeader block={BLOCK_FLOW} label="Match" accent
                                    tip="Reference-Match: submission+correction+additive gegen <task>/reference.json (identical+isomorph via comparator). Lampe = letzter Match-Lauf für diese UID. Klick auf den Button im Header startet einen neuen Lauf." />
                    </tr>
                  </thead>
                  <tbody>
                    <ReferenceRow
                      entry={refsByTask.get(task) || { task, present: false, schema_ok: null, notation_ok: null, problems: ["unbekannt"] }}
                      details={details}
                    />
                    {visible.map((it) => (
                      <ItemRow key={it.uid} item={it}
                               match={matchByUid.get(it.uid)}
                               details={details}
                               onOpenSubmission={onOpenSubmission}
                               onOpenCorrection={onOpenCorrection}
                               onOpenAdditive={onOpenAdditive}
                               onOpenMeta={onOpenMeta}
                               hrefFor={hrefFor} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            );
          })}
        </>
      ) : (!error && !loading) ? (
        <div style={{ color: "#57606a" }}>Noch keine Daten.</div>
      ) : null}
    </div>
  );
}
