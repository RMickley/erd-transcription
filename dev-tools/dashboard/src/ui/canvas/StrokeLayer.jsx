// Render-Layer fuer fertige + halbfertige Striche.
//
// Wenn activeItemId gesetzt ist (Submission-View), bekommt die aktive Spur
// Highlighter-Orange + Multiply-Blend, fremde Spuren liegen gedaempft in Grau
// als reine Sichtbarkeits-Information darunter. Fremde Spuren sind nicht
// pointer-aktiv -- der Radierer (oben in der Stage) ignoriert sie ebenfalls.
import { STROKE_COLOR_ACTIVE, STROKE_COLOR_INACTIVE } from "./constants.js";

function ptsAttr(pts) {
  return pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
}

export default function StrokeLayer({ strokes, drawing, activeItemId, zoom }) {
  // Inaktive zuerst, aktive obendrauf -- damit das Multiply der Hervorhebung
  // dominiert. Bei activeItemId === null (Correction-View) ist die Reihenfolge
  // egal, alle Striche werden gleich gemalt.
  const ordered = activeItemId
    ? [
        ...strokes.filter((s) => s.itemId !== activeItemId),
        ...strokes.filter((s) => s.itemId === activeItemId),
      ]
    : strokes;

  return (
    <>
      {ordered.map((s) => {
        const isActive = activeItemId && s.itemId === activeItemId;
        return (
          <polyline
            key={s.id}
            points={ptsAttr(s.pts)}
            fill="none"
            stroke={isActive ? STROKE_COLOR_ACTIVE : STROKE_COLOR_INACTIVE}
            strokeOpacity={isActive ? 0.6 : (activeItemId ? 0.4 : 0.55)}
            strokeWidth={(isActive ? 14 : (activeItemId ? 7 : 10)) / zoom}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ mixBlendMode: isActive ? "multiply" : "normal" }}
          />
        );
      })}
      {drawing && drawing.pts.length > 1 && (
        <polyline
          points={ptsAttr(drawing.pts)}
          fill="none"
          stroke={STROKE_COLOR_ACTIVE}
          strokeOpacity={0.6}
          strokeWidth={14 / zoom}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ mixBlendMode: "multiply" }}
        />
      )}
    </>
  );
}
