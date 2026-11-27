// ImageStage -- gemeinsame Komponente fuer submission.png und correction.png.
//
// Verantwortlich fuer Pan / Zoom / Marker / Eraser auf einem PNG-Hintergrund.
// Striche werden vom Parent gehalten (`strokes` + `onStrokesChange`), damit
// Autosave und Manifest-Persistenz greifen.
//
// Wichtig: activeItemId schaltet "Spur-Modus".
//   * activeItemId gesetzt (Submission-View): nur die aktive Spur ist
//     bearbeitbar. Radierer und "Alles loeschen" fassen ausschliesslich
//     Striche mit dieser itemId an. Fremde Spuren werden gedaempft
//     angezeigt, aber sind unangreifbar -- so kann der Reviewer beim
//     Saeubern einer Zeile nicht versehentlich Markierungen einer
//     anderen Zeile wegradieren.
//   * activeItemId === null (Correction-View): es gibt nur eine Spur,
//     alles ist editierbar wie frueher.
import { useState, useRef, useEffect } from "react";
import { CSS } from "./styles.js";
import { VBW, VBH, ERASER_RADIUS_PX } from "./constants.js";
import { clientToLocal, clientDeltaToViewBox, safeNum } from "./geometry.js";
import { usePanZoom } from "./usePanZoom.js";
import Toolbar from "./Toolbar.jsx";
import StrokeLayer from "./StrokeLayer.jsx";

// Filter, der entscheidet ob der Radierer/Trash diesen Strich anfassen darf.
// Im Spur-Modus (activeItemId gesetzt) bleibt eine fremde Spur unberuehrt.
function isEditable(stroke, activeItemId) {
  if (!activeItemId) return true;
  return stroke.itemId === activeItemId;
}

export default function ImageStage({
  pngUrl, activeItemId = null, strokes, onStrokesChange,
  label, minHeight,
}) {
  const svgRef = useRef(null);
  const [mode, setMode] = useState("pan"); // pan | marker | eraser
  const [drawing, setDrawing] = useState(null);
  const drag = useRef(null);

  // Refs fuer stale-closure-Schutz in den ueber Refs gelesenen Handlern
  // (Wheel-Listener haengt einmalig, Pointer-Capture haelt den State fest).
  const strokesRef = useRef(strokes); strokesRef.current = strokes;
  const onChangeRef = useRef(onStrokesChange); onChangeRef.current = onStrokesChange;
  const modeRef = useRef(mode); modeRef.current = mode;
  const drawingRef = useRef(drawing); drawingRef.current = drawing;
  const activeIdRef = useRef(activeItemId); activeIdRef.current = activeItemId;

  const { zoom, pan, setPan, panBy, zoomIn, zoomOut, fit } = usePanZoom(svgRef, {
    blockWheelWhile: () => modeRef.current === "marker" && !!drawingRef.current,
  });
  const zoomRefForErase = useRef(zoom); zoomRefForErase.current = zoom;

  const setStrokes = (updater) => {
    const next = typeof updater === "function" ? updater(strokesRef.current) : updater;
    onChangeRef.current?.(next);
  };

  const toLocal = (cx, cy) => clientToLocal(svgRef.current, cx, cy, pan, zoom);

  const eraseAt = (cx, cy) => {
    const p = toLocal(cx, cy);
    if (!p) return;
    const rad = ERASER_RADIUS_PX / zoom;
    const aid = activeIdRef.current;
    setStrokes((list) => {
      const next = list.filter((st) => {
        // Fremde Spuren ueberspringen -- die sind im Spur-Modus tabu.
        if (!isEditable(st, aid)) return true;
        return !st.pts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < rad);
      });
      return next.length === list.length ? list : next;
    });
  };

  const onDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (mode === "pan") {
      drag.current = { kind: "pan", px: e.clientX, py: e.clientY };
    } else if (mode === "marker") {
      const p = toLocal(e.clientX, e.clientY);
      if (!p) return;
      setDrawing({ id: "s" + Date.now(), pts: [p], itemId: activeItemId || null });
      drag.current = { kind: "marker" };
    } else if (mode === "eraser") {
      eraseAt(e.clientX, e.clientY);
      drag.current = { kind: "eraser" };
    }
  };

  const onMove = (e) => {
    if (!drag.current) return;
    if (drag.current.kind === "pan") {
      const d = clientDeltaToViewBox(svgRef.current,
        e.clientX - drag.current.px, e.clientY - drag.current.py);
      if (!d) return;
      drag.current.px = e.clientX;
      drag.current.py = e.clientY;
      panBy(d.dx, d.dy);
    } else if (drag.current.kind === "marker") {
      const p = toLocal(e.clientX, e.clientY);
      if (!p) return;
      setDrawing((d) => (d ? { ...d, pts: [...d.pts, p] } : d));
    } else if (drag.current.kind === "eraser") {
      eraseAt(e.clientX, e.clientY);
    }
  };

  // Synchron entreentern: drawingRef sofort auf null, damit ein zweiter Up
  // (pointerup + pointerleave nacheinander, oder pointerup + pointercancel)
  // den gleichen Strich nicht noch ein zweites Mal in die Liste schiebt --
  // das war die Quelle der gelegentlichen doppelten Schlieren.
  const finalizeDrawing = () => {
    const d = drawingRef.current;
    if (!d) return;
    drawingRef.current = null;
    setDrawing(null);
    if (d.pts.length >= 2) {
      setStrokes((list) => [...list, { id: d.id, pts: d.pts, itemId: d.itemId }]);
    }
  };

  const onUp = () => {
    const kind = drag.current?.kind;
    drag.current = null;
    if (kind === "marker") finalizeDrawing();
  };

  // Beim Zeilenwechsel einen halbfertigen Strich verwerfen -- sonst rutschte
  // er in die neue Zugehoerigkeit.
  useEffect(() => {
    setDrawing(null);
    drag.current = null;
  }, [activeItemId]);

  // Striche-Counter fuer die Toolbar: bei aktiver Zeile zaehlen nur deren
  // Striche fuer den Trash-Button -- fremde Spuren sind ja unangreifbar.
  const activeCount = activeItemId
    ? strokes.filter((s) => s.itemId === activeItemId).length
    : strokes.length;
  const clearableCount = activeItemId ? activeCount : strokes.length;
  const canClear = clearableCount > 0;
  const clearStrokes = () => {
    if (!activeItemId) {
      setStrokes([]);
      return;
    }
    setStrokes((list) => list.filter((s) => s.itemId !== activeItemId));
  };

  const px = safeNum(pan.x);
  const py = safeNum(pan.y);
  const pz = safeNum(zoom, 1);

  const stageStyle = minHeight ? { minHeight } : undefined;
  const cursor = mode === "pan" ? "grab" : mode === "eraser" ? "cell" : "crosshair";

  return (
    <div className="imgst-wrap">
      <style>{CSS}</style>
      <Toolbar
        mode={mode} setMode={setMode}
        zoomIn={zoomIn} zoomOut={zoomOut} fit={fit}
        strokeCount={strokes.length}
        activeCount={activeCount}
        hasActiveItem={!!activeItemId}
        canClear={canClear} onClear={clearStrokes}
      />
      <div className="imgst-stage" style={stageStyle}>
        <span className="imgst-stagelbl">
          {pngUrl ? (label || "Bild") : (label ? `kein ${label}` : "kein Bild vorhanden")}
        </span>
        <svg
          ref={svgRef} viewBox={`0 0 ${VBW} ${VBH}`} width="100%" height="100%"
          style={{ cursor, display: "block", userSelect: "none" }}
          onPointerDown={onDown} onPointerMove={onMove}
          onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onUp}
        >
          <g transform={`translate(${px} ${py}) scale(${pz})`}>
            {pngUrl && (
              <image
                href={pngUrl}
                x={0} y={0} width={VBW} height={VBH}
                preserveAspectRatio="xMidYMid meet"
              />
            )}
            <StrokeLayer
              strokes={strokes}
              drawing={drawing}
              activeItemId={activeItemId}
              zoom={pz}
            />
          </g>
        </svg>
      </div>
    </div>
  );
}
