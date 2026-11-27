// Status-Banner. Gelb = transient (Draft im Debounce, Inhalt invalid aber
// Status persistiert), orange = persistenter Draft, gruen = greenlit,
// rot = Fehler / blockiert. Wird oben in jeder Check-View gezeigt; bei
// loading/error in den drei Sub-/Add-/Meta-Views ersetzt der rote Banner
// den View-Body.
import React from "react";
import { COL_BORDER, COL_MUTED, COL_DANGER, COL_OK } from "./theme.js";

export default function Banner({ kind, message }) {
  const palette = {
    yellow: { bg: "#fff8c5", bd: "#9a6700", fg: "#5a4500" },
    orange: { bg: "#fff1cc", bd: "#bf8700", fg: "#5a3d00" },
    green:  { bg: "#dafbe1", bd: COL_OK,    fg: "#11471f" },
    red:    { bg: "#ffebe9", bd: COL_DANGER, fg: "#7d1a1a" },
    grey:   { bg: "#fbfcfe", bd: COL_BORDER, fg: COL_MUTED },
  }[kind] || { bg: "#fbfcfe", bd: COL_BORDER, fg: COL_MUTED };
  return (
    <div style={{
      padding: "8px 12px", borderRadius: 6,
      border: `1px solid ${palette.bd}`, background: palette.bg, color: palette.fg,
      fontSize: 13, marginBottom: 10,
    }}>
      {message}
    </div>
  );
}
