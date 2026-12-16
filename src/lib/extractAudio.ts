import {
  aggregateBadVisualSamples,
  type BadVisualRange,
  type ObjectProfileEntry,
  type VisualSample,
} from "./clipIntelligence";
import {
  loadObjectDetector,
  loadPoseDetector,
  type Landmark,
} from "./vision";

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
  /** Scene-cut timestamps (seconds) sampled from the video, if collected. */
  scenes: number[];
  /** Sustained dark/blurry ranges sampled from the video, if collected. */
  badVisual: BadVisualRange[];
  /** Per-second RMS energy normalized to 0-1 (loudest second = 1). */
  energyProfile: number[];
  /** Per-second body-motion profile normalized to 0-1 (pose landmarks). */
  poseProfile: number[];
  /** Per-sample top object labels detected in the frame. */
  objects: ObjectProfileEntry[];
};

export type ExtractOptions = {
  url: string;
  maxSeconds: number;
  kind: ExtractKind;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
  /** Sample frames for scene detection (default: only for video sources). */
  collectScenes?: boolean;
  /** Start the captured window at this many seconds (default 0). */
  startSeconds?: number;
};

/**
 * Lightweight scene-cut detector: compares small grayscale-ish frames over
 * time; a hard camera cut produces a large mean absolute difference.
 * Call `sample(currentTime)` periodically while the video plays.
 */
export function createSceneSampler(
  getVideo: () => HTMLVideoElement | null
) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 36;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let prev: Uint8ClampedArray | null = null;
  let lastCutAt = -10;
  let samplesSeen = 0;
  const cuts: number[] = [];
  const qualitySamples: VisualSample[] = [];
  const poseSamples: Array<{ t: number; motion: number }> = [];
  const objectSamples: ObjectProfileEntry[] = [];
  let prevLandmarks: Landmark[] | null = null;
  let analyzeInFlight = false;
  let lastAnalyzeAt = 0;
  return {
    cuts,
    badVisual: () => aggregateBadVisualSamples(qualitySamples),
    objects: () => objectSamples,
    poseProfile() {
      if (!poseSamples.length) return [];
      const seconds =
        Math.max(1, Math.ceil(Math.max(...poseSamples.map((s) => s.t))) + 1);
      const buckets = new Array<number>(seconds).fill(0);
      for (const s of poseSamples) {
        const idx = Math.min(seconds - 1, Math.max(0, Math.floor(s.t)));
        if (s.motion > buckets[idx]) buckets[idx] = s.motion;
      }
      const peak = Math.max(0, ...buckets);
      if (!(peak > 0)) return buckets.map(() => 0);
      return buckets.map((v) => Math.round((v / peak) * 1000) / 1000);
    },
    /**
     * Pose + object analysis tick (throttled, best-effort): body motion from
     * landmark velocity, top object labels per sample. Safe to call often.
     */
    async analyze(nowMs: number) {
      if (analyzeInFlight || nowMs - lastAnalyzeAt < 700) return;
      const video = getVideo();
      if (!video || video.readyState < 2 || !video.videoWidth) return;
      analyzeInFlight = true;
      lastAnalyzeAt = nowMs;
      try {
        const t = video.currentTime;
        const pose = await loadPoseDetector();
        if (pose) {
          const landmarks = await pose.detect(video).catch(() => null);
          let motion = 0;
          if (
            landmarks &&
            prevLandmarks &&
            landmarks.length === prevLandmarks.length
          ) {
            let sum = 0;
            let n = 0;
            for (let i = 0; i < landmarks.length; i++) {
              const a = landmarks[i];
              const b = prevLandmarks[i];
              if ((a.visibility ?? 1) < 0.3 || (b.visibility ?? 1) < 0.3) {
                continue;
              }
              sum += Math.hypot(a.x - b.x, a.y - b.y);
              n += 1;
            }
            motion = n ? sum / n : 0;
          }
          prevLandmarks = landmarks;
          poseSamples.push({ t, motion });
        }
        const objects = await loadObjectDetector();
        if (objects) {
          const dets = await objects.detect(video).catch(() => []);
          const labels = [
            ...new Map(
              dets
                .filter((d) => d.score >= 0.5)
                .sort((x, y) => y.score - x.score)
                .map((d) => [d.label, d] as const)
            ).values(),
          ]
            .slice(0, 3)
            .map((d) => d.label);
          objectSamples.push({ t: Math.round(t * 100) / 100, objects: labels });
        }
      } catch {
        // detectors are best-effort enhancements
      } finally {
        analyzeInFlight = false;
      }
    },
    sample(currentTime: number) {
      const video = getVideo();
      if (!ctx || !video || video.readyState < 2 || !video.videoWidth) return;
      try {
        ctx.drawImage(video, 0, 0, 64, 36);
      } catch {
        return;
      }
      const cur = ctx.getImageData(0, 0, 64, 36).data;
      // Visual quality metrics on the same small frame: mean luminance
      // (darkness) and mean horizontal detail (blur when very low).
      let lumaSum = 0;
      let detailSum = 0;
      let detailN = 0;
      for (let y = 0; y < 36; y++) {
        const row = y * 64 * 4;
        let prevLuma = -1;
        for (let x = 0; x < 64; x++) {
          const i = row + x * 4;
          const luma = (cur[i] + cur[i + 1] + cur[i + 2]) / 3;
          lumaSum += luma;
          if (prevLuma >= 0) {
            detailSum += Math.abs(luma - prevLuma);
            detailN += 1;
          }
          prevLuma = luma;
        }
      }
      const meanLuma = lumaSum / (64 * 36);
      const detail = detailN ? detailSum / detailN : 0;
      qualitySamples.push({
        t: currentTime,
        dark: meanLuma < 26,
        blurry: meanLuma >= 26 && detail < 3.5,
      });
      samplesSeen += 1;
      // Skip the first comparison: the first drawn frame can be a blank
      // placeholder before the video presents a real frame.
      if (prev && samplesSeen > 2) {
        let sum = 0;
        for (let i = 0; i < cur.length; i += 4) {
          sum +=
            Math.abs(cur[i] - prev[i]) +
            Math.abs(cur[i + 1] - prev[i + 1]) +
            Math.abs(cur[i + 2] - prev[i + 2]);
        }
        const diff = sum / (64 * 36) / 3;
        if (diff > 18 && currentTime - lastCutAt >= 1) {
          cuts.push(Math.round(currentTime * 100) / 100);
          lastCutAt = currentTime;
        }
      }
      prev = cur;
    },
  };
}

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
  collectScenes,
  startSeconds = 0,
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

  const wantScenes = (collectScenes ?? kind === "video") && kind === "video";
  const sampler = wantScenes
    ? createSceneSampler(() => media as HTMLVideoElement)
    : null;

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let aborted = false;
  let audioCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  const energyData = new Uint8Array(2048);
  const energySamples: Array<{ t: number; rms: number }> = [];

  const cleanup = () => {
    try {
      void audioCtx?.close();
    } catch {
      // ignore
    }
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

    const mediaDuration =
      Number.isFinite(media.duration) && media.duration > 0
        ? media.duration
        : maxSeconds;
    const windowStart = Math.max(
      0,
      Math.min(startSeconds || 0, Math.max(0, mediaDuration - 1))
    );
    const total = Math.min(mediaDuration - windowStart, maxSeconds);
    if (!Number.isFinite(total) || total <= 0) throw new Error("NO_DURATION");
    const endAt = windowStart + total;

    // Seek before capturing so the recorded window starts where asked.
    if (windowStart > 0) {
      media.currentTime = windowStart;
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => resolve(), 4000);
        const done = () => {
          window.clearTimeout(timer);
          resolve();
        };
        media.addEventListener("seeked", done, { once: true });
        media.addEventListener(
          "error",
          () => {
            window.clearTimeout(timer);
            reject(new Error("SEEK_FAILED"));
          },
          { once: true }
        );
      });
    }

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

    // Energy analysis on the captured audio (best effort; needs a user
    // gesture for the AudioContext in some browsers).
    try {
      audioCtx = new AudioContext();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      audioCtx.createMediaStreamSource(audioStream).connect(analyser);
      void audioCtx.resume().catch(() => {});
    } catch {
      analyser = null;
    }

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
          // Everything downstream (energy profile, progress) is relative to
          // the captured window; the scene sampler wants absolute time.
          const elapsed = Math.max(0, current - windowStart);
          sampler?.sample(current);
          void sampler?.analyze(performance.now());
          if (analyser) {
            analyser.getByteTimeDomainData(energyData);
            let sum = 0;
            for (let i = 0; i < energyData.length; i++) {
              const v = (energyData[i] - 128) / 128;
              sum += v * v;
            }
            energySamples.push({
              t: elapsed,
              rms: Math.sqrt(sum / energyData.length),
            });
          }
          onProgress?.(Math.min(99, (elapsed / total) * 100));
          if (aborted) {
            window.clearInterval(tick);
            media.pause();
            resolve();
            return;
          }
          if (media.ended || current >= endAt - 0.02) {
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

    // Per-second energy profile (loudest second normalized to 1).
    const energyProfile: number[] = [];
    if (energySamples.length) {
      const seconds = Math.max(1, Math.ceil(total));
      const buckets = new Array<number>(seconds).fill(0);
      for (const s of energySamples) {
        const idx = Math.min(seconds - 1, Math.max(0, Math.floor(s.t)));
        if (s.rms > buckets[idx]) buckets[idx] = s.rms;
      }
      const peak = Math.max(0, ...buckets);
      if (peak > 0) {
        for (const v of buckets) {
          energyProfile.push(Math.round((v / peak) * 1000) / 1000);
        }
      }
    }

    onProgress?.(100);
    return {
      blob,
      mime,
      duration: actualDuration,
      scenes: sampler?.cuts ?? [],
      badVisual: sampler?.badVisual() ?? [],
      energyProfile,
      poseProfile: sampler?.poseProfile() ?? [],
      objects: sampler?.objects() ?? [],
    };
  } finally {
    cleanup();
  }
}
