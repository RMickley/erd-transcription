// Visueller Chip fuer eine Sinneinheit aus correctionBundles.buildBundles().
// Layout analog SubmissionCheck.Chip: StatusDot + TypeGlyph + Label + Pill +
// Expand-Chevron. Lone-Bundles werden NICHT hier gerendert -- die nutzen
// direkt OpChip, damit der Look fuer einzelne Ops identisch zur alten Liste
// bleibt. Grouped-Bundles (isa-add/entity-add/rel-add/attr-add) bekommen
// einen Header-Chip mit Aufklapp-Mechanik; im aufgeklappten Zustand rendert
// der Caller die unterliegenden OpChips drunter.
import React from "react";
import { ChevronRight, ChevronDown } from "lucide-react";
import TypeGlyph from "./TypeGlyph.jsx";
import { COL_BORDER, COL_MUTED, COL_OK, COL_INFO } from "./theme.js";

function StatusDot({ checked, dirty, onClick }) {
  const bg = checked ? "#dafbe1" : (dirty ? "#ddf4ff" : "transparent");
  const bd = checked ? COL_OK : (dirty ? COL_INFO : COL_MUTED);
  const glyph = checked ? "✓" : (dirty ? "•" : "");
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      title={checked ? "abhaken aufheben" : "abhaken (alle Ops der Sinneinheit)"}
      style={{
        width: 18, height: 18, borderRadius: 9, padding: 0,
        background: bg, border: `1.5px solid ${bd}`,
        color: bd, fontSize: 11, fontWeight: 700, cursor: "pointer",
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        flex: "0 0 auto",
      }}
    >
      {glyph}
    </button>
  );
}

// Visuelle Kategorisierung pro Bundle-Typ.
function bundleVisual(bundle) {
  if (bundle.kind === "isa-add") {
    const members = (bundle.members || []).map((m) =>
      `${m.memberId}${m.supertype ? " ↑" : ""}`).join("  ·  ");
    return {
      type: "isa",
      label: bundle.isaLabel,
      sub: members || `isa: ${bundle.isaId}`,
      pill: `+${bundle.members?.length || 0}`,
    };
  }
  if (bundle.kind === "entity-add") {
    const attrs = (bundle.attrs || []).map((a) =>
      `${a.attrLabel}${a.pk ? " 🔑" : ""}`).join(", ");
    return {
      type: bundle.weak ? "entityweak" : "entity",
      label: bundle.entityLabel,
      sub: attrs || bundle.entityId,
      pill: bundle.attrs?.length
        ? `+${bundle.attrs.length} Attr`
        : "Entity",
    };
  }
  if (bundle.kind === "rel-add") {
    const eps = (bundle.endpoints || []).map((e) => {
      const c = e.cardinality;
      const cardStr = Array.isArray(c) && (c[0] || c[1])
        ? ` [${c[0] || "_"}:${c[1] || "_"}]` : "";
      return `${e.entityId}${cardStr}`;
    }).join("  —  ");
    return {
      type: "relationship",
      label: bundle.relLabel,
      sub: eps || bundle.relId,
      pill: `+${bundle.endpoints?.length || 0}`,
    };
  }
  if (bundle.kind === "attr-add") {
    return {
      type: "attribute",
      label: `${bundle.ownerId}.${bundle.attrLabel}`,
      sub: bundle.attrId,
      pill: bundle.pk ? "PK" : "Attr",
    };
  }
  return { type: "edge", label: "?", sub: "", pill: "" };
}

export function BundleChip({
  bundle, checked, dirty, expanded,
  onToggleCheck, onToggleExpand, children,
}) {
  const v = bundleVisual(bundle);
  return (
    <div style={{ marginBottom: 4 }}>
      <div
        onClick={onToggleExpand}
        style={{
          display: "flex", alignItems: "center", gap: 8,
          padding: "6px 9px",
          border: `1px solid ${expanded ? COL_INFO : COL_BORDER}`,
          borderLeft: expanded
            ? `3px solid ${COL_INFO}` : `1px solid ${COL_BORDER}`,
          borderRadius: 6,
          background: expanded ? "#f6fbff"
            : checked ? "#f6fff8" : "white",
          cursor: "pointer", fontSize: 13,
        }}
      >
        <StatusDot checked={!!checked} dirty={!!dirty && !checked}
                   onClick={onToggleCheck} />
        <TypeGlyph type={v.type} size={16}
                   color={expanded ? COL_INFO : COL_MUTED} />
        <div style={{
          flex: 1, minWidth: 0, display: "flex", flexDirection: "column",
        }}>
          <span style={{
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            fontWeight: expanded ? 600 : 500,
          }}>
            {v.label}
          </span>
          {v.sub && (
            <span style={{
              fontSize: 11, color: COL_MUTED,
              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            }}>
              {v.sub}
            </span>
          )}
        </div>
        {v.pill && (
          <span style={{
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: 11, padding: "1px 6px", borderRadius: 4,
            background: "#f6f8fa", color: COL_MUTED,
          }}>{v.pill}</span>
        )}
        {expanded
          ? <ChevronDown size={14} style={{ color: COL_MUTED }} />
          : <ChevronRight size={14} style={{ color: COL_MUTED }} />}
      </div>
      {expanded && children && (
        <div style={{
          marginLeft: 14, paddingLeft: 8, marginTop: 4,
          borderLeft: `2px solid ${COL_INFO}`,
        }}>
          {children}
        </div>
      )}
    </div>
  );
}
