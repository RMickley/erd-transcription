// Konfetti-Overlay fuer Greenlight-Momente -- 150 Ticks Wurf-Animation,
// raeumt sich selbst auf wenn unmounted. Wird sowohl von Submission als
// auch von Correction-Check verwendet.
import { useEffect, useRef } from "react";

const COLORS = ["#185fa5", "#3b6d11", "#ef9f27", "#a32d2d", "#5f5e5a"];
const N_PARTS = 140;
const N_TICKS = 150;

export default function Confetti() {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    c.width = window.innerWidth;
    c.height = window.innerHeight;
    const parts = Array.from({ length: N_PARTS }, () => ({
      x: c.width / 2 + (Math.random() - 0.5) * 120, y: c.height / 2,
      vx: (Math.random() - 0.5) * 11, vy: Math.random() * -13 - 4,
      s: 4 + Math.random() * 6, c: COLORS[(Math.random() * COLORS.length) | 0],
      rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
    }));
    let raf, t = 0;
    const tick = () => {
      t++; ctx.clearRect(0, 0, c.width, c.height);
      parts.forEach((p) => {
        p.vy += 0.32; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 1.6); ctx.restore();
      });
      if (t < N_TICKS) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 70 }} />;
}
