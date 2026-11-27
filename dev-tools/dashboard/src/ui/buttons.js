// Einheitlicher Button-Style fuer Check-Views (Majority-Variante:
// inline-flex, 4px 10px Padding, COL_BORDER-Rahmen, 12px Schrift).
// Aufrufer koennen mit `style={{...btnStyle(...), border: ...}}` einen
// abweichenden Rahmen aufsetzen, wenn sie eine farbliche Akzentlinie
// wollen (z.B. Greenlight-Buttons).
import { COL_BORDER } from "./theme.js";

export function btnStyle(bg, fg) {
  return {
    display: "inline-flex", alignItems: "center", gap: 6,
    padding: "4px 10px", borderRadius: 6,
    border: `1px solid ${COL_BORDER}`,
    background: bg || "white", color: fg || "#1f2328",
    cursor: "pointer", fontSize: 12,
  };
}
