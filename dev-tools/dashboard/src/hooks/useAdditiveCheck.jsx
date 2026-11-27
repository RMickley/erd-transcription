// Additive-Check-Seite. Strukturell ein Zwilling der CorrectionCheck-Seite --
// dieselbe 3-Spalten-Kopfleiste (Notation / Fehlerklassen / Verifikation),
// derselbe submission-aware Inline-Editor (Bundles via correctionBundles.js,
// SubmissionAwareOpEditor + AddIsaPanel aus ui/SubmissionAwareOpEditor.jsx),
// derselbe JSON-Editor unten. Unterschied: die Mitte hat drei Spalten (Canvas
// correction.png LINKS, Sinneinheiten-Stack MITTE, Canvas reference.png
// RECHTS), und persistiert wird gegen correction_additive.json +
// additive_check_manifest.json.
//
// Persistenz:
//   * correction_additive.json -- nacktes Array, ueberschrieben via
//     /api/correction_additive/.../save (Schema: erd_diff.json).
//   * meta.json -- geteilt mit Submission/Correction (eine UID = ein Meta).
//   * additive_check_manifest.json -- Workflow-State (status, image_checked,
//     strokes, checked_ops). Bestehende Felder (check_result aus Auto-Pipelines)
//     werden vom Backend durchgereicht.
import {
  useCallback, useEffect, useRef, useState,
} from "react";
import {
  fetchCorrectionAdditive, saveCorrectionAdditive,
  saveCorrectionAdditiveMeta, finishCorrectionAdditive,
  fetchOverview, fetchSubmission, loadNotations, saveNotations,
  loadFehlerklassen, saveFehlerklassen,
} from "../api.js";
import { opHash, emptyOp } from "../domain/correctionOps.js";
import { loadSchema } from "../domain/schema.js";
import { useLogger } from "../log.jsx";

// Mapping-Schicht fuer AdditiveCheckBody: haelt State, Effekte und
// Handler; liefert ein flaches View-Model. Kein JSX -- loading/error
// werden ueber loading/error/data im View-Model an die View geliefert,
// die View zeigt StagesNav + Banner statt Body.
export function useAdditiveCheck({ uid, onBack, onNavigate }) {
  const log = useLogger();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [ops, setOps] = useState([]);
  const [meta, setMeta] = useState({});
  // Strokes pro Canvas getrennt halten -- der Reviewer markiert ggf. auf
  // correction.png andere Stellen als auf reference.png. Persistiert wird
  // beides im verification-Objekt unter eindeutigen Keys.
  const [verification, setVerification] = useState({
    image_checked: false,
    strokes_correction: [], strokes_reference: [],
    checked_ops: [],
  });
  const [status, setStatus] = useState("offen");
  // activeEdit = { idx, source: "ops" | "new" | "isa" } | null.
  // "ops"  -> Inline-Editor unter einem existierenden Chip (Pencil-Klick)
  // "new"  -> Inline-Editor unter den Add/Remove/Modify-Buttons; onConfirm
  //           haengt die Op an, statt sie an idx zu ersetzen.
  // "isa"  -> AddIsaPanel als Batch-Helfer.
  const [activeEdit, setActiveEdit] = useState(null);
  const [newDraft, setNewDraft] = useState(null);
  const [opHashes, setOpHashes] = useState({});
  const [initialHashes, setInitialHashes] = useState(new Set());
  const [saving, setSaving] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [toast, setToast] = useState(null);
  const [overviewItems, setOverviewItems] = useState([]);
  const [notations, setNotations] = useState([]);
  const [bausteine, setBausteine] = useState([]);
  // Submission wird ausschliesslich gelesen -- die Additive-Page editiert sie
  // nicht. Wir brauchen sie fuer (a) den Knoten/Kanten-Picker im
  // SubmissionAwareOpEditor (modify/remove pickt aus submission, anstatt
  // id/endpoints von Hand zu tippen) und (b) die Live-Preview-Box im Editor.
  const [submission, setSubmission] = useState(null);
  // Schema fuer den schema-getriebenen Properties-Editor: bei entity → weak,
  // bei attribute → key, edge → cardinality/supertype. Wird einmal beim Mount
  // geladen und an SubmissionAwareOpEditor durchgereicht.
  const [schema, setSchema] = useState(null);

  const editorRef = useRef(null);
  const editFromEditor = useRef(false);
  const editorDebounce = useRef(null);

  const showToast = useCallback((msg, kind = "info") => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    log("nav", { to: "additive", uid });

    fetchOverview()
      .then((ov) => { if (!cancelled) setOverviewItems(ov.items || []); })
      .catch(() => { if (!cancelled) setOverviewItems([]); });
    loadNotations()
      .then((lib) => { if (!cancelled) setNotations(Array.isArray(lib) ? lib : []); })
      .catch(() => { if (!cancelled) setNotations([]); });
    loadFehlerklassen()
      .then((lib) => { if (!cancelled) setBausteine(Array.isArray(lib) ? lib : []); })
      .catch(() => { if (!cancelled) setBausteine([]); });
    fetchSubmission(uid)
      .then((body) => { if (!cancelled) setSubmission(body.submission || null); })
      .catch(() => { if (!cancelled) setSubmission(null); });
    loadSchema()
      .then((s) => { if (!cancelled) setSchema(s); })
      .catch(() => { if (!cancelled) setSchema(null); });

    fetchCorrectionAdditive(uid)
      .then((body) => {
        if (cancelled) return;
        setData(body);
        const initialOps = Array.isArray(body.correction_additive) ? body.correction_additive : [];
        setOps(initialOps);
        setMeta(body.meta || {});
        const entry = body.manifest_entry || {};
        const v = entry.verification || {};
        // Legacy-Form: verification.strokes (single canvas) -- als correction-
        // Strokes uebernehmen, damit alte Manifeste nicht ihre Annotationen
        // verlieren. reference-Strokes kommen erst mit der neuen Seite.
        const strokesCorr = Array.isArray(v.strokes_correction)
          ? v.strokes_correction
          : (Array.isArray(v.strokes) ? v.strokes : []);
        const strokesRef = Array.isArray(v.strokes_reference) ? v.strokes_reference : [];
        setVerification({
          image_checked: !!v.image_checked,
          strokes_correction: strokesCorr,
          strokes_reference: strokesRef,
          checked_ops: Array.isArray(v.checked_ops) ? v.checked_ops : [],
        });
        setStatus(entry.status || "offen");
      })
      .catch((ex) => { if (!cancelled) setError(ex.message || String(ex)); })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [uid, log]);

  useEffect(() => {
    let cancelled = false;
    Promise.all(ops.map((op) => opHash(op))).then((hashes) => {
      if (cancelled) return;
      const map = {};
      hashes.forEach((h, i) => { map[i] = h; });
      setOpHashes(map);
      setInitialHashes((prev) => prev.size ? prev : new Set(hashes));
    });
    return () => { cancelled = true; };
  }, [ops]);

  useEffect(() => {
    if (editFromEditor.current) {
      editFromEditor.current = false;
      return;
    }
    const text = JSON.stringify(ops, null, 2);
    editorRef.current?.setText(text);
  }, [ops]);

  const onEditorParsed = useCallback((parsed) => {
    if (!Array.isArray(parsed)) return;
    if (editorDebounce.current) clearTimeout(editorDebounce.current);
    editorDebounce.current = setTimeout(() => {
      editFromEditor.current = true;
      setOps(parsed);
    }, 250);
  }, []);

  const onChangeMeta = useCallback((patch) => {
    setMeta((m) => ({ ...m, ...patch }));
  }, []);

  const onToggleCheck = useCallback((idx) => {
    const h = opHashes[idx];
    if (!h) return;
    setVerification((v) => {
      const set = new Set(v.checked_ops);
      if (set.has(h)) set.delete(h);
      else set.add(h);
      return { ...v, checked_ops: [...set] };
    });
    log("additive.toggle_check", { idx });
  }, [opHashes, log]);

  const onEditOp = useCallback((idx) => {
    setActiveEdit((cur) => {
      if (cur?.idx === idx && cur?.source === "ops") return null;
      return { idx, source: "ops" };
    });
    log("additive.open_edit", { idx });
  }, [log]);

  const onConfirmEditOp = useCallback((idx, next) => {
    setOps((arr) => arr.map((o, i) => (i === idx ? next : o)));
    setActiveEdit(null);
    log("additive.confirm_edit", { idx });
  }, [log]);

  const onCancelEdit = useCallback(() => {
    setActiveEdit(null);
    setNewDraft(null);
  }, []);

  const onDeleteOp = useCallback((idx) => {
    setOps((arr) => arr.filter((_, i) => i !== idx));
    setActiveEdit(null);
    log("additive.delete_op", { idx });
  }, [log]);

  // Add/Remove/Modify aus den drei Bottom-Buttons. Oeffnet einen leeren
  // Editor unter dem Button-Streifen; Discriminator (Node vs Edge) waehlt
  // der Reviewer im Panel selbst.
  const onStartNewOp = useCallback((verb) => {
    const skel = emptyOp(`${verb}_node`);
    setNewDraft(skel);
    setActiveEdit({ idx: -1, source: "new" });
    log("additive.start_new_op", { verb });
  }, [log]);

  const onConfirmNewOp = useCallback((next) => {
    setOps((arr) => [...arr, next]);
    setNewDraft(null);
    setActiveEdit(null);
    log("additive.add_op", { op: next.op });
  }, [log]);

  const onCancelNewOp = useCallback(() => {
    setNewDraft(null);
    setActiveEdit(null);
  }, []);

  // ISA-Convenience: oeffnet das AddIsaPanel und appended bei Confirm den
  // ganzen Batch (isa-Knoten + N entity-Edges) an die Ops-Liste.
  const onStartIsa = useCallback(() => {
    setNewDraft(null);
    setActiveEdit({ idx: -1, source: "isa" });
    log("additive.start_isa");
  }, [log]);

  const onConfirmIsa = useCallback((newOps) => {
    if (!Array.isArray(newOps) || newOps.length === 0) {
      setActiveEdit(null);
      return;
    }
    setOps((arr) => [...arr, ...newOps]);
    setActiveEdit(null);
    log("additive.add_isa", { count: newOps.length });
  }, [log]);

  const onCancelIsa = useCallback(() => {
    setActiveEdit(null);
  }, []);

  // EIN Speicher-Pfad fuer Save/Status-Wechsel/Greenlight, analog zur
  // Correction-Seite. Soft-422 bei /save (Status persistiert trotzdem,
  // solange Ziel != "greenlit").
  const persistAll = useCallback(async (targetStatus) => {
    let contentSaved = true;
    try {
      await saveCorrectionAdditive(uid, ops);
    } catch (ex) {
      if (ex.status === 422 && targetStatus !== "greenlit") {
        contentSaved = false;
        const n = (ex.body?.problems || []).length;
        showToast(
          `Inhalt ungueltig — Status gesetzt, correction_additive.json nicht ueberschrieben (${n} Problem(e)).`,
          "warn",
        );
      } else {
        showToast(`Speichern fehlgeschlagen: ${ex.message}`, "danger");
        log("additive.save_failed", { error: ex.message, status: ex.status });
        return { ok: false, contentSaved: false };
      }
    }
    try {
      await saveCorrectionAdditiveMeta(uid, meta);
    } catch (ex) {
      showToast(`Meta-Speichern fehlgeschlagen: ${ex.message}`, "danger");
      log("additive.meta_save_failed", { error: ex.message });
      return { ok: false, contentSaved };
    }
    try {
      await finishCorrectionAdditive(uid, { status: targetStatus, verification });
    } catch (ex) {
      showToast(`Workflow-Push fehlgeschlagen: ${ex.message}`, "danger");
      log("additive.finish_failed", { error: ex.message });
      return { ok: false, contentSaved };
    }
    return { ok: true, contentSaved };
  }, [uid, ops, meta, verification, log, showToast]);

  const onSave = useCallback(async () => {
    if (saving || finishing) return;
    setSaving(true);
    log("additive.save_click", { status, ops: ops.length });
    try {
      const { ok, contentSaved } = await persistAll(status);
      if (ok && contentSaved) showToast("Gespeichert.", "ok");
    } finally {
      setSaving(false);
    }
  }, [saving, finishing, persistAll, status, ops.length, log, showToast]);

  const onSetStatus = useCallback(async (next) => {
    if (saving || finishing) return;
    setSaving(true);
    setStatus(next);
    log("additive.set_status", { status: next });
    try {
      const { ok, contentSaved } = await persistAll(next);
      if (ok && contentSaved) showToast(`Status: ${next}`, "ok");
    } finally {
      setSaving(false);
    }
  }, [saving, finishing, persistAll, log, showToast]);

  const onGreenlight = useCallback(async () => {
    if (finishing || saving) return;
    setFinishing(true);
    log("additive.greenlight_click", { ops: ops.length });
    try {
      const { ok } = await persistAll("greenlit");
      if (!ok) return;
      setStatus("greenlit");
      setConfetti(true);
      setTimeout(() => setConfetti(false), 1800);
      showToast("Greenlit.", "ok");
    } finally {
      setFinishing(false);
    }
  }, [finishing, saving, persistAll, ops.length, log, showToast]);

  const onSaveNotationsLib = useCallback(async (list) => {
    const saved = await saveNotations(list);
    setNotations(saved);
    return saved;
  }, []);
  const onSaveBausteineLib = useCallback(async (list) => {
    const saved = await saveFehlerklassen(list);
    setBausteine(saved);
    return saved;
  }, []);

  return {
    log, loading, setLoading, error, setError, data, setData, ops, setOps, meta, setMeta, verification, setVerification, status, setStatus, activeEdit, setActiveEdit, newDraft, setNewDraft, opHashes, setOpHashes, initialHashes, setInitialHashes, saving, setSaving, finishing, setFinishing, confetti, setConfetti, toast, setToast, showToast, overviewItems, setOverviewItems, notations, setNotations, bausteine, setBausteine, submission, setSubmission, schema, setSchema, editorRef, editFromEditor, editorDebounce, onEditorParsed, onChangeMeta, onToggleCheck, onEditOp, onConfirmEditOp, onCancelEdit, onDeleteOp, onStartNewOp, onConfirmNewOp, onCancelNewOp, onStartIsa, onConfirmIsa, onCancelIsa, onSave, onSetStatus, onGreenlight, onSaveNotationsLib, onSaveBausteineLib,
  };
}
