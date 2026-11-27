// Correction-Check-Seite. Zwei-Spalten-Mitte: links das Canvas, rechts ein
// vertikaler Stack aus (a) den Operationen gruppiert in Sinneinheiten
// (Bundles: isa-add/entity-add/rel-add/attr-add via correctionBundles.js;
// alles uebrige als lone-Bundle = klassische OpChip-Zeile), (b) drei
// Add/Remove/Modify-Buttons + ISA-Convenience, die einen submission-aware
// Inline-Editor oeffnen. Dasselbe Editor-Panel oeffnet sich auch beim
// Pencil-Klick auf eine existierende Op innerhalb eines aufgeklappten
// Bundles -- der einzige Unterschied ist, dass "neu" die Op anhaengt,
// "bearbeiten" sie an Ort und Stelle ersetzt.
//
// Persistenz:
//   * correction.json -- nacktes Array, ueberschrieben via /api/correction/.../save
//   * meta.json       -- geteilt mit der Submission (eine UID = ein Meta)
//   * correction_check_manifest.json -- Workflow-State (status, image_checked,
//     strokes, checked_ops). checked_ops ist eine Liste stabiler SHA-1-Hashes
//     ueber die kanonisierte Op -- editierte Op = neuer Hash = ✓ faellt ab.
import React, {
  useCallback, useMemo, useState,
} from "react";
import { Plus, Save } from "lucide-react";
import { buildBundles, bundleStatus } from "../domain/correctionBundles.js";
import { LogProvider } from "../log.jsx";
import ImageStage from "../ui/canvas/ImageStage.jsx";
import MetaEditBlock from "../ui/MetaEditBlock.jsx";
import JsonEditor from "../ui/JsonEditor.jsx";
import Confetti from "../ui/Confetti.jsx";
import StagesNav from "../ui/StagesNav.jsx";
import Banner from "../ui/Banner.jsx";
import Box from "../ui/Box.jsx";
import Empty from "../ui/Empty.jsx";
import { btnStyle } from "../ui/buttons.js";
import { OpChip } from "../ui/opChip.jsx";
import { BundleChip } from "../ui/BundleChip.jsx";
import {
  SubmissionAwareOpEditor, AddIsaPanel,
} from "../ui/SubmissionAwareOpEditor.jsx";
import { COL_BORDER, COL_MUTED, COL_DANGER, COL_OK, COL_INFO } from "../ui/theme.js";

import { STATUS_CHOICES } from "../domain/submission.js";

import { useCorrectionCheck } from "../hooks/useCorrectionCheck.jsx";

function CorrectionCheckBody({ uid, onBack, onNavigate }) {
  const { log, loading, setLoading, error, setError, data, setData, submission, setSubmission, ops, setOps, meta, setMeta, verification, setVerification, status, setStatus, activeEdit, setActiveEdit, opHashes, setOpHashes, initialHashes, setInitialHashes, saving, setSaving, finishing, setFinishing, confetti, setConfetti, toast, setToast, showToast, overviewItems, setOverviewItems, notations, setNotations, bausteine, setBausteine, schema, setSchema, editorRef, editFromEditor, editorDebounce, onEditorParsed, onChangeMeta, onToggleCheck, onEditOp, onConfirmEditOp, onCancelEdit, onDeleteOp, newDraft, setNewDraft, onStartNewOp, onConfirmNewOp, onCancelNewOp, onStartIsa, onConfirmIsa, onCancelIsa, onSave, onSetStatus, onGreenlight, onSaveNotationsLib, onSaveBausteineLib } = useCorrectionCheck({ uid, onBack, onNavigate });

  // Sinneinheiten-Stack: ops -> Bundles (isa-add/entity-add/rel-add/attr-add/
  // lone). expanded haelt die anchorIdx der aktuell aufgeklappten Bundles.
  // Wenn eine Inner-Op gerade editiert wird, gilt das zugehoerige Bundle
  // implizit als aufgeklappt -- s. isBundleExpanded().
  const bundles = useMemo(() => buildBundles(ops), [ops]);
  const checkedSet = useMemo(
    () => new Set(verification.checked_ops), [verification.checked_ops]
  );
  const [expanded, setExpanded] = useState(() => new Set());
  const toggleExpand = useCallback((anchor) => {
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(anchor)) next.delete(anchor);
      else next.add(anchor);
      return next;
    });
  }, []);
  const isBundleExpanded = (bundle) => {
    if (expanded.has(bundle.anchorIdx)) return true;
    if (activeEdit?.source === "ops"
        && bundle.opIndices.includes(activeEdit.idx)) return true;
    return false;
  };
  // Bundle-Toggle: alle zugehoerigen Op-Hashes in einem setVerification-Call
  // (an/ab je nach aktuellem all-checked-Status). Einzelne Ops bleiben ueber
  // den OpChip im aufgeklappten Zustand weiter individuell togglebar.
  const onBundleToggleCheck = useCallback((bundle, currentlyAllChecked) => {
    const hashes = bundle.opIndices
      .map((i) => opHashes[i]).filter(Boolean);
    if (!hashes.length) return;
    setVerification((v) => {
      const set = new Set(v.checked_ops);
      if (currentlyAllChecked) hashes.forEach((h) => set.delete(h));
      else hashes.forEach((h) => set.add(h));
      return { ...v, checked_ops: [...set] };
    });
    log("correction.toggle_bundle_check",
        { kind: bundle.kind, n: hashes.length, on: !currentlyAllChecked });
  }, [opHashes, setVerification, log]);

  if (loading || error || !data) {
    return (
      <div style={{ padding: 16, fontFamily: "system-ui, sans-serif", color: COL_MUTED, fontSize: 13 }}>
        <StagesNav
          uid={uid}
          items={overviewItems}
          currentStage="correction"
          onBack={onBack}
          onNavigate={onNavigate}
          onLog={log}
        />
        {error
          ? <Banner kind="red" message={`Fehler beim Laden: ${error}`} />
          : "laedt …"}
      </div>
    );
  }

  return (
    <div style={{
      fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
      padding: 16, background: "#fff", color: "#1f2328",
    }}>
      {confetti && <Confetti />}

      <StagesNav
        uid={uid}
        items={overviewItems}
        currentStage="correction"
        onBack={onBack}
        onNavigate={onNavigate}
        onLog={log}
      />

      {/* 3 Spalten oben */}
      <div style={{
        display: "grid", gridTemplateColumns: "1fr 1fr 1fr",
        gap: 10, marginBottom: 10,
      }}>
        <Box title="Notation">
          <MetaEditBlock
            value={meta}
            onChange={onChangeMeta}
            onLog={log}
            notations={notations}
            onSaveNotations={onSaveNotationsLib}
            show={new Set(["notation", "notationsabweichungen", "ausschlusskriterien"])}
          />
        </Box>
        <Box title="Einsendungsqualität / Fehlerklassen">
          <MetaEditBlock
            value={meta}
            onChange={onChangeMeta}
            onLog={log}
            bausteine={bausteine}
            onSaveBausteine={onSaveBausteineLib}
            show={new Set(["einsendungsqualitaet", "fehlerklassen", "kommentar"])}
          />
        </Box>
        <Box title="Verifikation">
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label style={{
              display: "inline-flex", alignItems: "center", gap: 6,
              padding: "4px 9px", border: `1px solid ${COL_BORDER}`,
              borderRadius: 6, fontSize: 12, cursor: "pointer",
              color: verification.image_checked ? COL_OK : COL_MUTED,
              background: verification.image_checked ? "#dafbe1" : "#fbfcfe",
            }}>
              <input type="checkbox" checked={verification.image_checked}
                     onChange={(e) => setVerification((v) =>
                       ({ ...v, image_checked: e.target.checked }))} />
              Bild vollständig geprüft
            </label>

            <div style={{ fontSize: 11, color: COL_MUTED }}>Status</div>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {STATUS_CHOICES.map((s) => (
                <label key={s} style={{
                  display: "inline-flex", alignItems: "center", gap: 4,
                  padding: "3px 8px", border: `1px solid ${COL_BORDER}`,
                  borderRadius: 4, fontSize: 12, cursor: "pointer",
                  background: status === s ? "#e6f1fb" : "white",
                }}>
                  <input type="radio" name="corr-status" value={s}
                         checked={status === s}
                         onChange={() => onSetStatus(s)} />
                  {s}
                </label>
              ))}
            </div>

            <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
              <button onClick={onSave} disabled={saving}
                      style={btnStyle("#e6f1fb", "#0c447c")}>
                <Save size={13} /> {saving ? "speichert …" : "Speichern"}
              </button>
              <button onClick={onGreenlight} disabled={finishing}
                      style={btnStyle("#dafbe1", "#11471f")}>
                {finishing ? "…" : "✓ Greenlight"}
              </button>
            </div>
          </div>
        </Box>
      </div>

      {/* 2 Spalten Mitte: Canvas links | rechts vertikal: Operationen
          (gruppiert in Sinneinheiten), Add/Remove/Modify-Buttons. */}
      <div style={{
        display: "grid", gridTemplateColumns: "1.6fr 1fr",
        gap: 10, marginBottom: 10, minHeight: 620,
      }}>
        <Box title="Canvas (correction.png)">
          {data.correction_png_url ? (
            <ImageStage
              pngUrl={data.correction_png_url}
              strokes={verification.strokes}
              onStrokesChange={(next) => setVerification((v) =>
                ({ ...v, strokes: next }))}
              label="correction.png"
              minHeight={560}
            />
          ) : (
            <Empty>keine correction.png vorhanden</Empty>
          )}
        </Box>

        <div style={{
          display: "flex", flexDirection: "column", gap: 10, minWidth: 0,
        }}>
          <Box title="Operationen (Sinneinheiten)" scroll>
            {ops.length === 0 && (
              <Empty>
                {data.correction === null
                  ? "noch keine correction.json (step6 muss laufen)"
                  : "leeres Operations-Array"}
              </Empty>
            )}
            {bundles.map((bundle) => {
              // Lone-Bundles rendern wie vorher die OpChip-Reihe -- gleicher
              // Look fuer einzelne, nicht zusammenfassbare Ops.
              if (bundle.kind === "lone") {
                const idx = bundle.opIndices[0];
                const op = ops[idx];
                const h = opHashes[idx];
                const checked = !!(h && checkedSet.has(h));
                const dirty = !!(h && initialHashes.size > 0 && !initialHashes.has(h));
                const active = activeEdit?.idx === idx && activeEdit?.source === "ops";
                return (
                  <React.Fragment key={`lone-${idx}`}>
                    <OpChip
                      op={op}
                      checked={checked}
                      dirty={dirty && !checked}
                      active={active}
                      onToggle={() => onToggleCheck(idx)}
                      onEdit={() => onEditOp(idx)}
                      onDelete={() => onDeleteOp(idx)}
                    />
                    {active && (
                      <SubmissionAwareOpEditor
                        op={op}
                        submission={submission}
                        ops={ops}
                        schema={schema}
                        onConfirm={(next) => onConfirmEditOp(idx, next)}
                        onCancel={onCancelEdit}
                      />
                    )}
                  </React.Fragment>
                );
              }
              const { checked: bChecked, dirty: bDirty } =
                bundleStatus(bundle, opHashes, checkedSet, initialHashes);
              const exp = isBundleExpanded(bundle);
              return (
                <BundleChip
                  key={`b-${bundle.kind}-${bundle.anchorIdx}`}
                  bundle={bundle}
                  checked={bChecked}
                  dirty={bDirty && !bChecked}
                  expanded={exp}
                  onToggleCheck={() => onBundleToggleCheck(bundle, bChecked)}
                  onToggleExpand={() => toggleExpand(bundle.anchorIdx)}
                >
                  {bundle.opIndices.map((idx) => {
                    const op = ops[idx];
                    const h = opHashes[idx];
                    const oChecked = !!(h && checkedSet.has(h));
                    const oDirty = !!(h && initialHashes.size > 0 && !initialHashes.has(h));
                    const oActive = activeEdit?.idx === idx && activeEdit?.source === "ops";
                    return (
                      <React.Fragment key={`b${bundle.anchorIdx}-${idx}`}>
                        <OpChip
                          op={op}
                          checked={oChecked}
                          dirty={oDirty && !oChecked}
                          active={oActive}
                          onToggle={() => onToggleCheck(idx)}
                          onEdit={() => onEditOp(idx)}
                          onDelete={() => onDeleteOp(idx)}
                        />
                        {oActive && (
                          <SubmissionAwareOpEditor
                            op={op}
                            submission={submission}
                            ops={ops}
                            schema={schema}
                            onConfirm={(next) => onConfirmEditOp(idx, next)}
                            onCancel={onCancelEdit}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}
                </BundleChip>
              );
            })}
          </Box>

          <Box title="Op hinzufuegen / aendern">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              <button onClick={() => onStartNewOp("add")}    style={btnStyle("white", COL_OK)}>
                <Plus size={12} /> Add
              </button>
              <button onClick={() => onStartNewOp("remove")} style={btnStyle("white", COL_DANGER)}>
                − Remove
              </button>
              <button onClick={() => onStartNewOp("modify")} style={btnStyle("white", COL_INFO)}>
                ~ Modify
              </button>
              <button onClick={onStartIsa} style={btnStyle("white", "#6f42c1")}>
                <Plus size={12} /> Isa
              </button>
            </div>
            {activeEdit?.source === "new" && newDraft && (
              <div style={{ marginTop: 8 }}>
                <SubmissionAwareOpEditor
                  op={newDraft}
                  submission={submission}
                  ops={ops}
                  schema={schema}
                  onConfirm={onConfirmNewOp}
                  onCancel={onCancelNewOp}
                />
              </div>
            )}
            {activeEdit?.source === "isa" && (
              <div style={{ marginTop: 8 }}>
                <AddIsaPanel
                  submission={submission}
                  ops={ops}
                  onConfirm={onConfirmIsa}
                  onCancel={onCancelIsa}
                />
              </div>
            )}
          </Box>
        </div>
      </div>

      {/* JSON-Editor unten */}
      <Box title="correction.json (raw)" minHeight={260}>
        <JsonEditor
          ref={editorRef}
          initialValue={JSON.stringify(Array.isArray(data.correction)
            ? data.correction : [], null, 2)}
          onParsed={onEditorParsed}
          onEditEvent={() => log("correction.editor_edit")}
          height={240}
        />
      </Box>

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

export default function CorrectionCheck({ uid, onBack, onNavigate }) {
  return (
    <LogProvider view="correction" uid={uid}>
      <CorrectionCheckBody uid={uid} onBack={onBack} onNavigate={onNavigate} />
    </LogProvider>
  );
}
