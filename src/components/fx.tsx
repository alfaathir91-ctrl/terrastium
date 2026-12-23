import React from "react";

/**
 * Small motion primitives used across the landing page, login and studio.
 * They follow patterns listed on 21st.dev (text reveal, number ticker, border
 * beam, spotlight card, sliding tabs) but are plain React + CSS, so the
 * project needs no Tailwind or animation dependency. Styles: styles/motion.css.
 */

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Headline that rises into place word by word. */
export function SplitText({
  text,
  className = "",
  start = 0,
}: {
  text: string;
  className?: string;
  /** Position of the first word in a longer sequence. */
  start?: number;
}) {
  const words = text.split(" ");
  return (
    <span className={`split-text ${className}`.trim()}>
      {words.map((word, i) => (
        // The space stays outside the animated box so lines wrap normally.
        <React.Fragment key={`${text}-${i}`}>
          <span className="split-word">
            <span style={{ "--w": start + i } as React.CSSProperties}>
              {word}
            </span>
          </span>
          {i < words.length - 1 ? " " : ""}
        </React.Fragment>
      ))}
    </span>
  );
}

/** Caption whose words light up one after another, like burned-in karaoke. */
export function KaraokeText({ text }: { text: string }) {
  return (
    <>
      {text.split(" ").map((word, i) => (
        <React.Fragment key={`${text}-${i}`}>
          {i > 0 ? " " : ""}
          <span
            className="karaoke-word"
            style={{ "--w": i } as React.CSSProperties}
          >
            {word}
          </span>
        </React.Fragment>
      ))}
    </>
  );
}

/** Counts from the previous value to the new one. */
export function NumberTicker({ value }: { value: number }) {
  const [shown, setShown] = React.useState(() =>
    prefersReducedMotion() ? value : 0
  );
  const shownRef = React.useRef(shown);

  React.useEffect(() => {
    const from = shownRef.current;
    if (from === value) return;
    const commit = (next: number) => {
      shownRef.current = next;
      setShown(next);
    };
    // Frames do not run in a background tab; show the real number there.
    if (prefersReducedMotion() || document.hidden) {
      commit(value);
      return;
    }
    const startedAt = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startedAt) / 900));
      const eased = 1 - Math.pow(1 - progress, 4);
      commit(progress === 1 ? value : Math.round(from + (value - from) * eased));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [value]);

  return <span className="number-ticker">{shown}</span>;
}

/** Light travelling around the edge of a positioned parent. */
export function BorderBeam({ className = "" }: { className?: string }) {
  return <span className={`border-beam ${className}`.trim()} aria-hidden="true" />;
}

/**
 * Publishes the active child's box as CSS variables on the container, so one
 * highlight can slide between tabs or menu items.
 */
export function useSlidingIndicator<T extends HTMLElement>(
  activeSelector: string,
  activeKey: string
) {
  const ref = React.useRef<T | null>(null);

  React.useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    const place = () => {
      const active = container.querySelector<HTMLElement>(activeSelector);
      container.dataset.indicator = active?.offsetWidth ? "on" : "off";
      if (!active?.offsetWidth) return;
      container.style.setProperty("--ind-x", `${active.offsetLeft}px`);
      container.style.setProperty("--ind-y", `${active.offsetTop}px`);
      container.style.setProperty("--ind-w", `${active.offsetWidth}px`);
      container.style.setProperty("--ind-h", `${active.offsetHeight}px`);
    };
    place();
    // Slide only between items; the first placement must not grow from zero.
    const frame = window.requestAnimationFrame(() => {
      container.dataset.indicatorReady = "true";
    });
    const observer = new ResizeObserver(place);
    observer.observe(container);
    for (const child of Array.from(container.children)) observer.observe(child);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [activeSelector, activeKey]);

  return ref;
}

const GLOW_TARGETS =
  ".bento-card, .pricing-card, .faq-item, .overview-stat, .overview-start, .clip-card, .settings-card, .dropzone, .login-card";

/** One delegated listener that feeds the pointer position to spotlight cards. */
export function usePointerGlow() {
  React.useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches) return;
    let frame = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      frame = 0;
      const card = (last?.target as Element | null)?.closest?.<HTMLElement>(
        GLOW_TARGETS
      );
      if (!card || !last) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--glow-x", `${last.clientX - rect.left}px`);
      card.style.setProperty("--glow-y", `${last.clientY - rect.top}px`);
    };
    const onMove = (event: PointerEvent) => {
      last = event;
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      window.cancelAnimationFrame(frame);
    };
  }, []);
}

/** Pauses a looping scene while it is off screen. */
export function useInView<T extends HTMLElement>() {
  const ref = React.useRef<T | null>(null);
  const [inView, setInView] = React.useState(false);
  React.useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => setInView(entries[entries.length - 1].isIntersecting),
      { threshold: 0.05 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, inView };
}

/** Speech-like bar height (12-100) that is stable between renders. */
export function waveHeight(i: number): number {
  const phrase = Math.abs(Math.sin(i * 0.19) * Math.cos(i * 0.053 + 0.6));
  const detail = Math.abs(Math.sin(i * 1.73 + 0.4));
  return Math.round(12 + 88 * (0.3 + 0.7 * phrase) * (0.3 + 0.7 * detail));
}
