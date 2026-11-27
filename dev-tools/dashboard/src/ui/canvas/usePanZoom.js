// Pan + Zoom + Wheel-Handling. Liefert nur State + Helfer fuer Pointer/
// Wheel-Events; das eigentliche Pointer-Routing macht die Stage.
//
// Wheel-Listener wird nativ mit passive:false aufgehaengt -- sonst frisst
// der Browser preventDefault() und scrollt die Seite trotz Zoom mit.
import { useEffect, useRef, useState } from "react";
import {
  ZOOM_MIN, ZOOM_MAX, ZOOM_STEP, WHEEL_STEP,
} from "./constants.js";
import { wheelAnchor, safeNum } from "./geometry.js";

const clampZoom = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

export function usePanZoom(svgRef, { blockWheelWhile } = {}) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const panRef = useRef(pan); panRef.current = pan;
  const blockRef = useRef(blockWheelWhile);
  blockRef.current = blockWheelWhile;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const handler = (e) => {
      e.preventDefault();
      // Wheel mitten in einem Strich neutralisieren, sonst rutscht der
      // halbfertige Strich auf NaN-Koordinaten.
      if (blockRef.current?.()) return;
      const factor = e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP;
      const nz = clampZoom(zoomRef.current * factor);
      const anchor = wheelAnchor(svg, e.clientX, e.clientY, panRef.current, zoomRef.current);
      if (!anchor) return;
      const nx = anchor.vbX - anchor.lx * nz;
      const ny = anchor.vbY - anchor.ly * nz;
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
      setPan({ x: nx, y: ny });
      setZoom(nz);
    };
    svg.addEventListener("wheel", handler, { passive: false });
    return () => svg.removeEventListener("wheel", handler);
  }, [svgRef]);

  const zoomIn = () => setZoom((z) => clampZoom(z * ZOOM_STEP));
  const zoomOut = () => setZoom((z) => clampZoom(z / ZOOM_STEP));
  const fit = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const panBy = (dx, dy) => setPan((p) => ({ x: safeNum(p.x + dx, p.x), y: safeNum(p.y + dy, p.y) }));
  const setPanAbs = (next) => setPan({ x: safeNum(next.x), y: safeNum(next.y) });

  return { zoom, pan, setPan: setPanAbs, panBy, zoomIn, zoomOut, fit };
}
