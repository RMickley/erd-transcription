// SVG-Glyphen fuer ER-Element-Typen (entity/entityweak/relationship/isa/edge/
// attribute). Wird vom CorrectionCheck Bundle-Stack benutzt; die SubmissionCheck-
// Seite hat noch eine eigene Kopie (siehe SubmissionCheck.jsx) -- Konsolidierung
// bewusst spaeter, um Phase-1-Diff klein zu halten.
import React from "react";
import { COL_MUTED } from "./theme.js";

export default function TypeGlyph({ type, etype, size = 16, color = COL_MUTED }) {
  const sw = 1.5;
  if (type === "entity" || type === "entityweak") {
    const weak = type === "entityweak" || etype === "schwach";
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <rect x="2" y="6" width="20" height="12" rx="1" fill="none" stroke={color} strokeWidth={sw} />
        {weak && <rect x="4.5" y="8.5" width="15" height="7" rx="0.5" fill="none" stroke={color} strokeWidth={sw * 0.85} />}
      </svg>
    );
  }
  if (type === "relationship") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <polygon points="12,3 22,12 12,21 2,12" fill="none" stroke={color} strokeWidth={sw} />
      </svg>
    );
  }
  if (type === "isa") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <polygon points="12,3 22,20 2,20" fill="none" stroke={color} strokeWidth={sw} />
      </svg>
    );
  }
  if (type === "edge") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <line x1="3" y1="12" x2="21" y2="12" stroke={color} strokeWidth={sw} strokeLinecap="round" />
        <circle cx="4" cy="12" r="2" fill="none" stroke={color} strokeWidth={sw} />
        <circle cx="20" cy="12" r="2" fill="none" stroke={color} strokeWidth={sw} />
      </svg>
    );
  }
  if (type === "attribute") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <ellipse cx="12" cy="12" rx="9" ry="6" fill="none" stroke={color} strokeWidth={sw} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <ellipse cx="12" cy="12" rx="10" ry="6" fill="none" stroke={color} strokeWidth={sw} />
    </svg>
  );
}
