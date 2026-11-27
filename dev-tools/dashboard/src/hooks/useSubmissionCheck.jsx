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
//   * "Musterloesung laden": nur bei noch leerem Graph + vorhandener
//     reference.json aktiv. Laedt <task>/reference.json als Startpunkt in den
//     State (Draft-Pfad, kein direkter submission.json-Write).
//   * Draft-Pattern: jede Edit -> debounced 500ms POST /draft. Speichern
//     ueberschreibt submission.json + loescht Draft. Banner zeigt gelb
//     waehrend Debounce-Fenster, orange wenn Draft existiert.
//   * Jede UI-Aktion feuert eine Log-Zeile an POST /api/log.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchSubmission, fetchReference, saveDraft, deleteDraft, saveSubmission, saveMeta,
  finishSubmission, fetchOverview, validateGraph,
  loadNotations, saveNotations, loadFehlerklassen, saveFehlerklassen,
} from "../api.js";
import {
  normalizeFromNxV1, denormalizeStateToNx, applyManifest, firstOpenId,
} from "../domain/normalizer.js";
import { loadSchema } from "../domain/schema.js";
import { useLogger } from "../log.jsx";
import { STATUS_CYCLE, CARDS, CARD_ATOMS, allNodeRefs, nodeRefLabel, entName, isaChipLabel, mapAll, setItemStatus, patchItem, dropItem, nextOpenId, buildVerification, buildManifestEntry, kindLabel, slugify, disambigId, appendSeedNote } from "../domain/submission.js";

// Mapping-Schicht fuer SubmissionCheckBody: State, Effekte, Debounce-Draft,
// Save/Finish/Validate-Handler. Liefert ein flaches View-Model (kein JSX).
export function useSubmissionCheck({ uid, onBack, onNavigate }) {
  const log = useLogger();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);   // { uid, submission, draft, meta, manifest_entry, png_url }
  const [state, setState] = useState(null); // hierarchischer UI-State
  const [schema, setSchema] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [draftPresent, setDraftPresent] = useState(false); // server-bestaetigt
  const [dirty, setDirty] = useState(false);               // user-tippt
  const [saving, setSaving] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [showAddNode, setShowAddNode] = useState(false);
  const [showAddEdge, setShowAddEdge] = useState(false);
  const [toast, setToast] = useState(null);
  // Overview-Items fuer das Top-Nav-Dropdown + "Naechste Submission".
  // Beim Mount einmal via /api/overview-nx (cache-hot), danach statisch
  // -- wir refreshen NICHT bei Save, das ist ein bewusster Trade-off:
  // ein lokaler Save aendert die Ampeln dieser einen UID; bis zum naechsten
  // Page-Mount zeigt die Dropdown den Stand vom Submission-Open-Zeitpunkt.
  const [overviewItems, setOverviewItems] = useState([]);
  // Lib-Stand: Notations + Fehlerklassen-Bausteine, geteilt mit dem jsx-Server.
  // Wir laden sie einmal nach Mount nach (nicht-blockierend), damit der
  // Submission-Body sofort sichtbar ist -- die Lib-Dropdowns kommen ein paar
  // Frames spaeter dazu. Wer auf eine alte Notation steht, sieht sie dank
  // Stale-Eintrag-Logik in MetaEditBlock auch ohne Lib.
  const [notations, setNotations] = useState([]);
  const [bausteine, setBausteine] = useState([]);
  // Validate-Ergebnis aus /api/validate (Notation-Check). null = noch nicht
  // gepruft, sonst {passed, problems}.
  const [validateResult, setValidateResult] = useState(null);
  const [validating, setValidating] = useState(false);
  // Seed-Pfad: Musterloesung als Ausgangspunkt fuer eine noch nicht erfasste
  // Einsendung. Laeuft nur, solange nichts erfasst ist -- siehe canSeed.
  const [seeding, setSeeding] = useState(false);
  // Live-Graph wird aus dem aktuellen State abgeleitet; debounce uebernimmt
  // die LiveGraph-Komponente selbst (kein zusaetzlicher Round-Trip-State).
  const liveNxGraph = useMemo(
    () => (state ? denormalizeStateToNx(state) : null),
    [state],
  );

  // Seed-Gate. "Leer" heisst: im State steht noch kein einziges Element --
  // das deckt beide Ausgangslagen ab, fehlende submission.json (der Normalfall
  // bei bankfiliale/krankenhaus, GET liefert submission:null) und vorhandene
  // Datei mit leeren Arrays. Sobald etwas erfasst ist -- auch aus einem Draft
  // -- ist der Button aus, damit ein Seed nie bestehende Arbeit ueberbuegelt.
  const isEmpty = useMemo(() => {
    if (!state) return false;
    return state.entities.length === 0
      && state.relationships.length === 0
      && state.isa.length === 0
      && (state.extraEdges || []).length === 0;
  }, [state]);
  const hasReference = !!data?.has_reference;
  const canSeed = isEmpty && hasReference && !seeding && !saving && !finishing;

  const editorRef = useRef(null);
  // last-source-of-edit Marker: wenn true, kommt das State-Update aus dem
  // JSON-Editor. Der useEffect, der den Editor-Doc synct, ueberspringt dann
  // den setText-Call -- sonst wuerden wir den User-Text wegradieren, sobald
  // setState durchgelaufen ist.
  const editFromEditor = useRef(false);
  const stateRef = useRef(state); stateRef.current = state;
  const debounceTimer = useRef(null);
  const editorDebounce = useRef(null);

  // Beim Mount: Schema + Submission + Overview parallel. State entweder aus dem
  // server-gespeicherten Draft (wenn vorhanden) oder aus submission.json. In
  // beiden Faellen wird der Manifest-Eintrag drueber gelegt -- so kommt der
  // gespeicherte Workflow-Status (checked/removed/added) zurueck.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setValidateResult(null);
    log("nav", { to: "submission", uid });

    // Overview wird parallel geladen, blockiert das Submission-Loading aber
    // NICHT: wenn der Scan fehlschlaegt, zeigt das Dropdown halt nur die
    // aktuelle UID (Fallback). Submission-Seite bleibt funktional.
    fetchOverview()
      .then((ov) => { if (!cancelled) setOverviewItems(ov.items || []); })
      .catch(() => { if (!cancelled) setOverviewItems([]); });

    // Lib-Stand fuer den MetaEditBlock. Stale-Notation aus dem State bleibt
    // sichtbar -- der Block fuegt sie selbst in die Optionsliste ein, falls
    // sie nicht (mehr) in der Lib steht. Wir laden hier nur den Pool.
    loadNotations()
      .then((lib) => { if (!cancelled) setNotations(Array.isArray(lib) ? lib : []); })
      .catch(() => { if (!cancelled) setNotations([]); });
    loadFehlerklassen()
      .then((lib) => { if (!cancelled) setBausteine(Array.isArray(lib) ? lib : []); })
      .catch(() => { if (!cancelled) setBausteine([]); });

    Promise.all([fetchSubmission(uid), loadSchema().catch(() => null)])
      .then(([body, sch]) => {
        if (cancelled) return;
        const base = body.draft || body.submission || { nodes: [], edges: [] };
        let st = normalizeFromNxV1(base, uid);
        // applyManifest restored Workflow-Status + checked/removed/added.
        // Wenn aber ein Draft im Spiel ist, sind die Items aus der Draft-Datei
        // bereits real im Graph -- applyManifest's added_items-Loop wuerde sie
        // dann verdoppeln. Wir lassen die added_items-Restauration in dem
        // Fall sein und uebernehmen nur die Workflow-Felder (image_checked,
        // status, strokes).
        if (body.draft) {
          const v = body.manifest_entry?.verification || {};
          st = {
            ...st,
            imageChecked: !!v.image_checked,
            status: body.manifest_entry?.status || st.status,
            strokes: Array.isArray(v.strokes) ? v.strokes : st.strokes,
          };
        } else {
          st = applyManifest(st, body.manifest_entry);
        }
        const meta = body.meta || {};
        // Meta-Felder zusammenfuehren (Spec: notation/ausschlusskriterien/
        // fehlerklassen/... wohnen in meta.json, NICHT im Manifest).
        st = {
          ...st,
          notation: meta.notation ?? st.notation,
          notationsabweichungen: meta.notationsabweichungen ?? st.notationsabweichungen,
          ausschlusskriterien: meta.ausschlusskriterien ?? st.ausschlusskriterien,
          einsendungsqualitaet: meta.einsendungsqualitaet ?? st.einsendungsqualitaet,
          einsendungsqualitaet_text: meta.einsendungsqualitaet_text ?? st.einsendungsqualitaet_text,
          fehlerklassen: meta.fehlerklassen ?? st.fehlerklassen,
          fehlerklassen_text: meta.fehlerklassen_text ?? st.fehlerklassen_text,
          fehlerklassen_punkte: meta.fehlerklassen_punkte ?? st.fehlerklassen_punkte,
          fehlerklassen_haeufigkeit: meta.fehlerklassen_haeufigkeit ?? st.fehlerklassen_haeufigkeit,
          kommentar: meta.kommentar ?? st.kommentar,
        };
        setData(body);
        setSchema(sch);
        setState(st);
        setActiveId(firstOpenId(st));
        setDraftPresent(!!body.draft);
      })
      .catch((ex) => { if (!cancelled) setError(ex.message || String(ex)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [uid, log]);

  // Toast-Helper. State-Edits sollen kein eigenes Modal kosten, aber
  // Save/Finish-Erfolg darf der User wahrnehmen.
  const showToast = useCallback((msg, kind = "info") => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 3500);
  }, []);

  // commit: setzt State + markiert dirty. Der Debounce-Effekt nimmt von dort
  // ab und pusht den Draft.
  const commit = useCallback((updater) => {
    setState((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      return next;
    });
    setDirty(true);
  }, []);

  // Draft-Push, debounced. Sobald der User 500ms keinen Edit gemacht hat,
  // wird denormalize(state) als nx-Graph an POST /draft geschoben. Erfolg
  // setzt draftPresent=true und dirty=false -> Banner faellt auf "orange".
  useEffect(() => {
    if (!dirty || !state) return;
    clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(async () => {
      try {
        const graph = denormalizeStateToNx(state);
        await saveDraft(uid, graph);
        setDraftPresent(true);
        setDirty(false);
        log("submission.draft_push", { nodes: graph.nodes.length, edges: graph.edges.length });
      } catch (ex) {
        log("submission.draft_push_failed", { error: ex.message });
        showToast(`Draft-Push fehlgeschlagen: ${ex.message}`, "danger");
      }
    }, 500);
    return () => clearTimeout(debounceTimer.current);
  }, [dirty, state, uid, log, showToast]);

  // Editor-Sync: wenn der State sich aendert AUSSER aus dem Editor selbst,
  // pushen wir den serialisierten Graphen in den CodeMirror-Buffer. So zeigt
  // der Editor immer den aktuellen Stand, ohne dass Tipp-Frames durch ein
  // Round-Trip-Re-Setzen den Cursor zerschiessen.
  useEffect(() => {
    if (!state) return;
    if (editFromEditor.current) {
      editFromEditor.current = false;
      return;
    }
    if (!editorRef.current) return;
    const text = JSON.stringify(denormalizeStateToNx(state), null, 2);
    editorRef.current.setText(text);
  }, [state]);

  // JSON-Editor: parsed -> 500ms Debounce -> normalize + commit. Bei
  // ungueltigem JSON feuert die JsonEditor-Komponente onParsed nicht --
  // der Linter zeigt den Fehler.
  const onJsonParsed = useCallback((parsed) => {
    clearTimeout(editorDebounce.current);
    editorDebounce.current = setTimeout(() => {
      try {
        const next = normalizeFromNxV1(parsed, uid);
        // Workflow- und Meta-Felder sollen vom Editor NICHT geclearered
        // werden -- der Editor zeigt nur den Graph, nicht die UI-Felder.
        // Wir mergen daher den frisch normalisierten Graph-Teil ueber die
        // existierenden Meta-/Workflow-Felder.
        const cur = stateRef.current || next;
        const merged = {
          ...next,
          imageChecked: cur.imageChecked,
          status: cur.status,
          ausschlusskriterien: cur.ausschlusskriterien,
          notation: cur.notation,
          notationsabweichungen: cur.notationsabweichungen,
          einsendungsqualitaet: cur.einsendungsqualitaet,
          einsendungsqualitaet_text: cur.einsendungsqualitaet_text,
          fehlerklassen: cur.fehlerklassen,
          fehlerklassen_text: cur.fehlerklassen_text,
          fehlerklassen_punkte: cur.fehlerklassen_punkte,
          fehlerklassen_haeufigkeit: cur.fehlerklassen_haeufigkeit,
          kommentar: cur.kommentar,
          strokes: cur.strokes,
        };
        editFromEditor.current = true;
        setState(merged);
        setDirty(true);
        log("editor.edit", {
          nodes: parsed?.nodes?.length || 0,
          edges: parsed?.edges?.length || 0,
        });
      } catch (ex) {
        log("editor.edit_failed", { error: ex.message });
        showToast(`JSON-Edit fehlgeschlagen: ${ex.message}`, "danger");
      }
    }, 500);
  }, [uid, log, showToast]);

  // Element-Aktionen.
  const onPick = useCallback((id) => {
    log("submission.pick", { id });
    setActiveId(id);
  }, [log]);

  const onToggleStatus = useCallback((id) => {
    const item = state && [...state.entities, ...state.relationships, ...state.isa, ...(state.extraEdges || [])].find((x) => x.id === id);
    if (!item) return;
    const next = STATUS_CYCLE[item.status || "open"];
    log("submission.toggle_status", { id, from: item.status || "open", to: next });
    commit((st) => setItemStatus(st, id, next));
  }, [state, commit, log]);

  const onDelete = useCallback((id) => {
    log("submission.delete_added", { id });
    const next = dropItem(stateRef.current, id);
    commit(() => next);
    if (activeId === id) setActiveId(nextOpenId(next, id));
  }, [commit, activeId, log]);

  const onRestore = useCallback((id) => {
    log("submission.restore", { id });
    commit((st) => setItemStatus(st, id, "open"));
  }, [commit, log]);

  // Spotlight-Actions: bestaetigen / als nicht-im-Bild markieren. Beide
  // operieren auf dem aktiven Item und springen danach auf das naechste
  // offene -- gleicher Walkthrough wie im jsx-Spotlight.
  const onConfirmActive = useCallback(() => {
    const id = activeId;
    if (!id) return;
    log("submission.confirm", { id });
    const next = setItemStatus(stateRef.current, id, "checked");
    commit(() => next);
    setActiveId(nextOpenId(next, id));
  }, [activeId, commit, log]);

  const onRemoveActive = useCallback(() => {
    const id = activeId;
    if (!id) return;
    log("submission.remove", { id });
    const next = setItemStatus(stateRef.current, id, "removed");
    commit(() => next);
    setActiveId(nextOpenId(next, id));
  }, [activeId, commit, log]);

  // Add-Node aus dem Modal: wir mappen den nx-Knoten direkt in den passenden
  // UI-Bucket. type=entity/relationship/isa/attribute -- attribute braucht
  // einen Parent, weil sie nur eingebettet existieren. Fuer Attribute
  // verzichten wir hier auf das Add-Node-Modal: stattdessen kommt das ueber
  // den JSON-Editor in Phase C oder via Edge-Modal (Owner waehlen). Wir
  // begnuegen uns daher beim Knoten-Modal auf entity/relationship/isa.
  const onCreateNode = useCallback((type, id, label, nxNode, extras) => {
    commit((st) => {
      if (type === "entity") {
        return {
          ...st,
          entities: [...st.entities, {
            id, kind: "entity", name: label || id,
            etype: nxNode.weak ? "schwach" : "stark",
            attributes: [], status: "open", added: true,
          }],
        };
      }
      if (type === "relationship") {
        return {
          ...st,
          relationships: [...st.relationships, {
            id, kind: "relationship", name: label || id,
            source: "", target: "", card: "n:m",
            attributes: [], status: "open", added: true,
          }],
        };
      }
      if (type === "isa") {
        return {
          ...st,
          isa: [...st.isa, {
            id, kind: "isa",
            label: label || "ISA",
            members: Array.isArray(extras?.members) ? extras.members : [],
            status: "open", added: true,
          }],
        };
      }
      // attribute: als extraEdges-Variante haengen wir es nicht an einen
      // Parent. Stattdessen muss der User danach ueber Add-Edge eine
      // hasAttribute-Kante setzen. Wir spiegeln es als entity-aehnliches
      // Item im extraEdges-Bucket? Nein -- besser: wir tragen es als
      // ungeparented Attribut nicht ein und blockieren den Typ im Modal.
      return st;
    });
    setActiveId(id);
  }, [commit]);

  // Add-Edge aus dem Modal -- landet in extraEdges. Modal liefert die
  // endpoints-Form ({endpoints:[{id},{id}], properties}); wir uebersetzen
  // sie hier in das interne {from,to,cardinality}-Schema des extraEdges-
  // Buckets. Der Roundtrip via denormalize spiegelt sie zurueck als
  // endpoints-Edge in submission.json.
  const onCreateEdge = useCallback((edge) => {
    const id = "edg_" + Date.now().toString(36);
    const [a, b] = edge.endpoints || [];
    if (!a || !b) return;
    const card = edge.properties?.cardinality || ["", ""];
    commit((st) => ({
      ...st,
      extraEdges: [...(st.extraEdges || []), {
        id, kind: "edge",
        from: a.id, to: b.id,
        cardinality: [card[0] || "", card[1] || ""],
        status: "open", added: true,
      }],
    }));
    setActiveId(id);
  }, [commit]);

  // Musterloesung als Ausgangspunkt laden. Gedacht fuer die noch nicht
  // erfassten Sets (bankfiliale, krankenhaus): statt jede Einsendung ueber
  // Add-Node/Add-Edge nachzubauen, startet der Reviewer beim Loesungsgraphen
  // und arbeitet ihn zum Bild hin ab -- "Nicht im Bild" streicht weg, der
  // Inline-Editor korrigiert Namen/Kardinalitaeten.
  //
  // Bewusst NUR in den Arbeits-State: der Debounce schreibt einen Draft,
  // submission.json entsteht erst beim Speichern/Greenlight. "Entwurf
  // verwerfen" nimmt den Seed also komplett zurueck.
  //
  // Die Items kommen ohne added-Flag rein -- sie sind die Arbeitsgrundlage,
  // nicht Reviewer-Ergaenzungen. Damit zeigt der Chip "Nicht im Bild" statt
  // Papierkorb, und buildVerification schreibt checked_ids/removed_ids statt
  // den ganzen Graphen als added_items ins Manifest zu duplizieren.
  const onSeedFromReference = useCallback(async () => {
    if (!canSeed || !state) return;
    const task = String(uid).split("/")[0];
    setSeeding(true);
    log("submission.seed_from_reference_click", { task });
    try {
      const ref = await fetchReference(task);
      const seeded = normalizeFromNxV1(ref, uid);
      const cur = stateRef.current;
      // Nur die Graph-Buckets uebernehmen; Meta- und Workflow-Felder des
      // aktuellen States bleiben stehen (gleiches Muster wie onJsonParsed).
      const merged = {
        ...cur,
        entities: seeded.entities,
        relationships: seeded.relationships,
        isa: seeded.isa,
        extraEdges: seeded.extraEdges,
        kommentar: appendSeedNote(cur.kommentar),
      };
      commit(() => merged);
      setActiveId(firstOpenId(merged));
      const count = merged.entities.length + merged.relationships.length
        + merged.isa.length + merged.extraEdges.length;
      log("submission.seed_from_reference", {
        task,
        nodes: (ref?.nodes || []).length,
        edges: (ref?.edges || []).length,
        items: count,
      });
      showToast(`Musterlösung geladen (${count} Elemente) — noch nicht gespeichert.`, "ok");
    } catch (ex) {
      log("submission.seed_from_reference_failed", { task, error: ex.message });
      showToast(`Musterlösung laden fehlgeschlagen: ${ex.message}`, "danger");
    } finally {
      setSeeding(false);
    }
  }, [canSeed, state, uid, commit, log, showToast]);

  // EIN Speicher-Pfad fuer Save / Status-Wechsel / Greenlight, parametrisiert
  // ueber den Ziel-Status. Schreibt submission.json + meta.json + Workflow-
  // Eintrag in dieser Reihenfolge. /save loescht serverseitig den Draft, also
  // setzen wir bei contentSaved den draftPresent/dirty-State zurueck.
  // Soft-422 bei /save: solange targetStatus != "greenlit" persistiert der
  // Workflow-Status trotzdem (Reviewer kann z.B. "geblockt" markieren, auch
  // wenn der Graph gerade gegen das Instance-Schema verstoesst). Greenlit
  // bleibt hartes Gate -- ein invalider Inhalt darf nicht abgenickt werden.
  const persistAll = useCallback(async (targetStatus) => {
    if (!state) return { ok: false, contentSaved: false };
    let contentSaved = true;
    try {
      const graph = denormalizeStateToNx(state);
      await saveSubmission(uid, graph);
    } catch (ex) {
      if (ex.status === 422 && targetStatus !== "greenlit") {
        contentSaved = false;
        const n = (ex.body?.problems || []).length;
        showToast(
          `Inhalt ungueltig — Status gesetzt, submission.json nicht ueberschrieben (${n} Problem(e)).`,
          "warn",
        );
      } else {
        log("submission.save_failed", { error: ex.message, status: ex.status });
        showToast(`Speichern fehlgeschlagen: ${ex.message}`, "danger");
        return { ok: false, contentSaved: false };
      }
    }
    try {
      await saveMeta(uid, {
        notation: state.notation || "",
        notationsabweichungen: state.notationsabweichungen || "",
        ausschlusskriterien: state.ausschlusskriterien || "",
        einsendungsqualitaet: state.einsendungsqualitaet || [],
        einsendungsqualitaet_text: state.einsendungsqualitaet_text || "",
        fehlerklassen: state.fehlerklassen || [],
        fehlerklassen_text: state.fehlerklassen_text || "",
        fehlerklassen_punkte: state.fehlerklassen_punkte || {},
        fehlerklassen_haeufigkeit: state.fehlerklassen_haeufigkeit || {},
        kommentar: state.kommentar || "",
      });
    } catch (ex) {
      log("submission.meta_save_failed", { error: ex.message });
      showToast(`Meta-Speichern fehlgeschlagen: ${ex.message}`, "danger");
      return { ok: false, contentSaved };
    }
    try {
      await finishSubmission(uid, buildManifestEntry(state, targetStatus));
    } catch (ex) {
      log("submission.finish_failed", { error: ex.message });
      showToast(`Workflow-Push fehlgeschlagen: ${ex.message}`, "danger");
      return { ok: false, contentSaved };
    }
    if (contentSaved) {
      setDraftPresent(false);
      setDirty(false);
    }
    return { ok: true, contentSaved };
  }, [state, uid, log, showToast]);

  const onSave = useCallback(async () => {
    if (saving || finishing || !state) return;
    setSaving(true);
    log("submission.save");
    try {
      const { ok, contentSaved } = await persistAll(state.status || "offen");
      if (ok && contentSaved) showToast("Gespeichert.", "ok");
    } finally {
      setSaving(false);
    }
  }, [saving, finishing, state, persistAll, log, showToast]);

  // Verwerfen: Draft loeschen, submission.json frisch reloaden.
  const onDiscard = useCallback(async () => {
    if (!draftPresent) return;
    log("submission.discard_draft");
    try {
      await deleteDraft(uid);
      setDraftPresent(false);
      setDirty(false);
      const body = await fetchSubmission(uid);
      let st = normalizeFromNxV1(body.submission || { nodes: [], edges: [] }, uid);
      st = applyManifest(st, body.manifest_entry);
      const meta = body.meta || {};
      st = { ...st,
        notation: meta.notation ?? st.notation,
        notationsabweichungen: meta.notationsabweichungen ?? st.notationsabweichungen,
        ausschlusskriterien: meta.ausschlusskriterien ?? st.ausschlusskriterien,
        einsendungsqualitaet: meta.einsendungsqualitaet ?? st.einsendungsqualitaet,
        einsendungsqualitaet_text: meta.einsendungsqualitaet_text ?? st.einsendungsqualitaet_text,
        fehlerklassen: meta.fehlerklassen ?? st.fehlerklassen,
        fehlerklassen_text: meta.fehlerklassen_text ?? st.fehlerklassen_text,
        fehlerklassen_punkte: meta.fehlerklassen_punkte ?? st.fehlerklassen_punkte,
        fehlerklassen_haeufigkeit: meta.fehlerklassen_haeufigkeit ?? st.fehlerklassen_haeufigkeit,
        kommentar: meta.kommentar ?? st.kommentar,
      };
      setData(body);
      setState(st);
      setActiveId(firstOpenId(st));
      showToast("Entwurf verworfen.", "ok");
    } catch (ex) {
      showToast(`Verwerfen fehlgeschlagen: ${ex.message}`, "danger");
    }
  }, [draftPresent, uid, log, showToast]);

  // Status-Wechsel laeuft denselben Speicher-Pfad wie "Speichern", nur mit
  // dem gewaehlten Status. Optimistisch fliesst der neue Status direkt in
  // den State (Radio flippt sofort), ohne ueber commit/dirty zu gehen --
  // sonst wuerde der Debounce-Effekt zusaetzlich einen Draft pushen, der
  // gleich darauf von /save eh ueberschrieben wird.
  const onSetStatus = useCallback(async (next) => {
    if (saving || finishing || !state) return;
    setSaving(true);
    setState((st) => (st ? { ...st, status: next } : st));
    log("submission.set_status", { status: next });
    try {
      const { ok, contentSaved } = await persistAll(next);
      if (ok && contentSaved) showToast(`Status: ${next}`, "ok");
    } finally {
      setSaving(false);
    }
  }, [saving, finishing, state, persistAll, log, showToast]);

  // Greenlight = voller Speicher-Pfad mit status=greenlit + Confetti. Kein
  // Ausschlusskriterien-Gate und kein draftPresent/dirty-Block: der Klick
  // selbst raeumt den Draft via /save weg. Bei AJV-422 oder anderem Fehler
  // wird NICHTS persistiert (greenlit ist hartes Gate); Toast erklaert's.
  const onGreenlight = useCallback(async () => {
    if (finishing || saving || !state) return;
    setFinishing(true);
    log("submission.greenlight_click");
    try {
      const { ok } = await persistAll("greenlit");
      if (!ok) return;
      setState((st) => (st ? { ...st, status: "greenlit" } : st));
      setConfetti(true);
      setTimeout(() => setConfetti(false), 1800);
      showToast("Greenlit.", "ok");
    } finally {
      setFinishing(false);
    }
  }, [finishing, saving, state, persistAll, log, showToast]);

  // Notation validieren: spawnt python -m ...validate_one auf dem aktuellen
  // (denormalisierten) State. Ergebnis als kleines Status-Feld neben dem
  // Button + Toast. Probleme landen im title-Tooltip; das reicht: typische
  // validate-Probleme sind eine kurze Liste von Knoten/Kanten-Notes.
  const onValidate = useCallback(async () => {
    if (!state || validating) return;
    setValidating(true);
    log("notation.validate");
    try {
      const graph = denormalizeStateToNx(state);
      const res = await validateGraph(graph);
      setValidateResult({
        passed: !!res.passed,
        problems: Array.isArray(res.problems) ? res.problems : [],
      });
      log("notation.validate_result", {
        passed: !!res.passed,
        problem_count: (res.problems || []).length,
      });
      if (res.passed) {
        showToast("Notation: ok.", "ok");
      } else {
        showToast(`Notation: fail (${(res.problems || []).length} Problem(e))`, "warn");
      }
    } catch (ex) {
      log("notation.validate_failed", { error: ex.message });
      setValidateResult({ passed: false, problems: [ex.message] });
      showToast(`Validate fehlgeschlagen: ${ex.message}`, "danger");
    } finally {
      setValidating(false);
    }
  }, [state, validating, log, showToast]);

  // Lib-Edits aus dem MetaEditBlock-Disclosure. Beide POSTs liefern den
  // persistierten Stand zurueck; wir spiegeln ihn sofort in den lokalen State,
  // damit ein gerade hinzugefuegtes Label im Dropdown auftaucht. Fehler
  // bubblen als Toast hoch, ohne den UI-Edit zu blockieren.
  const onSaveNotationsLib = useCallback(async (list) => {
    try {
      const saved = await saveNotations(list);
      setNotations(saved || list || []);
      log("meta.notation_lib_saved", { count: (saved || list || []).length });
      return saved;
    } catch (ex) {
      log("meta.notation_lib_save_failed", { error: ex.message });
      showToast(`Notations-Liste speichern fehlgeschlagen: ${ex.message}`, "danger");
      return null;
    }
  }, [log, showToast]);
  const onSaveBausteineLib = useCallback(async (list) => {
    try {
      const saved = await saveFehlerklassen(list);
      setBausteine(saved || list || []);
      log("meta.bausteine_lib_saved", { count: (saved || list || []).length });
      return saved;
    } catch (ex) {
      log("meta.bausteine_lib_save_failed", { error: ex.message });
      showToast(`Bausteine speichern fehlgeschlagen: ${ex.message}`, "danger");
      return null;
    }
  }, [log, showToast]);

  return {
    log, loading, setLoading, error, setError, data, setData, state, setState, schema, setSchema, activeId, setActiveId, draftPresent, setDraftPresent, dirty, setDirty, saving, setSaving, finishing, setFinishing, confetti, setConfetti, showAddNode, setShowAddNode, showAddEdge, setShowAddEdge, toast, setToast, overviewItems, setOverviewItems, notations, setNotations, bausteine, setBausteine, validateResult, setValidateResult, validating, setValidating, liveNxGraph, isEmpty, hasReference, canSeed, seeding, editorRef, editFromEditor, stateRef, debounceTimer, editorDebounce, showToast, commit, onJsonParsed, onPick, onToggleStatus, onDelete, onRestore, onConfirmActive, onRemoveActive, onCreateNode, onCreateEdge, onSeedFromReference, onSave, onDiscard, onSetStatus, onGreenlight, onValidate, onSaveNotationsLib, onSaveBausteineLib,
  };
}
