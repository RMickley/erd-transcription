// Live-gerenderter Graph rechts unten in der SubmissionCheck-Seite.
//
// Datenfluss:
//   * graph-Prop (nx-Graph aus denormalizeStateToNx) -> POST /api/render-dot
//     -> {dot}-Antwort -> Graphviz.layout(dot, "svg", "dot") -> innerHTML.
//   * Debounce 500ms wie der JSON-Editor: solange der Reviewer noch tippt,
//     fragen wir nicht jedes Tastenaschlag-Frame nach DOT.
//   * Render-Fehler (Service down, leerer Graph, kaputter DOT) -> rotes
//     Error-Banner statt Crash.
//
// wasm-graphviz lazy-loaded: das ~1MB WASM-Binary soll nicht den initialen
// Bundle-Cost der Overview-Seite tragen.
import React, { useEffect, useRef, useState } from "react";
import { renderDot } from "../api.js";
import { COL_BORDER, COL_DANGER, COL_MUTED } from "./theme.js";


let _graphvizPromise = null;
function getGraphviz() {
  if (!_graphvizPromise) {
    _graphvizPromise = import("@hpcc-js/wasm-graphviz")
      .then((m) => m.Graphviz.load());
  }
  return _graphvizPromise;
}

export default function LiveGraph({ graph, debounceMs = 500, minHeight = 320 }) {
  const hostRef = useRef(null);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    if (!graph) return;
    const my = ++reqId.current;
    setPending(true);
    const timer = setTimeout(async () => {
      try {
        const [{ dot }, gv] = await Promise.all([
          renderDot(graph),
          getGraphviz(),
        ]);
        if (my !== reqId.current) return;
        if (!dot) throw new Error("Backend lieferte leeren DOT.");
        // wasm-graphviz: layout(src, output, engine). "svg" + "dot".
        const svg = gv.layout(dot, "svg", "dot");
        if (hostRef.current) hostRef.current.innerHTML = svg;
        setError(null);
      } catch (ex) {
        if (my !== reqId.current) return;
        setError(ex.message || String(ex));
      } finally {
        if (my === reqId.current) setPending(false);
      }
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [graph, debounceMs]);

  return (
    <div style={{
      display: "flex", flexDirection: "column", gap: 6,
      minHeight, height: "100%",
    }}>
      {error && (
        <div style={{
          border: `1px solid ${COL_DANGER}`, background: "#ffebe9",
          color: COL_DANGER, padding: "6px 10px", borderRadius: 6,
          fontSize: 12,
        }}>
          Render-Fehler: {error}
        </div>
      )}
      {pending && !error && (
        <div style={{ fontSize: 11, color: COL_MUTED }}>rendere …</div>
      )}
      {/* host bekommt nur einen Boden via minHeight; sein SVG-Kind bestimmt
          die echte Hoehe, so dass komplexe Graphen den Container ueber die
          Grid-Row strecken (und damit den JSON-Editor daneben mit-skalieren). */}
      <div
        ref={hostRef}
        style={{
          flex: 1, minHeight, overflow: "auto",
          border: `1px solid ${COL_BORDER}`, borderRadius: 6,
          background: "white", padding: 6,
        }}
      />
    </div>
  );
}
