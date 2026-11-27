// Submission-aware Op-Editor + ISA-Convenience-Panel. Shared zwischen
// CorrectionCheck (correction.json) und AdditiveCheck (correction_additive.json)
// -- beide editieren dieselbe Op-Form (add/remove/modify, id|endpoints), nur die
// Persistenz-Schicht und das umgebende Layout unterscheiden sich.
//
// Was hier lebt:
//   * NodeIdCombo            -- input + datalist fuer adressierbare IDs
//   * SchemaPropsBlock       -- schema-getriebene Properties (Node oder Edge)
//   * SubmissionAwareOpEditor -- Discriminator (Node/Edge) + Picker bei
//                                modify/remove + Live-Preview + Schema-Properties
//                                + freitext-KV-Editor fuer Extra-Felder
//   * PropertiesEditor       -- freitext-KV-Editor (JSON-Literale)
//   * AddIsaPanel            -- Convenience: ISA-Knoten + N Member-Edges als
//                                Batch von Add-Ops
import React, { useId, useMemo, useState } from "react";
import { Plus, Trash2, Save, X } from "lucide-react";
import { isNodeOp, isEdgeOp } from "../domain/correctionOps.js";
import { nodeProps, cardinalityOptions } from "../domain/schema.js";
import {
  TYPE_CHOICES, edgeKey, listSubmissionEdges,
  findSubmissionNode, findSubmissionEdge,
  collectAddressableNodeIds, schemaKnownKeys, pickKnown,
} from "../domain/correction.js";
import { OpChip, PropField, SubtleHint } from "./opChip.jsx";
import { btnStyle } from "./buttons.js";
import { COL_BORDER, COL_MUTED, COL_DANGER, COL_INFO } from "./theme.js";

// Combobox: input mit datalist. Akzeptiert freien Text, schlaegt aber bekannte
// IDs vor. useId() liefert eine prozess-eindeutige datalist-id, damit mehrere
// Combo-Inputs auf derselben Seite nicht kollidieren.
function NodeIdCombo({ value, onChange, placeholder, ids, style }) {
  const listId = useId();
  return (
    <>
      <input
        list={listId}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          fontFamily: "monospace", fontSize: 12, padding: "2px 4px",
          ...(style || {}),
        }}
      />
      <datalist id={listId}>
        {ids.map((nid) => <option key={nid} value={nid} />)}
      </datalist>
    </>
  );
}

// Schema-getriebener Properties-Block. Bei Edge: cardinality (zwei Dropdowns
// aus cardinalityOptions(schema)) + supertype-Checkbox. Bei Node: label +
// nodeProps(schema, type) -> jeweils PropField. Wenn das Schema noch laedt
// oder kein effectiveType vorliegt, ein dezenter Hint, damit der Reviewer
// weiss, was fehlt.
function SchemaPropsBlock({ isEdge, effectiveType, schema, props, onChange }) {
  if (!schema) return <SubtleHint>Schema laedt …</SubtleHint>;
  if (isEdge) {
    const [aEnum, bEnum] = cardinalityOptions(schema);
    const card = Array.isArray(props.cardinality) ? props.cardinality : ["", ""];
    const setCard = (idx, v) => {
      const next = [card[0] || "", card[1] || ""];
      next[idx] = v;
      onChange("cardinality", next.some(Boolean) ? next : undefined);
    };
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 90 }}>cardinality</label>
          <select value={card[0] || ""} onChange={(e) => setCard(0, e.target.value)}
                  style={{ fontSize: 12, padding: "2px 4px" }}>
            {aEnum.map((v) => <option key={v} value={v}>{v || "—"}</option>)}
          </select>
          <span style={{ color: COL_MUTED }}>:</span>
          <select value={card[1] || ""} onChange={(e) => setCard(1, e.target.value)}
                  style={{ fontSize: 12, padding: "2px 4px" }}>
            {bEnum.map((v) => <option key={v} value={v}>{v || "—"}</option>)}
          </select>
        </div>
        <label style={{
          display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12,
        }}>
          <input type="checkbox" checked={!!props.supertype}
                 onChange={(e) => onChange("supertype", e.target.checked || undefined)} />
          supertype
        </label>
      </div>
    );
  }
  if (!effectiveType) {
    return <SubtleHint>Erst Knoten waehlen, dann Properties pflegen.</SubtleHint>;
  }
  const defs = nodeProps(schema, effectiveType);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <PropField def={{ name: "label", type: "string" }}
                 value={props.label} onChange={(v) => onChange("label", v)} />
      {defs.map((d) => (
        <PropField key={d.name} def={d} value={props[d.name]}
                   onChange={(v) => onChange(d.name, v)} />
      ))}
    </div>
  );
}

// Submission-aware Op-Editor. Felder dynamisch je op + Discriminator
// (id vs endpoints). Bei remove/modify -- statt freitext-id ein Picker auf
// submission.nodes/edges. Bei add bleibt Freitext (neue Knoten existieren
// noch nicht in submission). Live-Preview zeigt den aktuellen submission-
// Zustand des gewaehlten Targets, damit der Reviewer den Diff sieht.
export function SubmissionAwareOpEditor({ op, submission, ops, schema, onConfirm, onCancel }) {
  const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(op)));
  const isEdge = isEdgeOp(draft) || (!isNodeOp(draft) && Array.isArray(draft.endpoints));
  const verb = draft.op || "add";
  const needsPicker = verb === "remove" || verb === "modify";
  const patch = (p) => setDraft((d) => ({ ...d, ...p }));
  const addressableIds = useMemo(
    () => collectAddressableNodeIds(submission, ops), [submission, ops]
  );

  // effectiveType treibt den schema-getriebenen Properties-Block. Bei add nimmt
  // er den manuell gewaehlten draft.type; bei modify/remove den type des
  // gepickten submission-Knotens.
  const pickedNode = !isEdge && draft.id
    ? findSubmissionNode(submission, draft.id) : null;
  const effectiveType = (!isEdge && needsPicker)
    ? (pickedNode?.type || "")
    : (draft.type || "");

  // Die Schluessel, die der Schema-Block selbst rendert. Alles andere geht
  // in den freitext-KV-Editor.
  const knownKeys = schemaKnownKeys(isEdge, schema, effectiveType);
  const extraProps = Object.fromEntries(
    Object.entries(draft.properties || {}).filter(([k]) => !knownKeys.has(k))
  );

  // Discriminator-Toggle: Node-Op (id) <-> Edge-Op (endpoints). Setzt das
  // jeweils andere Feld auf undefined, damit das Schema-Constraint
  // "nicht beide" eingehalten wird.
  const setNodeMode = () => {
    setDraft((d) => {
      const next = { ...d, id: d.id ?? "" };
      delete next.endpoints;
      return next;
    });
  };
  const setEdgeMode = () => {
    setDraft((d) => {
      const next = { ...d, endpoints: Array.isArray(d.endpoints) ? d.endpoints : ["", ""] };
      delete next.id;
      delete next.type;
      return next;
    });
  };

  const submissionNodes = (submission?.nodes || []);
  const submissionEdges = listSubmissionEdges(submission);

  // Auswahl-Helfer fuer Node-Picker: id setzen und type aus submission
  // automatisch nachziehen.
  const pickNode = (id) => {
    const node = findSubmissionNode(submission, id);
    setDraft((d) => {
      const next = { ...d, id };
      if (node && node.type) next.type = node.type;
      return next;
    });
  };

  // Edge-Picker: ein Select fuer alle Edges; setzt beide endpoints in
  // Originalreihenfolge der submission.
  const pickEdge = (key) => {
    const hit = submissionEdges.find((e) => e.key === key);
    if (!hit) return;
    patch({ endpoints: [hit.a, hit.b] });
  };

  // Live-Preview fuer Modify: zeigt das aktuelle submission-Element.
  let preview = null;
  if (verb === "modify") {
    if (!isEdge && draft.id) {
      const node = findSubmissionNode(submission, draft.id);
      if (node) {
        preview = (
          <div style={previewBoxStyle}>
            <span style={previewLabelStyle}>aktuell in submission</span>
            <div style={{ fontFamily: "monospace", fontSize: 12 }}>
              <b>{node.label || node.id}</b> — {node.type}
              {node.key ? <span style={{ color: COL_INFO }}> · key={node.key}</span> : null}
              {node.weak ? <span style={{ color: COL_INFO }}> · weak</span> : null}
            </div>
          </div>
        );
      }
    } else if (isEdge && Array.isArray(draft.endpoints) && draft.endpoints[0] && draft.endpoints[1]) {
      const edge = findSubmissionEdge(submission, draft.endpoints[0], draft.endpoints[1]);
      if (edge) {
        preview = (
          <div style={previewBoxStyle}>
            <span style={previewLabelStyle}>aktuell in submission</span>
            <div style={{ fontFamily: "monospace", fontSize: 12 }}>
              {edge.a} ↔ {edge.b}
              {edge.properties ? (
                <span style={{ color: COL_MUTED }}>
                  {" "}· {JSON.stringify(edge.properties)}
                </span>
              ) : null}
            </div>
          </div>
        );
      }
    }
  }

  return (
    <div style={{
      border: `1px solid ${COL_INFO}`, borderRadius: 6, padding: 10,
      background: "#f6fbff", marginBottom: 8, display: "flex",
      flexDirection: "column", gap: 8,
    }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 60 }}>op</label>
        <select value={verb} onChange={(e) => patch({ op: e.target.value })}
                style={{ fontSize: 12, padding: "2px 4px" }}>
          <option value="add">add</option>
          <option value="remove">remove</option>
          <option value="modify">modify</option>
        </select>
        <span style={{ flex: 1 }} />
        <button onClick={setNodeMode} disabled={!isEdge}
                style={btnStyle(isEdge ? "white" : "#e6f1fb", COL_MUTED)}>
          Node-Op
        </button>
        <button onClick={setEdgeMode} disabled={isEdge}
                style={btnStyle(isEdge ? "#e6f1fb" : "white", COL_MUTED)}>
          Edge-Op
        </button>
      </div>

      {!isEdge && (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 60 }}>id</label>
            {needsPicker && submissionNodes.length > 0 ? (
              <select
                value={draft.id || ""}
                onChange={(e) => pickNode(e.target.value)}
                style={{ flex: 1, fontFamily: "monospace", fontSize: 12, padding: "2px 4px" }}
              >
                <option value="">— Knoten waehlen —</option>
                {submissionNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {(n.label || n.id)} — {n.id} ({n.type})
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={draft.id || ""}
                onChange={(e) => patch({ id: e.target.value })}
                placeholder="node_id"
                style={{ flex: 1, fontFamily: "monospace", fontSize: 12, padding: "2px 4px" }}
              />
            )}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 60 }}>type</label>
            <select
              value={draft.type || ""}
              onChange={(e) => {
                const v = e.target.value;
                setDraft((d) => {
                  const next = { ...d };
                  if (v) next.type = v; else delete next.type;
                  return next;
                });
              }}
              style={{ fontSize: 12, padding: "2px 4px" }}
            >
              {TYPE_CHOICES.map((t) => (
                <option key={t} value={t}>{t || "—"}</option>
              ))}
            </select>
          </div>
        </>
      )}

      {isEdge && (
        needsPicker && submissionEdges.length > 0 ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 60 }}>edge</label>
            <select
              value={(draft.endpoints?.[0] && draft.endpoints?.[1])
                ? edgeKey(draft.endpoints[0], draft.endpoints[1])
                : ""}
              onChange={(e) => pickEdge(e.target.value)}
              style={{ flex: 1, fontFamily: "monospace", fontSize: 12, padding: "2px 4px" }}
            >
              <option value="">— Kante waehlen —</option>
              {submissionEdges.map((e) => (
                <option key={e.key} value={e.key}>
                  {e.a} ↔ {e.b}
                </option>
              ))}
            </select>
          </div>
        ) : (
          // Add-Edge: Combobox mit Vorschlaegen aus submission + ops-added
          // Knoten, freier Text bleibt zulaessig -- sonst koennte man keine
          // Edges zu Knoten ziehen, die erst in correction angelegt wurden.
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 60 }}>endpoints</label>
            <NodeIdCombo
              value={draft.endpoints?.[0] ?? ""}
              onChange={(v) => patch({ endpoints: [v, draft.endpoints?.[1] ?? ""] })}
              placeholder="from_id"
              ids={addressableIds}
              style={{ flex: 1 }}
            />
            <span style={{ color: COL_MUTED }}>↔</span>
            <NodeIdCombo
              value={draft.endpoints?.[1] ?? ""}
              onChange={(v) => patch({ endpoints: [draft.endpoints?.[0] ?? "", v] })}
              placeholder="to_id"
              ids={addressableIds}
              style={{ flex: 1 }}
            />
          </div>
        )
      )}

      {preview}

      {/* Schema-getriebene Properties: Node -> label + nodeProps(type);
          Edge -> cardinality + supertype. Der freitext-KV-Editor unten
          bekommt nur noch die Felder, die das Schema NICHT kennt
          (z.B. "from" bei umgehaengten Edges). */}
      <SchemaPropsBlock
        isEdge={isEdge}
        effectiveType={effectiveType}
        schema={schema}
        props={draft.properties || {}}
        onChange={(name, value) => {
          setDraft((d) => {
            const cur = { ...(d.properties || {}) };
            if (value === undefined || value === null || value === "" || value === false) {
              delete cur[name];
            } else {
              cur[name] = value;
            }
            const next = { ...d };
            if (Object.keys(cur).length) next.properties = cur;
            else delete next.properties;
            return next;
          });
        }}
      />

      <PropertiesEditor
        value={extraProps}
        onChange={(extras) => {
          setDraft((d) => {
            const known = pickKnown(d.properties || {}, isEdge, schema, effectiveType);
            const next = { ...d };
            const merged = { ...known, ...extras };
            if (Object.keys(merged).length) next.properties = merged;
            else delete next.properties;
            return next;
          });
        }}
      />

      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
        <button onClick={onCancel} style={btnStyle("white", COL_MUTED)}>
          <X size={12} /> Abbrechen
        </button>
        <button onClick={() => onConfirm(draft)} style={btnStyle("#e6f1fb", "#0c447c")}>
          <Save size={12} /> Uebernehmen
        </button>
      </div>
    </div>
  );
}

const previewBoxStyle = {
  border: `1px dashed ${COL_BORDER}`, borderRadius: 6,
  padding: "6px 8px", background: "#fbfcfe",
  display: "flex", flexDirection: "column", gap: 2,
};
const previewLabelStyle = {
  fontSize: 10, color: COL_MUTED,
  textTransform: "uppercase", letterSpacing: 0.5, fontWeight: 700,
};

// KV-Editor fuer das offene properties-Objekt. Werte werden als JSON-Literale
// eingegeben (mit Live-Lint via JSON.parse). Bei Parse-Fehler bleibt der
// Wert ein String -- der User sieht den Fehler erst beim naechsten Save
// gegen das Server-Schema. Diese Toleranz ist Absicht: das Schema laesst
// alles in properties zu, also waere strikter Lint hier ueberreaktiv.
function PropertiesEditor({ value, onChange }) {
  const entries = Object.entries(value);
  const set = (i, key, val) => {
    const next = {};
    entries.forEach(([k, v], idx) => {
      if (idx === i) next[key] = val;
      else next[k] = v;
    });
    onChange(next);
  };
  const add = () => onChange({ ...value, [""]: "" });
  const remove = (i) => {
    const next = {};
    entries.forEach(([k, v], idx) => {
      if (idx !== i) next[k] = v;
    });
    onChange(next);
  };
  const tryParse = (raw) => {
    if (typeof raw !== "string") return raw;
    try { return JSON.parse(raw); } catch { return raw; }
  };
  return (
    <div style={{
      border: `1px dashed ${COL_BORDER}`, borderRadius: 6, padding: 6,
      display: "flex", flexDirection: "column", gap: 4,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 11, color: COL_MUTED }}>properties</span>
        <span style={{ flex: 1 }} />
        <button onClick={add} style={btnStyle("white", COL_MUTED)}>
          <Plus size={12} /> Feld
        </button>
      </div>
      {entries.length === 0 && (
        <span style={{ fontSize: 11, color: COL_MUTED, fontStyle: "italic" }}>
          keine properties
        </span>
      )}
      {entries.map(([k, v], i) => {
        const display = typeof v === "string" ? v : JSON.stringify(v);
        return (
          <div key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              value={k}
              onChange={(e) => set(i, e.target.value, v)}
              placeholder="key"
              style={{ width: 110, fontFamily: "monospace", fontSize: 12, padding: "2px 4px" }}
            />
            <input
              value={display}
              onChange={(e) => set(i, k, tryParse(e.target.value))}
              placeholder='wert (JSON-Literal: "text", 42, true)'
              style={{ flex: 1, fontFamily: "monospace", fontSize: 12, padding: "2px 4px" }}
            />
            <button onClick={() => remove(i)} style={btnStyle("white", COL_DANGER)}>
              <Trash2 size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

// Convenience-Editor fuer ISA-Connections. Im Schema ist ISA ein eigener
// Knotentyp; eine Connection besteht aus genau einem isa-Knoten und 2..n
// Edges zu entities, jede optional mit properties.supertype=true. Per Hand
// waeren das 1 + N Add-Ops; dieses Panel sammelt sie und appended sie als
// Batch. entity-IDs sind Comboboxen, damit man sowohl Bestehende picken als
// auch frisch in correction angelegte (oder noch anzulegende) Namen tippen
// kann.
export function AddIsaPanel({ submission, ops, onConfirm, onCancel }) {
  const [isaId, setIsaId] = useState("");
  const [isaLabel, setIsaLabel] = useState("isa");
  const [members, setMembers] = useState([
    { entityId: "", supertype: true },
    { entityId: "", supertype: false },
  ]);
  const addressableIds = useMemo(
    () => collectAddressableNodeIds(submission, ops), [submission, ops]
  );

  const setMember = (i, p) => setMembers((ms) =>
    ms.map((m, j) => (j === i ? { ...m, ...p } : m)));
  const addMember = () => setMembers((ms) =>
    [...ms, { entityId: "", supertype: false }]);
  const removeMember = (i) => setMembers((ms) => ms.filter((_, j) => j !== i));

  const filledMembers = members.filter((m) => m.entityId.trim());
  const canConfirm = isaId.trim() && filledMembers.length >= 2;

  const onSubmit = () => {
    const id = isaId.trim();
    const isaOp = { op: "add", id, type: "isa" };
    if (isaLabel.trim()) isaOp.properties = { label: isaLabel.trim() };
    const out = [isaOp];
    for (const m of filledMembers) {
      const edge = { op: "add", endpoints: [m.entityId.trim(), id] };
      if (m.supertype) edge.properties = { supertype: true };
      out.push(edge);
    }
    onConfirm(out);
  };

  return (
    <div style={{
      border: `1px solid ${COL_INFO}`, borderRadius: 6, padding: 10,
      background: "#f6fbff", marginBottom: 8, display: "flex",
      flexDirection: "column", gap: 8,
    }}>
      <div style={{
        fontSize: 11, fontWeight: 700, color: COL_MUTED,
        textTransform: "uppercase", letterSpacing: 0.5,
      }}>ISA-Connection hinzufuegen</div>

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 60 }}>isa id</label>
        <input
          value={isaId}
          onChange={(e) => setIsaId(e.target.value)}
          placeholder="z.B. fahrzeug_isa"
          style={{ flex: 1, fontFamily: "monospace", fontSize: 12, padding: "2px 4px" }}
        />
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <label style={{ fontSize: 11, color: COL_MUTED, minWidth: 60 }}>label</label>
        <input
          value={isaLabel}
          onChange={(e) => setIsaLabel(e.target.value)}
          placeholder="(optional)"
          style={{ flex: 1, fontSize: 12, padding: "2px 4px" }}
        />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 11, color: COL_MUTED }}>Mitglieder (mind. 2)</span>
          <span style={{ flex: 1 }} />
          <button onClick={addMember} style={btnStyle("white", COL_MUTED)}>
            <Plus size={12} /> Mitglied
          </button>
        </div>
        {members.map((m, i) => {
          const isSup = !!m.supertype;
          return (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <NodeIdCombo
                value={m.entityId}
                onChange={(v) => setMember(i, { entityId: v })}
                placeholder="entity id (existierend oder neu)"
                ids={addressableIds}
                style={{ flex: 1 }}
              />
              <button
                onClick={() => setMember(i, { supertype: !isSup })}
                title={isSup ? "supertype-Seite (Eltern)" : "subtype-Seite (Kind)"}
                style={{
                  ...btnStyle(isSup ? "#e6f1fb" : "white",
                              isSup ? "#0c447c" : COL_MUTED),
                  minWidth: 78, justifyContent: "center",
                }}
              >
                {isSup ? "supertype" : "subtype"}
              </button>
              <button onClick={() => removeMember(i)}
                      disabled={members.length <= 1}
                      style={{
                        ...btnStyle("white", COL_DANGER),
                        opacity: members.length <= 1 ? 0.4 : 1,
                        cursor: members.length <= 1 ? "not-allowed" : "pointer",
                      }}>
                <Trash2 size={12} />
              </button>
            </div>
          );
        })}
      </div>

      <SubtleHint>
        Erzeugt 1 Add-Node (type=isa) + {filledMembers.length} Add-Edge-Ops.
        Entity-IDs koennen frei getippt werden -- die zugehoerigen Entities
        legst du separat per "Add" an, falls sie nicht schon in submission existieren.
      </SubtleHint>

      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
        <button onClick={onCancel} style={btnStyle("white", COL_MUTED)}>
          <X size={12} /> Abbrechen
        </button>
        <button onClick={onSubmit} disabled={!canConfirm}
                style={{
                  ...btnStyle("#e6f1fb", "#0c447c"),
                  opacity: canConfirm ? 1 : 0.5,
                  cursor: canConfirm ? "pointer" : "not-allowed",
                }}>
          <Save size={12} /> Uebernehmen
        </button>
      </div>
    </div>
  );
}
