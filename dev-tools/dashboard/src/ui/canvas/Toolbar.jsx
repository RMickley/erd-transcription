// Zoom / Marker / Eraser / Trash-Buttons + Hinweistext.
// Hat keine eigene Logik -- bekommt alles per Props vom Stage rein.
import {
  ZoomIn, ZoomOut, Maximize2, Highlighter, Eraser, Trash2,
} from "lucide-react";

function btnClass(active) {
  return "imgst-btn" + (active ? " is-on" : "");
}

export default function Toolbar({
  mode, setMode, zoomIn, zoomOut, fit,
  strokeCount, activeCount, hasActiveItem,
  canClear, onClear,
}) {
  const hint = strokeCount === 0
    ? (hasActiveItem
        ? "Marker hebt die aktive Zeile farbig hervor"
        : "Marker zum Anstreichen, Radierer zum Korrigieren")
    : (hasActiveItem
        ? `${strokeCount} Strich${strokeCount === 1 ? "" : "e"} · ${activeCount} zur aktiven Zeile`
        : `${strokeCount} Strich${strokeCount === 1 ? "" : "e"}`);

  // Bei aktiver Zeile betrifft der Radierer/Trash nur deren Spur -- das
  // Hover-Tooltip macht das transparent, damit niemand mehr fremde Spuren
  // versehentlich wegradiert.
  const eraserTitle = hasActiveItem
    ? "Radierer (löscht Striche der aktiven Zeile)"
    : "Radierer (löscht jeden Strich unterm Cursor)";
  const clearTitle = hasActiveItem
    ? "Striche der aktiven Zeile löschen"
    : "Alle Striche löschen";

  return (
    <div className="imgst-toolbar">
      <button className="imgst-btn" title="Verkleinern" onClick={zoomOut}><ZoomOut size={16} /></button>
      <button className="imgst-btn" title="Vergrößern" onClick={zoomIn}><ZoomIn size={16} /></button>
      <button className="imgst-btn" title="Einpassen" onClick={fit}><Maximize2 size={16} /></button>
      <span className="imgst-sep" />
      <button className={btnClass(mode === "marker")} title="Marker"
        onClick={() => setMode(mode === "marker" ? "pan" : "marker")}>
        <Highlighter size={16} />
      </button>
      <button className={btnClass(mode === "eraser")} title={eraserTitle}
        onClick={() => setMode(mode === "eraser" ? "pan" : "eraser")}>
        <Eraser size={16} />
      </button>
      {canClear && (
        <button className="imgst-btn" title={clearTitle} onClick={onClear}>
          <Trash2 size={16} />
        </button>
      )}
      <span className="imgst-hint">{hint}</span>
    </div>
  );
}
