// CodeMirror 6 mit JSON-Sprache + Linter. Eingebettet links unten in der
// SubmissionCheck-Seite.
//
// Datenfluss:
//   * initialValue beim Mount, danach IMPERATIV: der Parent ruft
//     editorRef.current.setText(text), wenn er den Editor von ausserhalb
//     synchronisieren will (z.B. nach Chip-Toggle, Add-Node, Save). Wir
//     verzichten bewusst auf eine value-Prop, weil sonst jedes Tippen einen
//     setState im Parent ausloesen wuerde, der dann ueber den value-Sync
//     den Cursor zurueck auf 0 wuerfe.
//   * onParsed(graph) feuert beim ersten validen Parse nach jeder Eingabe.
//     Der Parent debounced den weiteren Pfad (normalizeFromNxV1 + setState).
//   * Bei kaputtem JSON markiert der Linter die Stelle und onParsed feuert
//     nicht -- der State bleibt unangetastet.
//   * onEditEvent(text) feuert bei jeder Aenderung, kontrolliert vom
//     Parent fuer Logging (editor.edit).
//
// Warum eigener Editor und nicht react-codemirror?
//   react-codemirror waere ein zusaetzlicher Wrapper, dessen Versions-Matrix
//   gegen CM6 historisch wackelig ist. Wir koennen CM6 direkt via EditorView
//   einbinden -- 40 Zeilen Glue, kein extra Dependency-Surface.
import React, {
  forwardRef, useEffect, useImperativeHandle, useRef,
} from "react";
import { EditorState, Compartment } from "@codemirror/state";
import {
  EditorView, lineNumbers, keymap, highlightActiveLine,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { linter, lintGutter } from "@codemirror/lint";
import {
  syntaxHighlighting, defaultHighlightStyle, bracketMatching, indentOnInput,
} from "@codemirror/language";
import { COL_BORDER, COL_MUTED } from "./theme.js";


const JsonEditor = forwardRef(function JsonEditor(
  { initialValue, onParsed, onEditEvent, height, readOnly = false },
  ref,
) {
  // height: number -> "{n}px", string -> direkt (z.B. "100%"). Wenn nichts
  // gesetzt ist, fuellt der Editor den umgebenden Container ("100%").
  const heightCss = typeof height === "number"
    ? `${height}px`
    : (height || "100%");
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const programmaticUpdate = useRef(false);
  // Callback-Refs: damit die Effects nur einmal laufen, aber stets die
  // aktuellen Callbacks aufrufen.
  const onParsedRef = useRef(onParsed); onParsedRef.current = onParsed;
  const onEditRef = useRef(onEditEvent); onEditRef.current = onEditEvent;
  const readOnlyComp = useRef(new Compartment());

  useImperativeHandle(ref, () => ({
    setText(text) {
      const view = viewRef.current;
      if (!view) return;
      const current = view.state.doc.toString();
      if (current === text) return;
      programmaticUpdate.current = true;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: text || "" },
      });
      programmaticUpdate.current = false;
    },
    getText() {
      return viewRef.current?.state.doc.toString() ?? "";
    },
  }), []);

  useEffect(() => {
    if (!hostRef.current || viewRef.current) return;
    const updateListener = EditorView.updateListener.of((u) => {
      if (!u.docChanged) return;
      if (programmaticUpdate.current) return;
      const text = u.state.doc.toString();
      if (onEditRef.current) onEditRef.current(text);
      try {
        const parsed = JSON.parse(text);
        if (onParsedRef.current) onParsedRef.current(parsed);
      } catch {
        // Parse fail -> Linter markiert; kein State-Update.
      }
    });
    const state = EditorState.create({
      doc: initialValue || "",
      extensions: [
        lineNumbers(),
        lintGutter(),
        history(),
        bracketMatching(),
        indentOnInput(),
        highlightActiveLine(),
        syntaxHighlighting(defaultHighlightStyle),
        json(),
        linter(jsonParseLinter()),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        readOnlyComp.current.of(EditorState.readOnly.of(!!readOnly)),
        updateListener,
        EditorView.theme({
          "&": { fontSize: "12px", height: heightCss },
          ".cm-scroller": {
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          },
          ".cm-gutters": {
            background: "#f6f8fa", color: COL_MUTED, border: "none",
          },
        }),
      ],
    });
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    return () => { view.destroy(); viewRef.current = null; };
    // Bewusst nur einmal mounten -- initialValue/height/readOnly als Prop
    // werden nicht mehr neu eingespielt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyComp.current.reconfigure(
        EditorState.readOnly.of(!!readOnly),
      ),
    });
  }, [readOnly]);

  return (
    <div
      ref={hostRef}
      style={{
        border: `1px solid ${COL_BORDER}`, borderRadius: 6,
        background: "white", overflow: "hidden",
        height: typeof height === "number" ? undefined : "100%",
      }}
    />
  );
});

export default JsonEditor;
