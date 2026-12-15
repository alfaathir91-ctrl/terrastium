import React from "react";

/**
 * Trailing cursor ring for the landing page. The native cursor stays
 * visible; the ring lags behind it and expands over interactive targets.
 * Only runs with a fine pointer and motion allowed.
 */
export default function CursorRing() {
  const dotRef = React.useRef<HTMLDivElement | null>(null);
  const ringRef = React.useRef<HTMLDivElement | null>(null);
  const [enabled] = React.useState(() => {
    if (typeof window === "undefined") return false;
    return (
      window.matchMedia("(pointer: fine)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  });

  React.useEffect(() => {
    if (!enabled) return;
    const dot = dotRef.current;
    const ring = ringRef.current;
    if (!dot || !ring) return;

    const target = { x: -100, y: -100 };
    const dotPos = { x: -100, y: -100 };
    const ringPos = { x: -100, y: -100 };
    let scale = 1;
    let scaleTarget = 1;
    let raf = 0;
    let seen = false;

    function onMove(event: PointerEvent) {
      target.x = event.clientX;
      target.y = event.clientY;
      seen = true;
      const el = event.target as Element | null;
      const interactive = el?.closest?.(
        'a, button, input, select, textarea, label, summary, [role="button"]'
      );
      scaleTarget = interactive ? 1.9 : 1;
      dot.style.opacity = "1";
      ring.style.opacity = "1";
    }

    function loop() {
      dotPos.x += (target.x - dotPos.x) * 0.4;
      dotPos.y += (target.y - dotPos.y) * 0.4;
      ringPos.x += (target.x - ringPos.x) * 0.18;
      ringPos.y += (target.y - ringPos.y) * 0.18;
      scale += (scaleTarget - scale) * 0.18;
      if (seen) {
        dot.style.transform = `translate3d(${dotPos.x}px, ${dotPos.y}px, 0) translate(-50%, -50%)`;
        ring.style.transform = `translate3d(${ringPos.x}px, ${ringPos.y}px, 0) translate(-50%, -50%) scale(${scale})`;
      }
      raf = window.requestAnimationFrame(loop);
    }

    window.addEventListener("pointermove", onMove, { passive: true });
    raf = window.requestAnimationFrame(loop);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.cancelAnimationFrame(raf);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <>
      <div ref={dotRef} className="cursor-ring-dot" aria-hidden="true" />
      <div ref={ringRef} className="cursor-ring-ring" aria-hidden="true" />
    </>
  );
}
