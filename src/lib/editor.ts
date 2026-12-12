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

export type ClipStylePreset = {
  id: string;
  name: string;
  captions: Partial<CaptionStyle>;
  framing?: Partial<Framing>;
  effects?: Partial<Effects>;
};

export const CLIP_STYLE_PRESETS: ClipStylePreset[] = [
  {
    id: "viral-bold",
    name: "Viral Bold",
    captions: { animation: "pop", size: 62, color: "#ffffff", accent: "#ffd60a", uppercase: true, wordBox: true, strokeWidth: 10, y: 0.78 },
    framing: { aspect: "vertical", fit: "cover", zoom: 1.05 },
    effects: { brightness: 1.05, contrast: 1.1, saturation: 1.15 },
  },
  {
    id: "clean-podcast",
    name: "Clean Podcast",
    captions: { animation: "fade", size: 46, color: "#ffffff", accent: "#7dd3fc", uppercase: false, wordBox: false, strokeWidth: 6, y: 0.84 },
    framing: { aspect: "vertical", fit: "cover", zoom: 1 },
    effects: { brightness: 1, contrast: 1, saturation: 0.95 },
  },
  {
    id: "karaoke-neon",
    name: "Karaoke Neon",
    captions: { animation: "karaoke", size: 56, color: "#ffffff", accent: "#00ffcc", uppercase: false, wordBox: true, wordBoxColor: "#0f172a", glow: true, shadow: false, strokeWidth: 4, y: 0.8 },
    framing: { aspect: "vertical", fit: "cover", zoom: 1 },
    effects: { brightness: 1, contrast: 1.1, saturation: 1.2 },
  },
  {
    id: "minimal-box",
    name: "Minimal Box",
    captions: { animation: "none", size: 42, color: "#111111", accent: "#111111", uppercase: false, wordBox: true, wordBoxColor: "#ffffff", strokeWidth: 0, shadow: false, y: 0.82 },
    framing: { aspect: "square", fit: "contain", zoom: 1 },
    effects: { brightness: 1, contrast: 1, saturation: 1 },
  },
];

export function applyClipStylePreset(doc: EditorDoc, presetId: string): EditorDoc {
  const preset = CLIP_STYLE_PRESETS.find((p) => p.id === presetId);
  if (!preset) return doc;
  return {
    ...doc,
    captions: { ...doc.captions, ...preset.captions },
    framing: { ...doc.framing, ...(preset.framing || {}) },
    effects: { ...doc.effects, ...(preset.effects || {}) },
  };
}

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

export function uid(prefix = "id") {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function splitSegment(doc: EditorDoc, segId: string, at: number): EditorDoc {
  const idx = doc.segments.findIndex((s) => s.id === segId);
  if (idx < 0) return doc;
  const seg = doc.segments[idx];
  const cut = clamp(at, seg.start + 0.2, seg.end - 0.2);
  if (cut <= seg.start || cut >= seg.end) return doc;
  const left: Segment = { ...seg, end: cut };
  const right: Segment = { id: uid("s"), start: cut, end: seg.end };
  const next = [...doc.segments];
  next.splice(idx, 1, left, right);
  return { ...doc, segments: next };
}

export function removeSegment(doc: EditorDoc, segId: string): EditorDoc {
  if (doc.segments.length <= 1) return doc;
  return { ...doc, segments: doc.segments.filter((s) => s.id !== segId) };
}

export function updateSegment(doc: EditorDoc, segId: string, patch: Partial<Pick<Segment, "start" | "end">>): EditorDoc {
  return {
    ...doc,
    segments: doc.segments.map((s) => {
      if (s.id !== segId) return s;
      const start = clamp(patch.start ?? s.start, 0, 99999);
      const end = clamp(patch.end ?? s.end, 0, 99999);
      if (end - start < 0.2) return s;
      return { ...s, start, end };
    }),
  };
}

export type TimingText = {
  start: number;
  end: number;
  text: string;
};

/** Build caption word timings from transcript segments clipped to [from, to]. */
export function autoCaptionWords(segments: TimingText[], from: number, to: number): CaptionWord[] {
  const words: CaptionWord[] = [];
  let wordId = 0;
  for (const seg of segments) {
    const s = Math.max(seg.start, from);
    const e = Math.min(seg.end, to);
    if (e - s < 0.1) continue;
    const text = String(seg.text || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const parts = text.split(/\s+/);
    const totalChars = Math.max(1, text.replace(/\s+/g, "").length);
    const dur = e - s;
    let cursor = s;
    for (const part of parts) {
      const clean = part.replace(/[.,!?;:]$/, "").trim();
      if (!clean) continue;
      const share = (clean.length / totalChars) * dur;
      words.push({
        id: `w-${wordId++}`,
        start: cursor,
        end: Math.min(cursor + share, e),
        text: clean,
        highlight: false,
      });
      cursor += share;
    }
  }
  return words;
}

/** Rebuild caption word timings for a target range from transcript segments. */
export function applyAutoCaptions(
  doc: EditorDoc,
  segments: TimingText[],
  target: { start: number; end: number }
): EditorDoc {
  return {
    ...doc,
    words: autoCaptionWords(segments, target.start, target.end),
  };
}

/** Smart Reframe: recompute framing so the word band of a target range is centered. */
export function applySmartReframe(
  doc: EditorDoc,
  target: { start: number; end: number }
): EditorDoc {
  const span = Math.max(0.2, target.end - target.start);
  const overlapping = doc.words.filter(
    (w) => w.end > target.start && w.start < target.end
  );
  if (!overlapping.length) return doc;
  const starts = overlapping.map((w) => Math.max(w.start, target.start));
  const ends = overlapping.map((w) => Math.min(w.end, target.end));
  const bandStart = Math.min(...starts);
  const bandEnd = Math.max(...ends);
  const bandLen = Math.max(0.2, bandEnd - bandStart);
  const centerOffset = ((bandStart + bandEnd) / 2 - target.start) / span;
  const zoom = clamp(span / bandLen, 0.5, 2);
  return {
    ...doc,
    framing: {
      ...doc.framing,
      zoom,
      x: clamp(1 - centerOffset * 2, -1, 1),
      y: 0,
    },
  };
}
