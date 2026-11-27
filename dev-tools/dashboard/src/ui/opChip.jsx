// Gemeinsame Bausteine fuer die Correction- und Additive-Ops-Liste:
//   * OpChip       -- ein Eintrag in der Liste mit Check/Edit/Delete.
//   * PropField    -- schema-getriebener Properties-Editor (boolean/enum/string).
//   * SubtleHint   -- dezenter italic-Hint (z.B. "Schema laedt …"),
//                     optional gefaerbt via `danger`.
import React from "react";
import { Pencil, Trash2 } from "lucide-react";
import { COL_BORDER, COL_MUTED, COL_DANGER, COL_OK, COL_INFO } from "./theme.js";
import { btnStyle } from "./buttons.js";
import { opGlyph, opLabel, isEdgeOp } from "../domain/correctionOps.js";

export function OpChip({ op, checked, dirty, active, onToggle, onEdit, onDelete }) {
  const g = opGlyph(op);
  const dotBg = checked ? "#dafbe1" : (dirty ? "#ddf4ff" : "transparent");
  const dotBd = checked ? COL_OK : (dirty ? COL_INFO : COL_MUTED);
  const dotGlyph = checked ? "✓" : (dirty ? "•" : "");
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 8,
      padding: "5px 8px", borderRadius: 6,
      border: `1px solid ${active ? COL_INFO : COL_BORDER}`,
      background: active ? "#f6fbff" : "white",
      marginBottom: 4,
    }}>
      <button
        onClick={onToggle}
        title={checked ? "abhaken aufheben" : "abhaken"}
        style={{
          width: 22, height: 22, borderRadius: 11,
          border: `1px solid ${dotBd}`, background: dotBg,
          color: dotBd, cursor: "pointer", fontSize: 12, lineHeight: 1,
          display: "inline-flex", alignItems: "center", justifyContent: "center",
        }}
      >{dotGlyph}</button>
      <span
        title={`op=${op.op}; type=${op.type || "—"}; ${isEdgeOp(op) ? "endpoints" : "id"}=${
          isEdgeOp(op) ? `[${op.endpoints?.join(", ")}]` : (op.id ?? "—")
        }`}
        style={{
          flex: 1, fontFamily: "monospace", fontSize: 12, color: g.color,
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        }}
      >{opLabel(op)}</span>
      <button onClick={onEdit} title="bearbeiten"
              style={btnStyle("white", COL_MUTED)}>
        <Pencil size={12} />
      </button>
      <button onClick={onDelete} title="loeschen"
              style={btnStyle("white", COL_DANGER)}>
        <Trash2 size={12} />
      </button>
    </div>
  );
}

export function PropField({ def, value, onChange }) {
  if (def.type === "boolean") {
    return (
      <label style={{
        display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12,
      }}>
        <input type="checkbox" checked={!!value}
               onChange={(e) => onChange(e.target.checked || undefined)} />
        {def.name}
      </label>
    );
  }
  if (def.type === "enum") {
    return (
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 90 }}>{def.name}</label>
        <select value={value ?? ""}
                onChange={(e) => onChange(e.target.value || undefined)}
                style={{ fontSize: 12, padding: "2px 4px" }}>
          <option value="">—</option>
          {def.enum.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 90 }}>{def.name}</label>
      <input value={value ?? ""}
             onChange={(e) => onChange(e.target.value || undefined)}
             style={{ flex: 1, fontSize: 12, padding: "2px 4px" }} />
    </div>
  );
}

export function SubtleHint({ children, danger }) {
  return (
    <div style={{
      fontSize: 11, fontStyle: "italic",
      color: danger ? COL_DANGER : COL_MUTED,
    }}>{children}</div>
  );
}
