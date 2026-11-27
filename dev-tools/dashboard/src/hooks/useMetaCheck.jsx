// Meta-Check-Seite. Zweck: Reviewer kuckt sich die akkumulierte meta.json an
// (alle Felder, ueber alle Stages hinweg gewachsen) und sichtet sie ab.
// Meta-Check ist ein reiner Kurier-/Sichtungs-Schritt ohne Status-Modell:
// Speichern setzt das Manifest direkt auf greenlit (kein Status-Radio,
// kein eigener Greenlight-Button, kein Confetti). Spaetere Meta-Aenderungen
// resetten nichts.
//
// Persistenz:
//   * meta.json                    -- ueberschrieben via /api/meta_check/.../meta
//   * meta_check_manifest.json     -- Workflow-State (status=greenlit, greenlit_at)
import {
  useCallback, useEffect, useState,
} from "react";
import {
  fetchMetaCheck, saveMetaCheckMeta, finishMetaCheck,
  fetchOverview, loadNotations, saveNotations,
  loadFehlerklassen, saveFehlerklassen,
} from "../api.js";
import { useLogger } from "../log.jsx";

// Mapping-Schicht fuer MetaCheckBody: haelt State, Effekte und
// Handler; liefert ein flaches View-Model. Kein JSX -- loading/error
// werden ueber loading/error/data im View-Model an die View geliefert,
// die View zeigt StagesNav + Banner statt Body.
export function useMetaCheck({ uid, onBack, onNavigate }) {
  const log = useLogger();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);   // {uid, meta, manifest_entry, correction_png_url}
  const [meta, setMeta] = useState({});
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const [overviewItems, setOverviewItems] = useState([]);
  const [notations, setNotations] = useState([]);
  const [bausteine, setBausteine] = useState([]);

  const showToast = useCallback((msg, kind = "info") => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    log("nav", { to: "meta", uid });

    fetchOverview()
      .then((ov) => { if (!cancelled) setOverviewItems(ov.items || []); })
      .catch(() => { if (!cancelled) setOverviewItems([]); });
    loadNotations()
      .then((lib) => { if (!cancelled) setNotations(Array.isArray(lib) ? lib : []); })
      .catch(() => { if (!cancelled) setNotations([]); });
    loadFehlerklassen()
      .then((lib) => { if (!cancelled) setBausteine(Array.isArray(lib) ? lib : []); })
      .catch(() => { if (!cancelled) setBausteine([]); });

    fetchMetaCheck(uid)
      .then((body) => {
        if (cancelled) return;
        setData(body);
        setMeta(body.meta || {});
      })
      .catch((ex) => { if (!cancelled) setError(ex.message || String(ex)); })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [uid, log]);

  const onChangeMeta = useCallback((patch) => {
    setMeta((m) => ({ ...m, ...patch }));
  }, []);

  // Speichern = meta schreiben + Manifest auf greenlit setzen. Keine Stati,
  // kein Soft-422 (meta hat keine AJV-Pruefung am /meta-Endpoint).
  const onSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    log("meta.save_click");
    try {
      try {
        await saveMetaCheckMeta(uid, meta);
      } catch (ex) {
        showToast(`Meta-Speichern fehlgeschlagen: ${ex.message}`, "danger");
        log("meta.save_failed", { error: ex.message });
        return;
      }
      try {
        await finishMetaCheck(uid, { status: "greenlit" });
      } catch (ex) {
        showToast(`Workflow-Push fehlgeschlagen: ${ex.message}`, "danger");
        log("meta.finish_failed", { error: ex.message });
        return;
      }
      showToast("Gespeichert.", "ok");
    } finally {
      setSaving(false);
    }
  }, [saving, uid, meta, log, showToast]);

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
    log, loading, setLoading, error, setError, data, setData, meta, setMeta, saving, setSaving, toast, setToast, showToast, overviewItems, setOverviewItems, notations, setNotations, bausteine, setBausteine, onChangeMeta, onSave, onSaveNotationsLib, onSaveBausteineLib,
  };
}
