export type CaptionAnimation = "none" | "karaoke" | "pop" | "fade" | "bounce";

export type AspectRatio = "vertical" | "square" | "original";

export type CaptionStyle = {
  enabled: boolean;
  font: string;
  size: number;
  color: string;
  accent: string;
  y: number; // 0..1 vertical position
  background: boolean;
  wordsPerLine: number;
  karaoke?: boolean;
  uppercase?: boolean;
  animation: CaptionAnimation;
  wordPop: boolean;
  wordBox: boolean;
  wordBoxColor: string | null;
  highlightColor: string | null;
  emphasisColor: string | null;
  strokeColor: string | null;
  strokeWidth: number;
  shadow: boolean;
  glow: boolean;
  backgroundColor: string | null;
};

export type Framing = {
  aspect: AspectRatio;
  fit: "contain" | "cover" | "auto";
  zoom: number; // 0.5 .. 2
  x: number; // -1 .. 1
  y: number; // -1 .. 1
};

export type Effects = {
  brightness: number; // 0 .. 2
  contrast: number; // 0 .. 2
  saturation: number; // 0 .. 2
  blur: number; // 0 .. 20
  hue: number; // 0 .. 360
};

export type CaptionWord = {
  id: string;
  start: number;
  end: number;
  text: string;
  highlight: boolean;
};

export type Segment = {
  id: string;
  start: number;
  end: number;
};

export type EditorDoc = {
  version: 1;
  segments: Segment[];
  words: CaptionWord[];
  captions: CaptionStyle;
  framing: Framing;
  effects: Effects;
  volume: number;
  muted: boolean;
  hookTitle?: string;
  hookTiming?: { start: number; end: number } | null;
};

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  enabled: true,
  font: "Poppins-ExtraBold",
  size: 56,
  color: "#ffffff",
  accent: "#ffd60a",
  y: 0.82,
  background: true,
  wordsPerLine: 3,
  karaoke: true,
  uppercase: false,
  animation: "karaoke",
  wordPop: true,
  wordBox: true,
  wordBoxColor: null,
  highlightColor: null,
  emphasisColor: null,
  strokeColor: "#000000",
  strokeWidth: 8,
  shadow: true,
  glow: false,
  backgroundColor: null,
};

export const DEFAULT_FRAMING: Framing = {
  aspect: "vertical",
  fit: "cover",
  zoom: 1,
  x: 0,
  y: 0,
};

export const DEFAULT_EFFECTS: Effects = {
  brightness: 1,
  contrast: 1,
  saturation: 1,
  blur: 0,
  hue: 0,
};

export const DEFAULT_EDITOR_DOC: EditorDoc = {
  version: 1,
  segments: [],
  words: [],
  captions: { ...DEFAULT_CAPTION_STYLE },
  framing: { ...DEFAULT_FRAMING },
  effects: { ...DEFAULT_EFFECTS },
  volume: 1,
  muted: false,
};

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function aspectSize(aspect: AspectRatio) {
  switch (aspect) {
    case "vertical":
      return { width: 720, height: 1280 };
    case "square":
      return { width: 720, height: 720 };
    case "original":
      return { width: 1280, height: 720 };
  }
}

export function buildEditorDoc(
  segments: { start: number; end: number; text: string }[],
  sourceDuration: number
): EditorDoc {
  const words: CaptionWord[] = [];
  let wordId = 0;
  for (const seg of segments) {
    const text = seg.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const parts = text.split(/\s+/);
    const dur = Math.max(0.01, seg.end - seg.start);
    let cursor = seg.start;
    for (const part of parts) {
      const clean = part.replace(/[.,!?;:]$/, "").trim();
      if (!clean) continue;
      const share = (clean.length / text.length) * dur;
      words.push({
        id: `w-${wordId++}`,
        start: cursor,
        end: cursor + share,
        text: clean,
        highlight: false,
      });
      cursor += share;
    }
  }

  return {
    ...DEFAULT_EDITOR_DOC,
    segments: segments.map((s, i) => ({
      id: `s-${i}`,
      start: s.start,
      end: s.end,
    })),
    words,
  };
}
