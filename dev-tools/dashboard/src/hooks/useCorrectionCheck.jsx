// Correction-Check-Seite. Zwei-Spalten-Mitte: links das Canvas, rechts ein
// vertikaler Stack aus (a) kumuliertem Op-Summary nach op x target-class
// ("ISA entfernt", "Attribut -> Primary", ...), (b) Einzel-Op-Liste mit
// ✓/✎/🗑-Chips, (c) drei Add/Remove/Modify-Buttons, die einen submission-
// aware Inline-Editor oeffnen. Dasselbe Editor-Panel oeffnet sich auch beim
// Pencil-Klick auf eine existierende Op -- der einzige Unterschied ist, dass
// "neu" die Op anhaengt, "bearbeiten" sie an Ort und Stelle ersetzt.
//
// Persistenz:
//   * correction.json -- nacktes Array, ueberschrieben via /api/correction/.../save
//   * meta.json       -- geteilt mit der Submission (eine UID = ein Meta)
//   * correction_check_manifest.json -- Workflow-State (status, image_checked,
//     strokes, checked_ops). checked_ops ist eine Liste stabiler SHA-1-Hashes
//     ueber die kanonisierte Op -- editierte Op = neuer Hash = ✓ faellt ab.
import {
  useCallback, useEffect, useRef, useState,
} from "react";
import {
  fetchCorrection, fetchSubmission, saveCorrection, saveCorrectionMeta,
  finishCorrection, fetchOverview, loadNotations, saveNotations,
  loadFehlerklassen, saveFehlerklassen,
} from "../api.js";
import { opHash, emptyOp } from "../domain/correctionOps.js";
import { loadSchema } from "../domain/schema.js";
import { useLogger } from "../log.jsx";

// Mapping-Schicht fuer CorrectionCheckBody: haelt State, Effekte und
// Handler; liefert ein flaches View-Model. Kein JSX -- loading/error
// werden ueber loading/error/data im View-Model an die View geliefert,
// die View zeigt StagesNav + Banner statt Body.
export function useCorrectionCheck({ uid, onBack, onNavigate }) {
  const log = useLogger();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);   // {uid, correction, meta, manifest_entry, correction_png_url}
  const [submission, setSubmission] = useState(null);
  const [ops, setOps] = useState([]);
  const [meta, setMeta] = useState({});
  const [verification, setVerification] = useState({
    image_checked: false, strokes: [], checked_ops: [],
  });
  const [status, setStatus] = useState("offen");
  // activeEdit = { idx, source: "ops" | "new" } | null.
  // "ops"  -> Inline-Editor unter einem existierenden Chip (Pencil-Klick)
  // "new"  -> Inline-Editor unter den Add/Remove/Modify-Buttons; onConfirm
  //           haengt die Op an, statt sie an idx zu ersetzen.
  const [activeEdit, setActiveEdit] = useState(null);
  const [opHashes, setOpHashes] = useState({});  // idx -> hash
  const [initialHashes, setInitialHashes] = useState(new Set());
  const [saving, setSaving] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [toast, setToast] = useState(null);
  const [overviewItems, setOverviewItems] = useState([]);
  const [notations, setNotations] = useState([]);
  const [bausteine, setBausteine] = useState([]);
  // Schema treibt den Properties-Editor (cardinality-Dropdowns, key-Enum bei
  // attribute, weak-Checkbox bei entity, supertype am Edge). Wird einmal beim
  // Mount geladen und an die Editor-Instanzen durchgereicht. Lade-Fehler ist
  // non-fatal: dann faellt der Editor auf den freitext-KV-Editor zurueck.
  const [schema, setSchema] = useState(null);

  const editorRef = useRef(null);
  const editFromEditor = useRef(false);
  const editorDebounce = useRef(null);

  // Toast-Helper. Save-/Status-/Greenlight-Pfade berichten ihren Ausgang
  // ueber Toast, damit setError nicht den ganzen View-Body wegrendern muss
  // (mit Datenverlust, weil dann ops/meta/verification verworfen waeren).
  const showToast = useCallback((msg, kind = "info") => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 3500);
  }, []);

  // Mount: Correction + Submission + Overview + Libs parallel laden.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    log("nav", { to: "correction", uid });

    fetchOverview()
      .then((ov) => { if (!cancelled) setOverviewItems(ov.items || []); })
      .catch(() => { if (!cancelled) setOverviewItems([]); });
    loadNotations()
      .then((lib) => { if (!cancelled) setNotations(Array.isArray(lib) ? lib : []); })
      .catch(() => { if (!cancelled) setNotations([]); });
    loadFehlerklassen()
      .then((lib) => { if (!cancelled) setBausteine(Array.isArray(lib) ? lib : []); })
      .catch(() => { if (!cancelled) setBausteine([]); });
    // submission parallel ziehen -- der Editor & das Summary brauchen sie fuer
    // Picker und type-Lookups. Fehler ist non-fatal: der Editor faellt dann
    // auf Freitext-Eingabe zurueck.
    fetchSubmission(uid)
      .then((body) => { if (!cancelled) setSubmission(body?.submission || null); })
      .catch(() => { if (!cancelled) setSubmission(null); });
    loadSchema()
      .then((s) => { if (!cancelled) setSchema(s || null); })
      .catch(() => { if (!cancelled) setSchema(null); });

    fetchCorrection(uid)
      .then((body) => {
        if (cancelled) return;
        setData(body);
        const initialOps = Array.isArray(body.correction) ? body.correction : [];
        setOps(initialOps);
        setMeta(body.meta || {});
        const entry = body.manifest_entry || {};
        const v = entry.verification || {};
        setVerification({
          image_checked: !!v.image_checked,
          strokes: Array.isArray(v.strokes) ? v.strokes : [],
          checked_ops: Array.isArray(v.checked_ops) ? v.checked_ops : [],
        });
        setStatus(entry.status || "offen");
      })
      .catch((ex) => { if (!cancelled) setError(ex.message || String(ex)); })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [uid, log]);

  // Hashes neu berechnen, wenn ops sich aendern. Initial-Hashes festhalten,
  // damit OpChip "dirty" (blau) korrekt anzeigt.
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

  // Editor-Sync: ops -> Editor-Text (ausser wenn die Aenderung gerade aus
  // dem Editor kam).
  useEffect(() => {
    if (editFromEditor.current) {
      editFromEditor.current = false;
      return;
    }
    const text = JSON.stringify(ops, null, 2);
    editorRef.current?.setText(text);
  }, [ops]);

  // Editor parsed --> ops debounced uebernehmen. Wenn Parse scheitert, feuert
  // onParsed gar nicht erst (Linter zeigt's an).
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
    log("correction.toggle_check", { idx });
  }, [opHashes, log]);

  const onEditOp = useCallback((idx) => {
    setActiveEdit((cur) => {
      if (cur?.idx === idx && cur?.source === "ops") return null;
      return { idx, source: "ops" };
    });
    log("correction.open_edit", { idx });
  }, [log]);

  const onConfirmEditOp = useCallback((idx, next) => {
    setOps((arr) => arr.map((o, i) => (i === idx ? next : o)));
    setActiveEdit(null);
    log("correction.confirm_edit", { idx });
  }, [log]);

  const onCancelEdit = useCallback(() => {
    setActiveEdit(null);
  }, []);

  const onDeleteOp = useCallback((idx) => {
    setOps((arr) => arr.filter((_, i) => i !== idx));
    setActiveEdit(null);
    log("correction.delete_op", { idx });
  }, [log]);

  // Add/Remove/Modify aus den drei Bottom-Buttons. Oeffnet einen leeren
  // Editor unter dem Button-Streifen; Discriminator (Node vs Edge) waehlt
  // der Reviewer im Panel selbst.
  const [newDraft, setNewDraft] = useState(null);
  const onStartNewOp = useCallback((verb) => {
    // Default-Skeleton: Node-Op + entity. Reviewer kann im Editor auf Edge-Op
    // umschalten.
    const kind = `${verb}_node`;
    const skel = emptyOp(kind);
    setNewDraft(skel);
    setActiveEdit({ idx: -1, source: "new" });
    log("correction.start_new_op", { verb });
  }, [log]);

  const onConfirmNewOp = useCallback((next) => {
    setOps((arr) => [...arr, next]);
    setNewDraft(null);
    setActiveEdit(null);
    log("correction.add_op", { op: next.op });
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
    log("correction.start_isa");
  }, [log]);

  const onConfirmIsa = useCallback((newOps) => {
    if (!Array.isArray(newOps) || newOps.length === 0) {
      setActiveEdit(null);
      return;
    }
    setOps((arr) => [...arr, ...newOps]);
    setActiveEdit(null);
    log("correction.add_isa", { count: newOps.length });
  }, [log]);

  const onCancelIsa = useCallback(() => {
    setActiveEdit(null);
  }, []);

  // EIN Speicher-Pfad fuer Save/Status-Wechsel/Greenlight. Schreibt
  // correction.json + meta.json, danach Workflow-Eintrag mit targetStatus.
  // Soft-422 bei /save: solange targetStatus != "greenlit" persistiert der
  // Workflow-Status trotzdem (Reviewer kann z.B. "geblockt" setzen, auch
  // wenn der Op-Inhalt noch nicht valide ist). greenlit ist hartes Gate.
  const persistAll = useCallback(async (targetStatus) => {
    let contentSaved = true;
    try {
      await saveCorrection(uid, ops);
    } catch (ex) {
      if (ex.status === 422 && targetStatus !== "greenlit") {
        contentSaved = false;
        const n = (ex.body?.problems || []).length;
        showToast(
          `Inhalt ungueltig — Status gesetzt, correction.json nicht ueberschrieben (${n} Problem(e)).`,
          "warn",
        );
      } else {
        showToast(`Speichern fehlgeschlagen: ${ex.message}`, "danger");
        log("correction.save_failed", { error: ex.message, status: ex.status });
        return { ok: false, contentSaved: false };
      }
    }
    try {
      await saveCorrectionMeta(uid, meta);
    } catch (ex) {
      showToast(`Meta-Speichern fehlgeschlagen: ${ex.message}`, "danger");
      log("correction.meta_save_failed", { error: ex.message });
      return { ok: false, contentSaved };
    }
    try {
      await finishCorrection(uid, { status: targetStatus, verification });
    } catch (ex) {
      showToast(`Workflow-Push fehlgeschlagen: ${ex.message}`, "danger");
      log("correction.finish_failed", { error: ex.message });
      return { ok: false, contentSaved };
    }
    return { ok: true, contentSaved };
  }, [uid, ops, meta, verification, log, showToast]);

  const onSave = useCallback(async () => {
    if (saving || finishing) return;
    setSaving(true);
    log("correction.save_click", { status, ops: ops.length });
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
    log("correction.set_status", { status: next });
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
    log("correction.greenlight_click", { ops: ops.length });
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
    log, loading, setLoading, error, setError, data, setData, submission, setSubmission, ops, setOps, meta, setMeta, verification, setVerification, status, setStatus, activeEdit, setActiveEdit, opHashes, setOpHashes, initialHashes, setInitialHashes, saving, setSaving, finishing, setFinishing, confetti, setConfetti, toast, setToast, showToast, overviewItems, setOverviewItems, notations, setNotations, bausteine, setBausteine, schema, setSchema, editorRef, editFromEditor, editorDebounce, onEditorParsed, onChangeMeta, onToggleCheck, onEditOp, onConfirmEditOp, onCancelEdit, onDeleteOp, newDraft, setNewDraft, onStartNewOp, onConfirmNewOp, onCancelNewOp, onStartIsa, onConfirmIsa, onCancelIsa, onSave, onSetStatus, onGreenlight, onSaveNotationsLib, onSaveBausteineLib,
  };
}
