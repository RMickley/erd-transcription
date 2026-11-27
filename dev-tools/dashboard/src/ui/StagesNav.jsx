// Gemeinsame TopNav fuer alle vier Check-Seiten (Submission, Correction,
// Additive, Meta). Reihenfolge bewusst fest: Overview → UID-Dropdown → fuer
// jede der vier Stages ein "Aktuelle X"- und ein "Naechste X"-Button.
//
// Die Stage, auf der man gerade steht, wird visuell hervorgehoben und ihr
// "Aktuelle"-Button ist deaktiviert -- so sieht man sofort, wo man ist, und
// klickt sich nicht versehentlich auf dieselbe View. Die "Naechste"-Buttons
// suchen jeweils die naechste UID (cyclisch), deren Stage noch nicht greenlit
// ist.
//
// UidDropdown + StageLights sind hier mit angesiedelt, damit alle vier Views
// dieselbe Darstellung der UID-Auswahl bekommen.
import React, { useMemo, useState } from "react";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { COL_BORDER, COL_MUTED, COL_OK, COL_WARN, COL_DANGER } from "./theme.js";
const COL_INFO = "#0c447c";  // bewusst dunkler als theme COL_INFO (#0969da)

const COL_INFO_BG = "#e6f1fb";

// -- Stage-Lichter ----------------------------------------------------------
function stageColor(entry) {
  if (!entry) return { fg: "#999", bg: "transparent", title: "—" };
  if (entry.status === "greenlit") {
    return { fg: COL_OK, bg: "#dafbe1", title: "greenlit" };
  }
  if (entry.status === "in_Arbeit") {
    return { fg: COL_WARN, bg: "#fff8c5", title: "in_Arbeit" };
  }
  if (entry.status === "geblockt") {
    return { fg: COL_DANGER, bg: "#ffebe9", title: "geblockt" };
  }
  return { fg: "#57606a", bg: "#f6f8fa", title: entry.status || "offen" };
}

// 5er-Ampel: submission, correction, additive, meta_check, final. final ist
// stages.fully_greenlit -- bleibt 3/3 ueber sub+corr+add, Meta zaehlt eigen.
export function StageLights({ stages }) {
  const subm = stageColor(stages?.submission);
  const corr = stageColor(stages?.correction);
  const add  = stageColor(stages?.additive);
  const meta = stageColor(stages?.meta_check);
  const fin  = stages?.fully_greenlit
    ? { fg: COL_OK, bg: "#dafbe1", title: "3/3 greenlit" }
    : { fg: "#999", bg: "transparent", title: "—" };
  const dot = (c, key) => (
    <span key={key} title={c.title} style={{
      display: "inline-block", width: 10, height: 10, borderRadius: 5,
      border: `1.5px solid ${c.fg}`, background: c.bg,
      flex: "0 0 auto",
    }} />
  );
  return (
    <span style={{ display: "inline-flex", gap: 3, alignItems: "center" }}>
      {dot(subm, "s")}{dot(corr, "c")}{dot(add, "a")}{dot(meta, "m")}{dot(fin, "f")}
    </span>
  );
}

// -- UID-Dropdown -----------------------------------------------------------
export function UidDropdown({ items, uid, onSelect, onLog }) {
  const [open, setOpen] = useState(false);
  const me = items.find((it) => it.uid === uid);
  return (
    <div style={{ position: "relative" }}>
      <button
        onClick={() => {
          onLog && onLog("nav.dropdown_toggle", { open: !open });
          setOpen((v) => !v);
        }}
        title="Andere UID waehlen"
        style={{
          display: "inline-flex", alignItems: "center", gap: 6,
          padding: "4px 10px", borderRadius: 6,
          border: `1px solid ${COL_BORDER}`,
          background: "white", cursor: "pointer", fontSize: 13,
        }}
      >
        {me ? <StageLights stages={me.stages} /> : null}
        <span style={{ fontFamily: "monospace" }}>{uid}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{ position: "fixed", inset: 0, zIndex: 39 }}
        />
      )}
      {open && (
        <div style={{
          position: "absolute", top: "calc(100% + 4px)", left: 0,
          zIndex: 40, background: "white", maxHeight: 360,
          overflow: "auto", minWidth: 260,
          border: `1px solid ${COL_BORDER}`, borderRadius: 6,
          boxShadow: "0 8px 24px rgba(0,0,0,.12)", padding: 4,
        }}>
          {items.length === 0 && (
            <div style={{ padding: 8, fontSize: 12, color: COL_MUTED }}>
              keine Items
            </div>
          )}
          {items.map((it) => (
            <button
              key={it.uid}
              onClick={() => { setOpen(false); onSelect(it.uid); }}
              style={{
                display: "flex", alignItems: "center", gap: 8,
                width: "100%", padding: "4px 8px", borderRadius: 4,
                border: "none",
                background: it.uid === uid ? COL_INFO_BG : "transparent",
                cursor: "pointer", fontSize: 12, textAlign: "left",
                fontFamily: "monospace",
              }}
              title={
                `Submission: ${it.stages?.submission?.status || "—"}, `
                + `Correction: ${it.stages?.correction?.status || "—"}, `
                + `Additive: ${it.stages?.additive?.status || "—"}, `
                + `Meta: ${it.stages?.meta_check?.status || "—"}, `
                + `Final: ${it.stages?.fully_greenlit ? "ja" : "nein"}`
              }
            >
              <StageLights stages={it.stages} />
              <span>{it.uid}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// -- Naechste-offene-Logik pro Stage ---------------------------------------
// Stage-Definitionen werden hier zentral gehalten: View-Name (URL-Slug),
// Label fuer die Buttons, Open-Praedikat fuer "Naechste X". Diese Tabelle ist
// der Single-Source-of-Truth fuer die TopNav-Reihenfolge.
const STAGES = [
  {
    key: "submission",
    label: "Submission",
    isOpen: (it) => {
      const s = it.stages?.submission;
      return !s || s.status !== "greenlit";
    },
  },
  {
    key: "correction",
    label: "Correction",
    isOpen: (it) => {
      const c = it.stages?.correction;
      return !c || c.status !== "greenlit";
    },
  },
  {
    key: "additive",
    label: "Additive",
    article: "Nächstes",
    isOpen: (it) => {
      const a = it.stages?.additive;
      return !a || a.status !== "greenlit";
    },
  },
  {
    key: "meta",
    label: "Meta",
    article: "Nächstes",
    isOpen: (it) => {
      const m = it.stages?.meta_check;
      return !m || m.status !== "greenlit";
    },
  },
];

function nextOpenFor(stage, items, uid) {
  if (!items.length) return null;
  const startIdx = Math.max(0, items.findIndex((it) => it.uid === uid));
  for (let off = 1; off <= items.length; off++) {
    const it = items[(startIdx + off) % items.length];
    if (stage.isOpen(it)) return it.uid;
  }
  return null;
}

function btnStyle(bg, fg, opts = {}) {
  return {
    display: "inline-flex", alignItems: "center", gap: 6,
    padding: "4px 10px", borderRadius: 6,
    border: `1px solid ${opts.border || COL_BORDER}`,
    background: bg || "white", color: fg || "#1f2328",
    cursor: opts.disabled ? "default" : "pointer", fontSize: 12,
    opacity: opts.disabled && !opts.activeStage ? 0.5 : 1,
    fontWeight: opts.activeStage ? 600 : 400,
  };
}

// -- Hauptkomponente --------------------------------------------------------
export default function StagesNav({
  uid, items, currentStage, onBack, onNavigate, onLog,
}) {
  // "Naechste X"-Targets fuer alle Stages auf einen Schlag berechnen --
  // useMemo darf nicht innerhalb von .map() stehen (Hooks-Regel).
  const nextUids = useMemo(
    () => STAGES.map((stage) => nextOpenFor(stage, items, uid)),
    [items, uid],
  );
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 8, marginBottom: 10,
      flexWrap: "wrap",
    }}>
      <button
        onClick={onBack}
        style={{
          display: "inline-flex", alignItems: "center", gap: 6,
          padding: "4px 10px", borderRadius: 6,
          border: `1px solid ${COL_BORDER}`,
          background: "white", cursor: "pointer", fontSize: 13,
        }}
      >
        <ArrowLeft size={14} /> Overview
      </button>

      <UidDropdown
        items={items}
        uid={uid}
        onSelect={(next) => {
          onLog && onLog("nav.select_uid", { uid: next });
          onNavigate(currentStage, { uid: next });
        }}
        onLog={onLog}
      />

      {STAGES.map((stage, i) => {
        const isHere = stage.key === currentStage;
        const nextUid = nextUids[i];
        const article = stage.article || "Nächste";
        return (
          <React.Fragment key={stage.key}>
            <button
              onClick={() => {
                if (isHere) return;
                onLog && onLog("nav.stage_open", { stage: stage.key, uid });
                onNavigate(stage.key, { uid });
              }}
              disabled={isHere}
              title={isHere
                ? `du bist hier (${stage.label}-Check)`
                : `Aktuelle ${stage.label}-Check-Seite`}
              style={btnStyle(
                isHere ? COL_INFO_BG : "white",
                isHere ? COL_INFO : COL_MUTED,
                { disabled: isHere, activeStage: isHere,
                  border: isHere ? COL_INFO : COL_BORDER },
              )}
            >
              {stage.label}
            </button>
            <button
              onClick={() => {
                if (!nextUid) return;
                onLog && onLog("nav.stage_next",
                              { stage: stage.key, uid: nextUid });
                onNavigate(stage.key, { uid: nextUid });
              }}
              disabled={!nextUid}
              title={nextUid
                ? `weiter zu ${nextUid} (${stage.label})`
                : `kein offener ${stage.label}-Check mehr`}
              style={btnStyle("white", COL_MUTED, { disabled: !nextUid })}
            >
              {article} {stage.label} →
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}
