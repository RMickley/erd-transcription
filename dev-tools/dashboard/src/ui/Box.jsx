// Card-Container fuer Check-View-Bloecke. Title + Body, optional scrollend,
// stretchend oder mit Min-Hoehe. Vorher viermal in den Views dupliziert --
// jetzt eine Quelle, identisches Verhalten.
import React from "react";
import { COL_BORDER, COL_MUTED } from "./theme.js";

export default function Box({ title, children, minHeight, scroll, stretch }) {
  return (
    <div style={{
      border: `1px solid ${COL_BORDER}`, borderRadius: 6,
      padding: 10, background: "white",
      minHeight: minHeight || undefined,
      height: stretch ? "100%" : undefined,
      display: "flex", flexDirection: "column", minWidth: 0,
      overflow: scroll ? "hidden" : undefined,
    }}>
      {title && (
        <div style={{
          fontSize: 11, fontWeight: 700, color: COL_MUTED,
          textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6,
        }}>{title}</div>
      )}
      <div style={{
        flex: 1, fontSize: 12, color: "#1f2328", minWidth: 0,
        overflow: scroll ? "auto" : undefined,
        display: stretch ? "flex" : undefined,
        flexDirection: stretch ? "column" : undefined,
      }}>{children}</div>
    </div>
  );
}
