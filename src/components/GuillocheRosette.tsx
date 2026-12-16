import React from "react";

// The curves. An airy spiral r(θ) = 110 + 55·sin 7θ·cos 3θ, turned `lines`
// times through one petal, circled by a two-strand rope r(θ) = 170 + 4·sin 28θ.
// Each curve is built once and reused. Adapted from 21st's GuillocheRosette,
// with Tailwind/clsx removed; styling lives in titanium.css (.mn-gl-*).
function polar(r: (t: number) => number, steps = 540) {
  let d = "";
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const v = r(t);
    d += `${i ? "L" : "M"}${(v * Math.cos(t)).toFixed(1)} ${(v * Math.sin(t)).toFixed(1)}`;
  }
  return d + "Z";
}
const SPIRAL = polar((t) => 110 + 55 * Math.sin(7 * t) * Math.cos(3 * t));
const ROPE = polar((t) => 170 + 4 * Math.sin(28 * t), 720);

export interface GuillocheRosetteProps {
  /** How many times the spiral is drawn around the centre. */
  lines?: number;
  /** Short sparks of light that travel along the rope and two spiral lines. */
  sparks?: boolean;
  /** Seconds for a spark to run along the rope once. */
  speed?: number;
  /** Line colour. Defaults to the text colour. */
  color?: string;
  /** Spark glow colour. Defaults to the warm accent. */
  accent?: string;
  /** Line strength: 1 is the quiet, engraved default; 2 is twice as strong. */
  intensity?: number;
  className?: string;
}

/**
 * An engraved spiral rosette with its rope, in one quiet colour. Instead of
 * turning, it is lit: sparks travel along its lines.
 */
export default function GuillocheRosette({
  lines = 10,
  sparks = true,
  speed = 14,
  color,
  accent,
  intensity = 1,
  className = "",
}: GuillocheRosetteProps) {
  const id = "mn-gl-" + React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const count = Math.max(1, Math.round(lines));
  const turn = (k: number) => `rotate(${((k * 360) / 7 / count).toFixed(3)})`;
  const k = Math.max(0, intensity);
  const vars = {
    color: color ?? "var(--text)",
    "--mn-gl-accent": accent ?? "var(--warm)",
    "--mn-gl-speed": `${speed}s`,
  } as React.CSSProperties;

  return (
    <svg
      viewBox="-180 -180 360 360"
      fill="none"
      aria-hidden="true"
      className={`mn-gl-rosette ${className}`.trim()}
      style={vars}
    >
      <defs>
        <path id={`${id}-s`} d={SPIRAL} />
        <path id={`${id}-r`} d={ROPE} />
      </defs>
      <g className="mn-gl-in">
        <g
          stroke="currentColor"
          strokeOpacity={Math.min(1, 0.07 * k)}
          strokeWidth="0.8"
        >
          {Array.from({ length: count }, (_, i) => (
            <use
              key={i}
              href={`#${id}-s`}
              transform={turn(i)}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>
        <g
          stroke="currentColor"
          strokeOpacity={Math.min(1, 0.13 * k)}
          strokeWidth="0.9"
        >
          <use href={`#${id}-r`} vectorEffect="non-scaling-stroke" />
          <use
            href={`#${id}-r`}
            transform={`rotate(${(360 / 28 / 2).toFixed(3)})`}
            vectorEffect="non-scaling-stroke"
          />
        </g>
        {sparks && (
          <g stroke="currentColor" strokeWidth="0.55" strokeLinecap="round">
            <path d={ROPE} pathLength={100} className="mn-gl-run" />
            <path
              d={SPIRAL}
              pathLength={100}
              transform={turn(Math.min(2, count - 1))}
              className="mn-gl-run mn-gl-slow"
              style={{ animationDelay: `${(-9 * speed) / 14}s` }}
            />
            <path
              d={SPIRAL}
              pathLength={100}
              transform={turn(Math.min(7, count - 1))}
              className="mn-gl-run mn-gl-slow"
              style={{ animationDelay: `${(-22 * speed) / 14}s` }}
            />
          </g>
        )}
      </g>
    </svg>
  );
}
