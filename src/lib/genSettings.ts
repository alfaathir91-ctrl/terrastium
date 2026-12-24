import { CAPTION_STYLES, type CaptionStyle } from "./exportVideo";

export type GenSettings = {
  clipCount: number;
  aspect: "9:16" | "1:1" | "16:9";
  style: CaptionStyle;
  focus: string;
};

export const CLIP_COUNTS = [5, 10, 15, 20, 25];
export const ASPECTS: GenSettings["aspect"][] = ["9:16", "1:1", "16:9"];

const KEY = "terrastium-gen-settings";
const DEFAULTS: GenSettings = {
  clipCount: 5,
  aspect: "9:16",
  style: "hormozi",
  focus: "",
};

/** Clip settings chosen last time, on the landing page or in the studio. */
export function loadGenSettings(): GenSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<GenSettings>;
    return {
      clipCount: CLIP_COUNTS.includes(Number(parsed.clipCount))
        ? Number(parsed.clipCount)
        : DEFAULTS.clipCount,
      aspect: ASPECTS.includes(parsed.aspect as GenSettings["aspect"])
        ? (parsed.aspect as GenSettings["aspect"])
        : DEFAULTS.aspect,
      style: CAPTION_STYLES.includes(parsed.style as CaptionStyle)
        ? (parsed.style as CaptionStyle)
        : DEFAULTS.style,
      focus:
        typeof parsed.focus === "string" ? parsed.focus.slice(0, 120) : "",
    };
  } catch {
    return DEFAULTS;
  }
}

export function saveGenSettings(settings: GenSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable; settings still apply for this session.
  }
}
