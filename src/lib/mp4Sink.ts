import {
  AudioSampleSink,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  FLAC,
  Input,
  MATROSKA,
  MP3,
  MP4,
  MediaStreamAudioTrackSource,
  Mp4OutputFormat,
  OGG,
  Output,
  QTFF,
  VideoSampleSink,
  WAVE,
  WEBM,
  canEncodeAudio,
  canEncodeVideo,
  AudioSample,
  type VideoSample,
} from "mediabunny";
import {
  audioGainForLevel,
  cutDurationBefore,
  isTimeInRanges,
  keptAudioRanges,
  mergeCutRanges,
  planFrames,
  snapCutRanges,
  subtractRanges,
  type AudioLevel,
  type TimeRange,
} from "./offlineRender";
import {
  SPLICE_FADE_SECONDS,
  mixSounds,
  spliceGain,
  synthSound,
  type SoundCue,
  type SoundKind,
} from "./autoEdit";

/** What the exported file actually is (shown in the UI, never faked). */
export type ExportFormatInfo = {
  container: "mp4" | "webm";
  video: string;
  audio: string | null;
  width: number;
  height: number;
  videoBitrate: number;
};

export type Mp4Sink = {
  format: ExportFormatInfo;
  /** performance.now() when the output (and audio capture) started. */
  startedAt: number;
  /** Pause audio capture during dead air (seeking between clips, transitions). */
  pauseAudio(): void;
  /** Begin capturing audio; call right before playback so the audio clock
   *  and the first video frame share an origin (no leading silence). */
  resumeAudio(): void;
  /** Queue one canvas frame (timestamps in seconds, on the export clock). */
  addFrame(timestamp: number, duration?: number): Promise<void>;
  /** Flush both encoders and return the muxed MP4. */
  finish(): Promise<Blob>;
  /** Release encoders without writing a file. */
  abort(): Promise<void>;
};

/** Whether this browser can encode MP4 at this size, checked before a render. */
export async function canExportMp4(
  width: number,
  height: number
): Promise<boolean> {
  try {
    return await canEncodeVideo("avc", { width, height, bitrate: 4_000_000 });
  } catch {
    return false;
  }
}

/**
 * Real MP4 export (H.264 video + AAC/Opus audio) using WebCodecs through
 * mediabunny. Returns null when the browser cannot encode the requested
 * configuration, so callers can fall back to the MediaRecorder (WebM) path.
 * Never drops audio silently: if the audio track cannot be encoded, the whole
 * MP4 path declines and the fallback keeps the audio.
 *
 * Capability detection uses mediabunny's canEncodeVideo/canEncodeAudio, which
 * probe the actual WebCodecs encoders at runtime instead of guessing from the
 * browser name.
 */
export async function createMp4Sink(options: {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audioBitrate?: number;
  audioTrack?: MediaStreamTrack | null;
}): Promise<Mp4Sink | null> {
  const {
    canvas,
    width,
    height,
    fps,
    videoBitrate,
    audioBitrate = 128_000,
    audioTrack,
  } = options;
  try {
    const videoOk = await canEncodeVideo("avc", {
      width,
      height,
      bitrate: videoBitrate,
    });
    if (!videoOk) return null;

    let audioCodec: "aac" | "opus" | null = null;
    if (audioTrack) {
      const settings = audioTrack.getSettings?.() ?? {};
      const numberOfChannels = settings.channelCount ?? 2;
      const sampleRate = settings.sampleRate ?? 48000;
      for (const codec of ["aac", "opus"] as const) {
        const ok = await canEncodeAudio(codec, {
          numberOfChannels,
          sampleRate,
          bitrate: audioBitrate,
        });
        if (ok) {
          audioCodec = codec;
          break;
        }
      }
      if (!audioCodec) return null;
    }

    const output = new Output({
      format: new Mp4OutputFormat(),
      target: new BufferTarget(),
    });
    const videoSource = new CanvasSource(canvas, {
      codec: "avc",
      bitrate: videoBitrate,
    });
    output.addVideoTrack(videoSource, { frameRate: fps });
    let audioSource: MediaStreamAudioTrackSource | null = null;
    if (audioTrack && audioCodec) {
      audioSource = new MediaStreamAudioTrackSource(
        // captureStream's audio track is always kind "audio"; the DOM type
        // only widens kind to string, so narrow it to the sink's own type.
        audioTrack as unknown as ConstructorParameters<
          typeof MediaStreamAudioTrackSource
        >[0],
        {
          codec: audioCodec,
          bitrate: audioBitrate,
        }
      );
      // Track teardown surfaces here; the export result is checked elsewhere.
      audioSource.errorPromise.catch(() => undefined);
      output.addAudioTrack(audioSource);
    }

    try {
      await output.start();
    } catch {
      audioSource?.close();
      await output.cancel().catch(() => undefined);
      return null;
    }

    let settled = false;
    let frames = 0;
    const startedAt = performance.now();
    // Hold audio until playback actually starts: mediabunny's synced-zero
    // basis is the first captured audio chunk, so this makes the audio clock
    // start with the first video frame instead of before the media plays.
    audioSource?.pause();
    return {
      format: {
        container: "mp4",
        video: "H.264",
        audio: audioCodec === "aac" ? "AAC" : audioCodec === "opus" ? "Opus" : null,
        width,
        height,
        videoBitrate,
      },
      startedAt,
      pauseAudio() {
        if (!settled) audioSource?.pause();
      },
      resumeAudio() {
        if (!settled) audioSource?.resume();
      },
      addFrame(timestamp: number, duration = 0) {
        if (settled) return Promise.resolve();
        frames += 1;
        return videoSource.add(timestamp, duration);
      },
      async finish() {
        if (settled) throw new Error("MP4_CLOSED");
        settled = true;
        if (frames === 0) throw new Error("NO_VIDEO_FRAMES");
        // Stop live audio capture first so the file ends with the last frame
        // instead of trailing silence while finalize() flushes.
        audioSource?.close();
        await output.finalize();
        const buffer = (output.target as BufferTarget).buffer;
        if (!buffer || buffer.byteLength < 1000) throw new Error("EMPTY_EXPORT");
        return new Blob([buffer], { type: "video/mp4" });
      },
      abort() {
        if (settled) return Promise.resolve();
        settled = true;
        audioSource?.close();
        return output.cancel().catch(() => undefined);
      },
    };
  } catch {
    return null;
  }
}

/** Input formats the offline renderer can demux (same set as fastExtract). */
const OFFLINE_INPUT_FORMATS = [MP4, QTFF, WEBM, MATROSKA, WAVE, OGG, MP3, FLAC];

/**
 * A decoded b-roll frame, structurally the part of a mediabunny VideoSample
 * that the drawing code needs. Keeping it structural avoids pulling mediabunny
 * into the main bundle just for a type.
 */
export type OfflineBrollFrame = {
  displayWidth: number;
  displayHeight: number;
  draw(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void;
};

/** One stock overlay: source-time window plus the clip it comes from. */
export type OfflineBroll = {
  start: number;
  end: number;
  blob: Blob;
  /** Seconds into the stock clip where the overlay starts. */
  offset?: number;
};

export type OfflineMp4Options = {
  /** Original media file. It is decoded locally and never leaves the device. */
  source: Blob;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audioBitrate?: number;
  /** Clip window in source seconds. */
  start: number;
  end: number;
  /** Source-time ranges to drop (rough cuts); snapped to whole frames. */
  cutRanges?: TimeRange[];
  /** Level the audio toward a consistent streaming loudness (default on). */
  normalizeAudio?: boolean;
  /** Sound effects on the finished timeline, mixed under the speech. */
  sounds?: SoundCue[];
  /** Stock overlays drawn over the source, decoded frame-exactly too. */
  broll?: OfflineBroll[];
  /**
   * Draws one output frame at `mediaTime`. `image` is the decoded frame
   * exposed as a video-like canvas (videoWidth/videoHeight/readyState), so the
   * existing drawing code can be reused unchanged. `broll` is the decoded
   * stock frame active at that time, when an overlay is on.
   */
  drawFrame: (
    mediaTime: number,
    image: HTMLVideoElement,
    broll?: OfflineBrollFrame | null
  ) => void | Promise<void>;
  onFormat?: (format: ExportFormatInfo) => void;
  onProgress?: (pct: number) => void;
  onWarning?: (code: string) => void;
  signal?: AbortSignal;
};

type BrollState = {
  spec: OfflineBroll;
  input: Input | null;
  iterator: AsyncIterator<VideoSample> | null;
  pending: IteratorResult<VideoSample> | null;
  current: VideoSample | null;
  failed: boolean;
};

/**
 * Offline MP4 export: decode the original file with WebCodecs through
 * mediabunny, draw every output frame at its exact timestamp and encode it
 * with H.264 + AAC/Opus into a fresh MP4. No media element playback and no
 * wall clock are involved, so it runs faster than realtime and always writes
 * `fps` frames per second.
 *
 * Returns null when the browser cannot encode the requested configuration
 * (the caller keeps its realtime recorder path); throws on real failures,
 * abort and when audio would otherwise be lost, so the caller can fall back.
 */
export async function renderMp4Offline(
  options: OfflineMp4Options
): Promise<{ blob: Blob; mime: string } | null> {
  const {
    source,
    canvas,
    width,
    height,
    fps,
    videoBitrate,
    audioBitrate = 128_000,
    start,
    end,
    cutRanges = [],
    normalizeAudio = true,
    sounds = [],
    broll = [],
    drawFrame,
    onFormat,
    onProgress,
    onWarning,
    signal,
  } = options;

  if (signal?.aborted) throw new Error("ABORTED");
  if (!(end > start)) return null;
  const rate = Math.max(1, Math.min(60, Number.isFinite(fps) ? fps : 30));
  if (!(await canEncodeVideo("avc", { width, height, bitrate: videoBitrate }))) {
    return null;
  }

  // Stock overlays decode through their own inputs, lazily, one sample at a
  // time: memory stays flat even with several b-roll cuts in one export.
  const brollStates: BrollState[] = broll.map((spec) => ({
    spec,
    input: null,
    iterator: null,
    pending: null,
    current: null,
    failed: false,
  }));

  const openBroll = async (state: BrollState): Promise<boolean> => {
    if (state.failed) return false;
    let brollInput: Input | null = null;
    try {
      brollInput = new Input({
        source: new BlobSource(state.spec.blob),
        formats: OFFLINE_INPUT_FORMATS,
      });
      const track = await brollInput.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) {
        state.failed = true;
        brollInput.dispose();
        return false;
      }
      const offset = Math.max(0, state.spec.offset ?? 0);
      state.input = brollInput;
      state.iterator = new VideoSampleSink(track).samples(
        offset,
        offset + (state.spec.end - state.spec.start)
      );
      state.pending = await state.iterator.next();
      return true;
    } catch {
      state.failed = true;
      try {
        brollInput?.dispose();
      } catch {
        // Already released.
      }
      return false;
    }
  };

  // The latest decoded stock frame for this output time, or null.
  const brollFrameAt = async (
    mediaTime: number
  ): Promise<VideoSample | null> => {
    let found: VideoSample | null = null;
    for (const state of brollStates) {
      if (mediaTime < state.spec.start || mediaTime >= state.spec.end) continue;
      if (!state.iterator && !(await openBroll(state))) continue;
      const assetTime =
        Math.max(0, state.spec.offset ?? 0) + (mediaTime - state.spec.start);
      while (state.pending && !state.pending.done) {
        const next = state.pending.value;
        if (next.timestamp > assetTime + 1e-6) break;
        state.current?.close();
        state.current = next;
        state.pending = await state.iterator!.next();
      }
      if (state.current) {
        // Hold the last decoded frame briefly, then let the main video show
        // through: a stock clip shorter than its placement must not freeze.
        const endOfCurrent =
          state.current.timestamp + state.current.duration;
        if (assetTime <= endOfCurrent + 0.5) found = state.current;
      }
    }
    return found;
  };

  let input: Input | null = null;
  let output: Output | null = null;
  try {
    input = new Input({
      source: new BlobSource(source),
      formats: OFFLINE_INPUT_FORMATS,
    });
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack || !(await videoTrack.canDecode())) return null;
    const displayWidth = await videoTrack.getDisplayWidth();
    const displayHeight = await videoTrack.getDisplayHeight();

    // Audio is negotiated before the output starts. Any case where the file
    // has audio we could not encode falls back to the realtime path instead of
    // silently exporting a mute file.
    const audioTrack = await input.getPrimaryAudioTrack();
    let audioCodec: "aac" | "opus" | null = null;
    let audioTransform: { sampleRate?: number; numberOfChannels?: number } | undefined;
    if (audioTrack) {
      if (!(await audioTrack.canDecode())) return null;
      const sampleRate = await audioTrack.getSampleRate();
      const channels = await audioTrack.getNumberOfChannels();
      for (const codec of ["aac", "opus"] as const) {
        if (
          await canEncodeAudio(codec, {
            numberOfChannels: channels,
            sampleRate,
            bitrate: audioBitrate,
          })
        ) {
          audioCodec = codec;
          break;
        }
      }
      if (!audioCodec) {
        // Native rate unsupported: resample to the WebCodecs standard.
        const resampled = { sampleRate: 48_000, numberOfChannels: Math.min(2, channels) };
        for (const codec of ["aac", "opus"] as const) {
          if (
            await canEncodeAudio(codec, {
              ...resampled,
              bitrate: audioBitrate,
            })
          ) {
            audioCodec = codec;
            audioTransform = resampled;
            break;
          }
        }
      }
      if (!audioCodec) return null;
    }

    output = new Output({
      format: new Mp4OutputFormat(),
      target: new BufferTarget(),
    });
    const videoSource = new CanvasSource(canvas, {
      codec: "avc",
      bitrate: videoBitrate,
    });
    output.addVideoTrack(videoSource, { frameRate: rate });
    const audioSource = audioCodec
      ? new AudioSampleSource({
          codec: audioCodec,
          bitrate: audioBitrate,
          ...(audioTransform ? { transform: audioTransform } : {}),
        })
      : null;
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();
    if (!audioTrack) onWarning?.("no_audio");
    onFormat?.({
      container: "mp4",
      video: "H.264",
      audio:
        audioCodec === "aac" ? "AAC" : audioCodec === "opus" ? "Opus" : null,
      width,
      height,
      videoBitrate,
    });

    const cuts = snapCutRanges(mergeCutRanges(cutRanges), {
      start,
      end,
      fps: rate,
    });

    // Audio first: encoded audio packets are small, while encoding video first
    // would make the muxer hold the whole video in memory waiting to interleave.
    if (audioSource && audioTrack) {
      // Measure the clip once before encoding so quiet recordings can be
      // lifted and loud ones tamed without clipping. A failed measurement
      // falls back to the original level, never to a broken export.
      let audioGain = 1;
      if (normalizeAudio) {
        try {
          const level = await measureAudioLevel(audioTrack, start, end, cuts);
          audioGain = audioGainForLevel(level);
        } catch {
          audioGain = 1;
        }
      }
      const kept = keptAudioRanges(start, end, cuts);
      const effects = sounds.length
        ? (() => {
            const cache = new Map<number, Record<SoundKind, Float32Array>>();
            return {
              cues: sounds,
              at: (sampleRate: number) => {
                let made = cache.get(sampleRate);
                if (!made) {
                  made = {
                    whoosh: synthSound("whoosh", sampleRate),
                    pop: synthSound("pop", sampleRate),
                  };
                  cache.set(sampleRate, made);
                }
                return made;
              },
            };
          })()
        : null;
      const audioSink = new AudioSampleSink(audioTrack);
      // Start one second early so a sample overlapping the clip start is
      // decoded too; addOfflineAudioSample trims it back to the window.
      for await (const sample of audioSink.samples(
        Math.max(0, start - 1),
        end
      )) {
        try {
          if (signal?.aborted) throw new Error("ABORTED");
          await addOfflineAudioSample(sample, audioSource, {
            start,
            end,
            cuts,
            gain: audioGain,
            kept,
            effects,
          });
        } finally {
          sample.close();
        }
      }
    }

    // The decoded frame is exposed as a canvas with video-like fields, which
    // is what every drawing helper (drawCover, drawAutoLayout, drawCaption,
    // FaceTracker, ...) consumes.
    const frameCanvas = document.createElement("canvas");
    const frameCtx = frameCanvas.getContext("2d");
    if (!frameCtx) throw new Error("NO_CANVAS");
    const image = frameCanvas as HTMLCanvasElement & {
      videoWidth: number;
      videoHeight: number;
      readyState: number;
    };
    image.readyState = 2;
    image.videoWidth = displayWidth;
    image.videoHeight = displayHeight;

    const planned = planFrames({ start, end, fps: rate });
    const videoSink = new VideoSampleSink(videoTrack);
    const iterator = videoSink.samples(Math.max(0, start - 1), end);
    let current: VideoSample | null = null;
    let pending = await iterator.next();
    let kept = 0;
    try {
      for (const frame of planned) {
        if (signal?.aborted) throw new Error("ABORTED");
        if (isTimeInRanges(frame.mediaTime, cuts)) continue;
        // Hold the last sample whose timestamp is <= mediaTime: one decode per
        // packet, exactly one output frame per planned frame.
        while (!pending.done) {
          const next = pending.value;
          if (next.timestamp > frame.mediaTime + 1e-6) break;
          current?.close();
          current = next;
          pending = await iterator.next();
        }
        const w =
          (current ? current.displayWidth : displayWidth) || displayWidth || 2;
        const h =
          (current ? current.displayHeight : displayHeight) ||
          displayHeight ||
          2;
        if (frameCanvas.width !== w || frameCanvas.height !== h) {
          frameCanvas.width = w;
          frameCanvas.height = h;
        }
        image.videoWidth = w;
        image.videoHeight = h;
        if (current) {
          current.draw(frameCtx, 0, 0, w, h);
        } else {
          // No decoded frame yet (clip starts before the first sample):
          // still emit a frame so the output timeline has no holes.
          frameCtx.fillStyle = "#000000";
          frameCtx.fillRect(0, 0, w, h);
        }
        await drawFrame(
          frame.mediaTime,
          image as unknown as HTMLVideoElement,
          await brollFrameAt(frame.mediaTime)
        );
        await videoSource.add(kept / rate, 1 / rate);
        kept += 1;
        onProgress?.(
          Math.min(
            100,
            Math.max(0, ((frame.mediaTime - start) / (end - start)) * 100)
          )
        );
      }
    } finally {
      current?.close();
      if (!pending.done) pending.value.close();
      await iterator.return(undefined).catch(() => undefined);
    }

    // Every planned frame fell into a cut: nothing to encode, let the caller
    // fall back instead of writing an empty file.
    if (kept === 0) throw new Error("EMPTY_EXPORT");

    await output.finalize();
    const buffer = (output.target as BufferTarget).buffer;
    if (!buffer || buffer.byteLength < 1000) throw new Error("EMPTY_EXPORT");
    return {
      blob: new Blob([buffer], { type: "video/mp4" }),
      mime: "video/mp4",
    };
  } catch (error) {
    try {
      if (output && output.state !== "finalized" && output.state !== "canceled") {
        await output.cancel();
      }
    } catch {
      // The original error is the one worth reporting.
    }
    throw error;
  } finally {
    try {
      input?.dispose();
    } catch {
      // Already released.
    }
    for (const state of brollStates) {
      state.current?.close();
      if (state.pending && !state.pending.done) state.pending.value.close();
      const closed = state.iterator?.return?.(undefined);
      if (closed) await closed.catch(() => undefined);
      try {
        state.input?.dispose();
      } catch {
        // Already released.
      }
    }
  }
}

/**
 * Trims one decoded audio sample to the clip window, removes the rough-cut
 * ranges, applies the level gain and re-times the kept pieces onto the export
 * clock.
 */
async function addOfflineAudioSample(
  sample: AudioSample,
  source: AudioSampleSource,
  {
    start,
    end,
    cuts,
    gain = 1,
    kept,
    effects,
  }: {
    start: number;
    end: number;
    cuts: TimeRange[];
    gain?: number;
    /** Ranges of the clip that stay, so splices can be faded. */
    kept: TimeRange[];
    effects: SoundEffects | null;
  }
) {
  const sampleRate = sample.sampleRate;
  const from = Math.max(sample.timestamp, start);
  const to = Math.min(sample.timestamp + sample.duration, end);
  if (!(to > from)) return;
  for (const piece of subtractRanges({ start: from, end: to }, cuts)) {
    const first = Math.max(
      0,
      Math.min(
        sample.numberOfFrames,
        Math.round((piece.start - sample.timestamp) * sampleRate)
      )
    );
    const last = Math.max(
      0,
      Math.min(
        sample.numberOfFrames,
        Math.round((piece.end - sample.timestamp) * sampleRate)
      )
    );
    if (last <= first) continue;
    const trimmed = sample.trim(first, last);
    const outputTime = Math.max(
      0,
      piece.start - start - cutDurationBefore(piece.start, cuts)
    );
    const range = kept.find(
      (item) => piece.start >= item.start - 1e-6 && piece.start < item.end
    );
    const leveled = finishAudioSample(trimmed, gain, piece.start, outputTime, range, effects);
    try {
      const output = leveled ?? trimmed;
      output.setTimestamp(outputTime);
      await source.add(output);
    } finally {
      leveled?.close();
      trimmed.close();
    }
  }
}

/**
 * Measures RMS and peak amplitude inside the clip window, on the ranges that
 * survive the rough cut only: removed silence must not dilute the level and
 * inflate the gain applied to the exported speech. This is a light loudness
 * estimate (not an EBU R128 meter): enough to level speech between exports
 * without adding a limiter or changing the character of the audio.
 */
async function measureAudioLevel(
  audioTrack: any,
  start: number,
  end: number,
  cuts: TimeRange[]
): Promise<AudioLevel> {
  const kept = keptAudioRanges(start, end, cuts);
  if (!kept.length) return { rms: 0, peak: 0 };
  const sink = new AudioSampleSink(audioTrack);
  let sumSquares = 0;
  let count = 0;
  let peak = 0;
  for await (const sample of sink.samples(Math.max(0, start - 1), end)) {
    try {
      const frames = sample.numberOfFrames;
      const channels = sample.numberOfChannels;
      for (const piece of kept) {
        const from = Math.max(sample.timestamp, piece.start);
        const to = Math.min(sample.timestamp + sample.duration, piece.end);
        if (!(to > from)) continue;
        const first = Math.max(
          0,
          Math.round((from - sample.timestamp) * sample.sampleRate)
        );
        const last = Math.min(
          frames,
          Math.round((to - sample.timestamp) * sample.sampleRate)
        );
        const length = last - first;
        if (length <= 0) continue;
        for (let channel = 0; channel < channels; channel++) {
          const plane = new Float32Array(length);
          sample.copyTo(plane, {
            planeIndex: channel,
            format: "f32-planar",
            frameOffset: first,
            frameCount: length,
          });
          for (let i = 0; i < length; i++) {
            const value = plane[i];
            sumSquares += value * value;
            const abs = Math.abs(value);
            if (abs > peak) peak = abs;
          }
        }
        count += length * channels;
      }
    } finally {
      sample.close();
    }
  }
  return {
    rms: count > 0 ? Math.sqrt(sumSquares / count) : 0,
    peak,
  };
}

type SoundEffects = {
  cues: SoundCue[];
  at: (sampleRate: number) => Record<SoundKind, Float32Array>;
};

/**
 * Returns a finished copy of a sample: levelled, faded at the splices and with
 * the sound effects mixed in. Null when nothing changes or it cannot be made,
 * so the caller keeps the original audio.
 */
function finishAudioSample(
  sample: AudioSample,
  gain: number,
  sourceTime: number,
  outputTime: number,
  range: TimeRange | undefined,
  effects: SoundEffects | null
): AudioSample | null {
  try {
    const channels = sample.numberOfChannels;
    const frames = sample.numberOfFrames;
    if (!channels || !frames) return null;
    const rate = sample.sampleRate;
    const duration = frames / rate;
    const nearSplice =
      !!range &&
      (sourceTime - range.start < SPLICE_FADE_SECONDS ||
        range.end - (sourceTime + duration) < SPLICE_FADE_SECONDS);
    const audible =
      !!effects &&
      effects.cues.some(
        (cue) => cue.at < outputTime + duration && cue.at + 0.5 > outputTime
      );
    if (Math.abs(gain - 1) <= 0.001 && !nearSplice && !audible) return null;
    const data = new Float32Array(frames * channels);
    for (let channel = 0; channel < channels; channel++) {
      const plane = new Float32Array(frames);
      sample.copyTo(plane, {
        planeIndex: channel,
        format: "f32-planar",
      });
      for (let i = 0; i < frames; i++) {
        const value =
          plane[i] *
          gain *
          (nearSplice ? spliceGain(sourceTime + i / rate, range!) : 1);
        plane[i] = value > 1 ? 1 : value < -1 ? -1 : value;
      }
      if (audible) {
        mixSounds(plane, outputTime, rate, effects!.cues, effects!.at(rate));
      }
      data.set(plane, channel * frames);
    }
    return new AudioSample({
      data,
      format: "f32-planar",
      numberOfChannels: channels,
      sampleRate: rate,
      timestamp: sample.timestamp,
    });
  } catch {
    return null;
  }
}
