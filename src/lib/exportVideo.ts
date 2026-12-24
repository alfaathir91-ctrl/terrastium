import {
  LayoutPlanner,
  gameplayLayout,
  layoutCaptionY,
  type LayoutKind,
  type LayoutMode,
  type LayoutSample,
} from "./layoutEngine";
import type {
  ExportFormatInfo,
  Mp4Sink,
  OfflineBrollFrame,
} from "./mp4Sink";
import { findTightenCuts, type CutRange } from "./tightenCuts";
import { maskProfanity, normalizeCaptionText } from "./captionText";
import {
  planSoundCues,
  planZoomBeats,
  punctuatedWords,
  safeCaptionY,
  titleMotion,
  titleSeconds,
  titleTop,
  zoomAt,
  type SoundCue,
  type ZoomBeat,
} from "./autoEdit";
import { cutDurationBefore, mergeCutRanges, snapCutRanges } from "./offlineRender";

export type Cue = {
  start: number;
  end: number;
  text: string;
  /** Index of this cue's first word within the clip's full word list. */
  wordStart?: number;
};
export type WordCue = { start: number; end: number; text: string };

export type CaptionStyle =
  | "clean"
  | "bold"
  | "outline"
  | "bar"
  | "pill"
  | "glass"
  | "strip"
  | "warm"
  | "quote"
  | "opusSimpleBg"
  | "opusKaraokeFill"
  | "opusKaraoke"
  | "opusSimple"
  | "opusGameplay"
  | "opusBeasty"
  | "opusDeepDiver"
  | "opusYoushaei"
  | "opusPod"
  | "opusMozi"
  | "opusPopline"
  | "opusThinkMedia"
  | "highlighter"
  | "comic"
  | "editorial"
  | "box"
  | "karaoke"
  | "hormozi"
  | "mrbeast"
  | "podcast"
  | "tiktok"
  | "highlight"
  | "minimal"
  | "cinematic";

export const CAPTION_STYLES: CaptionStyle[] = [
  "clean",
  "bold",
  "outline",
  "bar",
  "pill",
  "glass",
  "strip",
  "warm",
  "quote",
  "opusSimpleBg",
  "opusKaraokeFill",
  "opusKaraoke",
  "opusSimple",
  "opusGameplay",
  "opusBeasty",
  "opusDeepDiver",
  "opusYoushaei",
  "opusPod",
  "opusMozi",
  "opusPopline",
  "opusThinkMedia",
  "highlighter",
  "comic",
  "editorial",
  "box",
  "karaoke",
  "hormozi",
  "mrbeast",
  "podcast",
  "tiktok",
  "highlight",
  "minimal",
  "cinematic",
];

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
  italic?: boolean;           // slanted text (e.g. Think Media preset)
  letterSpacing: number;
  lineHeight: number;
  maxLines: number;
  yPosition: number;          // 0-1 (top to bottom)
  xPosition: number;          // 0-1 (left to right)
  lineBackground?: string;    // solid bar behind the whole caption line
  lineBackgroundRadius?: number;
  lineBackgroundPadding?: number;
  lineBackgroundFull?: boolean;   // stretch the bar across the whole frame
  lineBackgroundBorder?: string;  // hairline border for glass pills
  wordUnderline?: string;     // accent bar under the active word (Popline preset)
  wordWindow?: number;        // show at most this many words around the active one
  profanityMask?: boolean;    // mask profane words in captions (default off)
}

type Segment = {
  start: number;
  end: number;
  text: string;
  /** Real per-word timings from Whisper, when available. */
  words?: Array<{ word: string; start: number; end: number }>;
};

/** One stock overlay drawn over the clip, in source-timeline seconds. */
export type BrollOverlay = {
  start: number;
  end: number;
  /** The stock clip itself; it never leaves the device. */
  blob: Blob;
  /** Seconds into the stock clip where the overlay starts. */
  offset?: number;
};

export type ExportOptions = {
  sourceUrl: string;
  /**
   * Original media file when the caller still has it. With an MP4-capable
   * browser this enables the offline (faster-than-realtime) export path;
   * without it the realtime recorder path is used unchanged.
   */
  sourceBlob?: Blob;
  /** Separate audio stream (e.g. YouTube adaptive audio) mixed into the export. */
  audioUrl?: string;
  kind: "audio" | "video";
  start: number;
  end: number;
  cues: Cue[];
  wordCues?: WordCue[];
  /** Rough-cut filler words and long pauses on export (MP4 path only). */
  tightenCuts?: boolean;
  /** Automatic edit: shot changes and a progress bar. */
  autoEdit?: boolean;
  /** Subtle sound effects on the edit (offline MP4 path only). */
  soundEffects?: boolean;
  /** Stock b-roll overlays (already placed on the source timeline). */
  broll?: BrollOverlay[];
  style: CaptionStyle;
  captionOptions?: Partial<CaptionOptions>;
  title?: string;
  keywords?: string[];
  width?: number;
  height?: number;
  fps?: number;
  detectFaces?: boolean;
  /** Two-speaker split layout with centred captions; on when tracking is on. */
  splitScreen?: boolean;
  /** AI auto layout: decides Fill/Fit/Split/Three/Four/Screenshare/Gameplay/Bubble per scene. */
  layout?: LayoutMode;
  onLayout?: (layout: LayoutKind) => void;
  /** Video bitrate; defaults to a resolution/fps-scaled value. */
  videoBitrate?: number;
  /** Reports the actual container/codecs used once the export path is chosen. */
  onFormat?: (format: ExportFormatInfo) => void;
  /** Non-fatal problems worth surfacing to the user (e.g. "no_audio"). */
  onWarning?: (code: string) => void;
  offsetX?: number; // -1 (left) to 1 (right), 0 = center
  offsetY?: number; // -1 (top) to 1 (bottom), 0 = center
  aspectRatio?: "9:16" | "1:1" | "16:9";
  onProgress?: (pct: number) => void;
  onCanvas?: (canvas: HTMLCanvasElement) => void;
  onFace?: (found: boolean, x: number, y: number) => void;
  signal?: AbortSignal;
};

const MAX_CUE_CHARS = 42;
const MAX_EXPORT_SECONDS = 120;

export type ExportQuality = "720p" | "1080p";

/** Output sizes per quality preset and aspect ratio. */
export const QUALITY_SIZES: Record<
  ExportQuality,
  Record<"9:16" | "1:1" | "16:9", { width: number; height: number }>
> = {
  "720p": {
    "9:16": { width: 720, height: 1280 },
    "1:1": { width: 720, height: 720 },
    "16:9": { width: 1280, height: 720 },
  },
  "1080p": {
    "9:16": { width: 1080, height: 1920 },
    "1:1": { width: 1080, height: 1080 },
    "16:9": { width: 1920, height: 1080 },
  },
};

/**
 * Bitrate scaled to resolution and frame rate (~0.135 bits per pixel per
 * frame). That lands at ~3.7 Mbps for 720p30 and ~8.4 Mbps for 1080p30,
 * matching common guidance for short-form video with sharp burned-in text;
 * clamped to 1.5–9 Mbps.
 */
export function exportBitrate(
  width: number,
  height: number,
  fps: number = 30
): number {
  const bits = width * height * fps * 0.135;
  return Math.round(Math.min(9_000_000, Math.max(1_500_000, bits)));
}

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
  outline: {
    style: "outline",
    animation: "none",
    emojiMode: "none",
    fontSize: 50,
    fontWeight: 700,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffd60a",
    strokeColor: "#000000",
    strokeWidth: 4,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.6)",
    shadowBlur: 5,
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
  bar: {
    style: "bar",
    animation: "none",
    emojiMode: "none",
    fontSize: 48,
    fontWeight: 500,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffd60a",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: false,
    shadowColor: "rgba(0,0,0,0.5)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 1,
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
    yPosition: 0.8,
    xPosition: 0.5,
    lineBackground: "#11151c",
    lineBackgroundRadius: 10,
    lineBackgroundPadding: 18,
  },
  pill: {
    style: "pill",
    animation: "none",
    emojiMode: "none",
    fontSize: 44,
    fontWeight: 700,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#111111",
    accentColor: "#3a424a",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: false,
    shadowColor: "rgba(0,0,0,0.3)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    glow: false,
    glowColor: "#3a424a",
    wordBox: false,
    wordBoxColor: "#3a424a",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#3a424a",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.82,
    xPosition: 0.5,
    lineBackground: "#ffffff",
    lineBackgroundRadius: 14,
    lineBackgroundPadding: 16,
  },
  glass: {
    style: "glass",
    animation: "none",
    emojiMode: "none",
    fontSize: 44,
    fontWeight: 700,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffd60a",
    strokeColor: "#000000",
    strokeWidth: 2,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.65)",
    shadowBlur: 6,
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    glow: false,
    glowColor: "#ffd60a",
    wordBox: false,
    wordBoxColor: "#ffd60a",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#ffd60a",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
    lineBackground: "rgba(255, 255, 255, 0.18)",
    lineBackgroundRadius: 999,
    lineBackgroundPadding: 20,
    lineBackgroundBorder: "rgba(255, 255, 255, 0.35)",
  },
  strip: {
    style: "strip",
    animation: "none",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 600,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffd60a",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: false,
    shadowColor: "rgba(0,0,0,0.5)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    glow: false,
    glowColor: "#ffd60a",
    wordBox: false,
    wordBoxColor: "#ffd60a",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#ffd60a",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.3,
    maxLines: 2,
    yPosition: 0.86,
    xPosition: 0.5,
    lineBackground: "rgba(8, 10, 18, 0.72)",
    lineBackgroundRadius: 0,
    lineBackgroundPadding: 20,
    lineBackgroundFull: true,
  },
  warm: {
    style: "warm",
    animation: "none",
    emojiMode: "none",
    fontSize: 48,
    fontWeight: 500,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#fff0d5",
    accentColor: "#ffd69a",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: false,
    shadowColor: "rgba(0,0,0,0.5)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    glow: false,
    glowColor: "#ffd69a",
    wordBox: false,
    wordBoxColor: "#ffd69a",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#ffd69a",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.3,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
    lineBackground: "#493b32",
    lineBackgroundRadius: 10,
    lineBackgroundPadding: 16,
  },
  quote: {
    style: "quote",
    animation: "none",
    emojiMode: "none",
    fontSize: 56,
    fontWeight: 600,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#a0f1df",
    accentColor: "#62ead1",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.55)",
    shadowBlur: 6,
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#62ead1",
    wordBox: false,
    wordBoxColor: "#62ead1",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#62ead1",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.35,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
  },
  opusSimpleBg: {
    style: "opusSimpleBg",
    animation: "none",
    emojiMode: "none",
    fontSize: 48,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#04f827",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.55)",
    shadowBlur: 5,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#04f827",
    wordBox: true,
    wordBoxColor: "#04f827",
    wordBoxPadding: 10,
    wordBoxRadius: 10,
    highlightKeywords: true,
    highlightColor: "#04f827",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
  },
  opusKaraokeFill: {
    style: "opusKaraokeFill",
    animation: "pop",
    emojiMode: "none",
    fontSize: 50,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#04f827",
    strokeColor: "#000000",
    strokeWidth: 4,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.6)",
    shadowBlur: 6,
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#04f827",
    wordBox: false,
    wordBoxColor: "#04f827",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#04f827",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
  },
  opusKaraoke: {
    style: "opusKaraoke",
    animation: "pop",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffe14d",
    strokeColor: "#000000",
    strokeWidth: 4,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.6)",
    shadowBlur: 6,
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#ffe14d",
    wordBox: false,
    wordBoxColor: "#ffe14d",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#ffe14d",
    uppercase: true,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.78,
    xPosition: 0.5,
  },
  opusSimple: {
    style: "opusSimple",
    animation: "pop",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffffff",
    strokeColor: "#000000",
    strokeWidth: 3,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.5)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#ffffff",
    wordBox: false,
    wordBoxColor: "#ffffff",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#ffffff",
    uppercase: true,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 1,
    yPosition: 0.48,
    xPosition: 0.5,
  },
  opusGameplay: {
    style: "opusGameplay",
    animation: "pop",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 900,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffe14d",
    strokeColor: "#000000",
    strokeWidth: 5,
    shadow: false,
    shadowColor: "rgba(0,0,0,0.6)",
    shadowBlur: 6,
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    glow: true,
    glowColor: "#ffe14d",
    wordBox: false,
    wordBoxColor: "#ffe14d",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#ffe14d",
    uppercase: true,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.3,
    xPosition: 0.5,
  },
  opusBeasty: {
    style: "opusBeasty",
    animation: "pop",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 900,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffe14d",
    accentColor: "#ffe14d",
    strokeColor: "#000000",
    strokeWidth: 5,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.6)",
    shadowBlur: 6,
    shadowOffsetX: 2,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#ffe14d",
    wordBox: false,
    wordBoxColor: "#ffe14d",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#ffe14d",
    uppercase: true,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
  },
  opusDeepDiver: {
    style: "opusDeepDiver",
    animation: "none",
    emojiMode: "none",
    fontSize: 42,
    fontWeight: 700,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#151515",
    accentColor: "#c0392b",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: false,
    shadowColor: "rgba(0,0,0,0.4)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 1,
    glow: false,
    glowColor: "#151515",
    wordBox: false,
    wordBoxColor: "#151515",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#151515",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.3,
    maxLines: 2,
    yPosition: 0.78,
    xPosition: 0.5,
    lineBackground: "#f5f3ee",
    lineBackgroundRadius: 999,
    lineBackgroundPadding: 16,
  },
  opusYoushaei: {
    style: "opusYoushaei",
    animation: "pop",
    emojiMode: "none",
    fontSize: 44,
    fontWeight: 700,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#5fe3b4",
    accentColor: "#5fe3b4",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.45)",
    shadowBlur: 5,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#5fe3b4",
    wordBox: false,
    wordBoxColor: "#5fe3b4",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#5fe3b4",
    uppercase: true,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.48,
    xPosition: 0.5,
  },
  opusPod: {
    style: "opusPod",
    animation: "pop",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ff2fa0",
    accentColor: "#ff2fa0",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.45)",
    shadowBlur: 5,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#ff2fa0",
    wordBox: false,
    wordBoxColor: "#ff2fa0",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#ff2fa0",
    uppercase: true,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 1,
    yPosition: 0.78,
    xPosition: 0.5,
  },
  opusMozi: {
    style: "opusMozi",
    animation: "pop",
    emojiMode: "none",
    fontSize: 44,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffffff",
    strokeColor: "#000000",
    strokeWidth: 4,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.55)",
    shadowBlur: 5,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#ffffff",
    wordBox: false,
    wordBoxColor: "#ffffff",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#ffffff",
    uppercase: true,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.75,
    xPosition: 0.5,
  },
  opusPopline: {
    style: "opusPopline",
    animation: "none",
    emojiMode: "none",
    fontSize: 44,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffffff",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.5)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#ffffff",
    wordBox: false,
    wordBoxColor: "#ffffff",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#ffffff",
    uppercase: true,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 1,
    yPosition: 0.8,
    xPosition: 0.5,
    wordUnderline: "#a855f7",
  },
  opusThinkMedia: {
    style: "opusThinkMedia",
    animation: "pop",
    emojiMode: "none",
    fontSize: 44,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffffff",
    strokeColor: "#000000",
    strokeWidth: 4,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.55)",
    shadowBlur: 5,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#ffffff",
    wordBox: false,
    wordBoxColor: "#ffffff",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: false,
    highlightColor: "#ffffff",
    uppercase: true,
    italic: true,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.78,
    xPosition: 0.5,
  },
  highlighter: {
    style: "highlighter",
    animation: "none",
    emojiMode: "none",
    fontSize: 48,
    fontWeight: 800,
    fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif',
    color: "#ffffff",
    accentColor: "#ffe14d",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.5)",
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
    glow: false,
    glowColor: "#ffe14d",
    wordBox: true,
    wordBoxColor: "#ffe14d",
    wordBoxPadding: 8,
    wordBoxRadius: 6,
    highlightKeywords: true,
    highlightColor: "#ffe14d",
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.25,
    maxLines: 2,
    yPosition: 0.8,
    xPosition: 0.5,
  },
  comic: {
    style: "comic",
    animation: "bounce",
    emojiMode: "auto",
    fontSize: 52,
    fontWeight: 700,
    fontFamily: '"Comic Sans MS", "Segoe UI", sans-serif',
    color: "#ffffff",
    accentColor: "#ffd176",
    strokeColor: "#000000",
    strokeWidth: 8,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.8)",
    shadowBlur: 6,
    shadowOffsetX: 3,
    shadowOffsetY: 3,
    glow: false,
    glowColor: "#ffd176",
    wordBox: false,
    wordBoxColor: "#ffd176",
    wordBoxPadding: 8,
    wordBoxRadius: 8,
    highlightKeywords: true,
    highlightColor: "#ffd176",
    uppercase: true,
    letterSpacing: 1,
    lineHeight: 1.2,
    maxLines: 2,
    yPosition: 0.78,
    xPosition: 0.5,
  },
  editorial: {
    style: "editorial",
    animation: "fade",
    emojiMode: "none",
    fontSize: 46,
    fontWeight: 400,
    fontFamily: 'Georgia, "Times New Roman", serif',
    color: "#f7f4ea",
    accentColor: "#e8c547",
    strokeColor: "#000000",
    strokeWidth: 0,
    shadow: true,
    shadowColor: "rgba(0,0,0,0.5)",
    shadowBlur: 8,
    shadowOffsetX: 2,
    shadowOffsetY: 3,
    glow: false,
    glowColor: "#e8c547",
    wordBox: false,
    wordBoxColor: "#e8c547",
    wordBoxPadding: 8,
    wordBoxRadius: 6,
    highlightKeywords: true,
    highlightColor: "#e8c547",
    uppercase: false,
    letterSpacing: 0.5,
    lineHeight: 1.35,
    maxLines: 3,
    yPosition: 0.8,
    xPosition: 0.5,
  },
  box: {
    style: "box",
    lineBackground: "rgba(12, 14, 24, 0.72)",
    lineBackgroundRadius: 10,
    lineBackgroundPadding: 14,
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
    lineBackground: "rgba(12, 14, 24, 0.72)",
    lineBackgroundRadius: 10,
    lineBackgroundPadding: 14,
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
    lineBackground: "rgba(12, 14, 24, 0.72)",
    lineBackgroundRadius: 10,
    lineBackgroundPadding: 14,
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
    lineBackground: "rgba(12, 14, 24, 0.72)",
    lineBackgroundRadius: 10,
    lineBackgroundPadding: 14,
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

// OpusClip-style captions show a small window of words at a time. Styles
// that work as full subtitle lines (bar, warm, podcast, minimal, cinematic)
// keep the whole line.
const WORD_WINDOW: Partial<Record<CaptionStyle, number>> = {
  clean: 4,
  bold: 4,
  outline: 4,
  pill: 4,
  glass: 4,
  opusSimpleBg: 4,
  opusKaraokeFill: 4,
  opusKaraoke: 4,
  opusSimple: 1,
  opusGameplay: 3,
  opusBeasty: 4,
  opusDeepDiver: 4,
  opusYoushaei: 4,
  opusPod: 1,
  opusMozi: 4,
  opusPopline: 1,
  opusThinkMedia: 4,
  highlighter: 4,
  comic: 4,
  editorial: 4,
  box: 4,
  karaoke: 4,
  hormozi: 3,
  mrbeast: 3,
  tiktok: 3,
  highlight: 3,
};

function getCaptionOptions(style: CaptionStyle, custom?: Partial<CaptionOptions>): CaptionOptions {
  const base = DEFAULT_CAPTION_OPTIONS[style] || DEFAULT_CAPTION_OPTIONS.clean;
  const window = WORD_WINDOW[style];
  // A partial override must never wipe a preset default with undefined.
  const overrides = custom
    ? (Object.fromEntries(
        Object.entries(custom).filter(([, value]) => value !== undefined)
      ) as Partial<CaptionOptions>)
    : {};
  return { ...base, ...(window ? { wordWindow: window } : {}), ...overrides };
}

export type CaptionToken = { text: string; start: number; end: number };

const cleanToken = (word: string) => word.replace(/[.,!?;:]+$/, "").trim();

/**
 * One tokenizer shared by buildCues and buildWordCues, so their word counts
 * can never drift apart. Tokens outside the clip are dropped (not squeezed
 * into the clip), real Whisper timings are used when they match the text, and
 * otherwise time is distributed by token weight so the words fill the segment
 * exactly (the old length-only split ended ~20% early).
 */
export function segmentTokens(
  segment: Segment,
  clipStart: number,
  clipEnd: number
): CaptionToken[] {
  const text = segment.text.replace(/\s+/g, " ").trim();
  const raw = text.split(" ").filter(Boolean);
  if (!raw.length) return [];
  const timed =
    segment.words && segment.words.length === raw.length ? segment.words : null;
  const duration = Math.max(0, segment.end - segment.start);
  const totalWeight =
    raw.reduce((sum, word, i) => sum + word.length + (i < raw.length - 1 ? 1 : 0), 0) ||
    1;
  let cursor = segment.start;
  const tokens: CaptionToken[] = [];
  raw.forEach((word, i) => {
    let start: number;
    let end: number;
    if (timed) {
      start = timed[i].start;
      end = timed[i].end;
    } else {
      const weight = word.length + (i < raw.length - 1 ? 1 : 0);
      const share = (weight / totalWeight) * duration;
      start = cursor;
      end = cursor + share;
      cursor += share;
    }
    if (!cleanToken(word)) return;
    const clampedStart = Math.max(start, clipStart);
    const clampedEnd = Math.min(end, clipEnd);
    if (clampedEnd - clampedStart <= 0.02) return;
    tokens.push({ text: word, start: clampedStart, end: clampedEnd });
  });
  return tokens;
}

export function buildCues(
  segments: Segment[],
  clipStart: number,
  clipEnd: number
): Cue[] {
  const cues: Cue[] = [];
  let wordCursor = 0;

  for (const segment of segments) {
    const tokens = segmentTokens(segment, clipStart, clipEnd);
    if (!tokens.length) continue;
    let chunk: CaptionToken[] = [];
    const flush = () => {
      if (!chunk.length) return;
      cues.push({
        start: chunk[0].start,
        end: chunk[chunk.length - 1].end,
        text: chunk.map((token) => token.text).join(" "),
        wordStart: wordCursor,
      });
      wordCursor += chunk.length;
      chunk = [];
    };
    for (const token of tokens) {
      const candidate = chunk.length
        ? `${chunk.map((item) => item.text).join(" ")} ${token.text}`
        : token.text;
      if (candidate.length > MAX_CUE_CHARS && chunk.length) flush();
      chunk.push(token);
    }
    flush();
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
    for (const token of segmentTokens(segment, clipStart, clipEnd)) {
      cues.push({
        start: token.start,
        end: token.end,
        text: cleanToken(token.text) || token.text,
      });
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
        "video/webm;codecs=vp8,opus",
        "video/webm;codecs=vp9,opus",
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

/** Honest description of what MediaRecorder actually produced. */
function describeRecordedFormat(
  mime: string,
  hasAudio: boolean,
  width: number,
  height: number,
  videoBitrate: number
): ExportFormatInfo {
  const container = mime.startsWith("video/mp4") ? "mp4" : "webm";
  const video = mime.includes("vp9")
    ? "VP9"
    : mime.includes("vp8")
      ? "VP8"
      : container === "mp4"
        ? "H.264"
        : "WebM";
  return {
    container,
    video,
    audio: hasAudio ? (container === "mp4" ? "AAC" : "Opus") : null,
    width,
    height,
    videoBitrate,
  };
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
    const timeout = () => {
      window.clearTimeout(timer);
      media.removeEventListener("loadedmetadata", done);
      media.removeEventListener("error", fail);
      reject(new Error("LOAD_TIMEOUT"));
    };
    timer = window.setTimeout(timeout, 15000);
  });
}

function seekTo(media: HTMLMediaElement, time: number) {
  if (Math.abs(media.currentTime - time) < 0.05) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      media.removeEventListener("seeked", done);
      resolve();
    };
    const fail = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      media.removeEventListener("seeked", done);
      // Some media never fire "seeked" but do land close enough to be usable.
      if (Math.abs(media.currentTime - time) < 0.35) resolve();
      else reject(new Error("SEEK_TIMEOUT"));
    };
    const timer = window.setTimeout(fail, 2500);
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
  maxWidth: number,
  measure: (text: string) => number = (value) => ctx.measureText(value).width
) {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    let rest = word;
    while (rest) {
      const candidate = current ? `${current} ${rest}` : rest;
      if (measure(candidate) <= maxWidth) {
        current = candidate;
        break;
      }
      if (current) {
        lines.push(current);
        current = "";
        continue;
      }
      // A single word wider than the line: break it at character level.
      if (rest.length <= 1) {
        current = rest;
        break;
      }
      let cut = rest.length - 1;
      while (cut > 1 && measure(rest.slice(0, cut)) > maxWidth) cut -= 1;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
  }
  if (current) lines.push(current);
  return lines;
}

type FaceBox = { x: number; y: number; w: number; h: number };

function faceIoU(a: FaceBox, b: FaceBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** Intersection over the smaller box: ~1 when one box sits inside another. */
function faceOverlap(a: FaceBox, b: FaceBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const minArea = Math.min(a.w * a.h, b.w * b.h);
  return minArea > 0 ? inter / minArea : 0;
}

/**
 * Merge detections from both BlazeFace ranges, dropping duplicates. The
 * short-range model often returns a tight box nested inside the full-range
 * one for the same face, so heavy containment counts as a duplicate too.
 */
function mergeFaceBoxes(boxes: FaceBox[]): FaceBox[] {
  const merged: FaceBox[] = [];
  for (const box of [...boxes].sort((a, b) => b.w * b.h - a.w * a.h)) {
    if (
      !merged.some(
        (kept) => faceIoU(kept, box) > 0.4 || faceOverlap(kept, box) > 0.6
      )
    ) {
      merged.push(box);
    }
  }
  return merged;
}

type FaceDetectorLike = {
  detect: (video: HTMLVideoElement) => Promise<FaceBox[]>;
};

let faceDetectorPromise: Promise<FaceDetectorLike | null> | null = null;

/** Detector score from which a face in the full view needs no second look. */
const SURE_FACE = 0.7;

const toBox = ({ x, y, w, h }: FaceBox): FaceBox => ({ x, y, w, h });

/**
 * Overlapping square tiles over the upper part of a frame, where distant
 * speakers' faces are. Each tile is 60% of the short side.
 */
export function faceTiles(vw: number, vh: number): FaceBox[] {
  if (!(vw > 0) || !(vh > 0)) return [];
  const size = Math.min(vw, vh) * 0.6;
  const columns = Math.max(2, Math.ceil((vw / size - 1) / 0.75) + 1);
  const tiles: FaceBox[] = [];
  const top = Math.min(vh * 0.08, vh - size);
  for (let i = 0; i < columns; i++) {
    tiles.push({
      x: ((vw - size) * i) / (columns - 1),
      y: top,
      w: size,
      h: size,
    });
  }
  return tiles;
}

/**
 * Face detection with two tiers: the browser's built-in FaceDetector when
 * available, otherwise MediaPipe's detector loaded lazily from CDN (WASM +
 * model). The promise is cached so the loader runs at most once per page.
 */
export function loadFaceDetector(): Promise<FaceDetectorLike | null> {
  faceDetectorPromise ??= (async () => {
    const NativeFD = (window as any).FaceDetector;
    if (NativeFD) {
      try {
        const fd = new NativeFD({ fastMode: true, maxDetectedFaces: 6 });
        if (fd && typeof fd.detect === "function") {
          return {
            detect: async (video: HTMLVideoElement) => {
              const faces = await fd.detect(video);
              return (faces || [])
                .map((f: any) => ({
                  x: f.boundingBox.x,
                  y: f.boundingBox.y,
                  w: f.boundingBox.width,
                  h: f.boundingBox.height,
                }))
                .filter((b: FaceBox) => b.w > 0 && b.h > 0);
            },
          };
        }
      } catch {
        // fall through to MediaPipe
      }
    }
    try {
      const mod: any = await import(
        /* @vite-ignore */ "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm"
      );
      const fileset = await mod.FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
      );
      const fd = await mod.FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        minDetectionConfidence: 0.5,
      });
      // This model only sees close-up faces (selfie distance). For a speaker
      // farther away the frame is searched again in enlarged square tiles. The
      // full-range model that should cover them fails on every frame in this
      // MediaPipe version, so it is not used.
      const tileDetector = await mod.FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
          delegate: "CPU",
        },
        runningMode: "IMAGE",
        minDetectionConfidence: 0.5,
      }).catch(() => null);
      const tileCanvas = document.createElement("canvas");
      tileCanvas.width = 256;
      tileCanvas.height = 256;
      const tileCtx = tileCanvas.getContext("2d", { willReadFrequently: true });
      const readTiles = (video: HTMLVideoElement): FaceBox[] => {
        if (!tileDetector || !tileCtx) return [];
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const found: FaceBox[] = [];
        for (const tile of faceTiles(vw, vh)) {
          try {
            tileCtx.drawImage(
              video,
              tile.x, tile.y, tile.w, tile.h,
              0, 0, 256, 256
            );
            const res = tileDetector.detect(tileCanvas);
            for (const d of (res?.detections || []) as any[]) {
              const b = d.boundingBox;
              const scale = tile.w / 256;
              found.push({
                x: tile.x + b.originX * scale,
                y: tile.y + b.originY * scale,
                w: b.width * scale,
                h: b.height * scale,
              });
            }
          } catch {
            // One unreadable tile only means no face from that tile.
          }
        }
        return found.filter((b) => b.w > 0 && b.h > 0);
      };
      const read = (detector: any, video: HTMLVideoElement, ts: number) => {
        try {
          const res = detector.detectForVideo(video, ts);
          return ((res?.detections || []) as any[])
            .map((d) => {
              const b = d.boundingBox;
              return {
                x: b.originX,
                y: b.originY,
                w: b.width,
                h: b.height,
                score: Number(d.categories?.[0]?.score ?? 1),
              };
            })
            .filter((b) => b.w > 0 && b.h > 0);
        } catch {
          return [];
        }
      };
      return {
        detect: async (video: HTMLVideoElement) => {
          const ts = performance.now();
          const hits = read(fd, video, ts);
          const sure = hits.filter((hit) => hit.score >= SURE_FACE);
          if (sure.length) return mergeFaceBoxes(hits.map(toBox));
          // Nothing certain in the full view: look closer. Faces found there
          // replace a doubtful hit, which is often a hand or a patterned
          // shirt and would open a split screen for a second "speaker".
          const close = readTiles(video);
          return mergeFaceBoxes(close.length ? close : hits.map(toBox));
        },
      };
    } catch (err) {
      // Never fail silently: a blocked/unavailable detector means centered
      // crops, which is confusing without a trace.
      console.warn(
        "[terrastium] face detector unavailable; export falls back to centered crop:",
        err
      );
      return null;
    }
  })();
  return faceDetectorPromise;
}

type FaceTrack = {
  /** Stable identity in first-seen order, so panels never swap speakers. */
  id: number;
  box: FaceBox;
  score: number;
  misses: number;
  /** Time-smoothed box for the planner and multi-panel layouts. */
  smooth?: FaceBox;
};

/**
 * Multi-face tracker that follows whoever is speaking. Faces are matched
 * across detection ticks by proximity; each track earns a speaking score
 * from mouth-region frame differencing (the talker's mouth moves most).
 * The crop target only switches when a challenger sustains a clearly
 * higher score, and the returned box is time-smoothed so pans are gradual.
 */
export class FaceTracker {
  private tracks: FaceTrack[] = [];
  private nextTrackId = 1;
  private lastTickAt = 0;
  private target: FaceTrack | null = null;
  private smoothed: FaceBox | null = null;
  private sampleCanvas: HTMLCanvasElement | null = null;
  private prevSample: Uint8ClampedArray | null = null;
  private sampleW = 0;
  private sampleH = 0;
  private inFlight = false;
  private candidate: FaceTrack | null = null;
  private candidateStreak = 0;
  private splitActive = false;
  private splitTicks = 0;
  private splitMissing = 0;
  private splitPair: FaceTrack[] = [];
  private splitWeight = 0;
  private splitA: FaceBox | null = null;
  private splitB: FaceBox | null = null;
  private facecamTrack: FaceTrack | null = null;
  private facecamTicks = 0;
  private facecamMisses = 99;
  private facecamActive = false;
  private facecamWeight = 0;
  private facecamSmooth: FaceBox | null = null;
  private gameTarget: FaceBox | null = null;
  private gameSmooth: FaceBox | null = null;
  private frameW = 0;
  private frameH = 0;
  private frameDiff = 0;
  private screenScore = 0;
  private sceneCutFlag = false;

  constructor(private getVideo: () => HTMLVideoElement | null) {}

  resetMotion() {
    this.prevSample = null;
  }

  /** Clears all tracking state so a new clip starts from a clean slate. */
  reset() {
    this.tracks = [];
    this.lastTickAt = 0;
    this.target = null;
    this.smoothed = null;
    this.candidate = null;
    this.candidateStreak = 0;
    this.splitActive = false;
    this.splitTicks = 0;
    this.splitMissing = 0;
    this.splitPair = [];
    this.splitWeight = 0;
    this.splitA = null;
    this.splitB = null;
    this.facecamTrack = null;
    this.facecamTicks = 0;
    this.facecamMisses = 99;
    this.facecamActive = false;
    this.facecamWeight = 0;
    this.facecamSmooth = null;
    this.gameTarget = null;
    this.gameSmooth = null;
    this.frameDiff = 0;
    this.screenScore = 0;
    this.sceneCutFlag = false;
  }

  get activeBox(): FaceBox | null {
    return this.target?.box ?? null;
  }

  /** Face box used for motion exclusion (only while facecam is active). */
  get facecamBox(): FaceBox | null {
    return this.facecamActive ? this.facecamTrack?.box ?? null : null;
  }

  get facecamOn(): boolean {
    return this.facecamActive;
  }

  /** Whether the two-speaker split is currently active. */
  get splitActiveNow(): boolean {
    return this.splitActive;
  }

  /**
   * Cheap per-frame visual analysis on the already-sampled frame:
   *  - inter-frame difference (motion / scene cut)
   *  - mean saturation and edge density, used as a screen-recording signal
   *    (slides, UI and presentations are flat, low-saturation and text-dense)
   */
  private analyzeVisual(cur: Uint8ClampedArray, prev: Uint8ClampedArray | null) {
    const W = this.sampleW;
    const H = this.sampleH;
    if (!W || !H) return;
    let satSum = 0;
    let edgeHits = 0;
    let edgeTotal = 0;
    let diffSum = 0;
    let diffN = 0;
    for (let y = 0; y < H; y++) {
      const row = y * W * 4;
      for (let x = 0; x < W; x++) {
        const i = row + x * 4;
        const r = cur[i];
        const g = cur[i + 1];
        const b = cur[i + 2];
        const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
        const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
        satSum += mx ? (mx - mn) / mx : 0;
        const luma = (r + g + b) / 3;
        if (x > 0) {
          const j = i - 4;
          const l = (cur[j] + cur[j + 1] + cur[j + 2]) / 3;
          if (Math.abs(luma - l) > 30) edgeHits += 1;
          edgeTotal += 1;
        }
        if (y > 0) {
          const j = i - W * 4;
          const l = (cur[j] + cur[j + 1] + cur[j + 2]) / 3;
          if (Math.abs(luma - l) > 30) edgeHits += 1;
          edgeTotal += 1;
        }
        if (prev) {
          diffSum +=
            (Math.abs(r - prev[i]) +
              Math.abs(g - prev[i + 1]) +
              Math.abs(b - prev[i + 2])) /
            3;
          diffN += 1;
        }
      }
    }
    const sat = satSum / (W * H);
    const edgeFrac = edgeTotal ? edgeHits / edgeTotal : 0;
    const diff = diffN ? diffSum / diffN : 0;
    this.frameDiff = diff;
    if (diff > 26) this.sceneCutFlag = true;
    const satPart = clamp((0.22 - sat) / 0.22, 0, 1) * 0.35;
    const edgePart = clamp((edgeFrac - 0.06) / 0.18, 0, 1) * 0.45;
    const staticPart = clamp((10 - diff) / 10, 0, 1) * 0.2;
    this.screenScore = clamp(satPart + edgePart + staticPart, 0, 1);
  }

  /** One analysis sample for the layout planner, consuming the scene flag. */
  getLayoutSample(t: number): LayoutSample {
    const live = this.tracks.filter((track) => track.misses <= 2);
    const sample: LayoutSample = {
      t,
      faces: live.length,
      speaking: live.filter((track) => track.score >= 0.25).length,
      facecam: this.facecamActive,
      screen: this.screenScore,
      motion: clamp(this.frameDiff / 45, 0, 1),
      landscape: this.frameW > this.frameH,
      sceneCut: this.sceneCutFlag,
    };
    this.sceneCutFlag = false;
    return sample;
  }

  /**
   * Live face boxes in stable first-seen (id) order, for the multi-panel
   * layouts. Id order (not x order) keeps each panel on the same speaker
   * when faces cross or one leaves; boxes are time-smoothed.
   */
  getFaceBoxes(max = 4): FaceBox[] {
    return this.tracks
      .filter((track) => track.misses <= 2)
      .sort((a, b) => a.id - b.id)
      .slice(0, max)
      .map((track) => ({ ...(track.smooth ?? track.box) }));
  }

  private sampleFrame(video: HTMLVideoElement): Uint8ClampedArray | null {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return null;
    const w = Math.min(320, vw);
    const h = Math.max(2, Math.round((w * vh) / vw));
    if (!this.sampleCanvas) this.sampleCanvas = document.createElement("canvas");
    if (this.sampleCanvas.width !== w || this.sampleCanvas.height !== h) {
      this.sampleCanvas.width = w;
      this.sampleCanvas.height = h;
      this.prevSample = null;
    }
    this.sampleW = w;
    this.sampleH = h;
    const ctx = this.sampleCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    if (!ctx) return null;
    try {
      ctx.drawImage(video, 0, 0, w, h);
      return ctx.getImageData(0, 0, w, h).data;
    } catch {
      return null;
    }
  }

  private mouthMotion(
    track: FaceTrack,
    prev: Uint8ClampedArray,
    cur: Uint8ClampedArray,
    vw: number,
    vh: number
  ): number {
    const sx = this.sampleW / vw;
    const sy = this.sampleH / vh;
    const x0 = Math.max(0, Math.floor((track.box.x + track.box.w * 0.28) * sx));
    const x1 = Math.min(
      this.sampleW,
      Math.ceil((track.box.x + track.box.w * 0.72) * sx)
    );
    const y0 = Math.max(
      0,
      Math.floor((track.box.y + track.box.h * 0.6) * sy)
    );
    const y1 = Math.min(
      this.sampleH,
      Math.ceil((track.box.y + track.box.h * 0.95) * sy)
    );
    if (x1 <= x0 || y1 <= y0) return 0;
    let sum = 0;
    let n = 0;
    for (let y = y0; y < y1; y++) {
      const row = y * this.sampleW * 4;
      for (let x = x0; x < x1; x++) {
        const i = row + x * 4;
        sum +=
          Math.abs(cur[i] - prev[i]) +
          Math.abs(cur[i + 1] - prev[i + 1]) +
          Math.abs(cur[i + 2] - prev[i + 2]);
        n += 1;
      }
    }
    return n ? sum / n / 3 : 0;
  }

  async update(): Promise<void> {
    if (this.inFlight) return;
    const video = this.getVideo();
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    this.inFlight = true;
    try {
      // Detection ticks arrive every few frames; ease by the real elapsed
      // time so smoothing is frame-rate independent.
      const nowMs = performance.now();
      const dt = this.lastTickAt
        ? clamp((nowMs - this.lastTickAt) / 1000, 0.001, 0.5)
        : 0.016;
      this.lastTickAt = nowMs;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      this.frameW = vw;
      this.frameH = vh;
      const detector = await loadFaceDetector();
      const faces = detector ? await detector.detect(video) : [];
      const cur = this.sampleFrame(video);
      const prev = this.prevSample;
      if (cur) this.analyzeVisual(cur, prev && prev.length === cur.length ? prev : null);

      for (const track of this.tracks) track.misses += 1;
      const used = new Set<FaceTrack>();
      for (const face of faces) {
        const cx = face.x + face.w / 2;
        const cy = face.y + face.h / 2;
        let best: FaceTrack | null = null;
        let bestDist = Infinity;
        for (const t of this.tracks) {
          if (used.has(t)) continue;
          const dx = t.box.x + t.box.w / 2 - cx;
          const dy = t.box.y + t.box.h / 2 - cy;
          const d = Math.hypot(dx, dy);
          if (d < bestDist) {
            bestDist = d;
            best = t;
          }
        }
        if (best && bestDist <= Math.max(80, face.w * 0.9)) {
          used.add(best);
          best.misses = 0;
          best.box = {
            x: best.box.x + (face.x - best.box.x) * 0.6,
            y: best.box.y + (face.y - best.box.y) * 0.6,
            w: best.box.w + (face.w - best.box.w) * 0.6,
            h: best.box.h + (face.h - best.box.h) * 0.6,
          };
        } else {
          const t: FaceTrack = {
            id: this.nextTrackId++,
            box: { ...face },
            score: 0,
            misses: 0,
          };
          this.tracks.push(t);
          used.add(t);
        }
      }
      this.tracks = this.tracks.filter((t) => t.misses <= 12);

      // Per-track smoothed boxes: time-based easing keeps panels and the
      // planner steady without lagging behind a moving speaker.
      const smoothK = 1 - Math.exp(-dt / 0.24);
      for (const track of this.tracks) {
        track.smooth = track.smooth
          ? {
              x: track.smooth.x + (track.box.x - track.smooth.x) * smoothK,
              y: track.smooth.y + (track.box.y - track.smooth.y) * smoothK,
              w: track.smooth.w + (track.box.w - track.smooth.w) * smoothK,
              h: track.smooth.h + (track.box.h - track.smooth.h) * smoothK,
            }
          : { ...track.box };
      }

      if (cur && prev && prev.length === cur.length) {
        for (const t of this.tracks) {
          const motion = this.mouthMotion(t, prev, cur, vw, vh);
          // Fast decay + instant motion: a new speaker takes over within a
          // tick or two, a silent face fades just as quickly.
          t.score = Math.max(t.score * 0.5, motion);
        }
      }

      this.updateFacecam(vw, vh);
      if (cur && prev && prev.length === cur.length) {
        this.updateGameplayFocus(cur, prev, vw, vh);
      }
      if (cur) this.prevSample = cur;

      this.chooseTarget();
      this.updateSplit();
    } catch {
      // keep the last known state
    } finally {
      this.inFlight = false;
    }
  }

  /**
   * Detects a streamer-style facecam: a small face sitting in a corner or
   * edge of the frame. Portrait frames may also qualify (a corner bubble is
   * common in vertical clips) but only under the same strict corner and
   * relative-size criteria. Sustained presence (~0.9s) activates the
   * gameplay/bubble layout; 8 missed ticks (~1.8s) deactivate it.
   */
  private updateFacecam(vw: number, vh: number) {
    let best: FaceTrack | null = null;
    let bestScore = -1;
    const live = this.tracks.filter((t) => t.misses <= 2);
    const largest = live.reduce((max, t) => Math.max(max, t.box.w), 0);
    for (const t of live) {
      const cx = (t.box.x + t.box.w / 2) / vw;
      const cy = (t.box.y + t.box.h / 2) / vh;
      const fw = t.box.w / vw;
      const fh = t.box.h / vh;
      // A real corner, not just an off-centre face.
      const corner =
        (cx < 0.3 || cx > 0.7) && (cy < 0.3 || cy > 0.7);
      // The facecam is the small overlay face, never the main speaker.
      const small = live.length < 2 || t.box.w <= 0.6 * largest;
      if (
        !corner ||
        !small ||
        fw < 0.02 ||
        fw > 0.24 ||
        fh < 0.03 ||
        fh > 0.34
      ) {
        continue;
      }
      if (t.score > bestScore) {
        bestScore = t.score;
        best = t;
      }
    }
    if (best) {
      this.facecamTrack = best;
      this.facecamTicks += 1;
      this.facecamMisses = 0;
    } else {
      this.facecamTicks = Math.max(0, this.facecamTicks - 1);
      this.facecamMisses += 1;
    }
    if (!this.facecamActive && best && this.facecamTicks >= 4) {
      this.facecamActive = true;
      this.facecamSmooth = { ...best.box };
      this.gameTarget = null;
      this.gameSmooth = null;
    }
    if (
      this.facecamActive &&
      (this.facecamMisses >= 8 || !this.facecamTrack)
    ) {
      this.facecamActive = false;
      this.facecamTrack = null;
    }
  }

  /**
   * Finds where the action is inside the gameplay area: the motion centroid
   * of the frame, ignoring the facecam overlay and the HUD band around the
   * edges. Games keep the player character at the centre of the action, so
   * the gameplay crop glides toward wherever the character moves. Motion
   * away from the previous focus is down-weighted so the camera never jumps
   * to a stray effect.
   */
  private updateGameplayFocus(
    cur: Uint8ClampedArray,
    prev: Uint8ClampedArray,
    vw: number,
    vh: number
  ) {
    if (!this.facecamActive || this.sampleW < 8 || this.sampleH < 8) return;
    const size = vh * 0.5;
    if (!this.gameTarget) {
      this.gameTarget = {
        x: vw / 2 - size / 2,
        y: vh / 2 - size / 2,
        w: size,
        h: size,
      };
    }
    const sx = this.sampleW / vw;
    const sy = this.sampleH / vh;
    const left = Math.floor(vw * 0.05 * sx);
    const right = this.sampleW - Math.ceil(vw * 0.05 * sx);
    const top = Math.floor(vh * 0.08 * sy);
    const bottom = this.sampleH - Math.ceil(vh * 0.1 * sy);
    // Skip the facecam overlay area (face box expanded to the webcam frame).
    let ex0 = 0;
    let ex1 = 0;
    let ey0 = 0;
    let ey1 = 0;
    const cam = this.facecamTrack?.box;
    if (cam) {
      const ox = Math.max(0, cam.x - cam.w * 0.75);
      const oy = Math.max(0, cam.y - cam.h * 0.55);
      const ow = cam.w * 2.5;
      const oh = cam.h * 2.1;
      ex0 = Math.floor(ox * sx);
      ex1 = Math.ceil((ox + ow) * sx);
      ey0 = Math.floor(oy * sy);
      ey1 = Math.ceil((oy + oh) * sy);
    }
    const prevCx = (this.gameTarget.x + this.gameTarget.w / 2) / vw;
    const prevCy = (this.gameTarget.y + this.gameTarget.h / 2) / vh;
    const radius = 0.3;
    let sumW = 0;
    let sumX = 0;
    let sumY = 0;
    const step = 2;
    for (let y = top; y < bottom; y += step) {
      const row = y * this.sampleW * 4;
      for (let x = left; x < right; x += step) {
        if (x >= ex0 && x < ex1 && y >= ey0 && y < ey1) continue;
        const i = row + x * 4;
        const diff =
          (Math.abs(cur[i] - prev[i]) +
            Math.abs(cur[i + 1] - prev[i + 1]) +
            Math.abs(cur[i + 2] - prev[i + 2])) /
          3;
        if (diff < 6) continue;
        const px = x / this.sampleW;
        const py = y / this.sampleH;
        const dx = px - prevCx;
        const dy = py - prevCy;
        const focusW = 1 / (1 + (dx * dx + dy * dy) / (radius * radius));
        const w = (diff - 5) * focusW;
        sumW += w;
        sumX += px * w;
        sumY += py * w;
      }
    }
    if (sumW <= 0.5) return;
    const cx = (sumX / sumW) * vw;
    const cy = (sumY / sumW) * vh;
    const tcx = this.gameTarget.x + this.gameTarget.w / 2;
    const tcy = this.gameTarget.y + this.gameTarget.h / 2;
    const ncx = clamp(tcx + (cx - tcx) * 0.35, vw * 0.04, vw * 0.96);
    const ncy = clamp(tcy + (cy - tcy) * 0.35, vh * 0.04, vh * 0.96);
    this.gameTarget = {
      x: ncx - size / 2,
      y: ncy - size / 2,
      w: size,
      h: size,
    };
  }

  /**
   * Time-smoothed gameplay focus box. Pans with a long time constant so
   * moving between spots reads as a camera move rather than a jitter.
   */
  getGameplayFocus(dtSeconds: number): FaceBox | null {
    const target = this.gameTarget;
    if (!target) return null;
    if (!this.gameSmooth) {
      this.gameSmooth = { ...target };
      return this.gameSmooth;
    }
    const dt = Math.max(0, dtSeconds);
    const panK = 1 - Math.exp(-dt / 0.55);
    const sizeK = 1 - Math.exp(-dt / 0.3);
    this.gameSmooth = {
      x: this.gameSmooth.x + (target.x - this.gameSmooth.x) * panK,
      y: this.gameSmooth.y + (target.y - this.gameSmooth.y) * panK,
      w: this.gameSmooth.w + (target.w - this.gameSmooth.w) * sizeK,
      h: this.gameSmooth.h + (target.h - this.gameSmooth.h) * sizeK,
    };
    return this.gameSmooth;
  }

  /**
   * Eased gameplay-split weight and smoothed facecam box. Used to draw the
   * gameplay panel on top and the facecam panel beside/below it.
   */
  getFacecamLayout(dtSeconds: number): { weight: number; box: FaceBox | null } {
    const dt = Math.max(0, dtSeconds);
    const target = this.facecamActive ? 1 : 0;
    const k = 1 - Math.exp(-dt / 0.2);
    this.facecamWeight += (target - this.facecamWeight) * k;
    if (!this.facecamActive && this.facecamWeight < 0.01) {
      this.facecamWeight = 0;
      this.facecamSmooth = null;
      return { weight: 0, box: null };
    }
    if (this.facecamActive && this.facecamWeight > 0.99) {
      this.facecamWeight = 1;
    }
    const box = this.facecamTrack?.box ?? null;
    if (box) {
      if (!this.facecamSmooth) this.facecamSmooth = { ...box };
      else {
        const f = 1 - Math.exp(-dt / 0.25);
        this.facecamSmooth = {
          x: this.facecamSmooth.x + (box.x - this.facecamSmooth.x) * f,
          y: this.facecamSmooth.y + (box.y - this.facecamSmooth.y) * f,
          w: this.facecamSmooth.w + (box.w - this.facecamSmooth.w) * f,
          h: this.facecamSmooth.h + (box.h - this.facecamSmooth.h) * f,
        };
      }
    }
    return {
      weight: this.facecamWeight,
      box: this.facecamWeight > 0 ? this.facecamSmooth : null,
    };
  }

  /**
   * Tracks whether two faces are interacting at the same time (both present
   * and both moving their mouth). Needs ~0.9s of sustained interaction to
   * enter split and ~1.3s of calm to leave, so it never flickers.
   */
  private updateSplit() {
    if (this.facecamActive) {
      // The gameplay + facecam layout owns the split while facecam is live.
      this.splitTicks = 0;
      this.splitMissing += 1;
      if (this.splitMissing >= 6) this.splitActive = false;
      return;
    }
    const live = this.tracks.filter((t) => t.misses <= 2);
    const ranked = [...live].sort((a, b) => b.score - a.score);
    const first = ranked[0];
    const second = ranked[1];
    // Nested boxes are the same face, not a conversation: both faces must be
    // spatially distinct before they can count as interacting.
    const interacting =
      !!first &&
      !!second &&
      first.score >= 0.45 &&
      second.score >= 0.2 &&
      faceIoU(first.box, second.box) < 0.25;
    if (interacting) {
      this.splitTicks += 1;
      this.splitMissing = 0;
    } else {
      this.splitTicks = Math.max(0, this.splitTicks - 1);
      this.splitMissing += 1;
    }
    if (!this.splitActive) {
      if (this.splitTicks >= 4 && live.length >= 2) {
        this.splitActive = true;
        this.splitPair = ranked.slice(0, 2);
        this.splitMissing = 0;
        this.splitA = null;
        this.splitB = null;
      }
      return;
    }
    const pair = this.splitPair.filter(
      (t) => this.tracks.includes(t) && t.misses <= 6
    );
    for (const t of ranked) {
      if (pair.length >= 2) break;
      if (!pair.includes(t)) pair.push(t);
    }
    this.splitPair = pair;
    const [pairA, pairB] = pair;
    const distinct =
      !!pairA && !!pairB && faceIoU(pairA.box, pairB.box) < 0.25;
    if (!distinct || this.splitMissing >= 6 || this.splitPair.length < 2) {
      this.splitActive = false;
      this.splitTicks = 0;
      this.splitMissing = 0;
    }
  }

  /**
   * Split-screen state for the current frame: eased weight (0..1) plus the
   * two smoothed face boxes ordered left-to-right.
   */
  getSplit(dtSeconds: number): {
    weight: number;
    boxes: [FaceBox, FaceBox] | null;
  } {
    const dt = Math.max(0, dtSeconds);
    const target = this.splitActive ? 1 : 0;
    const k = 1 - Math.exp(-dt / 0.16);
    this.splitWeight += (target - this.splitWeight) * k;
    if (!this.splitActive && this.splitWeight < 0.01) {
      this.splitWeight = 0;
      this.splitPair = [];
      this.splitA = null;
      this.splitB = null;
      return { weight: 0, boxes: null };
    }
    if (this.splitActive && this.splitWeight > 0.99) this.splitWeight = 1;
    const [pairA, pairB] = this.splitPair;
    const distinct =
      !!pairA && !!pairB && faceIoU(pairA.box, pairB.box) < 0.25;
    if (!distinct) {
      // Pair member lost (or the boxes collapsed onto one face): hold the
      // last boxes while the weight fades so the split never hard-cuts.
      const boxes: [FaceBox, FaceBox] | null =
        this.splitWeight > 0.01 && this.splitA && this.splitB
          ? [this.splitA, this.splitB]
          : null;
      return { weight: this.splitWeight, boxes };
    }
    const ordered = [...this.splitPair].sort(
      (a, b) =>
        a.box.x + a.box.w / 2 - (b.box.x + b.box.w / 2)
    );
    const follow = (prev: FaceBox | null, box: FaceBox): FaceBox => {
      if (!prev) return { ...box };
      const f = 1 - Math.exp(-dt / 0.24);
      return {
        x: prev.x + (box.x - prev.x) * f,
        y: prev.y + (box.y - prev.y) * f,
        w: prev.w + (box.w - prev.w) * f,
        h: prev.h + (box.h - prev.h) * f,
      };
    };
    this.splitA = follow(this.splitA, ordered[0].box);
    this.splitB = follow(this.splitB, ordered[1].box);
    return {
      weight: this.splitWeight,
      boxes:
        this.splitWeight > 0 ? [this.splitA, this.splitB] : null,
    };
  }

  private chooseTarget() {
    if (!this.tracks.length) {
      this.target = null;
      this.candidate = null;
      this.candidateStreak = 0;
      return;
    }
    // Only currently visible tracks can become the target.
    const live = this.tracks.filter((t) => t.misses <= 2);
    if (!live.length) return;
    let candidate = live[0];
    for (const t of live) {
      if (t.score > candidate.score) candidate = t;
    }
    if (!this.target || !this.tracks.includes(this.target)) {
      this.target = candidate;
      this.candidate = null;
      this.candidateStreak = 0;
      return;
    }
    if (candidate === this.target) {
      this.candidate = null;
      this.candidateStreak = 0;
      return;
    }
    if (this.target.misses > 2) {
      // Stale target: any live face beats an unseen one, no score gate.
      this.target = candidate;
      this.candidate = null;
      this.candidateStreak = 0;
      return;
    }
    if (candidate.score > this.target.score * 1.35 + 0.4) {
      if (this.candidate === candidate) {
        this.candidateStreak += 1;
      } else {
        this.candidate = candidate;
        this.candidateStreak = 1;
      }
      if (this.candidateStreak >= 3) {
        this.target = candidate;
        this.candidate = null;
        this.candidateStreak = 0;
      }
    } else {
      this.candidate = null;
      this.candidateStreak = 0;
    }
  }

  /** Time-smoothed box for the current speaker; holds position when lost. */
  getBox(dtSeconds: number): FaceBox | null {
    const targetBox = this.target?.box ?? null;
    if (!targetBox) return this.smoothed;
    if (!this.smoothed) {
      this.smoothed = { ...targetBox };
      return this.smoothed;
    }
    // Pan slower than resize: a long glide between speakers reads as a
    // camera move, while the framing adjusts quickly enough to stay tight.
    const dt = Math.max(0, dtSeconds);
    const panK = 1 - Math.exp(-dt / 0.5);
    const sizeK = 1 - Math.exp(-dt / 0.3);
    this.smoothed = {
      x: this.smoothed.x + (targetBox.x - this.smoothed.x) * panK,
      y: this.smoothed.y + (targetBox.y - this.smoothed.y) * panK,
      w: this.smoothed.w + (targetBox.w - this.smoothed.w) * sizeK,
      h: this.smoothed.h + (targetBox.h - this.smoothed.h) * sizeK,
    };
    return this.smoothed;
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
  offsetY: number
) {
  const vw = media.videoWidth;
  const vh = media.videoHeight;
  if (!vw || !vh) return;

  const { sx, sy, sw, sh, tw, th } = computeFramedCrop(
    vw, vh, width, height, face, offsetX, offsetY
  );
  if (tw < width || th < height) {
    // Letterbox: fill the bars with a blurred, darkened cover of the same
    // frame (same treatment as drawFit) and draw the contained frame on top,
    // keeping the crop math for the contained image.
    ctx.save();
    ctx.filter = "blur(22px) brightness(0.5)";
    ctx.drawImage(media, sx, sy, sw, sh, 0, 0, width, height);
    ctx.filter = "none";
    ctx.drawImage(media, sx, sy, sw, sh, (width - tw) / 2, (height - th) / 2, tw, th);
    ctx.restore();
    return;
  }
  ctx.drawImage(media, sx, sy, sw, sh, 0, 0, tw, th);
}

/**
 * Two-speaker split layout: stacked panels for vertical/square output and
 * side-by-side for landscape, each panel cropped around its speaker. The
 * metallic divider and centre caption band keep subtitles readable between
 * the two faces. `weight` crossfades/slides the layout in and out.
 */
function drawSplitScreen(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  boxes: [FaceBox, FaceBox],
  weight: number
) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh || weight <= 0) return;
  const vertical = height >= width;
  const gap = Math.max(4, Math.round(Math.min(width, height) * 0.014));
  const panelW = vertical ? width : (width - gap) / 2;
  const panelH = vertical ? (height - gap) / 2 : height;
  const rects = vertical
    ? [
        { x: 0, y: 0 },
        { x: 0, y: panelH + gap },
      ]
    : [
        { x: 0, y: 0 },
        { x: panelW + gap, y: 0 },
      ];

  ctx.save();
  ctx.globalAlpha *= clamp(weight, 0, 1);
  // Slight slide-in as the layout fades in.
  const ease = clamp(weight, 0, 1);
  ctx.fillStyle = "#04060c";
  ctx.fillRect(0, 0, width, height);

  for (let i = 0; i < 2; i++) {
    const rect = rects[i];
    const crop = computeFramedCrop(
      vw,
      vh,
      panelW,
      panelH,
      boxes[i],
      0,
      0
    );
    const slide = (vertical ? 0 : i === 0 ? -1 : 1) * width * 0.06 * (1 - ease);
    const dy = (vertical ? (i === 0 ? -1 : 1) : 0) * height * 0.05 * (1 - ease);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, panelW, panelH);
    ctx.clip();
    ctx.drawImage(
      video,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      rect.x + slide,
      rect.y + dy,
      panelW,
      panelH
    );
    ctx.restore();
  }

  // Metallic divider.
  if (vertical) {
    const lineY = panelH + gap / 2;
    const grad = ctx.createLinearGradient(0, 0, width, 0);
    grad.addColorStop(0, "#59606e");
    grad.addColorStop(0.5, "#eef1f6");
    grad.addColorStop(1, "#59606e");
    ctx.fillStyle = grad;
    ctx.fillRect(0, lineY - 1, width, 2);
  } else {
    const lineX = panelW + gap / 2;
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#59606e");
    grad.addColorStop(0.5, "#eef1f6");
    grad.addColorStop(1, "#59606e");
    ctx.fillStyle = grad;
    ctx.fillRect(lineX - 1, 0, 2, height);
  }

  // Centre caption band: darkens the middle seam so subtitles read clearly
  // on top of both panels. Only for stacked panels - a landscape split has a
  // vertical divider and the band would cover both speakers' faces.
  if (vertical) {
    const band = Math.min(height * 0.22, 210);
    const shade = ctx.createLinearGradient(0, height / 2 - band, 0, height / 2 + band);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(0.5, "rgba(0,0,0,0.62)");
    shade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, height / 2 - band, width, band * 2);
  }
  ctx.restore();
}

type GameplayPanels = {
  vertical: boolean;
  gap: number;
  game: { x: number; y: number; w: number; h: number };
  cam: { x: number; y: number; w: number; h: number };
  /** Height fraction of the seam between gameplay and facecam (vertical). */
  seamY: number;
};

/**
 * Panel rectangles for the gameplay + facecam split. Orientation and seam
 * come from layoutEngine.gameplayLayout so the divider, caption and planner
 * share one source of truth; only the panel rectangles are computed here.
 */
function gameplayPanels(width: number, height: number): GameplayPanels {
  const { vertical, seamY } = gameplayLayout(width, height);
  const gap = Math.max(4, Math.round(Math.min(width, height) * 0.014));
  if (vertical) {
    const gameH = Math.round(seamY * height - gap / 2);
    const camH = height - gap - gameH;
    return {
      vertical,
      gap,
      game: { x: 0, y: 0, w: width, h: gameH },
      cam: { x: 0, y: gameH + gap, w: width, h: camH },
      seamY,
    };
  }
  const gameW = Math.round((width - gap) * 0.64);
  const camW = width - gap - gameW;
  return {
    vertical,
    gap,
    game: { x: 0, y: 0, w: gameW, h: height },
    cam: { x: gameW + gap, y: 0, w: camW, h: height },
    seamY,
  };
}

/** Caption height fraction for the gameplay split at this output size. */
function gameplayCaptionTarget(
  width: number,
  height: number,
  baseY: number
): number {
  return layoutCaptionY("gameplay", baseY, width, height);
}

/** Approximate webcam overlay rectangle around a detected facecam face. */
function facecamOverlayRect(face: FaceBox, vw: number, vh: number): FaceBox {
  const x = Math.max(0, face.x - face.w * 0.8);
  const y = Math.max(0, face.y - face.h * 0.55);
  return {
    x,
    y,
    w: Math.min(vw - x, face.w * 2.6),
    h: Math.min(vh - y, face.h * 2.1),
  };
}

/**
 * Moves a gameplay crop off the baked-in facecam overlay when there is room,
 * without losing the action focus. If avoiding the overlay would push the
 * character out of frame, the crop stays on the character.
 */
function avoidOverlayInCrop(
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  fx: number,
  fy: number,
  avoid: FaceBox,
  vw: number,
  vh: number
): { sx: number; sy: number } {
  const ax1 = avoid.x + avoid.w;
  const ay1 = avoid.y + avoid.h;
  const overlaps =
    sx < ax1 && sx + sw > avoid.x && sy < ay1 && sy + sh > avoid.y;
  if (!overlaps) return { sx, sy };
  const maxSx = Math.max(0, vw - sw);
  const maxSy = Math.max(0, vh - sh);
  const keep = 0.12;
  const dy = avoid.y + avoid.h / 2 - (sy + sh / 2);
  const dx = avoid.x + avoid.w / 2 - (sx + sw / 2);
  const candidates: Array<[number, number]> = [
    [avoid.x - sw, sy + dy],
    [ax1, sy + dy],
    [sx + dx, avoid.y - sh],
    [sx + dx, ay1],
  ];
  let best: { sx: number; sy: number } | null = null;
  let bestShift = Infinity;
  for (const [nx, ny] of candidates) {
    const cx = clamp(nx, 0, maxSx);
    const cy = clamp(ny, 0, maxSy);
    if (
      fx < cx + sw * keep ||
      fx > cx + sw * (1 - keep) ||
      fy < cy + sh * keep ||
      fy > cy + sh * (1 - keep)
    ) {
      continue;
    }
    const stillOverlaps =
      cx < ax1 && cx + sw > avoid.x && cy < ay1 && cy + sh > avoid.y;
    if (stillOverlaps) continue;
    const shift = Math.abs(cx - sx) + Math.abs(cy - sy);
    if (shift < bestShift) {
      bestShift = shift;
      best = { sx: cx, sy: cy };
    }
  }
  return best ?? { sx, sy };
}

function computeFacecamCrop(
  vw: number,
  vh: number,
  face: FaceBox,
  panelW: number,
  panelH: number
) {
  const aspect = panelW / panelH;
  let ch = Math.min(vh, Math.max(face.h * 2.3, vh * 0.2));
  let cw = ch * aspect;
  if (cw > vw) {
    cw = vw;
    ch = cw / aspect;
  }
  if (ch > vh) {
    ch = vh;
    cw = ch * aspect;
  }
  const cx = face.x + face.w / 2;
  const cy = face.y + face.h * 0.6;
  const sx = clamp(cx - cw / 2, 0, Math.max(0, vw - cw));
  const sy = clamp(cy - ch / 2, 0, Math.max(0, vh - ch));
  return { sx, sy, sw: cw, sh: ch };
}

/**
 * Gameplay + facecam split layout: the gameplay panel crops around the
 * in-game action focus (so the player character stays framed) while the
 * facecam panel shows a close-up crop of the streamer's face. Vertical and
 * square outputs stack the panels; landscape puts them side by side.
 */
function drawGameplaySplit(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  focus: FaceBox | null,
  facecam: FaceBox,
  weight: number
) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh || weight <= 0) return;
  const ease = clamp(weight, 0, 1);
  const layout = gameplayPanels(width, height);

  ctx.save();
  ctx.globalAlpha *= ease;
  ctx.fillStyle = "#04060c";
  ctx.fillRect(0, 0, width, height);

  // Gameplay panel.
  const g = layout.game;
  const fallbackFocus: FaceBox = {
    x: vw / 2 - vh * 0.25,
    y: vh / 2 - vh * 0.25,
    w: vh * 0.5,
    h: vh * 0.5,
  };
  const focusBox = focus ?? fallbackFocus;
  const fx = focusBox.x + focusBox.w / 2;
  const fy = focusBox.y + focusBox.h / 2;
  const crop = computeFramedCrop(vw, vh, g.w, g.h, focusBox, 0, 0);
  const overlay = facecamOverlayRect(facecam, vw, vh);
  const pos = avoidOverlayInCrop(
    crop.sx,
    crop.sy,
    crop.sw,
    crop.sh,
    fx,
    fy,
    overlay,
    vw,
    vh
  );
  const gSlide = (layout.vertical ? 0 : -1) * width * 0.05 * (1 - ease);
  const gDy = (layout.vertical ? -1 : 0) * height * 0.04 * (1 - ease);
  ctx.save();
  ctx.beginPath();
  ctx.rect(g.x, g.y, g.w, g.h);
  ctx.clip();
  ctx.drawImage(
    video,
    pos.sx,
    pos.sy,
    crop.sw,
    crop.sh,
    g.x + gSlide,
    g.y + gDy,
    g.w,
    g.h
  );
  ctx.restore();

  // Facecam panel: close-up crop around the streamer's face.
  const c = layout.cam;
  const camCrop = computeFacecamCrop(vw, vh, facecam, c.w, c.h);
  const cSlide = (layout.vertical ? 0 : 1) * width * 0.05 * (1 - ease);
  const cDy = (layout.vertical ? 1 : 0) * height * 0.04 * (1 - ease);
  ctx.save();
  ctx.beginPath();
  ctx.rect(c.x, c.y, c.w, c.h);
  ctx.clip();
  ctx.drawImage(
    video,
    camCrop.sx,
    camCrop.sy,
    camCrop.sw,
    camCrop.sh,
    c.x + cSlide,
    c.y + cDy,
    c.w,
    c.h
  );
  ctx.restore();

  if (layout.vertical) {
    // Metallic divider across the seam.
    const lineY = layout.seamY * height;
    const grad = ctx.createLinearGradient(0, 0, width, 0);
    grad.addColorStop(0, "#59606e");
    grad.addColorStop(0.5, "#eef1f6");
    grad.addColorStop(1, "#59606e");
    ctx.fillStyle = grad;
    ctx.fillRect(0, lineY - 1, width, 2);

    // Caption band over the seam keeps subtitles readable between panels.
    const band = Math.min(height * 0.16, 190);
    const shade = ctx.createLinearGradient(0, lineY - band, 0, lineY + band);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(0.5, "rgba(0,0,0,0.64)");
    shade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, lineY - band, width, band * 2);
  } else {
    // Metallic divider between the gameplay and facecam panels.
    const lineX = g.w + layout.gap / 2;
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "#59606e");
    grad.addColorStop(0.5, "#eef1f6");
    grad.addColorStop(1, "#59606e");
    ctx.fillStyle = grad;
    ctx.fillRect(lineX - 1, 0, 2, height);

    // Bottom caption gradient across both panels.
    const bottom = ctx.createLinearGradient(0, height * 0.55, 0, height);
    bottom.addColorStop(0, "rgba(0,0,0,0)");
    bottom.addColorStop(1, "rgba(0,0,0,0.72)");
    ctx.fillStyle = bottom;
    ctx.fillRect(0, height * 0.55, width, height * 0.45);
  }
  ctx.restore();
}

/** Rounded-rect metallic border used by the PIP bubbles. */
function drawBubbleFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, "#eef1f6");
  grad.addColorStop(0.5, "#8b93a3");
  grad.addColorStop(1, "#3b4250");
  ctx.strokeStyle = grad;
  ctx.lineWidth = 3;
  roundRect(ctx, x, y, w, h, radius);
  ctx.stroke();
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.lineWidth = 1;
  roundRect(ctx, x - 2, y - 2, w + 4, h + 4, radius + 2);
  ctx.stroke();
}

/** Full frame, letterboxed over a blurred cover background. */
function drawFit(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  face: FaceBox | null,
  enter: number
) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  ctx.save();
  ctx.globalAlpha *= clamp(enter, 0, 1);
  ctx.filter = "blur(22px) brightness(0.48)";
  drawCover(ctx, video, width, height, face, 0, 0);
  ctx.filter = "none";
  const scale = Math.min(width / vw, height / vh);
  const tw = vw * scale;
  const th = vh * scale;
  ctx.drawImage(video, (width - tw) / 2, (height - th) / 2, tw, th);
  ctx.restore();
}

/**
 * Generic multi-panel layout for 3 and 4 speakers. Vertical output stacks the
 * panels, landscape output puts them in columns; four always uses a 2x2 grid.
 * Panels slide in from their edge while `enter` rises.
 */
function drawPanels(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  boxes: FaceBox[],
  count: number,
  enter: number
) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const ease = clamp(enter, 0, 1);
  const gap = Math.max(4, Math.round(Math.min(width, height) * 0.012));
  const vertical = height >= width;
  const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
  if (count <= 3) {
    if (vertical) {
      const h = (height - gap * 2) / 3;
      for (let i = 0; i < 3; i++) rects.push({ x: 0, y: i * (h + gap), w: width, h });
    } else {
      const w = (width - gap * 2) / 3;
      for (let i = 0; i < 3; i++) rects.push({ x: i * (w + gap), y: 0, w, h: height });
    }
  } else {
    const w = (width - gap) / 2;
    const h = (height - gap) / 2;
    rects.push(
      { x: 0, y: 0, w, h },
      { x: w + gap, y: 0, w, h },
      { x: 0, y: h + gap, w, h },
      { x: w + gap, y: h + gap, w, h }
    );
  }

  ctx.save();
  ctx.globalAlpha *= ease;
  ctx.fillStyle = "#04060c";
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i];
    const face = boxes[i] ?? null;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    if (!face) {
      // No speaker for this panel: a dark blurred backdrop instead of
      // repeating the first face across every empty panel.
      const bg = computeFramedCrop(vw, vh, rect.w, rect.h, null, 0, 0);
      ctx.filter = "blur(22px) brightness(0.45)";
      ctx.drawImage(video, bg.sx, bg.sy, bg.sw, bg.sh, rect.x, rect.y, rect.w, rect.h);
      ctx.filter = "none";
      ctx.fillStyle = "rgba(4, 6, 12, 0.45)";
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.restore();
      continue;
    }
    const crop = computeFramedCrop(vw, vh, rect.w, rect.h, face, 0, 0);
    const dirX = rect.x + rect.w / 2 < width / 2 ? -1 : 1;
    const dirY = rect.y + rect.h / 2 < height / 2 ? -1 : 1;
    const dx = (vertical ? 0 : dirX) * width * 0.05 * (1 - ease);
    const dy = (vertical ? dirY : 0) * height * 0.04 * (1 - ease);
    ctx.drawImage(
      video,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      rect.x + dx,
      rect.y + dy,
      rect.w,
      rect.h
    );
    ctx.restore();
  }
  // Metallic dividers between panels.
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, "#59606e");
  grad.addColorStop(0.5, "#eef1f6");
  grad.addColorStop(1, "#59606e");
  ctx.fillStyle = grad;
  if (count <= 3) {
    if (vertical) {
      const h = (height - gap * 2) / 3;
      ctx.fillRect(0, h + gap / 2 - 1, width, 2);
      ctx.fillRect(0, 2 * h + gap * 1.5 - 1, width, 2);
    } else {
      const w = (width - gap * 2) / 3;
      ctx.fillRect(w + gap / 2 - 1, 0, 2, height);
      ctx.fillRect(2 * w + gap * 1.5 - 1, 0, 2, height);
    }
  } else {
    ctx.fillRect(width / 2 - 1, 0, 2, height);
    ctx.fillRect(0, height / 2 - 1, width, 2);
  }
  ctx.restore();
}

/** Speaker bubble rectangle for the screen-share layout. */
function screenShareBubbleRect(width: number, height: number) {
  const vertical = height >= width;
  const size = Math.round(Math.min(width, height) * 0.26);
  const bw = Math.round(size * 0.92);
  const bh = size;
  const margin = Math.round(Math.min(width, height) * 0.035);
  return { bx: width - bw - margin, by: vertical ? margin : height - bh - margin, bw, bh };
}

/** Presentation/screen recording: whole frame plus a speaker bubble. */
function drawScreenShare(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  face: FaceBox | null,
  enter: number
) {
  drawFit(ctx, video, width, height, null, enter);
  if (!face) return;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const { bx, by, bw, bh } = screenShareBubbleRect(width, height);
  const crop = computeFacecamCrop(vw, vh, face, bw, bh);
  ctx.save();
  ctx.globalAlpha *= clamp(enter, 0, 1);
  ctx.beginPath();
  roundRect(ctx, bx, by, bw, bh, 16);
  ctx.clip();
  ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, bx, by, bw, bh);
  ctx.restore();
  drawBubbleFrame(ctx, bx, by, bw, bh, 16);
}

/** PIP face bubble rectangle for the bubble layout. */
function bubbleRect(width: number, height: number) {
  const vertical = height >= width;
  const bw = Math.round(Math.min(width * 0.36, height * 0.3));
  const bh = Math.round(bw * 0.78);
  const margin = Math.round(Math.min(width, height) * 0.035);
  return { bx: width - bw - margin, by: vertical ? margin : height - bh - margin, bw, bh };
}

/**
 * PIP layout: the frame fills the output and a rounded face bubble sits in a
 * corner (top-right on vertical so burned captions stay clear, bottom-right
 * on landscape).
 */
function drawBubble(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  face: FaceBox | null,
  cam: FaceBox | null,
  enter: number
) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const ease = clamp(enter, 0, 1);
  ctx.save();
  ctx.globalAlpha *= ease;
  drawCover(ctx, video, width, height, cam ? null : face, 0, 0);
  const camBox = cam ?? face;
  if (camBox) {
    const { bx, by, bw, bh } = bubbleRect(width, height);
    const crop = computeFacecamCrop(vw, vh, camBox, bw, bh);
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, bx, by, bw, bh, 18);
    ctx.clip();
    ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, bx, by, bw, bh);
    ctx.restore();
    drawBubbleFrame(ctx, bx, by, bw, bh, 18);
  }
  ctx.restore();
}

export type AutoLayoutState = {
  layout: LayoutKind;
  from: LayoutKind | null;
  weight: number;
  faces: FaceBox[];
  facecam: FaceBox | null;
  focus: FaceBox | null;
  /** Clip time in seconds; defaults to the media clock. Keeps punch-in deterministic. */
  time?: number;
  /** Punch-in zoom towards the active face: 0 disables, defaults to 0.08. */
  punchIn?: number;
  /** Planned shot size for full-frame layouts; replaces the slow punch-in. */
  zoom?: number;
};

/** Default punch-in zoom (8%), hard-capped so it never exceeds 1.1x. */
const PUNCH_IN_DEFAULT = 0.08;
const PUNCH_IN_LIMIT = 0.1;
/** Seconds the zoom takes to ease from 1x to its full amount. */
const PUNCH_IN_SECONDS = 3;
/** Face drift that counts as a new target, as a fraction of the short side. */
const PUNCH_IN_DRIFT = 0.2;

type PunchAnchor = {
  layout: LayoutKind;
  x: number;
  y: number;
  /** Clip time the punch restarted at. */
  since: number;
  /** Last clip time drawn, used to notice seeks and rewinds. */
  last: number;
};

/**
 * Punch-in anchors, one per canvas context: a preview and an export never
 * share state, and the anchor only advances on the clip clock (never wall
 * time), so the same frame sequence always renders the same zoom.
 */
const punchAnchors = new WeakMap<CanvasRenderingContext2D, PunchAnchor>();

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/**
 * Subtle punch-in for layouts with one main face (fill, bubble, screenshare):
 * 1x -> 1 + punchIn over ~3s, eased, restarted when the active face target
 * changes. Returns null for multi-panel layouts and when `punchIn` is 0.
 */
function punchInTransform(
  ctx: CanvasRenderingContext2D,
  state: AutoLayoutState,
  video: HTMLVideoElement,
  width: number,
  height: number
): { scale: number; x: number; y: number } | null {
  const layout = state.layout;
  const punchable =
    layout === "fill" || layout === "bubble" || layout === "screenshare";
  const amount = clamp(state.punchIn ?? PUNCH_IN_DEFAULT, 0, PUNCH_IN_LIMIT);
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const face = punchable
    ? (layout === "bubble" ? state.facecam ?? state.faces[0] : state.faces[0]) ??
      null
    : null;
  if (!punchable || amount <= 0 || !vw || !vh || !face) {
    // Leaving a punchable layout (or disabling it) drops the anchor so the
    // zoom eases in from 1x again next time instead of resuming mid-way.
    punchAnchors.delete(ctx);
    return null;
  }

  if (layout === "fill" && state.zoom !== undefined) return null;

  const time = state.time ?? video.currentTime ?? 0;
  const cx = face.x + face.w / 2;
  const cy = face.y + face.h / 2;
  const prev = punchAnchors.get(ctx);
  // A new speaker (big jump), a new layout, a seek or a rewind restarts the
  // punch; tracker jitter around the same face keeps the current anchor.
  let anchor: PunchAnchor;
  if (
    !prev ||
    prev.layout !== layout ||
    time < prev.since ||
    time - prev.last > 1.5 ||
    Math.hypot(cx - prev.x, cy - prev.y) > Math.min(vw, vh) * PUNCH_IN_DRIFT
  ) {
    anchor = { layout, x: cx, y: cy, since: time, last: time };
    punchAnchors.set(ctx, anchor);
  } else {
    prev.last = time;
    anchor = prev;
  }

  const progress = clamp((time - anchor.since) / PUNCH_IN_SECONDS, 0, 1);
  const scale = 1 + amount * smoothstep(progress);

  // Zoom towards the active face: the bubble centre for PIP layouts, the
  // face mapped through the cover crop for a plain fill.
  let x = width / 2;
  let y = height / 2;
  if (layout === "bubble" || layout === "screenshare") {
    const rect =
      layout === "bubble"
        ? bubbleRect(width, height)
        : screenShareBubbleRect(width, height);
    x = rect.bx + rect.bw / 2;
    y = rect.by + rect.bh / 2;
  } else {
    const crop = computeFramedCrop(vw, vh, width, height, face, 0, 0);
    x = clamp(((cx - crop.sx) * width) / crop.sw, 0, width);
    y = clamp(((cy - crop.sy) * height) / crop.sh, 0, height);
  }
  return { scale, x, y };
}

/** The planned shot size of a full-frame layout, centred on the face. */
function shotTransform(
  state: AutoLayoutState,
  video: HTMLVideoElement,
  width: number,
  height: number
): { scale: number; x: number; y: number } | null {
  if (state.layout !== "fill" || state.zoom === undefined) return null;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const face = state.faces[0] ?? null;
  if (!face) return { scale: state.zoom, x: width / 2, y: height * 0.42 };
  const crop = computeFramedCrop(vw, vh, width, height, face, 0, 0);
  return {
    scale: state.zoom,
    x: clamp(((face.x + face.w / 2 - crop.sx) * width) / crop.sw, 0, width),
    y: clamp(((face.y + face.h / 2 - crop.sy) * height) / crop.sh, 0, height),
  };
}

type TitlePlace = {
  top: number | null;
  face: { top: number; bottom: number } | null;
};

/** Where the main face lands in a full-frame shot, as frame fractions. */
function faceOnFrame(
  state: AutoLayoutState | null,
  video: HTMLVideoElement,
  width: number,
  height: number
): TitlePlace["face"] {
  const face = state?.layout === "fill" ? state.faces[0] : null;
  if (!face || !video.videoWidth || !video.videoHeight) return null;
  const crop = computeFramedCrop(
    video.videoWidth, video.videoHeight, width, height, face, 0, 0
  );
  return {
    top: (face.y - crop.sy) / crop.sh,
    bottom: (face.y + face.h - crop.sy) / crop.sh,
  };
}

/**
 * Opening title as a card, sized for a phone screen and kept clear of the
 * bars the apps draw over the top and bottom.
 */
function drawClipTitle(
  ctx: CanvasRenderingContext2D,
  title: string,
  width: number,
  height: number,
  age: number,
  seconds: number,
  place: TitlePlace
) {
  const motion = titleMotion(age, seconds);
  if (!motion) return;
  const k = Math.min(width, height) / 720;
  const maxWidth = width * 0.8;
  const family = 'system-ui, "Segoe UI", Arial, sans-serif';
  let size = 50 * k;
  let lines: string[] = [];
  // Shrink long titles to three lines instead of covering the speaker.
  for (let step = 0; step < 5; step++) {
    ctx.font = `800 ${size}px ${family}`;
    lines = wrapLines(ctx, title, maxWidth);
    if (lines.length <= 3) break;
    size *= 0.88;
  }
  const lineHeight = size * 1.2;
  const padX = 26 * k;
  const padY = 18 * k;
  const boxWidth =
    Math.max(...lines.map((line) => ctx.measureText(line).width)) + padX * 2;
  const boxHeight = lines.length * lineHeight + padY * 2;
  // Placed once, on its first frame: a title that follows the face is hard
  // to read.
  place.top ??= titleTop(boxHeight / height, height > width, place.face);
  const top = place.top * height;
  ctx.save();
  ctx.globalAlpha = motion.opacity;
  ctx.translate(width / 2, top + boxHeight / 2 - motion.lift * 60 * k);
  ctx.scale(motion.scale, motion.scale);
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 24 * k;
  ctx.shadowOffsetY = 8 * k;
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, -boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight, 20 * k);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#0d0f14";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => {
    ctx.fillText(line, 0, -boxHeight / 2 + padY + lineHeight * (i + 0.5));
  });
  ctx.restore();
}

/** Thin bar along the top edge, where no app covers it. */
function drawClipProgress(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fraction: number,
  color: string
) {
  const barHeight = Math.max(4, Math.min(width, height) * 0.01);
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(0, 0, width, barHeight);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width * clamp(fraction, 0, 1), barHeight);
  ctx.restore();
}

/**
 * Draws the current layout with a crossfade from the previous one. Every
 * layer draws itself at `enter` opacity, so switching Fill -> Split slides the
 * panels in over the outgoing frame instead of hard-cutting.
 */
export function drawAutoLayout(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  state: AutoLayoutState
) {
  const drawLayer = (layout: LayoutKind, enter: number) => {
    const pair: [FaceBox, FaceBox] | null =
      state.faces.length >= 2 ? [state.faces[0], state.faces[1]] : null;
    switch (layout) {
      case "fit":
        drawFit(ctx, video, width, height, state.faces[0] ?? null, enter);
        break;
      case "split":
        if (pair) drawSplitScreen(ctx, video, width, height, pair, enter);
        else drawFit(ctx, video, width, height, state.faces[0] ?? null, enter);
        break;
      case "three":
        drawPanels(ctx, video, width, height, state.faces, 3, enter);
        break;
      case "four":
        drawPanels(ctx, video, width, height, state.faces, 4, enter);
        break;
      case "screenshare":
        drawScreenShare(ctx, video, width, height, state.faces[0] ?? null, enter);
        break;
      case "gameplay": {
        const cam = state.facecam ?? state.faces[0] ?? null;
        if (cam) {
          drawGameplaySplit(
            ctx,
            video,
            width,
            height,
            state.focus,
            cam,
            enter
          );
        } else {
          drawFit(ctx, video, width, height, null, enter);
        }
        break;
      }
      case "bubble":
        drawBubble(
          ctx,
          video,
          width,
          height,
          state.faces[0] ?? null,
          state.facecam,
          enter
        );
        break;
      default:
        ctx.save();
        ctx.globalAlpha *= clamp(enter, 0, 1);
        drawCover(ctx, video, width, height, state.faces[0] ?? null, 0, 0);
        ctx.restore();
    }
  };

  ctx.save();
  ctx.fillStyle = "#04060c";
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  if (state.from && state.from !== state.layout && state.weight < 1) {
    drawLayer(state.from, 1);
  }
  // Punch-in only ever zooms the incoming single-face layer, never the
  // multi-panel layer it crossfades from.
  const punch =
    shotTransform(state, video, width, height) ??
    punchInTransform(ctx, state, video, width, height);
  ctx.save();
  if (punch && punch.scale > 1.0001) {
    ctx.translate(punch.x, punch.y);
    ctx.scale(punch.scale, punch.scale);
    ctx.translate(-punch.x, -punch.y);
  }
  drawLayer(state.layout, state.from ? state.weight : 1);
  ctx.restore();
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

function computeFramedCrop(
  vw: number,
  vh: number,
  width: number,
  height: number,
  face: FaceBox | null,
  offsetX: number,
  offsetY: number
) {
  const tw = width;
  const th = height;
  const scale = Math.max(tw / vw, th / vh);

  const sw = tw / scale;
  const sh = th / scale;

  let cx = vw / 2;
  let cy = vh / 2;
  if (face) {
    cx = face.x + face.w / 2;
    cy = face.y + face.h / 2;
  }
  cx += offsetX * sw * 0.5;
  cy += offsetY * sh * 0.5;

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

/**
 * Decorates words with emojis without changing the word count, so the active
 * word index keeps pointing at the right word.
 */
function decorateWords(words: string[], mode: EmojiMode): string[] {
  if (mode === "none" || words.length === 0) return words;
  if (mode === "auto") {
    return words.map((word) => {
      const emoji = getEmojiForWord(word);
      return emoji ? `${word} ${emoji}` : word;
    });
  }

  const decorated = [...words];
  const firstEmoji = getEmojiForWord(words[0]);
  const lastEmoji = getEmojiForWord(words[words.length - 1]);
  if ((mode === "start" || mode === "both") && firstEmoji) {
    decorated[0] = `${firstEmoji} ${decorated[0]}`;
  }
  if ((mode === "end" || mode === "both") && lastEmoji && words.length > 1) {
    decorated[decorated.length - 1] = `${decorated[decorated.length - 1]} ${lastEmoji}`;
  }
  return decorated;
}

function measureWordBox(
  ctx: CanvasRenderingContext2D,
  word: string,
  lineHeight: number
) {
  // Keep the caller's font so the box matches the drawn text, and use the
  // real glyph bounds so it hugs the word.
  const metrics = ctx.measureText(word);
  const ascent = metrics.actualBoundingBoxAscent || lineHeight * 0.35;
  const descent = metrics.actualBoundingBoxDescent || lineHeight * 0.15;
  return {
    w: metrics.width,
    h: ascent + descent,
    offsetY: (descent - ascent) / 2,
  };
}

function readableTextOn(color: string): string {
  const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!hex) return "#ffffff";
  const value =
    hex[1].length === 3
      ? hex[1]
          .split("")
          .map((c) => c + c)
          .join("")
      : hex[1];
  const rgb = [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
  const luminance = (channels: number[]) => {
    const [r, g, b] = channels.map((channel) => {
      const c = channel / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: number[], b: number[]) => {
    const [hi, lo] =
      luminance(a) > luminance(b)
        ? [luminance(a), luminance(b)]
        : [luminance(b), luminance(a)];
    return (hi + 0.05) / (lo + 0.05);
  };
  const white = [255, 255, 255];
  const dark = [21, 24, 39];
  return contrast(rgb, white) >= contrast(rgb, dark) ? "#ffffff" : "#151827";
}

// One-shot word entrance. The active word pops once when it becomes active
// (scale 0.82 -> 1.02 -> 1.0 over ~220ms) and then settles; it must not pulse
// for as long as it stays active. Everything is derived from the clip time and
// the word's start time, so preview and export frames agree.
const WORD_ENTRANCE_SECONDS = 0.22;

function wordEntranceProgress(
  activeWordStart: number | undefined,
  time: number
): number | null {
  if (activeWordStart === undefined) return null;
  return clamp((time - activeWordStart) / WORD_ENTRANCE_SECONDS, 0, 1);
}

function wordPopScale(progress: number): number {
  if (progress >= 1) return 1;
  if (progress < 0.35) {
    // Overshoot: 0.82 -> 1.02, easing out.
    const q = progress / 0.35;
    const eased = 1 - Math.pow(1 - q, 3);
    return 0.82 + 0.2 * eased;
  }
  // Settle back: 1.02 -> 1.0.
  const q = (progress - 0.35) / 0.65;
  const eased = 1 - Math.pow(1 - q, 2);
  return 1.02 - 0.02 * eased;
}

function getAnimationScale(
  animation: CaptionAnimation,
  wordPop: boolean,
  active: boolean,
  time: number,
  activeWordStart?: number
): number {
  if (!wordPop || !active) return 1;
  const progress = wordEntranceProgress(activeWordStart, time);
  // No word timing (e.g. the static style preview): no animation.
  if (progress === null) return 1;
  switch (animation) {
    case "pop": return wordPopScale(progress);
    case "scale": return 1 + (wordPopScale(progress) - 1) * 0.5;
    case "shake": return 1 + 0.03 * Math.sin(progress * Math.PI * 8) * (1 - progress);
    default: return 1;
  }
}

function getAnimationOffset(
  animation: CaptionAnimation,
  active: boolean,
  time: number,
  activeWordStart?: number
): { x: number; y: number } {
  if (!active) return { x: 0, y: 0 };
  const progress = wordEntranceProgress(activeWordStart, time);
  if (progress === null) return { x: 0, y: 0 };
  const settle = Math.pow(1 - progress, 3);
  switch (animation) {
    case "bounce": return { x: 0, y: 10 * settle };
    case "slide-up": return { x: 0, y: -10 * settle };
    case "slide-down": return { x: 0, y: 10 * settle };
    case "shake": return { x: 3 * Math.sin(progress * Math.PI * 8) * settle, y: 0 };
    case "fade": return { x: 0, y: 0 };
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
  time: number,
  activeWordStart?: number
) {
  const fs = options.fontSize;
  ctx.font = `${options.italic ? "italic " : ""}${options.fontWeight} ${fs}px ${options.fontFamily}`;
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
  // Fade animation: ramp the line alpha (the flag used to do nothing).
  const fadeAlpha =
    animation === "fade" ? clamp(0.55 + 0.45 * Math.sin(time * 2), 0, 1) : 1;
  const uppercase = options.uppercase;
  const letterSpacing = options.letterSpacing;
  const drawY = y;

  // Lines arrive already emoji-decorated from drawCaption; a word and its
  // emoji are joined by a non-breaking space so they stay one token.
  const words = line.split(" ").filter(Boolean);
  // Measure the text that is actually drawn: uppercase glyphs are wider than
  // lowercase ones, so measuring the raw word would overlap the next word.
  const displays = words.map((word) => (uppercase ? word.toUpperCase() : word));

  // Let the canvas apply letter spacing so measuring and drawing agree.
  ctx.letterSpacing = `${letterSpacing}px`;
  const spaceWidth = ctx.measureText(" ").width;
  let totalWidth = 0;
  const wordWidths: number[] = [];
  displays.forEach((display) => {
    const w = ctx.measureText(display).width;
    wordWidths.push(w);
    totalWidth += w + spaceWidth;
  });
  totalWidth -= spaceWidth; // remove last space
  
  let x = width * options.xPosition - totalWidth / 2;

  // Solid bar behind the whole line, like classic subtitle presets.
  if (options.lineBackground) {
    const padding = options.lineBackgroundPadding ?? 14;
    const full = options.lineBackgroundFull === true;
    const barWidth = full ? width : totalWidth + padding * 2;
    const barHeight = lineHeight + padding * (full ? 1.6 : 1);
    const barX = full ? 0 : width * options.xPosition - barWidth / 2;
    const barY = drawY - barHeight / 2;
    ctx.save();
    ctx.fillStyle = options.lineBackground;
    roundRect(
      ctx,
      barX,
      barY,
      barWidth,
      barHeight,
      full ? 0 : options.lineBackgroundRadius ?? 8
    );
    ctx.fill();
    if (options.lineBackgroundBorder) {
      ctx.strokeStyle = options.lineBackgroundBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  words.forEach((word, wi) => {
    const wordWidth = wordWidths[wi];
    const wordPop =
      options.animation === "pop" ||
      options.animation === "bounce" ||
      options.animation === "scale";
    const active =
      (options.style === "karaoke" ||
        options.highlightKeywords ||
        Boolean(options.wordUnderline) ||
        wordPop) &&
      activeWordIndex !== null &&
      wi === activeWordIndex;
    const key = options.highlightKeywords && isKeyword(word.replace(/[^\w]/g, ""), keywords);
    const display = displays[wi];
    // Words that have not been spoken yet stay dimmed, like OpusClip's
    // progressive caption reveal.
    const upcoming =
      activeWordIndex !== null && activeWordIndex >= 0 && wi > activeWordIndex;
    const wordAlpha = (upcoming ? 0.55 : 1) * fadeAlpha;
    // The base caption sits on the line background; only the active or
    // keyword word gets an emphasis box on top of it.
    const boxed = wordBox && (key || active);
    const boxColor = !boxed
      ? ""
      : active
        ? accent
        : key
          ? highlightColor || accent
          : wordBoxColor;

    const offset = getAnimationOffset(animation, active, time, activeWordStart);
    const scale = getAnimationScale(animation, true, active, time, activeWordStart);

    // Word box highlight — drawn first so the word stays readable on top,
    // with the same animation transform as the text and sized to its glyphs.
    if (boxed) {
      const { w: bw, h: bh, offsetY } = measureWordBox(
        ctx,
        display,
        lineHeight
      );
      const padding = options.wordBoxPadding;
      const radius = options.wordBoxRadius;
      ctx.save();
      ctx.globalAlpha = wordAlpha;
      ctx.translate(
        x + wordWidth / 2 + offset.x,
        drawY + offset.y + offsetY
      );
      if (scale !== 1) ctx.scale(scale, scale);
      ctx.fillStyle = boxColor;
      roundRect(ctx, -bw / 2 - padding, -bh / 2 - padding / 2, bw + padding * 2, bh + padding, radius);
      ctx.fill();
      ctx.restore();
    }

    // Accent underline below the active word (Popline preset).
    if (options.wordUnderline && active) {
      const { w: uw } = measureWordBox(ctx, display, lineHeight);
      ctx.save();
      ctx.globalAlpha = wordAlpha;
      ctx.translate(
        x + wordWidth / 2 + offset.x,
        drawY + offset.y + lineHeight * 0.4
      );
      if (scale !== 1) ctx.scale(scale, scale);
      ctx.fillStyle = options.wordUnderline;
      roundRect(ctx, -uw / 2 - 2, -3, uw + 4, 6, 3);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = wordAlpha;
    ctx.translate(x + wordWidth / 2 + offset.x, drawY + offset.y);
    if (scale !== 1) ctx.scale(scale, scale);

    if (boxed) {
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
    } else if (glow) {
      ctx.shadowColor = options.glowColor;
      ctx.shadowBlur = 15;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    } else if (shadow) {
      ctx.shadowColor = options.shadowColor;
      ctx.shadowBlur = options.shadowBlur;
      ctx.shadowOffsetX = options.shadowOffsetX;
      ctx.shadowOffsetY = options.shadowOffsetY;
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
    if (boxed) fill = readableTextOn(boxColor);
    else if (active) fill = accent;
    else if (key && highlightColor) fill = highlightColor;
    ctx.fillStyle = fill;
    ctx.fillText(display, 0, 0);

    ctx.restore();

    x += wordWidth + spaceWidth;
  });

  ctx.letterSpacing = "0px";
  return words.length;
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
  time: number = 0,
  activeWordStart?: number
) {
  const baseOptions = getCaptionOptions(style, captionOptions);
  // Presets are designed for a 720-wide frame: scale every pixel metric with
  // the export size so 1080p (and the half-resolution fast mode) look the same.
  const k = Math.min(width, height) / 720;
  const options: CaptionOptions =
    Math.abs(k - 1) < 0.001
      ? baseOptions
      : {
          ...baseOptions,
          fontSize: baseOptions.fontSize * k,
          strokeWidth: baseOptions.strokeWidth * k,
          letterSpacing: baseOptions.letterSpacing * k,
          shadowBlur: baseOptions.shadowBlur * k,
          shadowOffsetX: baseOptions.shadowOffsetX * k,
          shadowOffsetY: baseOptions.shadowOffsetY * k,
          wordBoxPadding: baseOptions.wordBoxPadding * k,
          wordBoxRadius: baseOptions.wordBoxRadius * k,
          lineBackgroundPadding:
            (baseOptions.lineBackgroundPadding ?? 0) * k,
          lineBackgroundRadius: (baseOptions.lineBackgroundRadius ?? 0) * k,
        };

  // Tidy the cue text (spacing, punctuation, capitalization) and optionally
  // mask profanity. Both steps keep the word count identical, so the active
  // word index stays aligned with the cue's word list.
  const countTokens = (value: string) => value.split(" ").filter(Boolean).length;
  const normalized = normalizeCaptionText(text);
  let captionText =
    countTokens(normalized) === countTokens(text) ? normalized : text;
  if (options.profanityMask) {
    // Per word, so nothing outside a profane word is touched.
    captionText = captionText
      .split(" ")
      .map((word) => maskProfanity(word))
      .join(" ");
  }

  // Keep only a few words around the active one, like OpusClip.
  let activeIndex = activeWordIndex;
  const windowSize = options.wordWindow ?? 0;
  if (windowSize > 0 && activeWordIndex !== null && activeWordIndex >= 0) {
    const words = captionText.split(/\s+/).filter(Boolean);
    if (words.length > windowSize) {
      // Fixed pages of words instead of a sliding window, so the caption does
      // not reflow on every single word.
      const page = Math.floor(activeWordIndex / windowSize);
      const from = Math.min(
        page * windowSize,
        Math.max(0, words.length - windowSize)
      );
      const to = from + windowSize;
      captionText = words.slice(from, to).join(" ");
      activeIndex = activeWordIndex - from;
    }
  }

  const fs = options.fontSize;
  ctx.font = `${options.italic ? "italic " : ""}${options.fontWeight} ${fs}px ${options.fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Emojis are added once per caption, not once per wrapped line. The
  // non-breaking space keeps a word and its emoji on the same token.
  const decoratedText = decorateWords(
    captionText.split(/\s+/).filter(Boolean),
    options.emojiMode
  )
    .map((word) => word.replace(/ /g, "\u00A0"))
    .join(" ");

  // Wrap with the font actually drawn: uppercase and letter spacing change
  // the glyph widths.
  ctx.letterSpacing = `${options.letterSpacing}px`;
  const lines = wrapLines(
    ctx,
    decoratedText,
    width * 0.88,
    (value) =>
      ctx.measureText(options.uppercase ? value.toUpperCase() : value).width
  );
  ctx.letterSpacing = "0px";

  const lineHeight = fs * options.lineHeight;
  const countWords = (line: string) => line.split(" ").filter(Boolean).length;
  // When the caption needs more lines than allowed, keep the window of lines
  // that contains the active word instead of always the first ones.
  let firstLine = 0;
  if (lines.length > options.maxLines && activeIndex !== null && activeIndex >= 0) {
    let seen = 0;
    for (let i = 0; i < lines.length; i++) {
      const count = countWords(lines[i]);
      if (activeIndex < seen + count) {
        firstLine = Math.min(i, lines.length - options.maxLines);
        break;
      }
      seen += count;
    }
  }
  const limitedLines = lines.slice(firstLine, firstLine + options.maxLines);
  const totalHeight = limitedLines.length * lineHeight;
  const centerStart = height * options.yPosition - totalHeight / 2;

  // The active word index comes from the whole clip's word list, so shift it
  // by the words on dropped lines and on earlier drawn lines.
  let wordOffset = lines
    .slice(0, firstLine)
    .reduce((sum, line) => sum + countWords(line), 0);
  limitedLines.forEach((line, index) => {
    const y = centerStart + index * lineHeight + lineHeight / 2;
    const drawn = drawCaptionLine(
      ctx,
      line,
      style,
      width,
      y,
      lineHeight,
      activeIndex === null ? null : activeIndex - wordOffset,
      keywords,
      options,
      time,
      activeWordStart
    );
    wordOffset += drawn;
  });
}

/**
 * Draws a sample of a caption style on a small canvas so the UI can show an
 * honest preview of what each style renders, using the same drawing code as
 * the exported video.
 */
export function drawCaptionPreview(
  canvas: HTMLCanvasElement,
  style: CaptionStyle,
  text: string,
  keywords: string[] = []
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, "#2b3138");
  bg.addColorStop(1, "#0c0f12");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(
    w * 0.72,
    h * 0.22,
    2,
    w * 0.72,
    h * 0.22,
    w * 0.7
  );
  glow.addColorStop(0, "rgba(230, 197, 144, 0.22)");
  glow.addColorStop(1, "rgba(230, 197, 144, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const shade = ctx.createLinearGradient(0, h * 0.35, 0, h);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,0.8)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, h * 0.35, w, h * 0.65);

  // Scale the preset's pixel metrics to the preview font size, keeping its
  // own maxLines and yPosition so the sample matches the real style.
  const preset = DEFAULT_CAPTION_OPTIONS[style] || DEFAULT_CAPTION_OPTIONS.clean;
  const previewFontSize = 26;
  // drawCaption scales these again for the canvas size, so undo that here.
  const scale = (previewFontSize * 720) / Math.min(w, h) / preset.fontSize;
  drawCaption(ctx, text, style, w, h, 0, keywords, {
    fontSize: preset.fontSize * scale,
    strokeWidth: preset.strokeWidth * scale,
    letterSpacing: preset.letterSpacing * scale,
    shadowBlur: preset.shadowBlur * scale,
    shadowOffsetX: preset.shadowOffsetX * scale,
    shadowOffsetY: preset.shadowOffsetY * scale,
    wordBoxPadding: preset.wordBoxPadding * scale,
    wordBoxRadius: preset.wordBoxRadius * scale,
    lineBackgroundPadding:
      preset.lineBackgroundPadding === undefined
        ? undefined
        : preset.lineBackgroundPadding * scale,
    lineBackgroundRadius:
      preset.lineBackgroundRadius === undefined
        ? undefined
        : preset.lineBackgroundRadius * scale,
  });
}

/** Draws one caption at export size on a transparent canvas. */
export function drawCaptionFrame(
  canvas: HTMLCanvasElement,
  style: CaptionStyle,
  text: string,
  keywords: string[] = [],
  activeWordIndex: number | null = null
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!text.trim()) return;
  drawCaption(
    ctx,
    text,
    style,
    canvas.width,
    canvas.height,
    activeWordIndex,
    keywords
  );
}

/**
 * Draws a stock overlay as a full-frame cover crop. The source is either a
 * live video element (realtime export) or a decoded VideoSample (offline MP4
 * export), both exposing a size and a draw path.
 */
function drawBrollCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | OfflineBrollFrame,
  width: number,
  height: number,
  alpha: number
) {
  const isFrame = typeof (source as OfflineBrollFrame).draw === "function";
  const sw = isFrame
    ? (source as OfflineBrollFrame).displayWidth
    : (source as HTMLVideoElement).videoWidth;
  const sh = isFrame
    ? (source as OfflineBrollFrame).displayHeight
    : (source as HTMLVideoElement).videoHeight;
  if (!sw || !sh) return;
  const scale = Math.max(width / sw, height / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (width - dw) / 2;
  const dy = (height - dh) / 2;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  if (isFrame) {
    (source as OfflineBrollFrame).draw(ctx, 0, 0, sw, sh, dx, dy, dw, dh);
  } else {
    ctx.drawImage(source as HTMLVideoElement, dx, dy, dw, dh);
  }
  ctx.restore();
}

export async function exportClip(
  options: ExportOptions
): Promise<{ blob: Blob; mime: string }> {
  const {
    sourceUrl,
    sourceBlob,
    audioUrl,
    kind,
    start,
    end,
    cues,
    wordCues,
    tightenCuts = false,
    autoEdit = false,
    soundEffects = false,
    broll = [],
    style,
    captionOptions,
    title,
    keywords,
    width = 720,
    height = 1280,
    fps = 30,
    detectFaces = false,
    splitScreen = true,
    layout: layoutMode,
    onLayout,
    videoBitrate,
    onFormat,
    onWarning,
    offsetX = 0,
    offsetY = 0,
    onProgress,
    onCanvas,
    onFace,
    signal,
  } = options;

  if (signal?.aborted) throw new Error("ABORTED");
  if (!canExportVideo()) throw new Error("UNSUPPORTED_EXPORT");
  if (end - start < 0.5) throw new Error("CLIP_TOO_SHORT");
  if (end - start > MAX_EXPORT_SECONDS) {
    throw new Error("CLIP_TOO_LONG");
  }
  const bitrate = videoBitrate ?? exportBitrate(width, height, fps);
  const frameInterval = 1 / Math.max(1, Math.min(60, fps));

  // Rough-cut ranges (filler words, long pauses). They are applied only while
  // the MP4 sink is available: MediaRecorder captures live and cannot splice.
  let cutRanges: CutRange[] =
    tightenCuts && wordCues?.length
      ? findTightenCuts({ words: wordCues, clipStart: start, clipEnd: end })
      : [];
  let cutDeadAirMs = 0;
  // The edit plan uses the same whole-frame cuts as the renderer, so sounds,
  // shot changes and the progress bar stay in sync with the finished clip.
  const editCuts = snapCutRanges(mergeCutRanges(cutRanges), { start, end, fps });
  const toOutput = (time: number) =>
    Math.max(0, time - start - cutDurationBefore(time, editCuts));
  const outputSeconds = Math.max(0.1, toOutput(end));
  const zoomBeats: ZoomBeat[] =
    autoEdit && wordCues?.length
      ? planZoomBeats({
          start,
          end,
          words: punctuatedWords(wordCues, cues),
          cuts: editCuts,
          keywords,
        })
      : [];
  const titlePlace: TitlePlace = { top: null, face: null };
  const titleLength = title ? titleSeconds(title, outputSeconds) : 0;
  const soundCues: SoundCue[] = soundEffects
    ? planSoundCues({
        start,
        end,
        beats: zoomBeats,
        brollStarts: broll.map((item) => item.start),
        titleEnd: title ? start + titleLength : null,
        toOutput,
      })
    : [];

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("NO_CANVAS");
  onCanvas?.(canvas);

  const media = document.createElement(
    kind === "video" ? "video" : "audio"
  ) as HTMLMediaElement;
  if (/^https?:\/\//i.test(sourceUrl)) media.crossOrigin = "anonymous";
  media.src = sourceUrl;
  media.preload = "auto";
  media.muted = true;
  (media as HTMLVideoElement).playsInline = true;
  media.style.cssText =
    "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
  document.body.appendChild(media);

  // YouTube adaptive streams carry video and audio separately. When audioUrl
  // is provided, capture its audio track and mix it into the recording. The
  // element is created only after the video is ready: loading both remote
  // streams at once can starve the second one behind the first.
  let audioEl: HTMLAudioElement | null = null;

  let canvasStream: MediaStream | null = null;
  let mediaStream: MediaStream | null = null;
  let audioStream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let stopped: Promise<Blob> = Promise.resolve(new Blob());
  let mp4Sink: Mp4Sink | null = null;
  let captureClock = 0;
  let lastMp4At = 0;
  let capturing = false;
  let mime = "";
  let raf = 0;
  let syncTimer = 0;
  let rvfcHandle = 0;
  let lastPresented: { mediaTime: number; presentedFrames: number } | null =
    null;
  let currentFace: FaceBox | null = null;
  let faceDetectFrame = 0;
  let lastFrameAt = performance.now();
  // Set by the offline renderer while it draws a decoded frame: the drawing
  // code and the face tracker then read that frame instead of the live media.
  let virtualFrame: { time: number; video: HTMLVideoElement } | null = null;
  const faceTracker =
    kind === "video" && detectFaces
      ? new FaceTracker(() => virtualFrame?.video ?? (media as HTMLVideoElement))
      : null;
  const layoutPlanner =
    kind === "video" && layoutMode
      ? new LayoutPlanner({
          fixed: layoutMode !== "auto" ? layoutMode : undefined,
        })
      : null;
  let lastLayoutReported: LayoutKind | null = null;
  let lastFacecamBox: FaceBox | null = null;
  let faceTimer = 0;
  let startFaceTimer: (() => void) | null = null;
  // Live b-roll elements for the realtime path; empty in the offline path.
  let brollVideos: Array<{
    overlay: BrollOverlay;
    video: HTMLVideoElement;
    url: string;
  }> = [];

  const cleanup = () => {
    if (raf) window.cancelAnimationFrame(raf);
    const video = media as HTMLVideoElement;
    if (rvfcHandle && typeof video.cancelVideoFrameCallback === "function") {
      video.cancelVideoFrameCallback(rvfcHandle);
      rvfcHandle = 0;
    }
    if (faceTimer) window.clearInterval(faceTimer);
    if (syncTimer) window.clearInterval(syncTimer);
    void mp4Sink?.abort();
    mp4Sink = null;
    try {
      if (recorder && recorder.state !== "inactive") recorder.stop();
    } catch {
      // ignore
    }
    for (const entry of brollVideos) {
      try {
        entry.video.pause();
      } catch {
        // ignore
      }
      entry.video.removeAttribute("src");
      URL.revokeObjectURL(entry.url);
    }
    brollVideos = [];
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

  let aborted = false;
  const onAbort = () => {
    aborted = true;
  };
  signal?.addEventListener("abort", onAbort);

  try {
    await waitForMetadata(media);
    await seekTo(media, start);
    if (audioUrl) {
      audioEl = document.createElement("audio");
      if (/^https?:\/\//i.test(audioUrl)) audioEl.crossOrigin = "anonymous";
      audioEl.src = audioUrl;
      audioEl.preload = "auto";
      audioEl.muted = true;
      audioEl.style.cssText =
        "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
      document.body.appendChild(audioEl);
      await waitForMetadata(audioEl);
      await seekTo(audioEl, start);
    }

    // Detection runs on its own timer so face tracking keeps working even
    // if animation frames are throttled (background tab).
    if (faceTracker) {
      const tickFaces = () =>
        void faceTracker.update().then(() => {
          const active = faceTracker.activeBox;
          onFace?.(
            !!active,
            active ? active.x / (media as HTMLVideoElement).videoWidth : 0,
            active ? active.y / (media as HTMLVideoElement).videoHeight : 0
          );
        });
      startFaceTimer = () => {
        tickFaces();
        faceTimer = window.setInterval(tickFaces, 220);
      };
      startFaceTimer();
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

    // A video source with no captured audio would export silent; say so
    // instead of letting the user find out after the render.
    if (kind === "video" && audioTracks.length === 0) onWarning?.("no_audio");

    // Prefer a real MP4 (H.264 + AAC/Opus through WebCodecs) when the browser
    // can encode it; otherwise keep the MediaRecorder (WebM/MP4) path. The
    // MP4 module is imported lazily so mediabunny stays out of the main bundle.
    // Created right before playback so the audio capture origin matches the
    // first video frame (no leading silence in the exported file).
    const startRecording = async () => {
      const { createMp4Sink } = await import("./mp4Sink");
      mp4Sink = await createMp4Sink({
        canvas,
        width,
        height,
        fps,
        videoBitrate: bitrate,
        audioTrack: audioTracks[0] ?? null,
      });
      if (mp4Sink) {
        mime = "video/mp4";
        captureClock = mp4Sink.startedAt;
      } else {
        mime = pickVideoMime(audioTracks.length > 0);
        if (!mime) throw new Error("UNSUPPORTED_RECORDER");
        canvasStream = canvas.captureStream(fps);
        recorder = new MediaRecorder(
          new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]),
          {
            mimeType: mime,
            videoBitsPerSecond: bitrate,
            audioBitsPerSecond: 64_000,
          }
        );
        const chunks: Blob[] = [];
        recorder.addEventListener("dataavailable", (event) => {
          if (event.data.size > 0) chunks.push(event.data);
        });
        stopped = new Promise<Blob>((resolve) => {
          recorder!.addEventListener("stop", () => {
            resolve(new Blob(chunks, { type: mime }));
          });
        });
        recorder.start(500);
      }
      lastMp4At = 0;
      onFormat?.(
        mp4Sink
          ? mp4Sink.format
          : describeRecordedFormat(
              mime,
              audioTracks.length > 0,
              width,
              height,
              bitrate
            )
      );
    };

    const drawFrame = async (brollFrame?: OfflineBrollFrame | null) => {
      // The offline renderer sets virtualFrame: draw the decoded frame at its
      // exact media time instead of whatever the live element shows.
      const time = virtualFrame ? virtualFrame.time : media.currentTime;
      const videoSource = virtualFrame
        ? virtualFrame.video
        : (media as HTMLVideoElement);

      // Rough cut: inside a cut range, pause the MP4 audio capture, seek past
      // the range and queue no video frames. The seek is dead air, so its
      // duration is subtracted from the frame clock to keep the output
      // timeline continuous and A/V in sync.
      if (mp4Sink && capturing && cutRanges.length) {
        const cut = cutRanges.find(
          (range) => time >= range.start && time < range.end
        );
        if (cut) {
          mp4Sink.pauseAudio();
          const seekStartedAt = performance.now();
          try {
            await seekTo(media, cut.end);
          } catch {
            // Never fail the export over a rough cut: leave the source where
            // it is and stop cutting.
            cutRanges = [];
          } finally {
            cutDeadAirMs += performance.now() - seekStartedAt;
            mp4Sink?.resumeAudio();
          }
          return;
        }
      }

      let splitWeight = 0;
      let splitBoxes: [FaceBox, FaceBox] | null = null;
      let gameWeight = 0;
      let gameBoxes: { focus: FaceBox | null; facecam: FaceBox } | null = null;
      let autoState: AutoLayoutState | null = null;
      let dt = 0.016;

      if (faceTracker) {
        faceDetectFrame += 1;
        // Offline, the frame under the tracker must not change while the
        // detector runs, so await it; live playback keeps it in the background.
        if (virtualFrame) {
          // Look at the first frame a few times, so the clip already opens
          // framed on the speaker instead of drifting there.
          const looks = faceDetectFrame === 1 ? 3 : faceDetectFrame % 8 === 0 ? 1 : 0;
          for (let i = 0; i < looks; i++) await faceTracker.update();
        } else if (faceDetectFrame % 10 === 0) {
          void faceTracker.update();
        }
        const nowMs = performance.now();
        // Offline frames are spaced by the output fps, not by wall time.
        dt = virtualFrame
          ? frameInterval
          : Math.min(0.1, Math.max(0.001, (nowMs - lastFrameAt) / 1000));
        lastFrameAt = nowMs;
        currentFace = faceTracker.getBox(dt);
        if (!layoutPlanner && splitScreen) {
          const split = faceTracker.getSplit(dt);
          const cam = faceTracker.getFacecamLayout(dt);
          const focus = faceTracker.getGameplayFocus(dt);
          if (cam.weight > 0.005 && cam.box) {
            gameWeight = cam.weight;
            gameBoxes = { focus, facecam: cam.box };
          } else {
            splitWeight = split.weight;
            splitBoxes = split.boxes;
          }
        }
        if (faceDetectFrame % 10 === 0) {
          const active = faceTracker.activeBox;
          onFace?.(
            !!active,
            active ? active.x / videoSource.videoWidth : 0,
            active ? active.y / videoSource.videoHeight : 0
          );
        }
      } else {
        lastFrameAt = performance.now();
      }

      if (layoutPlanner) {
        const source = videoSource;
        const sample: LayoutSample = faceTracker
          ? faceTracker.getLayoutSample(time)
          : {
              t: time,
              faces: 0,
              speaking: 0,
              landscape: source.videoWidth > source.videoHeight,
            };
        layoutPlanner.update(sample);
        const transition = layoutPlanner.transitionAt(time);
        if (transition.layout !== lastLayoutReported) {
          lastLayoutReported = transition.layout;
          onLayout?.(transition.layout);
        }
        const cam = faceTracker
          ? faceTracker.getFacecamLayout(dt)
          : { weight: 0, box: null };
        let facecam = cam.box;
        if (!facecam && transition.layout === "gameplay") {
          // Hysteresis: the planner can still be showing gameplay for a
          // moment after the facecam drops out; keep the last box so the
          // facecam panel does not flicker away before the layout changes.
          facecam = lastFacecamBox;
        }
        if (facecam) lastFacecamBox = facecam;
        else if (transition.layout !== "gameplay") lastFacecamBox = null;
        autoState = {
          layout: transition.layout,
          from: transition.from,
          weight: transition.weight,
          faces: faceTracker ? faceTracker.getFaceBoxes(4) : [],
          facecam,
          focus: faceTracker ? faceTracker.getGameplayFocus(dt) : null,
          time,
          ...(autoEdit ? { zoom: zoomAt(zoomBeats, start, time) } : {}),
        };
      }

      if (kind === "video") {
        if (autoState) {
          drawAutoLayout(
            ctx,
            videoSource,
            width,
            height,
            autoState
          );
        } else {
          drawCover(
            ctx,
            videoSource,
            width,
            height,
            currentFace,
            offsetX,
            offsetY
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
          if (splitBoxes && splitWeight > 0.005) {
            drawSplitScreen(
              ctx,
              videoSource,
              width,
              height,
              splitBoxes,
              splitWeight
            );
          } else if (gameBoxes && gameWeight > 0.005) {
            drawGameplaySplit(
              ctx,
              videoSource,
              width,
              height,
              gameBoxes.focus,
              gameBoxes.facecam,
              gameWeight
            );
          }
        }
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

      // B-roll: stock footage covers the frame with a short crossfade on both
      // edges. Captions and the title stay on top of it.
      if (broll.length || brollVideos.length) {
        for (const entry of brollVideos) {
          const active =
            time >= entry.overlay.start && time < entry.overlay.end;
          if (!active) {
            if (!entry.video.paused) entry.video.pause();
            continue;
          }
          const target =
            (entry.overlay.offset ?? 0) + (time - entry.overlay.start);
          try {
            if (
              entry.video.readyState >= 2 &&
              Math.abs(entry.video.currentTime - target) > 0.3
            ) {
              entry.video.currentTime = target;
            }
            if (entry.video.paused) {
              void entry.video.play().catch(() => undefined);
            }
          } catch {
            // A stock clip that cannot play is simply left out.
          }
        }
        const overlay = broll.find(
          (item) => time >= item.start - 0.001 && time < item.end
        );
        if (overlay) {
          const fade = Math.min(
            1,
            Math.max(0, (time - overlay.start) / 0.25),
            Math.max(0, (overlay.end - time) / 0.25)
          );
          const live = brollVideos.find(
            (entry) => entry.overlay === overlay
          )?.video;
          const source = brollFrame ?? live;
          if (source && fade > 0.001) {
            drawBrollCover(ctx, source, width, height, fade);
          }
        }
      }

      if (title) {
        if (titlePlace.top === null) {
          titlePlace.face = faceOnFrame(autoState, videoSource, width, height);
        }
        drawClipTitle(
          ctx,
          title,
          width,
          height,
          time - start,
          titleLength,
          titlePlace
        );
      }
      if (autoEdit) {
        drawClipProgress(
          ctx,
          width,
          height,
          toOutput(time) / outputSeconds,
          getCaptionOptions(style, captionOptions).accentColor
        );
      }

      let activeWord: number | null = null;
      // Word timing drives the word window, progressive reveal, keyword
      // emphasis and word animations for every style. Resolve to the latest
      // word that has started (not the first matching one) so boundaries and
      // pauses never flicker back to the previous word.
      if (wordCues) {
        for (let i = 0; i < wordCues.length; i++) {
          if (wordCues[i].start - 0.03 <= time) activeWord = i;
          else break;
        }
      }

      const cue = cues.find(
        (item) => time >= item.start - 0.05 && time <= item.end + 0.08
      );
      if (cue) {
        const styleY =
          options.captionOptions?.yPosition ??
          DEFAULT_CAPTION_OPTIONS[style].yPosition;
        const baseY = safeCaptionY(styleY, width, height);
        let captionY = baseY;
        if (autoState) {
          const fromY = layoutCaptionY(
            autoState.from ?? autoState.layout,
            baseY,
            width,
            height
          );
          const toY = layoutCaptionY(autoState.layout, baseY, width, height);
          captionY = autoState.from
            ? fromY + (toY - fromY) * autoState.weight
            : toY;
        } else if (gameBoxes && gameWeight > 0.005) {
          const target = gameplayCaptionTarget(width, height, baseY);
          captionY = baseY + (target - baseY) * Math.min(1, gameWeight);
        } else if (splitWeight > 0.005) {
          captionY = baseY + (0.5 - baseY) * Math.min(1, splitWeight);
        }
        const splitCaption =
          captionY !== styleY
            ? { ...options.captionOptions, yPosition: captionY }
            : options.captionOptions;
        const cueWordCount = cue.text.split(/\s+/).filter(Boolean).length;
        const baseWord = cue.wordStart ?? 0;
        const relativeWord =
          activeWord === null
            ? null
            : Math.min(
                Math.max(activeWord - baseWord, 0),
                Math.max(0, cueWordCount - 1)
              );
        drawCaption(
          ctx,
          cue.text,
          style,
          width,
          height,
          relativeWord,
          keywords,
          splitCaption,
          time,
          activeWord === null ? undefined : wordCues?.[activeWord]?.start
        );
      }

      if (mp4Sink && capturing) {
        const now = (performance.now() - captureClock - cutDeadAirMs) / 1000;
        if (now - lastMp4At >= frameInterval - 0.004) {
          lastMp4At = now;
          await mp4Sink.addFrame(now, frameInterval);
        }
      }
    };

    // Faster-than-realtime path: with the original file, an MP4-capable
    // browser and no separate audio stream, decode the source directly and
    // encode frame-exactly instead of recording playback. Any failure falls
    // through to the realtime path below, which stays fully intact.
    if (sourceBlob && kind === "video" && !audioUrl) {
      // The offline renderer looks for faces on its own decoded frames. The
      // timer would only repeat that work and slow the export down.
      if (faceTimer) window.clearInterval(faceTimer);
      faceTimer = 0;
      try {
        const { renderMp4Offline } = await import("./mp4Sink");
        const offline = await renderMp4Offline({
          source: sourceBlob,
          canvas,
          width,
          height,
          fps,
          videoBitrate: bitrate,
          start,
          end,
          cutRanges,
          sounds: soundCues,
          broll: broll.map((item) => ({
            start: item.start,
            end: item.end,
            blob: item.blob,
            offset: item.offset,
          })),
          onFormat,
          onWarning,
          onProgress,
          signal,
          drawFrame: async (mediaTime, image, stockFrame) => {
            virtualFrame = { time: mediaTime, video: image };
            try {
              await drawFrame(stockFrame);
            } finally {
              virtualFrame = null;
            }
          },
        });
        if (offline) {
          onProgress?.(100);
          return { blob: offline.blob, mime: offline.mime };
        }
      } catch (err) {
        if (
          aborted ||
          signal?.aborted ||
          (err as Error)?.message === "ABORTED"
        ) {
          throw new Error("ABORTED");
        }
        // Never fail the export because the offline path stumbled: reset the
        // tracking state it may have touched and record in real time instead.
        console.warn(
          "[terrastium] offline export unavailable, falling back to realtime:",
          err
        );
        faceTracker?.reset();
        layoutPlanner?.reset();
        lastLayoutReported = null;
        lastFacecamBox = null;
      }
      titlePlace.top = null;
      faceDetectFrame = 0;
      startFaceTimer?.();
    }

    // Realtime fallback (or realtime-only source): the stock clips play in
    // hidden muted elements and are drawn by the same overlay code.
    if (kind === "video" && broll.length) {
      brollVideos = broll.map((overlay) => {
        const video = document.createElement("video");
        const url = URL.createObjectURL(overlay.blob);
        video.src = url;
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";
        video.load();
        return { overlay, video, url };
      });
    }

    let frameBusy = false;
    let drawError: unknown = null;
    const loop = () => {
      if (!frameBusy && !drawError) {
        frameBusy = true;
        void drawFrame()
          .catch((err) => {
            drawError = err;
          })
          .finally(() => {
            frameBusy = false;
          });
      }
      raf = window.requestAnimationFrame(loop);
    };

    await startRecording();
    loop();

    await new Promise<void>((resolve) => {
      const video = media as HTMLVideoElement;
      const canObserveFrames =
        typeof video.requestVideoFrameCallback === "function";
      let settled = false;
      let tick = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearInterval(tick);
        if (
          rvfcHandle &&
          typeof video.cancelVideoFrameCallback === "function"
        ) {
          video.cancelVideoFrameCallback(rvfcHandle);
          rvfcHandle = 0;
        }
        resolve();
      };
      const beginCapture = () => {
        if (capturing) return;
        capturing = true;
        mp4Sink?.resumeAudio();
        captureClock = performance.now();
        lastMp4At = 0;
      };
      tick = window.setInterval(() => {
        const time = media.currentTime;
        // Start the capture clock when the media actually advances, not when
        // play() was called: play can take a few hundred ms to begin.
        if (time > start + 0.01) beginCapture();
        onProgress?.(
          Math.min(100, ((time - start) / (end - start)) * 100)
        );
        if (
          aborted ||
          media.ended ||
          (lastPresented !== null && lastPresented.mediaTime >= end) ||
          time >= end - 0.03 ||
          (media as HTMLMediaElement).error
        ) {
          finish();
        }
      }, 100);

      // Observe presented frames when the browser supports it: capture starts
      // on the first frame at/after `start` and the playback window closes as
      // soon as a frame at/after `end` is presented, instead of waiting for the
      // next 100 ms poll. Audio-only sources keep the poll as the only clock.
      if (canObserveFrames) {
        const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
          lastPresented = {
            mediaTime: metadata.mediaTime,
            presentedFrames: metadata.presentedFrames,
          };
          if (metadata.mediaTime >= start - 0.001) beginCapture();
          if (metadata.mediaTime >= end) {
            finish();
            return;
          }
          rvfcHandle = video.requestVideoFrameCallback(onFrame);
        };
        rvfcHandle = video.requestVideoFrameCallback(onFrame);
      }

      media.play().catch(() => {
        finish();
      });
      if (audioEl) {
        void audioEl.play().catch(() => {
          // Audio may be blocked; the visual export still completes.
        });
        // Keep the separate audio element aligned with the video timeline.
        syncTimer = window.setInterval(() => {
          if (!audioEl || !media) return;
          const drift = media.currentTime - audioEl.currentTime;
          if (Math.abs(drift) > 0.08) {
            try { audioEl.currentTime = media.currentTime; } catch { /* ignore */ }
          }
        }, 1000);
      }
    });

    capturing = false;
    window.cancelAnimationFrame(raf);
    raf = 0;
    if (syncTimer) {
      window.clearInterval(syncTimer);
      syncTimer = 0;
    }
    media.pause();
    if (audioEl) audioEl.pause();
    if (drawError) throw drawError;

    if (aborted && mp4Sink) {
      await mp4Sink.abort();
      mp4Sink = null;
    }
    let blob: Blob;
    if (mp4Sink) {
      const sink = mp4Sink;
      mp4Sink = null;
      blob = await sink.finish();
    } else {
      recorder?.stop();
      blob = await stopped;
    }

    if (aborted) throw new Error("ABORTED");
    if (blob.size < 1000) throw new Error("EMPTY_EXPORT");

    onProgress?.(100);
    return { blob, mime };
  } finally {
    signal?.removeEventListener("abort", onAbort);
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
  /**
   * Original media file, when the caller still has it. Reserved for the
   * offline multi-clip path; the multi-clip export currently always records
   * in real time, so it is accepted but not used yet.
   */
  sourceBlob?: Blob;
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
  splitScreen?: boolean;
  /** AI auto layout: decides Fill/Fit/Split/Three/Four/Screenshare/Gameplay/Bubble per scene. */
  layout?: LayoutMode;
  /** Automatic shot changes inside every clip. */
  autoEdit?: boolean;
  onLayout?: (layout: LayoutKind) => void;
  /** Video bitrate; defaults to a resolution/fps-scaled value. */
  videoBitrate?: number;
  /** Reports the actual container/codecs used once the export path is chosen. */
  onFormat?: (format: ExportFormatInfo) => void;
  /** Non-fatal problems worth surfacing to the user (e.g. "no_audio"). */
  onWarning?: (code: string) => void;
  offsetX?: number;
  offsetY?: number;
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
    width,
    height,
    fps = 30,
    detectFaces = false,
    splitScreen = true,
    layout: layoutMode,
    autoEdit = false,
    onLayout,
    videoBitrate,
    onFormat,
    onWarning,
    offsetX = 0,
    offsetY = 0,
    onProgress,
    onCanvas,
    onFace,
    signal,
  } = options;

  const titlePlaces = new Map<MultiClipSegment, TitlePlace>();
  const clipBeats = new Map<MultiClipSegment, ZoomBeat[]>(
    clips.map((clip) => [
      clip,
      autoEdit && clip.wordCues?.length
        ? planZoomBeats({
            start: clip.start,
            end: clip.end,
            words: punctuatedWords(clip.wordCues, clip.cues),
            keywords: clip.keywords,
          })
        : [],
    ])
  );

  if (signal?.aborted) throw new Error("ABORTED");
  if (!canExportVideo()) throw new Error("UNSUPPORTED_EXPORT");
  if (clips.length === 0) throw new Error("NO_CLIPS");
  if (clips.length > 10) throw new Error("TOO_MANY_CLIPS");

  const transitionCount = clips.reduce(
    (count, c, i) =>
      count +
      (i < clips.length - 1 && c.end - c.start > 0.001 ? 1 : 0),
    0
  );
  const transitionTotal =
    transition !== "none" && transitionSeconds > 0
      ? transitionCount * transitionSeconds
      : 0;
  const totalDuration =
    clips.reduce((sum, c) => sum + Math.max(0, c.end - c.start), 0) +
    transitionTotal;
  if (totalDuration <= 0) throw new Error("NO_CLIPS");
  if (totalDuration > MAX_EXPORT_SECONDS) throw new Error("CLIP_TOO_LONG");

  const size = (() => {
    const fallback = ASPECT_SIZES[aspectRatio] ?? ASPECT_SIZES["9:16"];
    return {
      width: width ?? fallback.width,
      height: height ?? fallback.height,
    };
  })();
  const frameInterval = 1 / Math.max(1, Math.min(60, fps));
  const bitrate = videoBitrate ?? exportBitrate(size.width, size.height, fps);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("NO_CANVAS");
  onCanvas?.(canvas);

  const mediaA = document.createElement(
    kind === "video" ? "video" : "audio"
  ) as HTMLMediaElement;
  if (/^https?:\/\//i.test(sourceUrl)) mediaA.crossOrigin = "anonymous";
  mediaA.src = sourceUrl;
  mediaA.preload = "auto";
  mediaA.muted = true;
  (mediaA as HTMLVideoElement).playsInline = true;
  mediaA.style.cssText =
    "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
  document.body.appendChild(mediaA);

  // Created after the video is ready (see exportClip): loading both remote
  // streams at once can starve the second one behind the first.
  let audioA: HTMLAudioElement | null = null;

  let canvasStream: MediaStream | null = null;
  let mediaStreamA: MediaStream | null = null;
  let audioStreamA: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let stopped: Promise<Blob> = Promise.resolve(new Blob());
  let mp4Sink: Mp4Sink | null = null;
  let captureClock = 0;
  let lastMp4At = 0;
  let capturing = false;
  let mime = "";
  let raf = 0;
  let rvfcHandleA = 0;
  let lastPresentedA: { mediaTime: number; presentedFrames: number } | null =
    null;
  let currentFace: FaceBox | null = null;
  let faceDetectFrame = 0;
  let lastFrameAtA = performance.now();
  const faceTrackerA =
    kind === "video" && detectFaces
      ? new FaceTracker(() => mediaA as HTMLVideoElement)
      : null;
  const layoutPlannerA =
    kind === "video" && layoutMode
      ? new LayoutPlanner({
          fixed: layoutMode !== "auto" ? layoutMode : undefined,
        })
      : null;
  let lastLayoutReportedA: LayoutKind | null = null;
  let lastFacecamBoxA: FaceBox | null = null;
  let faceTimerA = 0;
  let syncTimerA = 0;
  // Dead air between clips (seeking, transitions) is excluded from the
  // MP4 frame clock so the output stays continuous.
  let deadAirMs = 0;
  let deadAirActive = false;
  let deadAirPaused = false;
  let deadAirStartedAt: number | null = null;
  let activeClip: MultiClipSegment | null = null;
  let transitionProgress: number | null = null;

  const cleanup = () => {
    if (raf) window.cancelAnimationFrame(raf);
    const video = mediaA as HTMLVideoElement;
    if (
      rvfcHandleA &&
      typeof video.cancelVideoFrameCallback === "function"
    ) {
      video.cancelVideoFrameCallback(rvfcHandleA);
      rvfcHandleA = 0;
    }
    if (faceTimerA) window.clearInterval(faceTimerA);
    if (syncTimerA) window.clearInterval(syncTimerA);
    void mp4Sink?.abort();
    mp4Sink = null;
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

  let aborted = false;
  const onAbort = () => {
    aborted = true;
  };
  signal?.addEventListener("abort", onAbort);

  try {
    await waitForMetadata(mediaA);
    if (audioUrl) {
      audioA = document.createElement("audio");
      if (/^https?:\/\//i.test(audioUrl)) audioA.crossOrigin = "anonymous";
      audioA.src = audioUrl;
      audioA.preload = "auto";
      audioA.muted = true;
      audioA.style.cssText =
        "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
      document.body.appendChild(audioA);
      await waitForMetadata(audioA);
    }

    if (faceTrackerA) {
      const tickFacesA = () =>
        void faceTrackerA.update().then(() => {
          const active = faceTrackerA.activeBox;
          onFace?.(
            !!active,
            active ? active.x / (mediaA as HTMLVideoElement).videoWidth : 0,
            active ? active.y / (mediaA as HTMLVideoElement).videoHeight : 0
          );
        });
      tickFacesA();
      faceTimerA = window.setInterval(tickFacesA, 220);
    }

    const capture = mediaA as HTMLMediaElement & {
      mozCaptureStream?: () => MediaStream;
    };
    const captured =
      typeof capture.captureStream === "function"
        ? capture.captureStream()
        : capture.mozCaptureStream
          ? capture.mozCaptureStream()
          : null;
    mediaStreamA = captured;
    let audioTracks = captured ? captured.getAudioTracks() : [];

    if (audioA && audioTracks.length === 0) {
      const ac = audioA as HTMLMediaElement & {
        mozCaptureStream?: () => MediaStream;
      };
      const acs =
        typeof ac.captureStream === "function"
          ? ac.captureStream()
          : ac.mozCaptureStream
            ? ac.mozCaptureStream()
            : null;
      audioStreamA = acs;
      if (acs) audioTracks = acs.getAudioTracks();
    }

    // A video source with no captured audio would export silent; say so
    // instead of letting the user find out after the render.
    if (kind === "video" && audioTracks.length === 0) onWarning?.("no_audio");

    // Started right before the first clip plays so the audio origin matches
    // the first video frame. The MP4 module loads lazily on demand.
    const startRecording = async () => {
      const { createMp4Sink } = await import("./mp4Sink");
      mp4Sink = await createMp4Sink({
        canvas,
        width: size.width,
        height: size.height,
        fps,
        videoBitrate: bitrate,
        audioTrack: audioTracks[0] ?? null,
      });
      if (mp4Sink) {
        mime = "video/mp4";
        captureClock = mp4Sink.startedAt;
      } else {
        mime = pickVideoMime(audioTracks.length > 0);
        if (!mime) throw new Error("UNSUPPORTED_RECORDER");
        canvasStream = canvas.captureStream(fps);
        recorder = new MediaRecorder(
          new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]),
          {
            mimeType: mime,
            videoBitsPerSecond: bitrate,
            audioBitsPerSecond: 64_000,
          }
        );

        const chunks: Blob[] = [];
        recorder.addEventListener("dataavailable", (event) => {
          if (event.data.size > 0) chunks.push(event.data);
        });
        stopped = new Promise<Blob>((resolve) => {
          recorder!.addEventListener("stop", () => {
            resolve(new Blob(chunks, { type: mime }));
          });
        });
        recorder.start(500);
      }
      lastMp4At = 0;
      onFormat?.(
        mp4Sink
          ? mp4Sink.format
          : describeRecordedFormat(
              mime,
              audioTracks.length > 0,
              size.width,
              size.height,
              bitrate
            )
      );
    };

    const drawFrame = async () => {
      const time = mediaA.currentTime;
      const clip = activeClip;
      let splitWeight = 0;
      let splitBoxes: [FaceBox, FaceBox] | null = null;
      let gameWeight = 0;
      let gameBoxes: { focus: FaceBox | null; facecam: FaceBox } | null = null;
      let autoState: AutoLayoutState | null = null;
      let dt = 0.016;

      if (clip && faceTrackerA) {
        faceDetectFrame += 1;
        if (faceDetectFrame % 10 === 0) void faceTrackerA.update();
        const nowMs = performance.now();
        dt = Math.min(
          0.1,
          Math.max(0.001, (nowMs - lastFrameAtA) / 1000)
        );
        lastFrameAtA = nowMs;
        currentFace = faceTrackerA.getBox(dt);
        if (!layoutPlannerA && splitScreen) {
          const split = faceTrackerA.getSplit(dt);
          const cam = faceTrackerA.getFacecamLayout(dt);
          const focus = faceTrackerA.getGameplayFocus(dt);
          if (cam.weight > 0.005 && cam.box) {
            gameWeight = cam.weight;
            gameBoxes = { focus, facecam: cam.box };
          } else {
            splitWeight = split.weight;
            splitBoxes = split.boxes;
          }
        }
        if (faceDetectFrame % 10 === 0) {
          const active = faceTrackerA.activeBox;
          onFace?.(
            !!active,
            active ? active.x / (mediaA as HTMLVideoElement).videoWidth : 0,
            active ? active.y / (mediaA as HTMLVideoElement).videoHeight : 0
          );
        }
      } else {
        lastFrameAtA = performance.now();
      }

      if (layoutPlannerA) {
        const source = mediaA as HTMLVideoElement;
        const sample: LayoutSample = faceTrackerA
          ? faceTrackerA.getLayoutSample(time)
          : {
              t: time,
              faces: 0,
              speaking: 0,
              landscape: source.videoWidth > source.videoHeight,
            };
        layoutPlannerA.update(sample);
        const transition = layoutPlannerA.transitionAt(time);
        if (transition.layout !== lastLayoutReportedA) {
          lastLayoutReportedA = transition.layout;
          onLayout?.(transition.layout);
        }
        const cam = faceTrackerA
          ? faceTrackerA.getFacecamLayout(dt)
          : { weight: 0, box: null };
        let facecam = cam.box;
        if (!facecam && transition.layout === "gameplay") {
          // Hysteresis: keep the last facecam box while gameplay is still
          // on screen, even if the facecam just dropped out.
          facecam = lastFacecamBoxA;
        }
        if (facecam) lastFacecamBoxA = facecam;
        else if (transition.layout !== "gameplay") lastFacecamBoxA = null;
        autoState = {
          layout: transition.layout,
          from: transition.from,
          weight: transition.weight,
          faces: faceTrackerA ? faceTrackerA.getFaceBoxes(4) : [],
          facecam,
          focus: faceTrackerA ? faceTrackerA.getGameplayFocus(dt) : null,
          time,
          ...(autoEdit && clip
            ? { zoom: zoomAt(clipBeats.get(clip) ?? [], clip.start, time) }
            : {}),
        };
      }

      if (kind === "video") {
        if (autoState) {
          drawAutoLayout(
            ctx,
            mediaA as HTMLVideoElement,
            size.width,
            size.height,
            autoState
          );
        } else {
          drawCover(
            ctx,
            mediaA as HTMLVideoElement,
            size.width,
            size.height,
            currentFace,
            offsetX,
            offsetY
          );
          ctx.filter = "none";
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
          if (splitBoxes && splitWeight > 0.005) {
            drawSplitScreen(
              ctx,
              mediaA as HTMLVideoElement,
              size.width,
              size.height,
              splitBoxes,
              splitWeight
            );
          } else if (gameBoxes && gameWeight > 0.005) {
            drawGameplaySplit(
              ctx,
              mediaA as HTMLVideoElement,
              size.width,
              size.height,
              gameBoxes.focus,
              gameBoxes.facecam,
              gameWeight
            );
          }
        }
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

      if (clip) {
        const elapsed = time - clip.start;

        if (clip.title) {
          let place = titlePlaces.get(clip);
          if (!place) {
            place = {
              top: null,
              face: faceOnFrame(
                autoState,
                mediaA as HTMLVideoElement,
                size.width,
                size.height
              ),
            };
            titlePlaces.set(clip, place);
          }
          drawClipTitle(
            ctx,
            clip.title,
            size.width,
            size.height,
            elapsed,
            titleSeconds(clip.title, clip.end - clip.start),
            place
          );
        }

        let activeWord: number | null = null;
        // Word timing drives the word window, progressive reveal, keyword
        // emphasis and word animations for every style.
        if (clip.wordCues) {
          for (let i = 0; i < clip.wordCues.length; i++) {
            if (clip.wordCues[i].start - 0.03 <= time) activeWord = i;
            else break;
          }
        }

        const cue = clip.cues.find(
          (item) => time >= item.start - 0.05 && time <= item.end + 0.08
        );
        if (cue) {
          const styleY =
            clip.captionOptions?.yPosition ??
            DEFAULT_CAPTION_OPTIONS[clip.style].yPosition;
          const baseY = safeCaptionY(styleY, size.width, size.height);
          let captionY = baseY;
          if (autoState) {
            const fromY = layoutCaptionY(
              autoState.from ?? autoState.layout,
              baseY,
              size.width,
              size.height
            );
            const toY = layoutCaptionY(
              autoState.layout,
              baseY,
              size.width,
              size.height
            );
            captionY = autoState.from
              ? fromY + (toY - fromY) * autoState.weight
              : toY;
          } else if (gameBoxes && gameWeight > 0.005) {
            const target = gameplayCaptionTarget(size.width, size.height, baseY);
            captionY = baseY + (target - baseY) * Math.min(1, gameWeight);
          } else if (splitWeight > 0.005) {
            captionY = baseY + (0.5 - baseY) * Math.min(1, splitWeight);
          }
          const splitCaption =
            captionY !== styleY
              ? { ...clip.captionOptions, yPosition: captionY }
              : clip.captionOptions;
          const cueWordCount = cue.text.split(/\s+/).filter(Boolean).length;
          const baseWord = cue.wordStart ?? 0;
          const relativeWord =
            activeWord === null
              ? null
              : Math.min(
                  Math.max(activeWord - baseWord, 0),
                  Math.max(0, cueWordCount - 1)
                );
          drawCaption(
            ctx,
            cue.text,
            clip.style,
            size.width,
            size.height,
            relativeWord,
            clip.keywords,
            splitCaption,
            time,
            activeWord === null ? undefined : clip.wordCues?.[activeWord]?.start
          );
        }
      }

      if (transitionProgress !== null) {
        drawTransitionOverlay(
          ctx,
          size.width,
          size.height,
          transition,
          transitionProgress
        );
      }

      if (mp4Sink && capturing && !deadAirActive) {
        const now = (performance.now() - captureClock - deadAirMs) / 1000;
        if (now - lastMp4At >= frameInterval - 0.004) {
          lastMp4At = now;
          await mp4Sink.addFrame(now, frameInterval);
        }
      }
    };

    let frameBusy = false;
    let drawError: unknown = null;
    const loop = () => {
      if (!frameBusy && !drawError) {
        frameBusy = true;
        void drawFrame()
          .catch((err) => {
            drawError = err;
          })
          .finally(() => {
            frameBusy = false;
          });
      }
      raf = window.requestAnimationFrame(loop);
    };

    await startRecording();
    loop();

    // Dead air (seeking between clips, transition frames) is not captured:
    // the MP4 audio source is paused and no video frames are queued, and the
    // elapsed time is subtracted from the frame clock so the output stays
    // continuous instead of repeating a frozen frame.
    const beginDeadAir = () => {
      if (deadAirActive) return;
      deadAirActive = true;
      if (!capturing) return;
      deadAirStartedAt = performance.now();
      deadAirPaused = true;
      mp4Sink?.pauseAudio();
    };
    const endDeadAir = () => {
      if (!deadAirActive) return;
      deadAirActive = false;
      if (deadAirStartedAt !== null) {
        deadAirMs += performance.now() - deadAirStartedAt;
        deadAirStartedAt = null;
      }
    };

    let played = 0;
    for (let i = 0; i < clips.length; i++) {
      if (aborted || signal?.aborted) break;
      const clip = clips[i];
      const clipDuration = clip.end - clip.start;
      if (clipDuration <= 0.001) continue;
      activeClip = clip;

      beginDeadAir();
      try {
        await seekTo(mediaA, clip.start);
      } catch {
        // A clip that cannot seek is skipped instead of killing the export.
        endDeadAir();
        continue;
      }
      faceTrackerA?.resetMotion();
      faceTrackerA?.reset();
      layoutPlannerA?.reset();
      lastLayoutReportedA = null;
      lastFacecamBoxA = null;
      if (audioA) {
        try {
          await seekTo(audioA, clip.start);
        } catch {
          // Audio seek timed out; the drift timer resyncs it during playback.
        }
      }

      await new Promise<void>((resolve) => {
        const video = mediaA as HTMLVideoElement;
        const canObserveFrames =
          typeof video.requestVideoFrameCallback === "function";
        let settled = false;
        let tick = 0;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearInterval(tick);
          if (
            rvfcHandleA &&
            typeof video.cancelVideoFrameCallback === "function"
          ) {
            video.cancelVideoFrameCallback(rvfcHandleA);
            rvfcHandleA = 0;
          }
          resolve();
        };
        const beginCapture = () => {
          if (capturing) return;
          mp4Sink?.resumeAudio();
          captureClock = performance.now();
          lastMp4At = 0;
          capturing = true;
        };
        const startPlayback = () => {
          if (deadAirActive) {
            endDeadAir();
            if (deadAirPaused) {
              deadAirPaused = false;
              mp4Sink?.resumeAudio();
            }
          }
          beginCapture();
        };
        tick = window.setInterval(() => {
          const elapsed = mediaA.currentTime - clip.start;
          if (elapsed > 0.01) startPlayback();
          onProgress?.(
            Math.min(
              100,
              ((played + Math.max(0, elapsed)) / totalDuration) * 100
            )
          );
          if (
            aborted ||
            signal?.aborted ||
            mediaA.ended ||
            (lastPresentedA !== null && lastPresentedA.mediaTime >= clip.end) ||
            elapsed >= clipDuration - 0.03 ||
            (mediaA as HTMLMediaElement).error
          ) {
            finish();
          }
        }, 100);

        // Same presented-frame window as exportClip: capture starts on the
        // first frame at/after the clip start and the playback promise stops
        // at the clip end. Reset per clip so a stale frame from the previous
        // clip cannot end this one early. Audio-only sources keep the poll.
        lastPresentedA = null;
        if (canObserveFrames) {
          const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
            lastPresentedA = {
              mediaTime: metadata.mediaTime,
              presentedFrames: metadata.presentedFrames,
            };
            if (metadata.mediaTime >= clip.start - 0.001) startPlayback();
            if (metadata.mediaTime >= clip.start + clipDuration) {
              finish();
              return;
            }
            rvfcHandleA = video.requestVideoFrameCallback(onFrame);
          };
          rvfcHandleA = video.requestVideoFrameCallback(onFrame);
        }

        mediaA.play().catch(() => {
          finish();
        });
        if (audioA) {
          void audioA.play().catch(() => {
            // Audio may be blocked; the visual export still completes.
          });
          // Keep the separate audio element aligned with the video timeline.
          syncTimerA = window.setInterval(() => {
            if (!audioA) return;
            const drift = mediaA.currentTime - audioA.currentTime;
            if (Math.abs(drift) > 0.08) {
              try {
                audioA.currentTime = mediaA.currentTime;
              } catch {
                // ignore
              }
            }
          }, 1000);
        }
      });

      // Close the capture window as soon as the clip's playback window ends:
      // frames presented between here and the next seek would land past the
      // clip end and duplicate the next clip's opening. The dead air stays
      // active through the transition/seek and ends when playback resumes.
      beginDeadAir();

      played += clipDuration;
      mediaA.pause();
      if (audioA) audioA.pause();
      if (syncTimerA) {
        window.clearInterval(syncTimerA);
        syncTimerA = 0;
      }
      if (drawError) throw drawError;

      const isLast = i === clips.length - 1;
      if (!isLast && transition !== "none" && transitionSeconds > 0) {
        beginDeadAir();
        const frames = Math.max(1, Math.round(fps * transitionSeconds));
        for (let f = 0; f < frames; f++) {
          if (aborted || signal?.aborted) break;
          transitionProgress = (f + 1) / frames;
          await new Promise((resolve) => setTimeout(resolve, 1000 / fps));
        }
        transitionProgress = null;
        endDeadAir();
      }
    }

    // Keep the recorder fed with a few final frames before stopping.
    await new Promise((resolve) => setTimeout(resolve, 250));
    window.cancelAnimationFrame(raf);
    raf = 0;
    if (aborted && mp4Sink) {
      await mp4Sink.abort();
      mp4Sink = null;
    }
    let blob: Blob;
    if (mp4Sink) {
      const sink = mp4Sink;
      mp4Sink = null;
      blob = await sink.finish();
    } else {
      recorder?.stop();
      blob = await stopped;
    }

    if (aborted) throw new Error("ABORTED");
    if (blob.size < 1000) throw new Error("EMPTY_EXPORT");

    onProgress?.(100);
    return { blob, mime };
  } finally {
    signal?.removeEventListener("abort", onAbort);
    cleanup();
  }
}
