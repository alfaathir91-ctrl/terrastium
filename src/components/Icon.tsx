import type { ReactNode } from "react";

export type IconName =
  | "arrow"
  | "arrow-up-right"
  | "captions"
  | "check"
  | "chevron-down"
  | "clock"
  | "close"
  | "download"
  | "film"
  | "globe"
  | "layers"
  | "menu"
  | "moon"
  | "pause"
  | "play"
  | "plus"
  | "rotate-ccw"
  | "scissors"
  | "settings"
  | "shield"
  | "sparkles"
  | "sun"
  | "upload"
  | "volume"
  | "volume-off"
  | "wand"
  | "waveform"
  | "youtube";

const paths: Record<IconName, ReactNode> = {
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  "arrow-up-right": <path d="M7 17 17 7M8 7h9v9" />,
  captions: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M7 10h3m4 0h3M7 14h6m3 0h1" />
    </>
  ),
  check: <path d="m5 12.5 4.2 4.2L19 7" />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  download: (
    <>
      <path d="M12 4v11m0 0 4-4m-4 4-4-4" />
      <path d="M5 19h14" />
    </>
  ),
  film: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="M8 4.5v15m8-15v15M3.5 9h4.5m8 0h4.5M3.5 15h4.5m8 0h4.5" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.2 2.4 3.3 5.3 3.3 8.5S14.2 18.1 12 20.5c-2.2-2.4-3.3-5.3-3.3-8.5S9.8 5.9 12 3.5Z" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3.5 8.5 4.7L12 13 3.5 8.2 12 3.5Z" />
      <path d="m4.2 12.3 7.8 4.3 7.8-4.3M4.2 16.2l7.8 4.3 7.8-4.3" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  moon: <path d="M20 14.2A8.5 8.5 0 0 1 9.8 4a8.6 8.6 0 1 0 10.2 10.2Z" />,
  pause: <path d="M9 5v14M15 5v14" />,
  play: <path d="m9 7 8 5-8 5V7Z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  "rotate-ccw": (
    <>
      <path d="M4 10a8 8 0 1 1 2.3 5.7" />
      <path d="M4 5v5h5" />
    </>
  ),
  scissors: (
    <>
      <circle cx="7" cy="7" r="2.6" />
      <circle cx="7" cy="17" r="2.6" />
      <path d="m9.2 8.7 10 8.1M9.2 15.3l10-8.1" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.1.34.3.68.6 1 .3.3.7.4 1.1.4H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51.6Z" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.5 19 6v5.5c0 4.2-2.5 7.3-7 9-4.5-1.7-7-4.8-7-9V6l7-2.5Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  sparkles: (
    <>
      <path d="m12 3 1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3Z" />
      <path d="m18.5 14 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />
      <path d="m5 14 .8 2.2 2.2.8-2.2.8L5 20l-.8-2.2L2 17l2.2-.8L5 14Z" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5 7 7m10 10 1.5 1.5M18.5 5.5 17 7M7 17l-1.5 1.5" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
      <path d="M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15" />
    </>
  ),
  volume: (
    <>
      <path d="M4.5 9.5v5h3l4 3.2V6.3l-4 3.2h-3Z" />
      <path d="M15.5 9.2a4 4 0 0 1 0 5.6M18 7a7.5 7.5 0 0 1 0 10" />
    </>
  ),
  "volume-off": (
    <>
      <path d="M4.5 9.5v5h3l4 3.2V6.3l-4 3.2h-3Z" />
      <path d="m16 9.5 5 5m0-5-5 5" />
    </>
  ),
  wand: (
    <>
      <path d="m4 20 11.5-11.5M14 4.5l1-2 1 2 2 1-2 1-1 2-1-2-2-1 2-1ZM19.5 11l.7-1.5.8 1.5 1.5.8-1.5.7-.8 1.5-.7-1.5-1.5-.7 1.5-.8Z" />
    </>
  ),
  waveform: <path d="M3 12h2m2-4v8m3-11v14m3-10v6m3-9v12m3-7v2" />,
  youtube: (
    <>
      <rect x="2.5" y="5.5" width="19" height="13" rx="4" />
      <path d="m10.5 9.5 5 2.5-5 2.5v-5Z" />
    </>
  ),
};

type Props = {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
};

export default function Icon({
  name,
  size = 18,
  strokeWidth = 1.7,
  className,
}: Props) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
