export type Cue = { start: number; end: number; text: string };
export type WordCue = { start: number; end: number; text: string };

export type CaptionStyle =
  | "clean"
  | "bold"
  | "box"
  | "karaoke"
  | "hormozi"
  | "mrbeast"
  | "podcast"
  | "tiktok"
  | "highlight"
  | "minimal"
  | "cinematic";

export type CaptionAnimation =
  | "none"
  | "pop"
  | "bounce"
  | "slide-up"
  | "slide-down"
  | "fade"
  | "scale"
  | "shake"
  | "typewriter";

export type EmojiMode = "none" | "auto" | "start" | "end" | "both";

export interface CaptionOptions {
  style: CaptionStyle;
  animation: CaptionAnimation;
  emojiMode: EmojiMode;
  fontSize: number;           // base font size
  fontWeight: number;         // 400-900
  fontFamily: string;
  color: string;              // main text color
  accentColor: string;        // highlight/active word color
  strokeColor: string;        // outline color
  strokeWidth: number;        // outline width
  shadow: boolean;            // drop shadow
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  glow: boolean;              // glow effect
  glowColor: string;
  wordBox: boolean;           // background box per word
  wordBoxColor: string;       // box color
  wordBoxPadding: number;
  wordBoxRadius: number;
  highlightKeywords: boolean;
  highlightColor: string;
  uppercase: boolean;
  letterSpacing: number;
  lineHeight: number;
  maxLines: number;
  yPosition: number;          // 0-1 (top to bottom)
  xPosition: number;          // 0-1 (left to right)
}

type Segment = { start: number; end: number; text: string };

import type {
  EditorDoc,
  CaptionStyle as EditorCaptionStyle,
  Framing,
  Effects,
} from "./editor";
import { DEFAULT_FRAMING } from "./editor";

export type ExportOptions = {
  sourceUrl: string;
  /** Separate audio stream (e.g. YouTube adaptive audio) mixed into the export. */
  audioUrl?: string;
  kind: "audio" | "video";
  start: number;
  end: number;
  cues: Cue[];
  wordCues?: WordCue[];
  style: CaptionStyle;
  captionOptions?: Partial<CaptionOptions>;
  title?: string;
  keywords?: string[];
  width?: number;
  height?: number;
  fps?: number;
  detectFaces?: boolean;
  offsetX?: number; // -1 (left) to 1 (right), 0 = center
  offsetY?: number; // -1 (top) to 1 (bottom), 0 = center
  /** Full supoclip-style editor document. Overrides style/framing/effects when set. */
  editorDoc?: EditorDoc;
  aspectRatio?: "9:16" | "1:1" | "16:9";
  onProgress?: (pct: number) => void;
  onCanvas?: (canvas: HTMLCanvasElement) => void;
  onFace?: (found: boolean, x: number, y: number) => void;
  signal?: AbortSignal;
};

const MAX_CUE_CHARS = 42;
const MAX_EXPORT_SECONDS = 120;

const DEFAULT_CAPTION_OPTIONS: Record<CaptionStyle, CaptionOptions> = {
  clean: {
    style: "clean",
    animation: "none",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 600,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffd60a",
    strokeColor: "#000000",
    strokeWidth: 4,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.7)",
    shadowBlur: 6,
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#ffd60a",
    wordBox: false,
    wordBoxColor: "#ffd60a",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#ffd60a",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.3,
    maxLines: 2,
    yPosition: 0.82,
    xPosition: 0.5,
  },
  bold: {
    style: "bold",
    animation: "none",
    emojiMode: "none",
    fontSize: 50,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffd60a",
    strokeColor: "#000000",
    strokeWidth: 8,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.8)",
    shadowBlur: 8,
    shadowOffsetX: 3,
    shadowOffsetY: 3,
    glow: false,
    glowColor: "#ffd60a",
    wordBox: false,
    wordBoxColor: "#ffd60a",
    wordBoxPadding: 10,
    wordBoxRadius: 10,
    highlightKeywords: true,
    highlightColor: "#ffd60a",
    uppercase: true,
    letterSpacing: 1,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
  },
  box: {
    style: "box",
    animation: "pop",
    emojiMode: "auto",
    fontSize: 42,
    fontWeight: 700,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffd60a",
    strokeColor: "#000000",
    strokeWidth: 2,
    shadow: false,
    shadowColor: "rgba(0,0,0,0.5)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    glow: false,
    glowColor: "#ffd60a",
    wordBox: true,
    wordBoxColor: "#1a1d2e",
    wordBoxPadding: 12,
    wordBoxRadius: 12,
    highlightKeywords: true,
    highlightColor: "#ff6b35",
    uppercase: false,
    letterSpacing: 0.5,
    lineHeight: 1.4,
    maxLines: 3,
    yPosition: 0.78,
    xPosition: 0.5,
  },
  karaoke: {
    style: "karaoke",
    animation: "none",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 700,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#00ff88",
    strokeColor: "#000000",
    strokeWidth: 6,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.7)",
    shadowBlur: 6,
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    glow: true,
    glowColor: "#00ff88",
    wordBox: false,
    wordBoxColor: "#00ff88",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#00ff88",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.3,
    maxLines: 2,
    yPosition: 0.82,
    xPosition: 0.5,
  },
  hormozi: {
    style: "hormozi",
    animation: "pop",
    emojiMode: "start",
    fontSize: 54,
    fontWeight: 900,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffd60a",
    strokeColor: "#000000",
    strokeWidth: 6,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.9)",
    shadowBlur: 10,
    shadowOffsetX: 4,
    shadowOffsetY: 4,
    glow: false,
    glowColor: "#ffd60a",
    wordBox: true,
    wordBoxColor: "#ffd60a",
    wordBoxPadding: 14,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#ffd60a",
    uppercase: true,
    letterSpacing: 1,
    lineHeight: 1.2,
    maxLines: 2,
    yPosition: 0.75,
    xPosition: 0.5,
  },
  mrbeast: {
    style: "mrbeast",
    animation: "bounce",
    emojiMode: "both",
    fontSize: 48,
    fontWeight: 800,
    fontFamily: '"Fredoka One", system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ff3366",
    strokeColor: "#000000",
    strokeWidth: 8,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.8)",
    shadowBlur: 12,
    shadowOffsetX: 4,
    shadowOffsetY: 4,
    glow: true,
    glowColor: "#ff3366",
    wordBox: true,
    wordBoxColor: "#ff3366",
    wordBoxPadding: 12,
    wordBoxRadius: 16,
    highlightKeywords: true,
    highlightColor: "#00ffcc",
    uppercase: true,
    letterSpacing: 1.5,
    lineHeight: 1.25,
    maxLines: 3,
    yPosition: 0.78,
    xPosition: 0.5,
  },
  podcast: {
    style: "podcast",
    animation: "fade",
    emojiMode: "none",
    fontSize: 40,
    fontWeight: 500,
    fontFamily: '"Georgia", serif',
    color: "#f5f5f0",
    accentColor: "#d4a843",
    strokeColor: "#1a1a1a",
    strokeWidth: 3,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.6)",
    shadowBlur: 8,
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#d4a843",
    wordBox: false,
    wordBoxColor: "#d4a843",
    wordBoxPadding: 8,
    wordBoxRadius: 6,
    highlightKeywords: true,
    highlightColor: "#d4a843",
    uppercase: false,
    letterSpacing: 0.5,
    lineHeight: 1.5,
    maxLines: 3,
    yPosition: 0.85,
    xPosition: 0.5,
  },
  tiktok: {
    style: "tiktok",
    animation: "scale",
    emojiMode: "auto",
    fontSize: 44,
    fontWeight: 700,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#00f2ea",
    strokeColor: "#000000",
    strokeWidth: 4,
    shadow: false,
    shadowColor: "rgba(0,0,0,0.5)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    glow: true,
    glowColor: "#00f2ea",
    wordBox: false,
    wordBoxColor: "#00f2ea",
    wordBoxPadding: 10,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#ff006e",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.35,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
  },
  highlight: {
    style: "highlight",
    animation: "slide-up",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 700,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#7c5cff",
    strokeColor: "#000000",
    strokeWidth: 5,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.7)",
    shadowBlur: 8,
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#7c5cff",
    wordBox: true,
    wordBoxColor: "#7c5cff",
    wordBoxPadding: 10,
    wordBoxRadius: 10,
    highlightKeywords: true,
    highlightColor: "#ffd60a",
    uppercase: false,
    letterSpacing: 0.5,
    lineHeight: 1.3,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
  },
  minimal: {
    style: "minimal",
    animation: "fade",
    emojiMode: "none",
    fontSize: 38,
    fontWeight: 400,
    fontFamily: '"Inter", system-ui, "Segoe UI", Arial, sans-serif',
    color: "#e8e8e8",
    accentColor: "#ffffff",
    strokeColor: "#000000",
    strokeWidth: 1,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.4)",
    shadowBlur: 3,
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    glow: false,
    glowColor: "#ffffff",
    wordBox: false,
    wordBoxColor: "#ffffff",
    wordBoxPadding: 6,
    wordBoxRadius: 6,
    highlightKeywords: false,
    highlightColor: "#ffffff",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.5,
    maxLines: 2,
    yPosition: 0.88,
    xPosition: 0.5,
  },
  cinematic: {
    style: "cinematic",
    animation: "slide-up",
    emojiMode: "none",
    fontSize: 52,
    fontWeight: 300,
    fontFamily: '"Playfair Display", Georgia, serif',
    color: "#fafafa",
    accentColor: "#e8c547",
    strokeColor: "#0a0a0a",
    strokeWidth: 2,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.8)",
    shadowBlur: 15,
    shadowOffsetX: 0,
    shadowOffsetY: 5,
    glow: false,
    glowColor: "#e8c547",
    wordBox: false,
    wordBoxColor: "#e8c547",
    wordBoxPadding: 8,
    wordBoxRadius: 6,
    highlightKeywords: true,
    highlightColor: "#e8c547",
    uppercase: false,
    letterSpacing: 2,
    lineHeight: 1.4,
    maxLines: 2,
    yPosition: 0.72,
    xPosition: 0.5,
  },
};

function getCaptionOptions(style: CaptionStyle, custom?: Partial<CaptionOptions>): CaptionOptions {
  const base = DEFAULT_CAPTION_OPTIONS[style] || DEFAULT_CAPTION_OPTIONS.clean;
  return { ...base, ...custom };
}

export function buildCues(
  segments: Segment[],
  clipStart: number,
  clipEnd: number
): Cue[] {
  const cues: Cue[] = [];

  for (const segment of segments) {
    const start = Math.max(segment.start, clipStart);
    const end = Math.min(segment.end, clipEnd);
    if (end - start < 0.2) continue;

    const text = segment.text.replace(/\s+/g, " ").trim();
    if (!text) continue;

    const chunks: string[] = [];
    let current = "";
    for (const word of text.split(" ")) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length > MAX_CUE_CHARS && current) {
        chunks.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) chunks.push(current);

    const totalChars = chunks.reduce((n, chunk) => n + chunk.length, 0) || 1;
    const duration = end - start;
    let cursor = start;
    for (const chunk of chunks) {
      const share = (chunk.length / totalChars) * duration;
      cues.push({ start: cursor, end: cursor + share, text: chunk });
      cursor += share;
    }
  }

  return cues;
}

export function buildWordCues(
  segments: Segment[],
  clipStart: number,
  clipEnd: number
): WordCue[] {
  const cues: WordCue[] = [];

  for (const segment of segments) {
    const start = Math.max(segment.start, clipStart);
    const end = Math.min(segment.end, clipEnd);
    if (end - start < 0.2) continue;

    const words = segment.text.replace(/\s+/g, " ").trim().split(/\s+/);
    if (!words.length) continue;

    const duration = end - start;
    let cursor = start;
    for (const word of words) {
      const clean = word.replace(/[.,!?;:]$/, "").trim();
      if (!clean) continue;
      const share = (clean.length / segment.text.replace(/\s+/g, " ").trim().length) * duration;
      cues.push({ start: cursor, end: cursor + share, text: clean });
      cursor += share;
    }
  }

  return cues;
}

export function canExportVideo() {
  if (typeof window === "undefined") return false;
  return (
    typeof window.MediaRecorder !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function"
  );
}

function pickVideoMime(hasAudio: boolean) {
  const candidates = hasAudio
    ? [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
        "video/mp4",
      ]
    : [
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
        "video/mp4",
      ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return "";
}

function waitForMetadata(media: HTMLMediaElement) {
  return new Promise<void>((resolve, reject) => {
    let timer = 0;
    const done = () => {
      window.clearTimeout(timer);
      media.removeEventListener("loadedmetadata", done);
      media.removeEventListener("error", fail);
      resolve();
    };
    const fail = () => {
      window.clearTimeout(timer);
      media.removeEventListener("loadedmetadata", done);
      media.removeEventListener("error", fail);
      reject(new Error("LOAD_FAILED"));
    };
    media.addEventListener("loadedmetadata", done);
    media.addEventListener("error", fail);
    timer = window.setTimeout(fail, 15000);
  });
}

function seekTo(media: HTMLMediaElement, time: number) {
  if (Math.abs(media.currentTime - time) < 0.05) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      media.removeEventListener("seeked", done);
      resolve();
    };
    const timer = window.setTimeout(done, 2500);
    media.addEventListener("seeked", done);
    media.currentTime = time;
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
) {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

type FaceBox = { x: number; y: number; w: number; h: number };

async function detectFacesInFrame(
  video: HTMLVideoElement
): Promise<FaceBox | null> {
  const detector = (window as any).FaceDetector;
  if (!detector) return null;
  try {
    const fd = new detector({ fastMode: true });
    const faces = await fd.detect(video);
    if (!faces || faces.length === 0) return null;
    let best = faces[0];
    for (const f of faces) {
      const area = f.boundingBox.width * f.boundingBox.height;
      const bestArea = best.boundingBox.width * best.boundingBox.height;
      if (area > bestArea) best = f;
    }
    const { x, y, width: fw, height: fh } = best.boundingBox;
    return { x, y, w: fw, h: fh };
  } catch {
    return null;
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  media: HTMLVideoElement,
  width: number,
  height: number,
  face: FaceBox | null,
  offsetX: number,
  offsetY: number,
  framing?: Framing
) {
  const vw = media.videoWidth;
  const vh = media.videoHeight;
  if (!vw || !vh) return;

  const fr = framing ?? DEFAULT_FRAMING;
  const { sx, sy, sw, sh, tw, th } = computeFramedCrop(
    vw, vh, width, height, fr, face, offsetX, offsetY
  );
  ctx.drawImage(media, sx, sy, sw, sh, 0, 0, tw, th);

  if (tw < width || th < height) {
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(media, sx, sy, sw, sh, (width - tw) / 2, (height - th) / 2, tw, th);
  }
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number
) {
  const hue = (time * 14) % 360;
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, `hsl(${hue}, 65%, 24%)`);
  gradient.addColorStop(1, `hsl(${(hue + 70) % 360}, 70%, 10%)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  ctx.globalAlpha = 0.18;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(width * 0.75, height * 0.3, width * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function applyEffects(ctx: CanvasRenderingContext2D, effects: Effects) {
  const b = clamp(effects.brightness, 0, 2) * 100;
  const c = clamp(effects.contrast, 0, 2) * 100;
  const s = clamp(effects.saturation, 0, 2) * 100;
  const bl = clamp(effects.blur, 0, 20);
  const h = clamp(effects.hue, 0, 360);
  ctx.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%) blur(${bl}px) hue-rotate(${h}deg)`;
}

function computeFramedCrop(
  vw: number,
  vh: number,
  width: number,
  height: number,
  framing: Framing,
  face: FaceBox | null,
  offsetX: number,
  offsetY: number
) {
  const { aspect, fit, zoom, x: offX, y: offY } = framing;

  let tw = width;
  let th = height;
  if (aspect === "vertical") {
    tw = width;
    th = height;
  } else if (aspect === "square") {
    tw = Math.min(width, height);
    th = tw;
  } else {
    tw = width;
    th = Math.round(width * (9 / 16));
    if (th > height) th = height;
  }

  let scale: number;
  if (fit === "cover") {
    scale = Math.max(tw / vw, th / vh);
  } else if (fit === "contain") {
    scale = Math.min(tw / vw, th / vh);
  } else {
    scale = Math.max(tw / vw, th / vh);
  }
  scale *= clamp(zoom, 0.5, 2);

  const sw = tw / scale;
  const sh = th / scale;

  let cx = vw / 2;
  let cy = vh / 2;
  if (face) {
    cx = face.x + face.w / 2;
    cy = face.y + face.h / 2;
  }
  cx += offX * sw * 0.5;
  cy += offY * sh * 0.5;

  const sx = clamp(cx - sw / 2, 0, Math.max(0, vw - sw));
  const sy = clamp(cy - sh / 2, 0, Math.max(0, vh - sh));
  return { sx, sy, sw, sh, tw, th, scale };
}

function isKeyword(word: string, keywords: string[] | undefined) {
  if (!keywords || !keywords.length) return false;
  const clean = word.toLowerCase().replace(/[.,!?;:]$/, "");
  return keywords.some((k) => k.toLowerCase() === clean);
}

const EMOJI_MAP: Record<string, string[]> = {
  amazing: ["🤯", "😱", "🔥"],
  crazy: ["🤯", "😱"],
  incredible: ["🤯", "😱"],
  insane: ["🤯", "🔥"],
  wow: ["😲", "🤯"],
  awesome: ["😎", "🔥"],
  great: ["👍", "✨"],
  good: ["👍", "✅"],
  bad: ["👎", "😞"],
  sad: ["😢", "😭"],
  happy: ["😊", "😄", "🎉"],
  love: ["❤️", "😍", "🥰"],
  angry: ["😡", "🤬"],
  scared: ["😨", "😱"],
  funny: ["😂", "🤣", "😆"],
  laugh: ["😂", "🤣"],
  money: ["💰", "💵", "🤑"],
  rich: ["💰", "🤑"],
  success: ["🏆", "✨", "🎉"],
  win: ["🏆", "🥇", "🎉"],
  fail: ["😅", "🙈", "💀"],
  mistake: ["😅", "🙈"],
  tip: ["💡", "🧠", "✨"],
  secret: ["🤫", "🤐", "🔒"],
  hack: ["⚡", "💡", "🛠️"],
  trick: ["🎩", "✨", "💡"],
  pro: ["🏆", "💪", "⭐"],
  expert: ["🧠", "🎓", "⭐"],
  beginner: ["🌱", "👶", "📚"],
  easy: ["✅", "👌", "😎"],
  hard: ["💪", "😤", "🔥"],
  important: ["⚠️", "🔴", "💡"],
  warning: ["⚠️", "🚨", "⛔"],
  note: ["📝", "💡", "✏️"],
  remember: ["🧠", "📌", "💭"],
  question: ["❓", "🤔", "💭"],
  answer: ["💡", "✅", "🎯"],
  idea: ["💡", "🧠", "✨"],
  think: ["🤔", "💭", "🧠"],
  know: ["🧠", "✅", "💡"],
  learn: ["📚", "🧠", "📖"],
  understand: ["💡", "🧠", "✅"],
  listen: ["👂", "🎧", "🤫"],
  watch: ["👀", "👁️", "📺"],
  look: ["👀", "👁️"],
  see: ["👁️", "👀"],
  hear: ["👂", "🎧"],
  speak: ["🗣️", "💬", "🎤"],
  talk: ["💬", "🗣️"],
  say: ["💬", "🗣️"],
  tell: ["💬", "📢"],
  ask: ["❓", "🙋", "🤔"],
  need: ["🎯", "📌", "💡"],
  want: ["💭", "❤️", "✨"],
  like: ["👍", "❤️", "😊"],
  dislike: ["👎", "😞"],
  hate: ["😡", "💔"],
  best: ["🏆", "⭐", "🥇"],
  worst: ["💀", "😭", "👎"],
  top: ["🔝", "🏆", "⭐"],
  bottom: ["🔻", "📉"],
  first: ["1️⃣", "🥇", "🏁"],
  last: ["🏁", "🔚"],
  new: ["✨", "🆕", "🌟"],
  old: ["📜", "⏳", "👴"],
  fast: ["⚡", "🚀", "💨"],
  slow: ["🐌", "😴", "⏳"],
  quick: ["⚡", "🏃", "💨"],
  now: ["⏰", "🚀", "⚡"],
  today: ["📅", "☀️", "🌟"],
  tomorrow: ["📅", "🌙", "🌅"],
  yesterday: ["📅", "🌙", "🕰️"],
  time: ["⏰", "⏳", "🕰️"],
  day: ["☀️", "📅"],
  night: ["🌙", "✨", "🌃"],
  morning: ["🌅", "☀️", "🌤️"],
  evening: ["🌆", "🌙", "✨"],
  week: ["📅", "📆"],
  month: ["📅", "📆"],
  year: ["📅", "🎊", "🗓️"],
  phone: ["📱", "📞"],
  call: ["📞", "📱"],
  text: ["💬", "📱", "✉️"],
  message: ["💬", "📩", "✉️"],
  email: ["📧", "✉️", "📩"],
  video: ["🎥", "📹", "📺"],
  photo: ["📷", "📸", "🖼️"],
  picture: ["📷", "🖼️", "🎨"],
  image: ["🖼️", "📷"],
  camera: ["📷", "🎥"],
  record: ["🔴", "🎥", "⏺️"],
  play: ["▶️", "🎮", "🎬"],
  stop: ["⏹️", "⛔"],
  pause: ["⏸️", "⏯️"],
  music: ["🎵", "🎶", "🎧"],
  song: ["🎵", "🎶"],
  sound: ["🔊", "🔉", "🎵"],
  audio: ["🎧", "🔊", "🎙️"],
  mic: ["🎤", "🎙️"],
  headphone: ["🎧", "🎧"],
  speaker: ["🔊", "📢"],
  computer: ["💻", "🖥️", "💻"],
  laptop: ["💻", "💻"],
  mouse: ["🖱️", "🐭"],
  keyboard: ["⌨️", "⌨️"],
  screen: ["🖥️", "📺", "💻"],
  internet: ["🌐", "🌍", "🕸️"],
  web: ["🌐", "🕸️"],
  site: ["🌐", "🔗"],
  link: ["🔗", "🌐"],
  click: ["🖱️", "👆", "☝️"],
  tap: ["👆", "☝️", "👇"],
  swipe: ["👈", "👉", "👆", "👇"],
  scroll: ["📜", "👇", "🔽"],
  download: ["⬇️", "📥", "💾"],
  upload: ["⬆️", "📤", "☁️"],
  save: ["💾", "📁", "💽"],
  file: ["📄", "📁", "🗂️"],
  folder: ["📁", "🗂️"],
  delete: ["🗑️", "💀", "❌"],
  remove: ["🗑️", "❌", "🚮"],
  add: ["➕", "✅", "✨"],
  create: ["✨", "🎨", "🛠️"],
  make: ["🛠️", "🔨", "🎨"],
  build: ["🏗️", "🛠️", "🧱"],
  fix: ["🔧", "🛠️", "⚙️"],
  repair: ["🔧", "🛠️", "🩹"],
  break: ["💥", "💔", "🛑"],
  broken: ["💔", "🛠️", "🩹"],
  work: ["💼", "🛠️", "💪"],
  job: ["💼", "💰", "📋"],
  business: ["💼", "🏢", "📈"],
  company: ["🏢", "💼", "🤝"],
  team: ["🤝", "👥", "🏆"],
  group: ["👥", "🤝", "👨‍👩‍👧‍👦"],
  people: ["👥", "👨‍👩‍👧‍👦", "🌍"],
  person: ["👤", "🧑", "👨"],
  friend: ["👫", "🤝", "❤️"],
  family: ["👨‍👩‍👧‍👦", "❤️", "🏠"],
  home: ["🏠", "🏡", "🏘️"],
  house: ["🏠", "🏡"],
  room: ["🚪", "🛏️", "🛋️"],
  door: ["🚪", "🔑"],
  key: ["🔑", "🗝️"],
  lock: ["🔒", "🔐"],
  open: ["🔓", "🚪", "✅"],
  close: ["🔒", "🚪", "❌"],
  window: ["🪟", "🖥️"],
  light: ["💡", "🔦", "☀️"],
  dark: ["🌑", "🌙", "🕶️"],
  bright: ["☀️", "✨", "💡"],
  color: ["🎨", "🌈", "🖌️"],
  red: ["🔴", "❤️", "🌹"],
  blue: ["🔵", "💙", "🌊"],
  green: ["🟢", "💚", "🌿"],
  yellow: ["🟡", "💛", "☀️"],
  orange: ["🟠", "🧡", "🍊"],
  purple: ["🟣", "💜", "🍇"],
  pink: ["🩷", "💗", "🌸"],
  black: ["⚫", "🖤", "🌑"],
  white: ["⚪", "🤍", "☁️"],
  big: ["🐘", "🏔️", "📏"],
  small: ["🐜", "🔬", "📏"],
  huge: ["🐘", "🏔️", "🌍"],
  tiny: ["🐜", "🔍", "💧"],
  long: ["📏", "🐍", "🛣️"],
  short: ["✂️", "📏", "⚡"],
  tall: ["📏", "🏢", "🌲"],
  high: ["📈", "🏔️", "⬆️"],
  low: ["📉", "🔻", "⬇️"],
  forward: ["➡️", "🚀", "⏩"],
  back: ["⬅️", "🔙", "⏪"],
  next: ["⏭️", "➡️", "🔜"],
  previous: ["⏮️", "⬅️", "🔙"],
  start: ["🚀", "🏁", "▶️"],
  begin: ["🏁", "🌅", "📍"],
  finish: ["🏁", "✅", "🏆"],
  complete: ["✅", "🏁", "🎉"],
  done: ["✅", "🏁", "🎉"],
  ready: ["✅", "🚀", "👍"],
  go: ["🚀", "🏃", "⚡"],
  run: ["🏃", "💨", "🚀"],
  walk: ["🚶", "👟", "🐾"],
  jump: ["🦘", "⬆️", "🦋"],
  fly: ["✈️", "🕊️", "🦅"],
  swim: ["🏊", "🐠", "🌊"],
  drive: ["🚗", "🚙", "🏎️"],
  car: ["🚗", "🚙", "🏎️"],
  bus: ["🚌", "🚍"],
  train: ["🚂", "🚆", "🚄"],
  plane: ["✈️", "🛩️", "🛫"],
  boat: ["⛵", "🚤", "🛳️"],
  ship: ["🚢", "🛳️", "⛴️"],
  bike: ["🚲", "🏍️", "🛵"],
  eat: ["🍽️", "🍴", "😋"],
  food: ["🍔", "🍕", "🍜", "🥗", "🍎"],
  drink: ["🥤", "☕", "🍺", "🥛", "🧃"],
  water: ["💧", "🥛", "🌊"],
  coffee: ["☕", "🍵", "🧁"],
  tea: ["🍵", "☕", "🫖"],
  sleep: ["😴", "🛌", "💤"],
  bed: ["🛌", "🛏️", "🌙"],
  wake: ["🌅", "⏰", "😮"],
  dream: ["💭", "🌙", "✨"],
  goal: ["🎯", "🏆", "📋"],
  target: ["🎯", "🏹", "📍"],
  aim: ["🎯", "🏹", "👁️"],
  focus: ["🎯", "🔍", "👁️"],
  plan: ["📋", "🗓️", "📝"],
  strategy: ["🧠", "📋", "♟️"],
  tactic: ["⚔️", "🛡️", "🎯"],
  action: ["⚡", "🚀", "💪"],
  move: ["🏃", "📦", "🔄"],
  step: ["👣", "📏", "🪜"],
  level: ["📊", "📈", "⬆️"],
  up: ["📈", "⬆️", "🚀"],
  down: ["📉", "⬇️", "🛑"],
  grow: ["📈", "🌱", "🌳"],
  scale: ["📈", "📊", "🚀"],
  improve: ["📈", "⬆️", "✨"],
  better: ["📈", "✨", "👍"],
  optimize: ["⚙️", "🔧", "📈"],
  efficient: ["⚡", "⏱️", "🎯"],
  speed: ["⚡", "🏎️", "💨"],
  instant: ["⚡", "🪄", "✨"],
  immediate: ["⚡", "🚀", "👆"],
  urgent: ["🚨", "⚠️", "🔥"],
  asap: ["🚀", "⚡", "🏃"],
};

function getEmojiForWord(word: string): string {
  const clean = word.toLowerCase().replace(/[.,!?;:]$/, "");
  const emojis = EMOJI_MAP[clean];
  if (emojis && emojis.length > 0) {
    // Simple hash-based selection for consistency
    let hash = 0;
    for (let i = 0; i < clean.length; i++) hash = ((hash << 5) - hash + clean.charCodeAt(i)) | 0;
    return emojis[Math.abs(hash) % emojis.length];
  }
  return "";
}

function addEmojis(text: string, mode: EmojiMode): string {
  if (mode === "none") return text;
  const words = text.split(/\s+/);
  if (words.length === 0) return text;
  const firstWord = words[0];
  const lastWord = words[words.length - 1];
  const firstEmoji = getEmojiForWord(firstWord);
  const lastEmoji = getEmojiForWord(lastWord);
  if (mode === "start" && firstEmoji) return `${firstEmoji} ${text}`;
  if (mode === "end" && lastEmoji) return `${text} ${lastEmoji}`;
  if (mode === "both") {
    let result = text;
    if (firstEmoji) result = `${firstEmoji} ${result}`;
    if (lastEmoji && lastWord !== firstWord) result = `${result} ${lastEmoji}`;
    return result;
  }
  if (mode === "auto") {
    // Add emoji to keywords/important words
    return words.map((w) => {
      const emoji = getEmojiForWord(w);
      return emoji ? `${w} ${emoji}` : w;
    }).join(" ");
  }
  return text;
}

function measureWordBox(
  ctx: CanvasRenderingContext2D,
  word: string,
  fontSize: number,
  lineHeight: number
) {
  ctx.font = `800 ${fontSize}px system-ui, "Segoe UI", Arial, sans-serif`;
  const w = ctx.measureText(word).width;
  return { w, h: lineHeight * 0.85 };
}

function getAnimationScale(animation: CaptionAnimation, wordPop: boolean, active: boolean, time: number): number {
  if (!wordPop || !active) return 1;
  const t = (time * 10) % (Math.PI * 2);
  switch (animation) {
    case "pop": return 1 + 0.15 * Math.sin(t);
    case "bounce": return 1 + 0.1 * Math.abs(Math.sin(t * 2));
    case "scale": return 1 + 0.08 * Math.sin(t);
    case "shake": return 1 + 0.03 * Math.sin(t * 5);
    default: return 1;
  }
}

function getAnimationOffset(animation: CaptionAnimation, active: boolean, time: number): { x: number; y: number } {
  if (!active) return { x: 0, y: 0 };
  const t = (time * 8) % (Math.PI * 2);
  switch (animation) {
    case "slide-up": return { x: 0, y: -10 * (1 - Math.cos(t)) };
    case "slide-down": return { x: 0, y: 10 * (1 - Math.cos(t)) };
    case "fade": return { x: 0, y: 0 };
    case "shake": return { x: 3 * Math.sin(t * 4), y: 0 };
    default: return { x: 0, y: 0 };
  }
}

function drawCaptionLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  style: CaptionStyle,
  width: number,
  y: number,
  lineHeight: number,
  activeWordIndex: number | null,
  keywords: string[] | undefined,
  options: CaptionOptions,
  time: number
) {
  const fs = options.fontSize;
  ctx.font = `${options.fontWeight} ${fs}px ${options.fontFamily}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  const color = options.color;
  const accent = options.accentColor;
  const stroke = options.strokeColor;
  const sw = options.strokeWidth;
  const shadow = options.shadow;
  const glow = options.glow;
  const wordBox = options.wordBox;
  const highlightColor = options.highlightColor;
  const wordBoxColor = options.wordBoxColor;
  const animation = options.animation;
  const uppercase = options.uppercase;
  const letterSpacing = options.letterSpacing;
  const drawY = y;

  // Apply emoji mode to the whole line
  const displayLine = addEmojis(line, options.emojiMode);
  const words = displayLine.split(/\s+/);
  
  // Measure total width with letter spacing
  const spaceWidth = ctx.measureText(" ").width + letterSpacing;
  let totalWidth = 0;
  const wordWidths: number[] = [];
  words.forEach((word) => {
    const w = ctx.measureText(word).width + letterSpacing * word.length;
    wordWidths.push(w);
    totalWidth += w + spaceWidth;
  });
  totalWidth -= spaceWidth; // remove last space
  
  let x = width * options.xPosition - totalWidth / 2;

  words.forEach((word, wi) => {
    const wordWidth = wordWidths[wi];
    const active = (animation === "karaoke" || options.highlightKeywords) && 
                   activeWordIndex !== null && wi === activeWordIndex;
    const key = options.highlightKeywords && isKeyword(word.replace(/[^\w]/g, ""), keywords);
    const display = uppercase ? word.toUpperCase() : word;
    const boxed = wordBox && (key || active);

    // Word box highlight — drawn first so the word stays readable on top.
    if (boxed) {
      const { w: bw, h: bh } = measureWordBox(ctx, display, fs, lineHeight);
      const boxColor = wordBoxColor || (active ? accent : (highlightColor || "#ffd60a"));
      const padding = options.wordBoxPadding;
      const radius = options.wordBoxRadius;
      ctx.save();
      ctx.translate(x + wordWidth / 2, drawY + bh / 2 + 4);
      ctx.fillStyle = boxColor;
      roundRect(ctx, -bw / 2 - padding, -bh / 2 - padding / 2, bw + padding * 2, bh + padding, radius);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    const offset = getAnimationOffset(animation, active, time);
    const scale = getAnimationScale(animation, true, active, time);
    ctx.translate(x + wordWidth / 2 + offset.x, drawY + offset.y);
    if (scale !== 1) ctx.scale(scale, scale);

    if (boxed) {
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
    } else if (shadow) {
      ctx.shadowColor = options.shadowColor;
      ctx.shadowBlur = options.shadowBlur;
      ctx.shadowOffsetX = options.shadowOffsetX;
      ctx.shadowOffsetY = options.shadowOffsetY;
    } else if (glow) {
      ctx.shadowColor = options.glowColor;
      ctx.shadowBlur = 15;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
    }

    if (!boxed && stroke && sw > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw;
      ctx.lineJoin = "round";
      ctx.strokeText(display, 0, 0);
    }

    let fill = color;
    if (boxed) fill = "#151827";
    else if (active) fill = accent;
    else if (key && highlightColor) fill = highlightColor;
    ctx.fillStyle = fill;
    ctx.fillText(display, 0, 0);

    ctx.restore();

    x += wordWidth + spaceWidth;
  });
}

function drawCaption(
  ctx: CanvasRenderingContext2D,
  text: string,
  style: CaptionStyle,
  width: number,
  height: number,
  activeWordIndex: number | null,
  keywords: string[] | undefined,
  captionOptions?: Partial<CaptionOptions>,
  cap?: EditorCaptionStyle,
  time: number = 0
) {
  const useEditor = !!cap;
  let options: CaptionOptions;
  
  if (useEditor) {
    options = {
      style: cap.style as CaptionStyle,
      animation: cap.animation as CaptionAnimation,
      emojiMode: "none",
      fontSize: cap.size,
      fontWeight: 800,
      fontFamily: cap.fontFamily || 'system-ui, "Segoe UI", Arial, sans-serif',
      color: cap.color,
      accentColor: cap.accent,
      strokeColor: cap.strokeColor,
      strokeWidth: cap.strokeWidth,
      shadow: cap.shadow,
      shadowColor: "rgba(0,0,0,0.7)",
      shadowBlur: 6,
      shadowOffsetX: 2,
      shadowOffsetY: 2,
      glow: cap.glow,
      glowColor: cap.accent,
      wordBox: cap.wordBox,
      wordBoxColor: cap.wordBoxColor,
      wordBoxPadding: 10,
      wordBoxRadius: 8,
      highlightKeywords: cap.highlightKeywords,
      highlightColor: cap.highlightColor,
      uppercase: cap.uppercase,
      letterSpacing: 0,
      lineHeight: 1.3,
      maxLines: cap.maxLines || 2,
      yPosition: cap.y,
      xPosition: cap.x || 0.5,
    };
  } else {
    options = getCaptionOptions(style, captionOptions);
  }

  const fs = options.fontSize;
  ctx.font = `${options.fontWeight} ${fs}px ${options.fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = wrapLines(ctx, text, width * 0.88);
  const limitedLines = lines.slice(0, options.maxLines);
  const lineHeight = fs * options.lineHeight;
  const totalHeight = limitedLines.length * lineHeight;
  const centerStart = height * options.yPosition - totalHeight / 2;

  limitedLines.forEach((line, index) => {
    const y = centerStart + index * lineHeight + lineHeight / 2;
    drawCaptionLine(
      ctx,
      line,
      style,
      width,
      y,
      lineHeight,
      activeWordIndex,
      keywords,
      options,
      time
    );
  });
}

export async function exportClip(
  options: ExportOptions
): Promise<{ blob: Blob; mime: string }> {
  const {
    sourceUrl,
    audioUrl,
    kind,
    start,
    end,
    cues,
    wordCues,
    style,
    captionOptions,
    title,
    keywords,
    width = 720,
    height = 1280,
    fps = 30,
    detectFaces = false,
    offsetX = 0,
    offsetY = 0,
    editorDoc,
    onProgress,
    onCanvas,
    onFace,
    signal,
  } = options;

  if (!canExportVideo()) throw new Error("UNSUPPORTED_EXPORT");
  if (end - start < 0.5) throw new Error("CLIP_TOO_SHORT");
  if (end - start > MAX_EXPORT_SECONDS) {
    throw new Error("CLIP_TOO_LONG");
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("NO_CANVAS");
  onCanvas?.(canvas);

  const media = document.createElement(
    kind === "video" ? "video" : "audio"
  ) as HTMLMediaElement;
  media.src = sourceUrl;
  media.preload = "auto";
  media.muted = true;
  (media as HTMLVideoElement).playsInline = true;
  media.style.cssText =
    "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
  document.body.appendChild(media);

  // YouTube adaptive streams carry video and audio separately. When audioUrl
  // is provided, capture its audio track and mix it into the recording.
  const audioEl = audioUrl ? document.createElement("audio") : null;
  if (audioEl) {
    audioEl.src = audioUrl;
    audioEl.preload = "auto";
    audioEl.muted = true;
    audioEl.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
    document.body.appendChild(audioEl);
  }

  let canvasStream: MediaStream | null = null;
  let mediaStream: MediaStream | null = null;
  let audioStream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let raf = 0;
  let syncTimer = 0;
  let currentFace: FaceBox | null = null;
  let faceDetectFrame = 0;

  const cleanup = () => {
    if (raf) window.cancelAnimationFrame(raf);
    if (syncTimer) window.clearInterval(syncTimer);
    try {
      if (recorder && recorder.state !== "inactive") recorder.stop();
    } catch {
      // ignore
    }
    canvasStream?.getTracks().forEach((track) => track.stop());
    mediaStream?.getTracks().forEach((track) => track.stop());
    audioStream?.getTracks().forEach((track) => track.stop());
    try {
      media.pause();
      media.removeAttribute("src");
      media.load();
      media.remove();
    } catch {
      // ignore
    }
    try {
      if (audioEl) {
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
        audioEl.remove();
      }
    } catch {
      // ignore
    }
  };

  try {
    await waitForMetadata(media);
    await seekTo(media, start);
    if (audioEl) {
      await waitForMetadata(audioEl);
      await seekTo(audioEl, start);
    }

    const capture = media as HTMLMediaElement & {
      mozCaptureStream?: () => MediaStream;
    };
    const captured =
      typeof capture.captureStream === "function"
        ? capture.captureStream()
        : capture.mozCaptureStream
          ? capture.mozCaptureStream()
          : null;
    mediaStream = captured;
    let audioTracks = captured ? captured.getAudioTracks() : [];

    if (audioEl && audioTracks.length === 0) {
      const ac = audioEl as HTMLMediaElement & { mozCaptureStream?: () => MediaStream };
      const acs =
        typeof ac.captureStream === "function"
          ? ac.captureStream()
          : ac.mozCaptureStream
            ? ac.mozCaptureStream()
            : null;
      audioStream = acs;
      if (acs) audioTracks = acs.getAudioTracks();
    }

    canvasStream = canvas.captureStream(fps);
    const tracks = [
      ...canvasStream.getVideoTracks(),
      ...audioTracks,
    ];
    const output = new MediaStream(tracks);
    const mime = pickVideoMime(audioTracks.length > 0);
    if (!mime) throw new Error("UNSUPPORTED_RECORDER");

    recorder = new MediaRecorder(output, {
      mimeType: mime,
      videoBitsPerSecond: 3_500_000,
      audioBitsPerSecond: 64_000,
    });

    const chunks: Blob[] = [];
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    });
    const stopped = new Promise<Blob>((resolve) => {
      recorder!.addEventListener("stop", () => {
        resolve(new Blob(chunks, { type: mime }));
      });
    });

    let aborted = false;
    const onAbort = () => {
      aborted = true;
    };
    signal?.addEventListener("abort", onAbort);

    const drawFrame = async () => {
      const time = media.currentTime;

      if (kind === "video" && detectFaces) {
        faceDetectFrame += 1;
        if (faceDetectFrame % 15 === 0) {
          const face = await detectFacesInFrame(media as HTMLVideoElement);
          currentFace = face;
          onFace?.(!!face, face ? face.x / (media as HTMLVideoElement).videoWidth : 0, face ? face.y / (media as HTMLVideoElement).videoHeight : 0);
        }
      }

      if (kind === "video") {
        if (editorDoc) applyEffects(ctx, editorDoc.effects);
        drawCover(
          ctx,
          media as HTMLVideoElement,
          width,
          height,
          currentFace,
          offsetX,
          offsetY,
          editorDoc ? editorDoc.framing : undefined
        );
        ctx.filter = "none";
        const gradient = ctx.createLinearGradient(
          0,
          height * 0.5,
          0,
          height
        );
        gradient.addColorStop(0, "rgba(0,0,0,0)");
        gradient.addColorStop(1, "rgba(0,0,0,0.78)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, height * 0.5, width, height * 0.5);
      } else {
        drawBackdrop(ctx, width, height, time);
        const gradient = ctx.createLinearGradient(
          0,
          height * 0.55,
          0,
          height
        );
        gradient.addColorStop(0, "rgba(0,0,0,0)");
        gradient.addColorStop(1, "rgba(0,0,0,0.55)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, height * 0.55, width, height * 0.45);
      }

      if (title && time - start < 3) {
        ctx.font = '700 30px system-ui, "Segoe UI", Arial, sans-serif';
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(255,255,255,0.9)";
        const lines = wrapLines(ctx, title, width * 0.78);
        const titleY = height * 0.1;
        lines.forEach((line, index) => {
          ctx.fillText(line, 48, titleY + index * 38);
        });
        ctx.fillStyle = "#7c5cff";
        ctx.fillRect(48, titleY - 30, 8, 24);
      }

      let activeWord: number | null = null;
      // Active word for karaoke, pop, bounce, scale animations
      const animatedStyles: CaptionStyle[] = ["karaoke", "hormozi", "mrbeast", "tiktok", "highlight", "box"];
      const shouldAnimate = animatedStyles.includes(style) || (editorDoc && editorDoc.captions);
      if (shouldAnimate && wordCues) {
        const idx = wordCues.findIndex(
          (item) => time >= item.start - 0.03 && time <= item.end + 0.03
        );
        activeWord = idx >= 0 ? idx : null;
      }

      const cue = cues.find(
        (item) => time >= item.start - 0.05 && time <= item.end + 0.08
      );
      if (cue) {
        drawCaption(
          ctx,
          cue.text,
          style,
          width,
          height,
          activeWord,
          keywords,
          options.captionOptions,
          editorDoc ? editorDoc.captions : undefined,
          time
        );
      }
    };

    const loop = () => {
      void drawFrame();
      raf = window.requestAnimationFrame(loop);
    };

    recorder.start(500);
    loop();

    await new Promise<void>((resolve) => {
      const tick = window.setInterval(() => {
        const time = media.currentTime;
        onProgress?.(
          Math.min(100, ((time - start) / (end - start)) * 100)
        );
        if (
          aborted ||
          media.ended ||
          time >= end - 0.03 ||
          (media as HTMLMediaElement).error
        ) {
          window.clearInterval(tick);
          resolve();
        }
      }, 100);

      media.play().catch(() => {
        window.clearInterval(tick);
        resolve();
      });
      if (audioEl) {
        void audioEl.play().catch(() => {
          // Audio may be blocked; the visual export still completes.
        });
        // Keep the separate audio element aligned with the video timeline.
        syncTimer = window.setInterval(() => {
          if (!audioEl || !media) return;
          const drift = media.currentTime - audioEl.currentTime;
          if (Math.abs(drift) > 0.25) {
            try { audioEl.currentTime = media.currentTime; } catch { /* ignore */ }
          }
        }, 1000);
      }
    });

    window.cancelAnimationFrame(raf);
    raf = 0;
    if (syncTimer) {
      window.clearInterval(syncTimer);
      syncTimer = 0;
    }
    media.pause();
    if (audioEl) audioEl.pause();

    if (recorder.state !== "inactive") recorder.stop();
    const blob = await stopped;
    signal?.removeEventListener("abort", onAbort);

    if (aborted) throw new Error("ABORTED");
    if (blob.size < 1000) throw new Error("EMPTY_EXPORT");

    onProgress?.(100);
    return { blob, mime };
  } finally {
    cleanup();
  }
}

export type TransitionType = "none" | "fade" | "slide" | "wipe";

export type MultiClipSegment = {
  start: number;
  end: number;
  title?: string;
  cues: Cue[];
  wordCues?: WordCue[];
  style: CaptionStyle;
  captionOptions?: Partial<CaptionOptions>;
  keywords?: string[];
};

export type MultiClipOptions = {
  sourceUrl: string;
  audioUrl?: string;
  kind: "audio" | "video";
  clips: MultiClipSegment[];
  transition: TransitionType;
  transitionSeconds: number;
  aspectRatio: "9:16" | "1:1" | "16:9";
  width?: number;
  height?: number;
  fps?: number;
  detectFaces?: boolean;
  offsetX?: number;
  offsetY?: number;
  editorDoc?: EditorDoc;
  onProgress?: (pct: number) => void;
  onCanvas?: (canvas: HTMLCanvasElement) => void;
  onFace?: (found: boolean, x: number, y: number) => void;
  signal?: AbortSignal;
};

const ASPECT_SIZES: Record<string, { width: number; height: number }> = {
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 720, height: 720 },
  "16:9": { width: 1280, height: 720 },
};

function drawTransitionOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  transition: TransitionType,
  t: number, // 0 to 1 progress within transition
) {
  ctx.save();
  if (transition === "fade") {
    ctx.fillStyle = `rgba(0, 0, 0, ${t})`;
    ctx.fillRect(0, 0, width, height);
  } else if (transition === "slide") {
    const slide = t * width;
    ctx.fillStyle = "rgba(0, 0, 0, 1)";
    ctx.fillRect(slide, 0, width, height);
    ctx.fillRect(-width + slide, 0, width, height);
  } else if (transition === "wipe") {
    const wipe = t * height;
    ctx.fillStyle = "rgba(0, 0, 0, 1)";
    ctx.fillRect(0, wipe, width, height);
    ctx.fillRect(0, -height + wipe, width, height);
  }
  ctx.restore();
}

export async function exportMultiClip(
  options: MultiClipOptions
): Promise<{ blob: Blob; mime: string }> {
  const {
    sourceUrl,
    audioUrl,
    kind,
    clips,
    transition = "fade",
    transitionSeconds = 1,
    aspectRatio = "9:16",
    width = 720,
    height = 1280,
    fps = 30,
    detectFaces = false,
    offsetX = 0,
    offsetY = 0,
    editorDoc,
    onProgress,
    onCanvas,
    onFace,
    signal,
  } = options;

  if (!canExportVideo()) throw new Error("UNSUPPORTED_EXPORT");
  if (clips.length === 0) throw new Error("NO_CLIPS");
  if (clips.length > 10) throw new Error("TOO_MANY_CLIPS");

  const totalDuration = clips.reduce(
    (sum, c) => sum + (c.end - c.start) + (c.end > c.start ? transitionSeconds : 0),
    0
  );
  if (totalDuration > MAX_EXPORT_SECONDS) {
    throw new Error("CLIP_TOO_LONG");
  }

  const size = ASPECT_SIZES[aspectRatio];
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("NO_CANVAS");
  onCanvas?.(canvas);

  const mediaA = document.createElement(
    kind === "video" ? "video" : "audio"
  ) as HTMLMediaElement;
  mediaA.src = sourceUrl;
  mediaA.preload = "auto";
  mediaA.muted = true;
  mediaA.style.cssText =
    "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
  document.body.appendChild(mediaA);

  const audioA = audioUrl ? document.createElement("audio") : null;
  if (audioA) {
    audioA.src = audioUrl;
    audioA.preload = "auto";
    audioA.muted = true;
    audioA.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
    document.body.appendChild(audioA);
  }

  let canvasStream: MediaStream | null = null;
  let mediaStreamA: MediaStream | null = null;
  let audioStreamA: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let raf = 0;
  let syncTimerA = 0;
  let currentFace: FaceBox | null = null;
  let faceDetectFrame = 0;

  const cleanup = () => {
    if (raf) window.cancelAnimationFrame(raf);
    if (syncTimerA) window.clearInterval(syncTimerA);
    try {
      if (recorder && recorder.state !== "inactive") recorder.stop();
    } catch {
      // ignore
    }
    canvasStream?.getTracks().forEach((track) => track.stop());
    mediaStreamA?.getTracks().forEach((track) => track.stop());
    audioStreamA?.getTracks().forEach((track) => track.stop());
    try {
      mediaA.pause();
      mediaA.removeAttribute("src");
      mediaA.load();
      mediaA.remove();
    } catch {
      // ignore
    }
    try {
      if (audioA) {
        audioA.pause();
        audioA.removeAttribute("src");
        audioA.load();
        audioA.remove();
      }
    } catch {
      // ignore
    }
  };

  const waitMedia = async (media: HTMLMediaElement) => {
    await waitForMetadata(media);
  };

  try {
    await waitMedia(mediaA);

    // Sequential export: record each clip and append chunks
    // MediaRecorder is restarted per clip to handle seeking cleanly
    const allChunks: Blob[] = [];
    let overallMime = "";

    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i];
      const isFirst = i === 0;
      const isLast = i === clips.length - 1;
      const nextClip = clips[i + 1];

      // Determine effective end for this recording segment
      const clipEnd = isLast
        ? clip.end
        : clip.end - Math.min(transitionSeconds, (clip.end - clip.start) / 2);

      if (clipEnd <= clip.start) continue;

      const startOffset = totalDuration > 0 ? 0 : 0;
      // We track progress by cumulative clip index
      const clipsBefore = clips.slice(0, i).reduce((sum, c) => sum + (c.end - c.start), 0);
      const clipDuration = clipEnd - clip.start;

      const run = async () => {
        await seekTo(mediaA, clip.start);
        if (audioA) await seekTo(audioA, clip.start);
        const stream = typeof mediaA.captureStream === "function" ? mediaA.captureStream() : null;
        if (!stream) throw new Error("NO_CAPTURE_STREAM");
        let audioTracks = stream.getAudioTracks();
        if (audioA && audioTracks.length === 0) {
          const ac = audioA as HTMLMediaElement & { mozCaptureStream?: () => MediaStream };
          const acs =
            typeof ac.captureStream === "function"
              ? ac.captureStream()
              : ac.mozCaptureStream
                ? ac.mozCaptureStream()
                : null;
          audioStreamA = acs;
          if (acs) audioTracks = acs.getAudioTracks();
        }
        overallMime = pickVideoMime(audioTracks.length > 0) || "video/webm";
        const tracks = [canvasStream!.getVideoTracks()[0], ...audioTracks];
        const output = new MediaStream(tracks.filter(Boolean));
        recorder = new MediaRecorder(output, {
          mimeType: overallMime,
          videoBitsPerSecond: 3_500_000,
          audioBitsPerSecond: 64_000,
        });

        const clipChunks: Blob[] = [];
        recorder.addEventListener("dataavailable", (event) => {
          if (event.data.size > 0) clipChunks.push(event.data);
        });
        const stopped = new Promise<Blob>((resolve) => {
          recorder!.addEventListener("stop", () => {
            resolve(new Blob(clipChunks, { type: overallMime }));
          });
        });

        let aborted = false;
        const onAbort = () => { aborted = true; };
        signal?.addEventListener("abort", onAbort);

        const drawFrame = async () => {
          const time = mediaA.currentTime;
          const elapsed = time - clip.start;

          if (kind === "video") {
            if (detectFaces) {
              faceDetectFrame += 1;
              if (faceDetectFrame % 15 === 0) {
                const face = await detectFacesInFrame(mediaA as HTMLVideoElement);
                currentFace = face;
                onFace?.(
                  !!face,
                  face ? face.x / (mediaA as HTMLVideoElement).videoWidth : 0,
                  face ? face.y / (mediaA as HTMLVideoElement).videoHeight : 0
                );
              }
            }
            if (editorDoc) applyEffects(ctx, editorDoc.effects);
            drawCover(
              ctx,
              mediaA as HTMLVideoElement,
              size.width,
              size.height,
              currentFace,
              offsetX,
              offsetY,
              editorDoc ? editorDoc.framing : undefined
            );
            ctx.filter = "none";

            // Transition overlay: fade out at end of clip
            if (!isLast && elapsed >= clipDuration - transitionSeconds) {
              const t = (elapsed - (clipDuration - transitionSeconds)) / transitionSeconds;
              drawTransitionOverlay(ctx, size.width, size.height, transition, Math.min(1, t));
            }

            const gradient = ctx.createLinearGradient(
              0,
              size.height * 0.5,
              0,
              size.height
            );
            gradient.addColorStop(0, "rgba(0,0,0,0)");
            gradient.addColorStop(1, "rgba(0,0,0,0.78)");
            ctx.fillStyle = gradient;
            ctx.fillRect(0, size.height * 0.5, size.width, size.height * 0.5);
          } else {
            drawBackdrop(ctx, size.width, size.height, time);
            const gradient = ctx.createLinearGradient(
              0,
              size.height * 0.55,
              0,
              size.height
            );
            gradient.addColorStop(0, "rgba(0,0,0,0)");
            gradient.addColorStop(1, "rgba(0,0,0,0.55)");
            ctx.fillStyle = gradient;
            ctx.fillRect(0, size.height * 0.55, size.width, size.height * 0.45);
          }

          if (clip.title && elapsed < 3) {
            ctx.font = '700 30px system-ui, "Segoe UI", Arial, sans-serif';
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillStyle = "rgba(255,255,255,0.9)";
            const lines = wrapLines(ctx, clip.title, size.width * 0.78);
            const titleY = size.height * 0.1;
            lines.forEach((line, index) => {
              ctx.fillText(line, 48, titleY + index * 38);
            });
            ctx.fillStyle = "#7c5cff";
            ctx.fillRect(48, titleY - 30, 8, 24);
          }

          let activeWord: number | null = null;
          const animatedStyles: CaptionStyle[] = ["karaoke", "hormozi", "mrbeast", "tiktok", "highlight", "box"];
          const shouldAnimate = animatedStyles.includes(clip.style) || (editorDoc && editorDoc.captions);
          if (shouldAnimate && clip.wordCues) {
            const idx = clip.wordCues.findIndex(
              (item) => time >= item.start - 0.03 && time <= item.end + 0.03
            );
            activeWord = idx >= 0 ? idx : null;
          }

          const cue = clip.cues.find(
            (item) => time >= item.start - 0.05 && time <= item.end + 0.08
          );
          if (cue) {
            drawCaption(
              ctx,
              cue.text,
              clip.style,
              size.width,
              size.height,
              activeWord,
              clip.keywords,
              clip.captionOptions,
              editorDoc ? editorDoc.captions : undefined,
              time
            );
          }
        };

        const loop = () => {
          void drawFrame();
          raf = window.requestAnimationFrame(loop);
        };

        recorder!.start(500);
        loop();

        await new Promise<void>((resolve) => {
          const tick = window.setInterval(() => {
            const time = mediaA.currentTime;
            const elapsed = time - clip.start;
            const donePct = clipsBefore / totalDuration;
            const clipPct = (elapsed / Math.max(0.001, clipDuration)) * ((1 / clips.length) * 100);
            onProgress?.(Math.min(100, donePct * 100 + clipPct));
            if (
              aborted ||
              mediaA.ended ||
              elapsed >= clipDuration - 0.03 ||
              (mediaA as HTMLMediaElement).error
            ) {
              window.clearInterval(tick);
              resolve();
            }
          }, 100);

          mediaA.play().catch(() => {
            window.clearInterval(tick);
            resolve();
          });
          if (audioA) {
            void audioA.play().catch(() => { /* keep visual export alive */ });
            syncTimerA = window.setInterval(() => {
              if (!audioA) return;
              if (Math.abs(mediaA.currentTime - audioA.currentTime) > 0.25) {
                try { audioA.currentTime = mediaA.currentTime; } catch { /* ignore */ }
              }
            }, 1000);
          }
        });

        window.cancelAnimationFrame(raf);
        raf = 0;
        if (syncTimerA) {
          window.clearInterval(syncTimerA);
          syncTimerA = 0;
        }
        mediaA.pause();
        if (audioA) audioA.pause();

        if (recorder!.state !== "inactive") recorder!.stop();
        const clipBlob = await stopped;
        signal?.removeEventListener("abort", onAbort);

        if (aborted) throw new Error("ABORTED");
        allChunks.push(clipBlob);

        // Transition gap: if not last, insert black transition frames
        if (!isLast && transition !== "none" && transitionSeconds > 0) {
          const transitionFrames = Math.max(1, Math.round(fps * transitionSeconds));
          for (let f = 0; f < transitionFrames; f++) {
            const t = f / Math.max(1, transitionFrames - 1);
            ctx.fillStyle = "rgba(0, 0, 0, 1)";
            ctx.fillRect(0, 0, size.width, size.height);
            drawTransitionOverlay(ctx, size.width, size.height, transition, t);
            if (clip.title && f < transitionFrames / 2) {
              ctx.font = '700 30px system-ui, "Segoe UI", Arial, sans-serif';
              ctx.textAlign = "left";
              ctx.fillStyle = "rgba(255,255,255,0.9)";
              ctx.fillText(clip.title, 48, size.height * 0.1);
            }
            const donePct = (clipsBefore + clipDuration + (f / fps)) / totalDuration;
            onProgress?.(Math.min(100, donePct * 100));
            // Capture frame by yielding to recorder (dataavailable fires on timer)
            await new Promise((r) => setTimeout(r, 500 / fps));
          }
        }
      };

      await run();
    }

    window.cancelAnimationFrame(raf);
    raf = 0;

    const blob = new Blob(allChunks, { type: overallMime });
    if (blob.size < 1000) throw new Error("EMPTY_EXPORT");

    onProgress?.(100);
    return { blob, mime: overallMime };
  } finally {
    cleanup();
  }
}
