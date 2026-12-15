import React from "react";

type Particle = {
  ox: number;
  oy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
};

const GAP = 34;
const RADIUS = 130;
const STRENGTH = 2.4;
const SPRING = 0.08;
const DAMPING = 0.82;

function themeColor(): string {
  try {
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue("--muted-strong")
      .trim();
    return value || "#8b959f";
  } catch {
    return "#8b959f";
  }
}

/**
 * Canvas dot field for the hero (adapted from the behavior of 21st's
 * Interactive Dot Grid Hero): dots near the pointer lift and brighten,
 * then spring back to rest. Rendered in the site's metallic palette.
 */
export default function HeroDotGrid() {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const pointer = { x: -9999, y: -9999 };
    let particles: Particle[] = [];
    let width = 0;
    let height = 0;
    let color = themeColor();
    let raf = 0;
    let running = false;
    let visible = true;

    function build() {
      const rect = canvas!.getBoundingClientRect();
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas!.width = Math.floor(width * dpr);
      canvas!.height = Math.floor(height * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles = [];
      for (let y = GAP / 2; y < height; y += GAP) {
        for (let x = GAP / 2; x < width; x += GAP) {
          particles.push({ ox: x, oy: y, x, y, vx: 0, vy: 0 });
        }
      }
    }

    function draw(staticFrame = false) {
      ctx!.clearRect(0, 0, width, height);
      for (const p of particles) {
        if (!staticFrame) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const dist = Math.hypot(dx, dy);
          if (dist < RADIUS && dist > 0.01) {
            const force = ((RADIUS - dist) / RADIUS) * STRENGTH;
            p.vx += (dx / dist) * force;
            p.vy += (dy / dist) * force;
          }
          p.vx += (p.ox - p.x) * SPRING;
          p.vy += (p.oy - p.y) * SPRING;
          p.vx *= DAMPING;
          p.vy *= DAMPING;
          p.x += p.vx;
          p.y += p.vy;
        }
        const dx = p.x - pointer.x;
        const dy = p.y - pointer.y;
        const dist = Math.hypot(dx, dy);
        const prox = staticFrame
          ? 0
          : Math.max(0, 1 - dist / RADIUS);
        const fade = 0.35 + 0.65 * (p.oy / Math.max(1, height));
        ctx!.globalAlpha = (0.22 + prox * 0.65) * fade;
        ctx!.fillStyle = color;
        ctx!.beginPath();
        ctx!.arc(p.x, p.y, 1.1 + prox * 2.1, 0, Math.PI * 2);
        ctx!.fill();
      }
      ctx!.globalAlpha = 1;
    }

    function loop() {
      if (!running) return;
      draw();
      raf = window.requestAnimationFrame(loop);
    }

    function start() {
      if (running || reduced || !visible) return;
      running = true;
      raf = window.requestAnimationFrame(loop);
    }

    function stop() {
      running = false;
      window.cancelAnimationFrame(raf);
    }

    function onPointerMove(event: PointerEvent) {
      const rect = canvas!.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
    }

    function onPointerLeave() {
      pointer.x = -9999;
      pointer.y = -9999;
    }

    function onResize() {
      build();
      if (reduced) draw(true);
    }

    const themeObserver = new MutationObserver(() => {
      color = themeColor();
      if (reduced) draw(true);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const visibility = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible) start();
        else stop();
      },
      { threshold: 0.02 }
    );
    visibility.observe(canvas);

    build();
    if (reduced) {
      draw(true);
    } else {
      window.addEventListener("pointermove", onPointerMove, {
        passive: true,
      });
      window.addEventListener("pointerleave", onPointerLeave);
      window.addEventListener("resize", onResize);
      start();
    }

    return () => {
      stop();
      themeObserver.disconnect();
      visibility.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return <canvas ref={canvasRef} className="hero-dot-grid" aria-hidden="true" />;
}
