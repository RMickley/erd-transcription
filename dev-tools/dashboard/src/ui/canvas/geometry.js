// Reine Geometrie-Helfer fuer die Stage. Kein React, leicht testbar.
import { VBW, VBH } from "./constants.js";

export function safeNum(n, fallback = 0) {
  return Number.isFinite(n) ? n : fallback;
}

// Bildschirm-Koordinaten -> lokale (vor Pan/Zoom) SVG-Koordinaten.
// Liefert null wenn das SVG noch nicht gemessen werden kann oder die
// Rechnung in NaN abkippt -- Aufrufer dropt den Event dann ersatzlos.
export function clientToLocal(svg, clientX, clientY, pan, zoom) {
  if (!svg) return null;
  const r = svg.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const scale = Math.min(r.width / VBW, r.height / VBH);
  if (scale <= 0) return null;
  const offX = (r.width - VBW * scale) / 2;
  const offY = (r.height - VBH * scale) / 2;
  const vbX = (clientX - r.left - offX) / scale;
  const vbY = (clientY - r.top - offY) / scale;
  if (!Number.isFinite(vbX) || !Number.isFinite(vbY)) return null;
  return { x: (vbX - pan.x) / zoom, y: (vbY - pan.y) / zoom };
}

// Bildschirm-Pixel-Delta -> Pan-Delta in viewBox-Einheiten.
export function clientDeltaToViewBox(svg, dx, dy) {
  if (!svg) return null;
  const r = svg.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const scale = Math.min(r.width / VBW, r.height / VBH);
  if (scale <= 0) return null;
  return { dx: dx / scale, dy: dy / scale };
}

// Liefert (lokal-x, lokal-y) am Wheel-Event -- gebraucht damit der Zoom
// auf den Mauspunkt zentriert.
export function wheelAnchor(svg, clientX, clientY, pan, zoom) {
  if (!svg) return null;
  const r = svg.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const scale = Math.min(r.width / VBW, r.height / VBH);
  if (scale <= 0) return null;
  const offX = (r.width - VBW * scale) / 2;
  const offY = (r.height - VBH * scale) / 2;
  const vbX = (clientX - r.left - offX) / scale;
  const vbY = (clientY - r.top - offY) / scale;
  if (!Number.isFinite(vbX) || !Number.isFinite(vbY)) return null;
  return { vbX, vbY, lx: (vbX - pan.x) / zoom, ly: (vbY - pan.y) / zoom };
}
