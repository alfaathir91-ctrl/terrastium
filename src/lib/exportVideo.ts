export type Cue = { start: number; end: number; text: string };
export type WordCue = { start: number; end: number; text: string };

export type CaptionStyle = "clean" | "bold" | "box" | "karaoke";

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
  kind: "audio" | "video";
  start: number;
  end: number;
  cues: Cue[];
  wordCues?: WordCue[];
  style: CaptionStyle;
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

function drawCaptionLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  style: CaptionStyle,
  width: number,
  y: number,
  lineHeight: number,
  activeWordIndex: number | null,
  keywords: string[] | undefined,
  cap?: EditorCaptionStyle
) {
  const useEditor = !!cap;
  const fs = useEditor ? cap.size : style === "clean" ? 46 : style === "bold" ? 50 : 42;
  ctx.font = `800 ${fs}px system-ui, "Segoe UI", Arial, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  const color = useEditor ? cap.color : "#ffffff";
  const accent = useEditor ? cap.accent : "#ffd60a";
  const stroke = useEditor ? cap.strokeColor : "#000000";
  const sw = useEditor ? cap.strokeWidth : 8;
  const shadow = useEditor ? cap.shadow : true;
  const glow = useEditor ? cap.glow : false;
  const wordBox = useEditor ? cap.wordBox : true;
  const wordPop = useEditor ? cap.wordPop : true;
  const highlightColor = useEditor ? cap.highlightColor : null;
  const wordBoxColor = useEditor ? cap.wordBoxColor : null;
  const animation = useEditor ? cap.animation : "karaoke";
  const uppercase = useEditor ? cap.uppercase : false;
  const drawY = y;

  const words = line.split(/\s+/);
  const totalWidth = ctx.measureText(line).width;
  let x = width / 2 - totalWidth / 2;

  words.forEach((word, wi) => {
    const wordWidth = ctx.measureText(word).width;
    const active = animation === "karaoke" && activeWordIndex !== null && wi === activeWordIndex;
    const key = isKeyword(word, keywords);
    const display = uppercase ? word.toUpperCase() : word;
    const boxed = wordBox && (key || active);

    // Word box highlight — drawn first so the word stays readable on top.
    if (boxed) {
      const { w: bw, h: bh } = measureWordBox(ctx, display, fs, lineHeight);
      const boxColor = wordBoxColor || (active ? accent : (highlightColor || "#ffd60a"));
      ctx.save();
      ctx.translate(x + wordWidth / 2, drawY + bh / 2 + 4);
      ctx.fillStyle = boxColor;
      roundRect(ctx, -bw / 2 - 6, -bh / 2 - 2, bw + 12, bh + 4, 6);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(x + wordWidth / 2, drawY);

    // Pop animation scale
    let scale = 1;
    if (animation === "pop" && wordPop && activeWordIndex !== null && wi === activeWordIndex) {
      scale = 1.15;
    }
    if (animation === "bounce" && wordPop && activeWordIndex !== null && wi === activeWordIndex) {
      scale = 1.08;
    }
    if (scale !== 1) ctx.scale(scale, scale);

    if (boxed) {
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
    } else if (shadow) {
      ctx.shadowColor = "rgba(0,0,0,0.7)";
      ctx.shadowBlur = 6;
      ctx.shadowOffsetX = 2;
      ctx.shadowOffsetY = 2;
    } else if (glow) {
      ctx.shadowColor = accent;
      ctx.shadowBlur = 12;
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

    x += wordWidth + ctx.measureText(" ").width;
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
  cap?: EditorCaptionStyle
) {
  const useEditor = !!cap;
  const fs = useEditor ? cap.size : style === "clean" ? 46 : style === "bold" ? 50 : 42;
  ctx.font = `800 ${fs}px system-ui, "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = wrapLines(ctx, text, width * 0.86);
  const lineHeight = fs * 1.3;
  const totalHeight = lines.length * lineHeight;
  const centerStart = height * (useEditor ? cap!.y : 0.82) - totalHeight / 2;

  lines.forEach((line, index) => {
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
      cap
    );
  });
}

export async function exportClip(
  options: ExportOptions
): Promise<{ blob: Blob; mime: string }> {
  const {
    sourceUrl,
    kind,
    start,
    end,
    cues,
    wordCues,
    style,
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

  let canvasStream: MediaStream | null = null;
  let mediaStream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let raf = 0;
  let currentFace: FaceBox | null = null;
  let faceDetectFrame = 0;

  const cleanup = () => {
    if (raf) window.cancelAnimationFrame(raf);
    try {
      if (recorder && recorder.state !== "inactive") recorder.stop();
    } catch {
      // ignore
    }
    canvasStream?.getTracks().forEach((track) => track.stop());
    mediaStream?.getTracks().forEach((track) => track.stop());
    try {
      media.pause();
      media.removeAttribute("src");
      media.load();
      media.remove();
    } catch {
      // ignore
    }
  };

  try {
    await waitForMetadata(media);
    await seekTo(media, start);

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
    const audioTracks = captured ? captured.getAudioTracks() : [];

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
      if (style === "karaoke" && wordCues) {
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
          editorDoc ? editorDoc.captions : undefined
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
    });

    window.cancelAnimationFrame(raf);
    raf = 0;
    media.pause();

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
  keywords?: string[];
};

export type MultiClipOptions = {
  sourceUrl: string;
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

  let canvasStream: MediaStream | null = null;
  let mediaStreamA: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let raf = 0;
  let currentFace: FaceBox | null = null;
  let faceDetectFrame = 0;

  const cleanup = () => {
    if (raf) window.cancelAnimationFrame(raf);
    try {
      if (recorder && recorder.state !== "inactive") recorder.stop();
    } catch {
      // ignore
    }
    canvasStream?.getTracks().forEach((track) => track.stop());
    mediaStreamA?.getTracks().forEach((track) => track.stop());
    try {
      mediaA.pause();
      mediaA.removeAttribute("src");
      mediaA.load();
      mediaA.remove();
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
        const stream = typeof mediaA.captureStream === "function" ? mediaA.captureStream() : null;
        if (!stream) throw new Error("NO_CAPTURE_STREAM");
        overallMime = pickVideoMime(stream.getAudioTracks().length > 0) || "video/webm";
        const tracks = [canvasStream!.getVideoTracks()[0], ...stream.getAudioTracks()];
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
          if (clip.style === "karaoke" && clip.wordCues) {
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
              editorDoc ? editorDoc.captions : undefined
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
        });

        window.cancelAnimationFrame(raf);
        raf = 0;
        mediaA.pause();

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
