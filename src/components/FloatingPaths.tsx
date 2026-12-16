import type { CSSProperties } from "react";

type PathSpec = {
  id: number;
  d: string;
  width: number;
  opacity: number;
  duration: string;
  delay: string;
};

/**
 * Flowing curve field adapted from 21st's FloatingPathsBackground.
 * The original animates with framer-motion; here the same motion is done
 * with a CSS dash-offset loop so the bundle stays dependency-free.
 */
export default function FloatingPaths({
  position = 1,
}: {
  position?: number;
}) {
  const paths: PathSpec[] = Array.from({ length: 36 }, (_, i) => ({
    id: i,
    d: `M-${380 - i * 5 * position} -${189 + i * 6}C-${
      380 - i * 5 * position
    } -${189 + i * 6} -${312 - i * 5 * position} ${216 - i * 6} ${
      152 - i * 5 * position
    } ${343 - i * 6}C${616 - i * 5 * position} ${470 - i * 6} ${
      684 - i * 5 * position
    } ${875 - i * 6} ${684 - i * 5 * position} ${875 - i * 6}`,
    width: 0.22 + i * 0.012,
    opacity: Math.min(0.4, 0.05 + i * 0.012),
    duration: `${20 + ((i * 37) % 10)}s`,
    delay: `${-((i * 13) % 20)}s`,
  }));

  return (
    <div className="floating-paths" aria-hidden="true">
      <svg
        className="floating-paths-svg"
        viewBox="0 0 696 316"
        preserveAspectRatio="xMidYMid meet"
        fill="none"
      >
        {paths.map((path) => (
          <path
            key={path.id}
            d={path.d}
            className="floating-path"
            stroke="currentColor"
            strokeWidth={path.width}
            strokeOpacity={path.opacity}
            pathLength={100}
            style={
              {
                animationDuration: path.duration,
                animationDelay: path.delay,
              } as React.CSSProperties
            }
          />
        ))}
      </svg>
    </div>
  );
}
