// Phase B der Submission-Check-Seite -- voll funktionsfaehige Pflege ohne
// JSON-Editor und Live-Graph (kommen in Phase C).
//
// Was hier passiert:
//   * State = normalizeFromNxV1(submission || draft), beim Mount via
//     applyManifest mit Workflow-Eintrag verheiratet.
//   * Element-Chips links: pro Item Glyph + Label + Status-Dot. Klick auf den
//     Chip setzt activeId (fuer den Canvas-Spur-Modus), Klick auf den Dot
//     togglet open -> checked -> removed -> open.
//   * Add-Node/Add-Edge-Modale: schema-getrieben (nodeProps / cardinality).
//     Edges ohne allowed_edges-Filter -- User-Spec "alles ist moeglich".
//   * MetaEditBlock-Bloecke in den drei Spalten oben: Notation, Einsendungs-
//     qualitaet, Verifikations-Buttons. Fehlerklassen + Kommentar im rechten
//     Mittelblock.
//   * Status-Radio + Greenlight-Button + Confetti im rechten Mittelblock
//     unten. Greenlight = status:greenlit + leere ausschlusskriterien.
//   * "Musterloesung laden" neben Add-Node/Add-Edge: nur bei noch leerem Graph
//     + vorhandener reference.json aktiv, sonst deaktiviert mit Grund im
//     title. Fuellt den State mit dem Loesungsgraphen als Startpunkt.
//   * Draft-Pattern: jede Edit -> debounced 500ms POST /draft. Speichern
//     ueberschreibt submission.json + loescht Draft. Banner zeigt gelb
//     waehrend Debounce-Fenster, orange wenn Draft existiert.
//   * Jede UI-Aktion feuert eine Log-Zeile an POST /api/log.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight, Check, ClipboardCopy, Key, Pencil, Play, Plus, Trash2,
  EyeOff, RotateCcw, Save, Sparkles, AlertTriangle, ShieldCheck, X,
} from "lucide-react";
import {
  fetchSubmission, saveDraft, deleteDraft, saveSubmission, saveMeta,
  finishSubmission, fetchOverview, validateGraph,
  loadNotations, saveNotations, loadFehlerklassen, saveFehlerklassen,
} from "../api.js";
import {
  normalizeFromNxV1, denormalizeStateToNx, applyManifest, firstOpenId,
} from "../domain/normalizer.js";
import {
  loadSchema, nodeTypes, nodeProps, cardinalityOptions,
} from "../domain/schema.js";
import { LogProvider, useLogger } from "../log.jsx";
import ImageStage from "../ui/canvas/ImageStage.jsx";
import Confetti from "../ui/Confetti.jsx";
import MetaEditBlock from "../ui/MetaEditBlock.jsx";
import JsonEditor from "../ui/JsonEditor.jsx";
import LiveGraph from "../ui/LiveGraph.jsx";
import StagesNav from "../ui/StagesNav.jsx";
import Banner from "../ui/Banner.jsx";
import Box from "../ui/Box.jsx";
import Empty from "../ui/Empty.jsx";
import { btnStyle } from "../ui/buttons.js";

import { COL_BORDER, COL_MUTED, COL_DANGER, COL_OK, COL_WARN } from "../ui/theme.js";

import { STATUS_CYCLE, STATUS_CHOICES, CARDS, CARD_ATOMS, allNodeRefs, nodeRefLabel, entName, isaChipLabel, mapAll, setItemStatus, patchItem, dropItem, nextOpenId, buildVerification, buildManifestEntry, kindLabel, slugify, disambigId } from "../domain/submission.js";

import { useSubmissionCheck } from "../hooks/useSubmissionCheck.jsx";


const STATUS_DOT = {
  open:    { bg: "transparent",  bd: COL_MUTED,  glyph: null },
  checked: { bg: "#dafbe1",      bd: COL_OK,     glyph: "✓" },
  removed: { bg: "#ffebe9",      bd: COL_DANGER, glyph: "×" },
};

















function TypeGlyph({ type, etype, size = 16, color = COL_MUTED }) {
  const sw = 1.5;
  if (type === "entity" || type === "entityweak") {
    const weak = type === "entityweak" || etype === "schwach";
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <rect x="2" y="6" width="20" height="12" rx="1" fill="none" stroke={color} strokeWidth={sw} />
        {weak && <rect x="4.5" y="8.5" width="15" height="7" rx="0.5" fill="none" stroke={color} strokeWidth={sw * 0.85} />}
      </svg>
    );
  }
  if (type === "relationship") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <polygon points="12,3 22,12 12,21 2,12" fill="none" stroke={color} strokeWidth={sw} />
      </svg>
    );
  }
  if (type === "isa") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <polygon points="12,3 22,20 2,20" fill="none" stroke={color} strokeWidth={sw} />
      </svg>
    );
  }
  if (type === "edge") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <line x1="3" y1="12" x2="21" y2="12" stroke={color} strokeWidth={sw} strokeLinecap="round" />
        <circle cx="4" cy="12" r="2" fill="none" stroke={color} strokeWidth={sw} />
        <circle cx="20" cy="12" r="2" fill="none" stroke={color} strokeWidth={sw} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <ellipse cx="12" cy="12" rx="10" ry="6" fill="none" stroke={color} strokeWidth={sw} />
    </svg>
  );
}

function StatusDot({ status, onClick }) {
  const s = STATUS_DOT[status] || STATUS_DOT.open;
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      title={`Status: ${status} (klick zum Wechseln)`}
      style={{
        width: 18, height: 18, borderRadius: 9, padding: 0,
        background: s.bg, border: `1.5px solid ${s.bd}`,
        color: s.bd, fontSize: 11, fontWeight: 700, cursor: "pointer",
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        flex: "0 0 auto",
      }}
    >
      {s.glyph}
    </button>
  );
}

// Chip-Zeile im linken Elemente-Block. activeId steuert die blaue Umrandung
// (gleicher Mechanismus wie aktive Spur im Canvas). Restore nur sichtbar bei
// status=removed. Trash nur bei added=true.
function Chip({ item, label, pill, isActive, onPick, onToggleStatus, onDelete, onRestore }) {
  const isRemoved = item.status === "removed";
  return (
    <div
      onClick={() => onPick(item.id)}
      style={{
        display: "flex", alignItems: "center", gap: 8,
        padding: "6px 9px", marginBottom: 4,
        border: `1px solid ${isActive ? "#185fa5" : COL_BORDER}`,
        borderLeft: isActive ? "3px solid #185fa5" : `1px solid ${COL_BORDER}`,
        borderRadius: 6,
        background: isActive ? "#e6f1fb"
          : item.status === "checked" ? "#f6fff8"
          : isRemoved ? "#fbfbfb" : "white",
        cursor: "pointer", fontSize: 13,
        opacity: isRemoved ? 0.55 : 1,
      }}
    >
      <StatusDot status={item.status || "open"} onClick={onToggleStatus} />
      <TypeGlyph
        type={item.kind === "entity" ? "entity" : item.kind}
        etype={item.etype}
        size={16}
        color={isActive ? "#185fa5" : COL_MUTED}
      />
      <span style={{
        flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        textDecoration: isRemoved ? "line-through" : "none",
        fontWeight: isActive ? 600 : 400,
      }}>
        {label}
      </span>
      {pill && (
        <span style={{
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: 11, padding: "1px 6px", borderRadius: 4,
          background: "#f6f8fa", color: COL_MUTED,
        }}>{pill}</span>
      )}
      {isRemoved && (
        <button
          onClick={(e) => { e.stopPropagation(); onRestore(item.id); }}
          title="Wiederherstellen"
          style={{ padding: "2px 5px", border: `1px solid ${COL_BORDER}`,
                   borderRadius: 4, background: "white", cursor: "pointer" }}
        >
          <RotateCcw size={12} />
        </button>
      )}
      {item.added && !isRemoved && (
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(item.id); }}
          title="Geloeschten Eintrag entfernen"
          style={{ padding: "2px 5px", border: `1px solid ${COL_DANGER}`,
                   borderRadius: 4, background: "white", color: COL_DANGER,
                   cursor: "pointer" }}
        >
          <Trash2 size={12} />
        </button>
      )}
    </div>
  );
}

// Inline-Edit-Helpers, portiert aus dem jsx-Spotlight. Halten die Editier-UX
// auf der nx-Seite vor (keine eigene CSS-Datei -- nur Inline-Styles, damit das
// File self-contained bleibt).

function Editable({ value, onCommit, placeholder, style }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  if (editing) {
    return (
      <input
        autoFocus
        value={v} placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          setEditing(false);
          const t = (v || "").trim();
          if (t && t !== value) onCommit(t);
          else setV(value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
          if (e.key === "Escape") { setV(value); setEditing(false); }
        }}
        style={{
          font: "inherit", fontSize: 13, padding: "2px 4px",
          border: "none", borderBottom: `1.5px solid #185fa5`,
          background: "transparent", outline: "none", minWidth: 80, ...style,
        }}
      />
    );
  }
  return (
    <span
      onClick={() => setEditing(true)}
      title="Umbenennen"
      style={{
        cursor: "text", borderBottom: "1px dashed transparent",
        display: "inline-flex", alignItems: "center", gap: 4, ...style,
      }}
    >
      {value || <span style={{ color: COL_MUTED }}>{placeholder}</span>}
      <Pencil size={11} style={{ color: COL_MUTED }} />
    </span>
  );
}

function AttributesEditor({ item, set }) {
  const attrs = item.attributes || [];
  return (
    <div style={{
      border: `1px solid ${COL_BORDER}`, borderRadius: 6,
      padding: "8px 9px", marginTop: 6, background: "#fbfcfe",
    }}>
      <div style={{
        fontSize: 11, fontWeight: 700, color: COL_MUTED,
        textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6,
      }}>
        Attribute · PK-Schalter
      </div>
      {attrs.map((a) => (
        <div key={a.id} style={{
          display: "flex", alignItems: "center", gap: 8,
          padding: "5px 7px", marginBottom: 4,
          border: `1px solid ${a.pk ? "#bf8700" : COL_BORDER}`,
          borderRadius: 6,
          background: a.pk ? "#fff8e6" : "white",
        }}>
          <TypeGlyph type="attribute" size={14}
            color={a.pk ? "#bf8700" : COL_MUTED} />
          <Editable
            value={a.name}
            placeholder="Attribut…"
            onCommit={(v) => set((st) => patchItem(st, item.id, {
              attributes: attrs.map((x) => x.id === a.id ? { ...x, name: v } : x),
            }))}
            style={{
              flex: 1, fontWeight: a.pk ? 700 : 500,
              color: a.pk ? "#5a3d00" : "#1f2328",
              textDecoration: a.pk ? "underline" : "none",
              textUnderlineOffset: 3,
            }}
          />
          <button
            title="Primaerschluessel"
            aria-pressed={a.pk}
            onClick={() => set((st) => patchItem(st, item.id, {
              attributes: attrs.map((x) => x.id === a.id ? { ...x, pk: !x.pk } : x),
            }))}
            style={{
              padding: "2px 7px", borderRadius: 5,
              border: `1px solid ${a.pk ? "#bf8700" : COL_BORDER}`,
              background: a.pk ? "#fff1cc" : "white",
              color: a.pk ? "#5a3d00" : COL_MUTED,
              fontSize: 11, fontWeight: a.pk ? 700 : 400,
              cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 3,
            }}
          >
            <Key size={11} /> PK
          </button>
          <button
            title="Attribut entfernen"
            onClick={() => set((st) => patchItem(st, item.id, {
              attributes: attrs.filter((x) => x.id !== a.id),
            }))}
            style={{
              padding: "2px 5px", borderRadius: 5,
              border: `1px solid ${COL_BORDER}`,
              background: "white", color: COL_MUTED, cursor: "pointer",
            }}
          >
            <X size={12} />
          </button>
        </div>
      ))}
      <button
        onClick={() => set((st) => patchItem(st, item.id, {
          attributes: [...attrs, { id: "at" + Date.now(), name: "", pk: false }],
        }))}
        style={{
          fontSize: 12, padding: "4px 9px", marginTop: 2,
          border: `1px solid ${COL_BORDER}`, borderRadius: 5,
          background: "white", color: COL_MUTED, cursor: "pointer",
          display: "inline-flex", alignItems: "center", gap: 4,
        }}
      >
        <Plus size={12} /> Attribut
      </button>
    </div>
  );
}

// Inline-Editor, der unter der aktiven Chip-Zeile aufklappt. Pro Item-Kind
// die jeweils sinnvollen Felder. Anders als der jsx-Spotlight verzichten wir
// hier auf den "neue Entity inline anlegen"-Pfad fuer ISA-Subtypen und
// extraEdges-Endpoints: dafuer ist das Add-Node-Modal da, der Inline-Editor
// fokussiert sich auf das Editieren des Bestehenden.
// Visuell: jsx-Spotlight-Look -- dicker blauer Rand, hellblauer Glow, kleiner
// vertikaler Connector-Strich zur Listen-Zeile. Header oben (Badge + Glyph),
// Action-Bar unten (Stimmt → weiter / Nicht im Bild / Löschen).
function InlineEditor({ item, state, set, onConfirm, onRemove, onDelete }) {
  const entities = state.entities.filter((e) => e.status !== "removed");
  const nodeRefs = useMemo(() => allNodeRefs(state), [state]);
  const set_ = (updater) => set(updater);
  const isAdded = !!item.added;
  const glyphType = item.kind === "entity"
    ? (item.etype === "schwach" ? "entityweak" : "entity")
    : item.kind;
  const Header = (
    <div style={{
      display: "flex", alignItems: "center", gap: 8, marginBottom: 10,
      flexWrap: "wrap",
    }}>
      <span style={{
        fontSize: 11, padding: "2px 8px", borderRadius: 8,
        background: isAdded ? "#faeeda" : "#e6f1fb",
        color: isAdded ? "#633806" : "#0c447c",
        display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 500,
      }}>
        {isAdded ? <Plus size={11} /> : <Play size={11} />}
        {isAdded ? "Ergänzt · " : "In Prüfung · "}{kindLabel(item)}
      </span>
      <TypeGlyph type={glyphType} etype={item.etype} size={22} color="#0c447c" />
    </div>
  );
  const Actions = (
    <div style={{
      display: "flex", gap: 6, marginTop: 12, paddingTop: 11,
      borderTop: `1px solid ${COL_BORDER}`, flexWrap: "wrap", alignItems: "center",
    }}>
      <button
        onClick={onConfirm}
        style={{ ...btnStyle("#e6f1fb", "#0c447c"), fontWeight: 600 }}
      >
        <Check size={15} style={{ marginRight: 4 }} /> Stimmt → weiter
      </button>
      {isAdded ? (
        <button
          onClick={onDelete}
          style={btnStyle("white", COL_DANGER)}
        >
          <Trash2 size={15} style={{ marginRight: 4 }} /> Löschen
        </button>
      ) : (
        <button
          onClick={onRemove}
          style={btnStyle("white", COL_DANGER)}
        >
          <EyeOff size={15} style={{ marginRight: 4 }} /> Nicht im Bild
        </button>
      )}
    </div>
  );
  const Wrap = ({ children }) => (
    <div style={{
      margin: "-2px 0 12px 18px", position: "relative",
    }}>
      <span style={{
        position: "absolute", left: -12, top: -4,
        width: 2, height: 18, background: "#185fa5", borderRadius: 1,
      }} />
      <div style={{
        border: "2px solid #185fa5", borderRadius: 8,
        background: "white", padding: "12px 14px",
        boxShadow: "0 6px 18px rgba(0,0,0,.25), 0 0 0 3px #e6f1fb",
      }}>
        {Header}
        {children}
        {Actions}
      </div>
    </div>
  );
  const Label = ({ children }) => (
    <span style={{
      fontSize: 11, color: COL_MUTED, width: 92, flex: "0 0 auto",
    }}>{children}</span>
  );
  const Row = ({ children }) => (
    <div style={{
      display: "flex", alignItems: "center", gap: 8, margin: "6px 0",
      flexWrap: "wrap",
    }}>{children}</div>
  );
  const select = (val, onChange, options, extra) => (
    <select value={val} onChange={(e) => onChange(e.target.value)}
            style={{ ...fieldStyle(), width: "auto", minWidth: 120 }}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
      {extra}
    </select>
  );
  const entityOptions = entities.map((e) => ({ value: e.id, label: e.name || "(unbenannt)" }));
  const nodeRefOptions = nodeRefs.map((r) => ({
    value: r.id,
    label: (r.parent ? `${r.parent}.${r.name}` : r.name) + ` · ${r.type}`,
  }));

  if (item.kind === "entity") {
    return (
      <Wrap>
        <Row>
          <Label>Name</Label>
          <Editable
            value={item.name}
            placeholder="Name…"
            onCommit={(v) => set_((st) => patchItem(st, item.id, { name: v }))}
            style={{ fontSize: 14, fontWeight: 600 }}
          />
        </Row>
        <Row>
          <Label>Typ</Label>
          <span style={{
            display: "inline-flex", border: `1px solid ${COL_BORDER}`,
            borderRadius: 6, overflow: "hidden",
          }}>
            {["stark", "schwach"].map((t) => (
              <button key={t}
                onClick={() => set_((st) => patchItem(st, item.id, { etype: t }))}
                style={{
                  border: "none", padding: "4px 12px", fontSize: 12,
                  background: item.etype === t ? "#e6f1fb" : "white",
                  color: item.etype === t ? "#0c447c" : COL_MUTED,
                  fontWeight: item.etype === t ? 700 : 400,
                  cursor: "pointer",
                }}
              >{t}</button>
            ))}
          </span>
        </Row>
        <AttributesEditor item={item} set={set_} />
      </Wrap>
    );
  }

  if (item.kind === "relationship") {
    return (
      <Wrap>
        <Row>
          <Label>Name</Label>
          <Editable
            value={item.name}
            placeholder="Name…"
            onCommit={(v) => set_((st) => patchItem(st, item.id, { name: v }))}
            style={{ fontSize: 14, fontWeight: 600 }}
          />
        </Row>
        <Row>
          <Label>Quelle</Label>
          {select(item.source || "",
            (v) => set_((st) => patchItem(st, item.id, { source: v })),
            [{ value: "", label: "—" }, ...entityOptions])}
          <ArrowRight size={14} style={{ color: COL_MUTED }} />
          {select(item.target || "",
            (v) => set_((st) => patchItem(st, item.id, { target: v })),
            [{ value: "", label: "—" }, ...entityOptions])}
        </Row>
        <Row>
          <Label>Kardinalität</Label>
          {select(item.card || "",
            (v) => set_((st) => patchItem(st, item.id, { card: v })),
            CARDS.map((c) => ({ value: c, label: c })),
            !CARDS.includes(item.card) && item.card
              ? <option value={item.card}>{item.card}</option>
              : null)}
        </Row>
        <AttributesEditor item={item} set={set_} />
      </Wrap>
    );
  }

  if (item.kind === "isa") {
    // Schema-konform: ISA-Knoten + beliebig viele isa<->entity-Edges, je mit
    // optionalem supertype-Flag. Im UI: Label oben, darunter pro Mitglied eine
    // Zeile (Entity-Dropdown + Supertyp-Toggle + Entfernen). "Mitglied hinzu"
    // ergaenzt die Liste mit leerem entityId-Slot, der Reviewer waehlt dann.
    const members = item.members || [];
    const usedIds = new Set(members.map((m) => m.entityId).filter(Boolean));
    const memberOptions = (currentId) => [
      { value: "", label: "(Entity wählen)" },
      ...entities
        .filter((e) => e.id === currentId || !usedIds.has(e.id))
        .map((e) => ({ value: e.id, label: e.name || "(unbenannt)" })),
    ];
    const patchMember = (idx, patch) => set_((st) => patchItem(st, item.id, {
      members: members.map((m, j) => j === idx ? { ...m, ...patch } : m),
    }));
    const removeMember = (idx) => set_((st) => patchItem(st, item.id, {
      members: members.filter((_, j) => j !== idx),
    }));
    const addMember = () => set_((st) => patchItem(st, item.id, {
      members: [...members, { entityId: "", supertype: false }],
    }));
    return (
      <Wrap>
        <Row>
          <Label>Label</Label>
          <Editable
            value={item.label || ""}
            placeholder="ISA"
            onCommit={(v) => set_((st) => patchItem(st, item.id, { label: v || "ISA" }))}
            style={{ fontSize: 14, fontWeight: 600 }}
          />
        </Row>
        <Row>
          <Label>Mitglieder</Label>
          <span style={{ fontSize: 11, color: COL_MUTED }}>
            Supertyp-Haken markiert die übergeordnete Entity (typisch genau eine).
          </span>
        </Row>
        {members.length === 0 && (
          <div style={{
            fontSize: 12, color: COL_MUTED, fontStyle: "italic",
            padding: "6px 0 4px 100px",
          }}>
            noch keine Mitglieder — über „+ Mitglied" anlegen.
          </div>
        )}
        {members.map((m, i) => {
          const isSup = !!m.supertype;
          return (
            <div key={i} style={{
              display: "flex", alignItems: "center", gap: 8,
              padding: "5px 7px 5px 100px", marginBottom: 3,
            }}>
              <select
                value={m.entityId || ""}
                onChange={(e) => patchMember(i, { entityId: e.target.value })}
                style={{ ...fieldStyle(), width: "auto", minWidth: 150, flex: 1 }}
              >
                {memberOptions(m.entityId).map((o) => (
                  <option key={o.value || "_empty"} value={o.value}>{o.label}</option>
                ))}
              </select>
              <button
                aria-pressed={isSup}
                onClick={() => patchMember(i, { supertype: !isSup })}
                title={isSup ? "ist Supertyp (anklicken: Subtyp)" : "ist Subtyp (anklicken: Supertyp)"}
                style={{
                  padding: "3px 9px", borderRadius: 5,
                  border: `1px solid ${isSup ? "#bf8700" : COL_BORDER}`,
                  background: isSup ? "#fff1cc" : "white",
                  color: isSup ? "#5a3d00" : COL_MUTED,
                  fontSize: 11, fontWeight: isSup ? 700 : 400,
                  cursor: "pointer",
                }}
              >
                {isSup ? "Supertyp" : "Subtyp"}
              </button>
              <button
                onClick={() => removeMember(i)}
                title="Mitglied entfernen"
                style={{
                  padding: "3px 6px", borderRadius: 5,
                  border: `1px solid ${COL_BORDER}`,
                  background: "white", color: COL_MUTED, cursor: "pointer",
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
        <div style={{ paddingLeft: 100, marginTop: 4 }}>
          <button
            onClick={addMember}
            style={{
              fontSize: 12, padding: "4px 9px",
              border: `1px solid ${COL_BORDER}`, borderRadius: 5,
              background: "white", color: COL_MUTED, cursor: "pointer",
              display: "inline-flex", alignItems: "center", gap: 4,
            }}
          >
            <Plus size={12} /> Mitglied
          </button>
        </div>
      </Wrap>
    );
  }

  if (item.kind === "edge") {
    return (
      <Wrap>
        <Row>
          <Label>Von</Label>
          {select(item.from || "",
            (v) => set_((st) => patchItem(st, item.id, { from: v })),
            [{ value: "", label: "—" }, ...nodeRefOptions])}
          <ArrowRight size={14} style={{ color: COL_MUTED }} />
          {select(item.to || "",
            (v) => set_((st) => patchItem(st, item.id, { to: v })),
            [{ value: "", label: "—" }, ...nodeRefOptions])}
        </Row>
        <Row>
          <Label>Kardinalität</Label>
          {select(item.cardinality?.[0] || "",
            (v) => set_((st) => patchItem(st, item.id, {
              cardinality: [v, item.cardinality?.[1] || ""],
            })),
            CARD_ATOMS.map((c) => ({ value: c, label: c || "—" })))}
          <span style={{ color: COL_MUTED }}>:</span>
          {select(item.cardinality?.[1] || "",
            (v) => set_((st) => patchItem(st, item.id, {
              cardinality: [item.cardinality?.[0] || "", v],
            })),
            CARD_ATOMS.map((c) => ({ value: c, label: c || "—" })))}
        </Row>
      </Wrap>
    );
  }

  return null;
}

// Schema-getriebenes Add-Node-Modal. Boolean -> Toggle, Enum -> Dropdown,
// String -> Text-Input. ID wird aus slugify(label) + Disambiguation
// generiert; der Reviewer kann sie nicht direkt editieren -- bewusst, damit
// IDs maschinenstabil bleiben.
function AddNodeModal({ schema, state, onClose, onCreate, log }) {
  // attribute aus dem Add-Node-Modal raus: Attribute haengen schema-bedingt
  // an Entity/Relationship; sie ohne Owner anzulegen produziert eine
  // unbenutzbare Karteileiche. Wer ein Attribut braucht, klickt direkt am
  // Owner-Chip im Mittelblock (Phase C) oder im JSON-Editor.
  const types = useMemo(() => nodeTypes(schema).filter((t) => t !== "attribute"), [schema]);
  const [type, setType] = useState(types[0] || "entity");
  const propDefs = useMemo(() => nodeProps(schema, type), [schema, type]);
  const [label, setLabel] = useState("");
  const [props, setProps] = useState({});
  // ISA-Members koennen direkt im Modal gepflegt werden, sodass ein Reviewer
  // die Hierarchie in einem Rutsch anlegt statt erst Knoten + dann InlineEditor.
  // Werden bei type-Wechsel verworfen.
  const [isaMembers, setIsaMembers] = useState([]);
  const isaEntities = useMemo(
    () => state.entities.filter((e) => e.status !== "removed"),
    [state],
  );

  useEffect(() => {
    const defs = nodeProps(schema, type);
    const init = {};
    defs.forEach((d) => { init[d.name] = d.default; });
    setProps(init);
    setIsaMembers([]);
  }, [type, schema]);

  const submit = () => {
    const baseId = disambigId(
      new Set(allNodeRefs(state).map((n) => n.id)),
      slugify(label || type),
    );
    const node = { id: baseId, type, label: label.trim() };
    for (const d of propDefs) {
      const v = props[d.name];
      if (d.type === "boolean") node[d.name] = !!v;
      else if (v !== "" && v != null) node[d.name] = v;
    }
    const extras = {};
    if (type === "isa") {
      // Nur befuellte und nicht doppelte Member uebernehmen; Reihenfolge bleibt.
      const seen = new Set();
      const clean = [];
      for (const m of isaMembers) {
        if (!m.entityId || seen.has(m.entityId)) continue;
        seen.add(m.entityId);
        clean.push({ entityId: m.entityId, supertype: !!m.supertype });
      }
      extras.members = clean;
    }
    log("submission.add_node", {
      id: baseId, type, label: node.label,
      members: extras.members?.length || 0,
    });
    onCreate(type, baseId, label.trim(), node, extras);
    onClose();
  };

  const patchIsaMember = (idx, patch) =>
    setIsaMembers((ms) => ms.map((m, j) => j === idx ? { ...m, ...patch } : m));
  const addIsaMember = () =>
    setIsaMembers((ms) => [...ms, { entityId: "", supertype: false }]);
  const removeIsaMember = (idx) =>
    setIsaMembers((ms) => ms.filter((_, j) => j !== idx));
  const usedIsaIds = new Set(isaMembers.map((m) => m.entityId).filter(Boolean));

  return (
    <Modal title="Knoten hinzufügen" onClose={onClose}>
      <Field label="Typ">
        <select
          value={type} onChange={(e) => setType(e.target.value)}
          style={fieldStyle()}
        >
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </Field>
      <Field label="Label">
        <input
          autoFocus
          value={label} onChange={(e) => setLabel(e.target.value)}
          placeholder={type === "isa" ? "z.B. Fahrzeugart (optional)" : "z.B. Kunde"}
          style={fieldStyle()}
        />
      </Field>
      {propDefs.map((d) => (
        <Field key={d.name} label={d.name}>
          {d.type === "boolean" ? (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox"
                checked={!!props[d.name]}
                onChange={(e) => setProps({ ...props, [d.name]: e.target.checked })} />
              {d.name}
            </label>
          ) : d.type === "enum" ? (
            <select
              value={props[d.name] ?? d.default ?? ""}
              onChange={(e) => setProps({ ...props, [d.name]: e.target.value })}
              style={fieldStyle()}
            >
              {d.enum.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          ) : (
            <input
              value={props[d.name] ?? ""}
              onChange={(e) => setProps({ ...props, [d.name]: e.target.value })}
              style={fieldStyle()}
            />
          )}
        </Field>
      ))}
      {type === "isa" && (
        <Field label="Mitglieder">
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontSize: 11, color: COL_MUTED, marginBottom: 2 }}>
              Beliebig viele Entities; Supertyp-Haken markiert die übergeordnete
              Entity (typisch genau eine). Spaeter über den Inline-Editor
              veraenderbar.
            </div>
            {isaMembers.length === 0 && (
              <div style={{ fontSize: 12, color: COL_MUTED, fontStyle: "italic" }}>
                {isaEntities.length
                  ? "noch keine Mitglieder — über + Mitglied anlegen."
                  : "keine Entities vorhanden — erst Entities anlegen."}
              </div>
            )}
            {isaMembers.map((m, i) => {
              const isSup = !!m.supertype;
              return (
                <div key={i} style={{
                  display: "flex", alignItems: "center", gap: 6,
                }}>
                  <select
                    value={m.entityId || ""}
                    onChange={(e) => patchIsaMember(i, { entityId: e.target.value })}
                    style={{ ...fieldStyle(), flex: 1 }}
                  >
                    <option value="">(Entity wählen)</option>
                    {isaEntities
                      .filter((e) => e.id === m.entityId || !usedIsaIds.has(e.id))
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name || "(unbenannt)"}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    aria-pressed={isSup}
                    onClick={() => patchIsaMember(i, { supertype: !isSup })}
                    title={isSup ? "ist Supertyp" : "ist Subtyp"}
                    style={{
                      padding: "4px 9px", borderRadius: 5,
                      border: `1px solid ${isSup ? "#bf8700" : COL_BORDER}`,
                      background: isSup ? "#fff1cc" : "white",
                      color: isSup ? "#5a3d00" : COL_MUTED,
                      fontSize: 11, fontWeight: isSup ? 700 : 400,
                      cursor: "pointer",
                    }}
                  >
                    {isSup ? "Supertyp" : "Subtyp"}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeIsaMember(i)}
                    title="Mitglied entfernen"
                    style={{
                      padding: "3px 6px", borderRadius: 5,
                      border: `1px solid ${COL_BORDER}`,
                      background: "white", color: COL_MUTED, cursor: "pointer",
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={addIsaMember}
              disabled={!isaEntities.length}
              style={{
                alignSelf: "flex-start",
                fontSize: 12, padding: "4px 9px", marginTop: 4,
                border: `1px solid ${COL_BORDER}`, borderRadius: 5,
                background: "white", color: COL_MUTED,
                cursor: isaEntities.length ? "pointer" : "not-allowed",
                opacity: isaEntities.length ? 1 : 0.5,
                display: "inline-flex", alignItems: "center", gap: 4,
              }}
            >
              <Plus size={12} /> Mitglied
            </button>
          </div>
        </Field>
      )}
      <ModalActions onClose={onClose} onSubmit={submit} submitLabel="Hinzufügen" />
    </Modal>
  );
}

// Edge-Modal: source/target aus allen vorhandenen Knoten -- KEIN
// allowed_edges-Filter (User-Spec). cardinality als zwei Atom-Dropdowns,
// supertype-Toggle nur wenn ein Endpoint isa ist.
function AddEdgeModal({ schema, state, onClose, onCreate, log }) {
  const refs = useMemo(() => allNodeRefs(state), [state]);
  const [source, setSource] = useState(refs[0]?.id || "");
  const [target, setTarget] = useState(refs[1]?.id || refs[0]?.id || "");
  const [cardA, setCardA] = useState("");
  const [cardB, setCardB] = useState("");
  const [supertype, setSupertype] = useState(false);
  const [cardOptsA, cardOptsB] = cardinalityOptions(schema);

  const srcRef = refs.find((r) => r.id === source);
  const tgtRef = refs.find((r) => r.id === target);
  const showSupertype = srcRef?.type === "isa" || tgtRef?.type === "isa";

  const submit = () => {
    if (!srcRef || !tgtRef) return;
    const edge = {
      endpoints: [{ id: source }, { id: target }],
    };
    const props = {};
    if (cardA || cardB) props.cardinality = [cardA, cardB];
    if (showSupertype && supertype) props.supertype = true;
    if (Object.keys(props).length) edge.properties = props;
    log("submission.add_edge", {
      source, target,
      cardinality: props.cardinality || null,
      supertype: !!props.supertype,
    });
    onCreate(edge);
    onClose();
  };

  return (
    <Modal title="Kante hinzufügen" onClose={onClose}>
      <Field label="Quelle">
        <select value={source} onChange={(e) => setSource(e.target.value)} style={fieldStyle()}>
          {refs.map((r) => (
            <option key={r.id} value={r.id}>
              {r.parent ? `${r.parent}.${r.name}` : r.name} · {r.type}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Ziel">
        <select value={target} onChange={(e) => setTarget(e.target.value)} style={fieldStyle()}>
          {refs.map((r) => (
            <option key={r.id} value={r.id}>
              {r.parent ? `${r.parent}.${r.name}` : r.name} · {r.type}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Kardinalität">
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <select value={cardA} onChange={(e) => setCardA(e.target.value)} style={fieldStyle()}>
            {cardOptsA.map((c) => <option key={c} value={c}>{c || "—"}</option>)}
          </select>
          <span style={{ color: COL_MUTED }}>:</span>
          <select value={cardB} onChange={(e) => setCardB(e.target.value)} style={fieldStyle()}>
            {cardOptsB.map((c) => <option key={c} value={c}>{c || "—"}</option>)}
          </select>
        </div>
      </Field>
      {showSupertype && (
        <Field label="Supertyp-Kante">
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <input type="checkbox" checked={supertype}
              onChange={(e) => setSupertype(e.target.checked)} />
            supertype
          </label>
        </Field>
      )}
      <ModalActions onClose={onClose} onSubmit={submit} submitLabel="Hinzufügen" />
    </Modal>
  );
}

function Modal({ title, children, onClose }) {
  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(26,26,24,.45)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "white", borderRadius: 10, padding: 18, minWidth: 380,
          maxWidth: 520, boxShadow: "0 20px 60px rgba(0,0,0,.35)",
        }}
      >
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "center",
          marginBottom: 10,
        }}>
          <strong style={{ fontSize: 15 }}>{title}</strong>
          <button onClick={onClose} style={{
            border: "none", background: "transparent", cursor: "pointer", padding: 4,
          }}>
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ fontSize: 11, color: COL_MUTED, marginBottom: 2 }}>{label}</div>
      {children}
    </div>
  );
}

function fieldStyle() {
  return {
    width: "100%", fontFamily: "inherit", fontSize: 13, padding: "5px 7px",
    border: `1px solid ${COL_BORDER}`, borderRadius: 6, background: "white",
  };
}

function ModalActions({ onClose, onSubmit, submitLabel }) {
  return (
    <div style={{
      display: "flex", justifyContent: "flex-end", gap: 6, marginTop: 14,
      borderTop: `1px solid ${COL_BORDER}`, paddingTop: 10,
    }}>
      <button onClick={onClose} style={btnStyle("white", COL_MUTED)}>Abbrechen</button>
      <button onClick={onSubmit} style={btnStyle("#e6f1fb", "#0c447c")}>{submitLabel}</button>
    </div>
  );
}


function Legend() {
  return (
    <div style={{
      fontSize: 11, color: COL_MUTED, marginBottom: 10,
      padding: "4px 10px", border: `1px dashed ${COL_BORDER}`,
      borderRadius: 6, background: "#fbfcfe",
      display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap",
    }}>
      <span><TypeGlyph type="entity" size={14} /> Entität</span>
      <span><TypeGlyph type="entityweak" size={14} /> schwach</span>
      <span><TypeGlyph type="relationship" size={14} /> Beziehung</span>
      <span><TypeGlyph type="isa" size={14} /> ISA</span>
      <span><TypeGlyph type="edge" size={14} /> Verbindung</span>
      <span style={{ width: 1, height: 12, background: COL_BORDER }} />
      <span>○ offen · ✓ geprüft · × entfernt</span>
    </div>
  );
}

function SubmissionCheckBody({ uid, onBack, onNavigate }) {
  const { log, loading, setLoading, error, setError, data, setData, state, setState, schema, setSchema, activeId, setActiveId, draftPresent, setDraftPresent, dirty, setDirty, saving, setSaving, finishing, setFinishing, confetti, setConfetti, showAddNode, setShowAddNode, showAddEdge, setShowAddEdge, toast, setToast, overviewItems, setOverviewItems, notations, setNotations, bausteine, setBausteine, validateResult, setValidateResult, validating, setValidating, liveNxGraph, isEmpty, hasReference, canSeed, seeding, editorRef, editFromEditor, stateRef, debounceTimer, editorDebounce, showToast, commit, onJsonParsed, onPick, onToggleStatus, onDelete, onRestore, onConfirmActive, onRemoveActive, onCreateNode, onCreateEdge, onSeedFromReference, onSave, onDiscard, onSetStatus, onGreenlight, onValidate, onSaveNotationsLib, onSaveBausteineLib } = useSubmissionCheck({ uid, onBack, onNavigate });

  if (loading || !state) {
    return (
      <div style={{ padding: 16, fontFamily: "system-ui, sans-serif", color: COL_MUTED, fontSize: 13 }}>
        <StagesNav
          uid={uid}
          items={overviewItems}
          currentStage="submission"
          onBack={onBack}
          onNavigate={onNavigate}
          onLog={log}
        />
        {error
          ? <Banner kind="red" message={`Fehler beim Laden: ${error}`} />
          : "lädt …"}
      </div>
    );
  }

  // Banner-Logik. dirty > orange > workflow.
  let banner;
  if (dirty) banner = <Banner kind="yellow" message="Änderungen nicht gespeichert (Draft wird in Kürze geschrieben)." />;
  else if (draftPresent) banner = <Banner kind="orange" message="Entwurf vorhanden — Submission noch nicht überschrieben." />;
  else if (state.status === "greenlit") banner = <Banner kind="green" message="Workflow: greenlit." />;
  else banner = <Banner kind="grey" message={`Workflow: ${state.status || "offen"}.`} />;

  const onChange = (patch) => commit((st) => ({ ...st, ...patch }));

  return (
    <div style={{
      fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
      padding: 16, background: "#fff", color: "#1f2328",
    }}>
      <StagesNav
        uid={uid}
        items={overviewItems}
        currentStage="submission"
        onBack={onBack}
        onNavigate={onNavigate}
        onLog={log}
      />
      <Legend />
      {banner}

      {/* 3 Spalten oben: Notation / Einsendungsqualitaet / Verifikation */}
      <div style={{
        display: "grid", gridTemplateColumns: "1fr 1fr 1fr",
        gap: 10, marginBottom: 10,
      }}>
        <Box title="Notation">
          <MetaEditBlock
            value={state}
            onChange={onChange}
            onLog={log}
            notations={notations}
            onSaveNotations={onSaveNotationsLib}
            show={new Set(["notation", "notationsabweichungen", "ausschlusskriterien"])}
          />
        </Box>
        <Box title="Einsendungsqualität">
          <MetaEditBlock
            value={state}
            onChange={onChange}
            onLog={log}
            show={new Set(["einsendungsqualitaet"])}
          />
        </Box>
        <Box title="Verifikation">
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button
                onClick={onValidate}
                disabled={validating}
                style={btnStyle("white", COL_MUTED)}
              >
                <ShieldCheck size={13} style={{ marginRight: 4 }} />
                {validating ? "validiere …" : "Notation validieren"}
              </button>
              {validateResult && (
                <span
                  title={
                    (validateResult.problems || []).length
                      ? validateResult.problems.join("\n")
                      : (validateResult.passed ? "Validate ok." : "Validate fail")
                  }
                  style={{
                    fontSize: 12, fontWeight: 600,
                    padding: "2px 8px", borderRadius: 4,
                    border: `1px solid ${validateResult.passed ? COL_OK : COL_DANGER}`,
                    background: validateResult.passed ? "#dafbe1" : "#ffebe9",
                    color: validateResult.passed ? "#11471f" : "#7d1a1a",
                    cursor: "help",
                  }}
                >
                  {validateResult.passed ? "ok" : `fail (${validateResult.problems.length})`}
                </span>
              )}
            </div>
            <label style={{
              display: "inline-flex", alignItems: "center", gap: 6,
              padding: "4px 9px", border: `1px solid ${COL_BORDER}`,
              borderRadius: 6, fontSize: 12, cursor: "pointer",
              color: state.imageChecked ? COL_OK : COL_MUTED,
              background: state.imageChecked ? "#dafbe1" : "#fbfcfe",
            }}>
              <input type="checkbox" checked={!!state.imageChecked}
                onChange={(e) => commit((st) => ({ ...st, imageChecked: e.target.checked }))} />
              Bild vollständig geprüft
            </label>
            <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
              <button onClick={onSave} disabled={saving} style={btnStyle("#e6f1fb", "#0c447c")}>
                <Save size={13} style={{ marginRight: 4 }} />
                {saving ? "speichert …" : "Speichern"}
              </button>
              <button onClick={onDiscard} disabled={!draftPresent} style={btnStyle("white", COL_MUTED)}>
                Entwurf verwerfen
              </button>
            </div>
          </div>
        </Box>
      </div>

      {/* 2 Spalten Mittelblock: Canvas links (mehr Platz), Elemente rechts.
          Layout-Reihenfolge spiegelt das jsx-ERDVerifikation: Bild bleibt
          ortsfest waehrend der Reviewer die Liste durchgeht. Die Liste hat
          den InlineEditor unter der aktiven Zeile, analog zum jsx-Spotlight. */}
      <div style={{
        display: "grid", gridTemplateColumns: "1.6fr 1fr",
        gap: 10, marginBottom: 10, minHeight: 620,
      }}>
        <Box title="Canvas">
          <ImageStage
            pngUrl={data.png_url}
            activeItemId={activeId}
            strokes={state.strokes || []}
            onStrokesChange={(next) => commit((st) => ({ ...st, strokes: next }))}
            label="submission.png"
            minHeight={560}
          />
        </Box>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <Box title="Elemente" scroll minHeight={300}>
            <Section title="Entitäten" />
            {state.entities.map((e) => (
              <React.Fragment key={e.id}>
                <Chip item={e}
                  label={e.name || "(unbenannt)"}
                  isActive={activeId === e.id}
                  onPick={onPick}
                  onToggleStatus={() => onToggleStatus(e.id)}
                  onDelete={onDelete} onRestore={onRestore} />
                {activeId === e.id && (
                  <InlineEditor item={e} state={state} set={commit}
                    onConfirm={onConfirmActive}
                    onRemove={onRemoveActive}
                    onDelete={() => onDelete(e.id)} />
                )}
              </React.Fragment>
            ))}
            {state.entities.length === 0 && <Empty>keine Entitäten</Empty>}

            <Section title="Beziehungen" />
            {state.relationships.map((r) => (
              <React.Fragment key={r.id}>
                <Chip item={r}
                  label={`${entName(state, r.source)} — ${r.name || "?"} → ${entName(state, r.target)}`}
                  pill={r.card}
                  isActive={activeId === r.id}
                  onPick={onPick}
                  onToggleStatus={() => onToggleStatus(r.id)}
                  onDelete={onDelete} onRestore={onRestore} />
                {activeId === r.id && (
                  <InlineEditor item={r} state={state} set={commit}
                    onConfirm={onConfirmActive}
                    onRemove={onRemoveActive}
                    onDelete={() => onDelete(r.id)} />
                )}
              </React.Fragment>
            ))}
            {state.relationships.length === 0 && <Empty>keine Beziehungen</Empty>}

            <Section title="ISA-Hierarchien" />
            {state.isa.map((h) => (
              <React.Fragment key={h.id}>
                <Chip item={h}
                  label={isaChipLabel(state, h)}
                  pill={h.label && h.label !== "ISA" ? h.label : null}
                  isActive={activeId === h.id}
                  onPick={onPick}
                  onToggleStatus={() => onToggleStatus(h.id)}
                  onDelete={onDelete} onRestore={onRestore} />
                {activeId === h.id && (
                  <InlineEditor item={h} state={state} set={commit}
                    onConfirm={onConfirmActive}
                    onRemove={onRemoveActive}
                    onDelete={() => onDelete(h.id)} />
                )}
              </React.Fragment>
            ))}
            {state.isa.length === 0 && <Empty>keine ISA</Empty>}

            {(state.extraEdges || []).length > 0 && (
              <>
                <Section title="Verbindungen" />
                {state.extraEdges.map((ed) => {
                  const c0 = ed.cardinality?.[0] || "";
                  const c1 = ed.cardinality?.[1] || "";
                  const pill = (c0 || c1) ? `${c0}:${c1}` : null;
                  return (
                    <React.Fragment key={ed.id}>
                      <Chip item={ed}
                        label={`${nodeRefLabel(state, ed.from)} ↔ ${nodeRefLabel(state, ed.to)}`}
                        pill={pill}
                        isActive={activeId === ed.id}
                        onPick={onPick}
                        onToggleStatus={() => onToggleStatus(ed.id)}
                        onDelete={onDelete} onRestore={onRestore} />
                      {activeId === ed.id && (
                        <InlineEditor item={ed} state={state} set={commit}
                          onConfirm={onConfirmActive}
                          onRemove={onRemoveActive}
                          onDelete={() => onDelete(ed.id)} />
                      )}
                    </React.Fragment>
                  );
                })}
              </>
            )}

            <div style={{ display: "flex", gap: 6, marginTop: 12, flexWrap: "wrap" }}>
              <button onClick={() => { log("submission.open_add_node"); setShowAddNode(true); }}
                      style={btnStyle("white", COL_MUTED)}>
                <Plus size={13} style={{ marginRight: 4 }} /> Add Node
              </button>
              <button onClick={() => { log("submission.open_add_edge"); setShowAddEdge(true); }}
                      style={btnStyle("white", COL_MUTED)}>
                <Plus size={13} style={{ marginRight: 4 }} /> Add Edge
              </button>
              {/* Nur solange nichts erfasst ist: Musterloesung als Startpunkt
                  in den Arbeits-State laden. Danach wird sie zum Bild hin
                  weggestrichen/editiert. */}
              <button
                onClick={onSeedFromReference}
                disabled={!canSeed}
                title={
                  !hasReference ? "keine reference.json für dieses Set"
                    : !isEmpty ? "nur solange nichts erfasst ist"
                    : "Musterlösung als Ausgangspunkt laden — danach wegstreichen/editieren"
                }
                style={btnStyle("white", COL_MUTED)}
              >
                <ClipboardCopy size={13} style={{ marginRight: 4 }} />
                {seeding ? "lädt …" : "Musterlösung laden"}
              </button>
            </div>
          </Box>

          <Box title="Fehlerklassen · Kommentar · Status" minHeight={260}>
            <MetaEditBlock
              value={state}
              onChange={onChange}
              onLog={log}
              bausteine={bausteine}
              onSaveBausteine={onSaveBausteineLib}
              show={new Set(["fehlerklassen", "kommentar"])}
            />
            <div style={{ marginTop: 12,
                          paddingTop: 10, borderTop: `1px solid ${COL_BORDER}` }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: COL_MUTED,
                            textTransform: "uppercase", letterSpacing: 0.5,
                            marginBottom: 6 }}>Status</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {STATUS_CHOICES.map((s) => (
                  <label key={s} style={{
                    display: "inline-flex", alignItems: "center", gap: 4,
                    fontSize: 13, padding: "3px 9px",
                    border: `1px solid ${state.status === s ? "#185fa5" : COL_BORDER}`,
                    background: state.status === s ? "#e6f1fb" : "white",
                    borderRadius: 6, cursor: "pointer",
                  }}>
                    <input
                      type="radio" name="sub-status" value={s}
                      checked={state.status === s}
                      onChange={() => onSetStatus(s)}
                      style={{ margin: 0 }}
                    />
                    {s}
                  </label>
                ))}
              </div>
              <button
                onClick={onGreenlight}
                disabled={finishing || saving}
                title="Greenlight schreibt submission + meta + Manifest auf greenlit und feuert Confetti."
                style={{
                  ...btnStyle("#dafbe1", "#11471f"),
                  marginTop: 8, fontWeight: 600,
                  borderColor: COL_OK,
                }}
              >
                <Sparkles size={14} style={{ marginRight: 4 }} />
                🎉 Greenlight
              </button>
            </div>
          </Box>
        </div>
      </div>

      {/* 2 Spalten unten: JSON-Editor + Live-Graph. Beide Boxen strecken sich
          auf die hoechste Zellenhoehe der Grid-Row -- waechst der Live-Graph
          (komplexer ERD-Plot), waechst der JSON-Editor daneben mit. */}
      <div style={{
        display: "grid", gridTemplateColumns: "1fr 1fr",
        gap: 10, minHeight: 340, alignItems: "stretch",
      }}>
        <Box title="submission.json" stretch>
          <JsonEditor
            ref={editorRef}
            initialValue={JSON.stringify(denormalizeStateToNx(state), null, 2)}
            onParsed={onJsonParsed}
          />
        </Box>
        <Box title="Live-Graph" stretch>
          <LiveGraph graph={liveNxGraph} minHeight={340} />
        </Box>
      </div>

      {showAddNode && schema && (
        <AddNodeModal schema={schema} state={state}
          onClose={() => setShowAddNode(false)}
          onCreate={onCreateNode}
          log={log} />
      )}
      {showAddEdge && schema && (
        <AddEdgeModal schema={schema} state={state}
          onClose={() => setShowAddEdge(false)}
          onCreate={onCreateEdge}
          log={log} />
      )}

      {confetti && <Confetti />}

      {toast && (
        <div style={{
          position: "fixed", left: "50%", bottom: 24,
          transform: "translateX(-50%)",
          background: toast.kind === "danger" ? "#cf222e"
            : toast.kind === "warn" ? "#9a6700"
            : toast.kind === "ok" ? "#1f883d" : "#1f2328",
          color: "white", padding: "8px 14px", borderRadius: 8,
          fontSize: 13, boxShadow: "0 8px 28px rgba(0,0,0,.28)", zIndex: 70,
        }}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}

function Section({ title }) {
  return (
    <div style={{
      fontSize: 11, fontWeight: 700, color: COL_MUTED,
      textTransform: "uppercase", letterSpacing: 0.5,
      margin: "8px 0 4px",
    }}>
      {title}
    </div>
  );
}


export default function SubmissionCheck({ uid, onBack, onNavigate }) {
  return (
    <LogProvider view="submission" uid={uid}>
      <SubmissionCheckBody uid={uid} onBack={onBack} onNavigate={onNavigate} />
    </LogProvider>
  );
}
