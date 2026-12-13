const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

export type ExtractKind = "audio" | "video";

export type ExtractResult = {
  blob: Blob;
  mime: string;
  duration: number;
};

export type ExtractOptions = {
  url: string;
  maxSeconds: number;
  kind: ExtractKind;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
};

export function canExtractAudio() {
  if (typeof window === "undefined") return false;
  if (typeof window.MediaRecorder === "undefined") return false;
  const proto = window.HTMLMediaElement?.prototype as
    | (HTMLMediaElement & { mozCaptureStream?: () => MediaStream })
    | undefined;
  if (!proto) return false;
  return (
    typeof proto.captureStream === "function" ||
    typeof proto.mozCaptureStream === "function"
  );
}

function pickMimeType() {
  for (const candidate of MIME_CANDIDATES) {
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

/**
 * Prepares the audio track of a local audio or video file in the browser and
 * encodes it as Opus/WebM (or whatever MediaRecorder supports). Playback runs
 * in real time, so preparation takes as long as the trimmed audio.
 */
export async function extractAudioFromMedia({
  url,
  maxSeconds,
  kind,
  onProgress,
  signal,
}: ExtractOptions): Promise<ExtractResult> {
  if (!canExtractAudio()) throw new Error("UNSUPPORTED_CAPTURE");
  const mime = pickMimeType();
  if (!mime) throw new Error("UNSUPPORTED_RECORDER");

  const media =
    kind === "audio"
      ? document.createElement("audio")
      : document.createElement("video");
  // Remote (proxied) streams need CORS mode so captureStream stays usable.
  if (/^https?:\/\//i.test(url)) media.crossOrigin = "anonymous";
  media.src = url;
  media.preload = "auto";
  media.muted = true;
  if (kind === "video") (media as HTMLVideoElement).playsInline = true;
  media.style.cssText =
    "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
  document.body.appendChild(media);

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let aborted = false;

  const cleanup = () => {
    try {
      if (recorder && recorder.state !== "inactive") recorder.stop();
    } catch {
      // ignore
    }
    stream?.getTracks().forEach((track) => track.stop());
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

    const total = Math.min(
      Number.isFinite(media.duration) && media.duration > 0
        ? media.duration
        : maxSeconds,
      maxSeconds
    );
    if (!Number.isFinite(total) || total <= 0) throw new Error("NO_DURATION");

    const capture = media as HTMLMediaElement & {
      mozCaptureStream?: () => MediaStream;
    };
    stream =
      typeof capture.captureStream === "function"
        ? capture.captureStream()
        : capture.mozCaptureStream
          ? capture.mozCaptureStream()
          : null;
    if (!stream) throw new Error("UNSUPPORTED_CAPTURE");
    if (!stream.getAudioTracks().length) throw new Error("NO_AUDIO_TRACK");
    const audioStream = new MediaStream(stream.getAudioTracks());

    recorder = new MediaRecorder(audioStream, {
      mimeType: mime,
      audioBitsPerSecond: 32000,
    });

    const chunks: Blob[] = [];
    let recorderError = false;
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    });
    recorder.addEventListener("error", () => {
      recorderError = true;
    });

    const stopped = new Promise<Blob>((resolve) => {
      recorder!.addEventListener("stop", () => {
        resolve(new Blob(chunks, { type: mime }));
      });
    });

    const onAbort = () => {
      aborted = true;
    };
    signal?.addEventListener("abort", onAbort);

    recorder.start(500);
    let playError: unknown = null;
    let elapsedStart = performance.now();

    try {
      await new Promise<void>((resolve, reject) => {
        const tick = window.setInterval(() => {
          const current = media.currentTime;
          onProgress?.(Math.min(99, (current / total) * 100));
          if (aborted) {
            window.clearInterval(tick);
            media.pause();
            resolve();
            return;
          }
          if (media.ended || current >= total - 0.02) {
            window.clearInterval(tick);
            media.pause();
            resolve();
          }
        }, 200);

        media
          .play()
          .then(() => {
            elapsedStart = performance.now();
          })
          .catch((err) => {
            window.clearInterval(tick);
            reject(err);
          });
      });
    } catch (err) {
      playError = err;
    }

    if (recorder.state !== "inactive") recorder.stop();
    const blob = await stopped;
    signal?.removeEventListener("abort", onAbort);

    if (aborted) throw new Error("ABORTED");
    if (playError) throw playError;
    if (recorderError) throw new Error("RECORDER_FAILED");
    if (blob.size < 1500) throw new Error("EMPTY_AUDIO");

    // MediaRecorder output often reports an infinite duration, so fall back to
    // wall-clock recording time for billing/quota.
    const actualDuration = Math.max(
      0.1,
      Math.min(total, (performance.now() - elapsedStart) / 1000)
    );

    onProgress?.(100);
    return { blob, mime, duration: actualDuration };
  } finally {
    cleanup();
  }
}
