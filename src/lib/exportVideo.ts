export type Cue = { start: number; end: number; text: string };

export type CaptionStyle = "clean" | "bold" | "box";

type Segment = { start: number; end: number; text: string };

export type ExportOptions = {
  sourceUrl: string;
  kind: "audio" | "video";
  start: number;
  end: number;
  cues: Cue[];
  style: CaptionStyle;
  title?: string;
  width?: number;
  height?: number;
  fps?: number;
  onProgress?: (pct: number) => void;
  onCanvas?: (canvas: HTMLCanvasElement) => void;
  signal?: AbortSignal;
};

const MAX_CUE_CHARS = 42;
const MAX_EXPORT_SECONDS = 60;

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

function drawCover(
  ctx: CanvasRenderingContext2D,
  media: HTMLVideoElement,
  width: number,
  height: number
) {
  const vw = media.videoWidth;
  const vh = media.videoHeight;
  if (!vw || !vh) return;

  const scale = Math.max(width / vw, height / vh);
  const sw = width / scale;
  const sh = height / scale;
  const sx = (vw - sw) / 2;
  const sy = (vh - sh) / 2;
  ctx.drawImage(media, sx, sy, sw, sh, 0, 0, width, height);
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

function drawCaption(
  ctx: CanvasRenderingContext2D,
  text: string,
  style: CaptionStyle,
  width: number,
  height: number
) {
  const display = style === "bold" ? text.toUpperCase() : text;
  const fontSize = style === "clean" ? 46 : style === "bold" ? 50 : 42;

  ctx.font = `800 ${fontSize}px system-ui, "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lines = wrapLines(ctx, display, width * 0.86);
  const lineHeight = fontSize * 1.3;
  const totalHeight = lines.length * lineHeight;
  const centerStart = height * 0.78 - totalHeight / 2;

  lines.forEach((line, index) => {
    const y = centerStart + index * lineHeight + lineHeight / 2;
    const textWidth = ctx.measureText(line).width;

    if (style === "bold") {
      ctx.fillStyle = "rgba(255, 214, 10, 0.95)";
      roundRect(
        ctx,
        width / 2 - textWidth / 2 - 18,
        y - lineHeight / 2 + 6,
        textWidth + 36,
        lineHeight - 10,
        12
      );
      ctx.fill();
      ctx.fillStyle = "#111111";
      ctx.fillText(line, width / 2, y);
    } else if (style === "box") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.58)";
      roundRect(
        ctx,
        width / 2 - textWidth / 2 - 20,
        y - lineHeight / 2 + 4,
        textWidth + 40,
        lineHeight - 8,
        10
      );
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(line, width / 2, y);
    } else {
      ctx.lineWidth = 8;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
      ctx.lineJoin = "round";
      ctx.strokeText(line, width / 2, y);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(line, width / 2, y);
    }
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
    style,
    title,
    width = 720,
    height = 1280,
    fps = 30,
    onProgress,
    onCanvas,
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

    const drawFrame = () => {
      const time = media.currentTime;

      if (kind === "video") {
        drawCover(ctx, media as HTMLVideoElement, width, height);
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

      const cue = cues.find(
        (item) => time >= item.start - 0.05 && time <= item.end + 0.08
      );
      if (cue) drawCaption(ctx, cue.text, style, width, height);
    };

    const loop = () => {
      drawFrame();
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
