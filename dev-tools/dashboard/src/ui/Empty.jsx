// "Nichts zu zeigen"-Platzhalter (z.B. fuer leere Op-Listen).
import React from "react";
import { COL_MUTED } from "./theme.js";

export default function Empty({ children }) {
  return (
    <div style={{
      color: COL_MUTED, fontStyle: "italic", padding: "8px 4px", fontSize: 12,
    }}>{children}</div>
  );
}
