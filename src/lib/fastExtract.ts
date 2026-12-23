import {
  BlobSource,
  BufferTarget,
  Conversion,
  FLAC,
  Input,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  Output,
  QTFF,
  UrlSource,
  WAVE,
  WEBM,
  WebMOutputFormat,
} from "mediabunny";
import { normalizeProfile } from "./windowMerge";

// Only the formats people actually upload; importing mediabunny's full format
// list would pull every demuxer into the lazy chunk.
const INPUT_FORMATS = [MP4, QTFF, WEBM, MATROSKA, WAVE, OGG, MP3, FLAC];

export type FastExtractResult = {
  blob: Blob;
  mime: string;
  /** Per-second loudness of the window, 0-1 (loudest second = 1). */
  energyProfile: number[];
};

export type FastExtractor = {
  /**
   * Decode and re-encode one `[from, to)` audio window. Returns null when the
   * window cannot be converted (unsupported codec, no audio track, abort), so
   * callers fall back to the realtime capture path.
   */
  extractWindow(
    from: number,
    to: number,
    options?: { onProgress?: (pct: number) => void; signal?: AbortSignal }
  ): Promise<FastExtractResult | null>;
  dispose(): void;
};

/**
 * Faster-than-realtime audio extraction: instead of playing the media and
 * recording it, demux + decode it with WebCodecs (through mediabunny) and
 * re-encode only the requested window to Opus/WebM. One extractor is reused
 * for every window of a video, so a long VOD is processed in seconds per
 * window instead of minutes. Returns null when unavailable.
 */
export async function createFastExtractor(source: {
  blob?: Blob;
  url?: string;
}): Promise<FastExtractor | null> {
  let input: Input | null = null;
  try {
    input = new Input({
      source: source.blob
        ? new BlobSource(source.blob)
        : new UrlSource(source.url as string),
      formats: INPUT_FORMATS,
    });
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!audioTrack) {
      disposeInput(input);
      return null;
    }
    let disposed = false;
    return {
      async extractWindow(from, to, options = {}) {
        if (disposed || !(to > from)) return null;
        try {
          if (options.signal?.aborted) return null;
          const output = new Output({
            format: new WebMOutputFormat(),
            target: new BufferTarget(),
          });
          const loudness = new Array<number>(
            Math.max(1, Math.ceil(to - from))
          ).fill(0);
          let framesSeen = 0;
          const conversion = await Conversion.init({
            input: input as Input,
            output,
            trim: { start: from, end: to },
            video: { discard: true },
            audio: {
              codec: "opus",
              numberOfChannels: 1,
              // Quality over speed: 64 kbps mono is well above what speech
              // transcription needs, and a 5-minute window still fits the
              // 5 MB request limit (~2.4 MB).
              bitrate: 64_000,
              forceTranscode: true,
              // The samples pass through here anyway, so the loudness hint
              // for clip selection costs no second decode.
              process: (sample) => {
                const plane = new Float32Array(
                  sample.allocationSize({ planeIndex: 0, format: "f32-planar" }) /
                    4
                );
                sample.copyTo(plane, { planeIndex: 0, format: "f32-planar" });
                let sum = 0;
                for (let i = 0; i < plane.length; i++) sum += plane[i] ** 2;
                const second = Math.min(
                  loudness.length - 1,
                  Math.floor(framesSeen / sample.sampleRate)
                );
                framesSeen += sample.numberOfFrames;
                const rms = Math.sqrt(sum / Math.max(1, plane.length));
                if (rms > loudness[second]) loudness[second] = rms;
                return sample;
              },
            },
            showWarnings: false,
          });
          if (!conversion.isValid) return null;
          conversion.onProgress = (progress) =>
            options.onProgress?.(Math.round(progress * 100));
          await conversion.execute();
          if (options.signal?.aborted) return null;
          const buffer = (output.target as BufferTarget).buffer;
          if (!buffer || buffer.byteLength < 1000) return null;
          return {
            blob: new Blob([buffer], { type: "audio/webm" }),
            mime: "audio/webm",
            energyProfile: normalizeProfile(loudness),
          };
        } catch {
          return null;
        }
      },
      dispose() {
        disposed = true;
        if (input) disposeInput(input);
        input = null;
      },
    };
  } catch {
    if (input) disposeInput(input);
    return null;
  }
}

function disposeInput(input: Input) {
  try {
    (input as unknown as { dispose?: () => void }).dispose?.();
  } catch {
    // nothing to release
  }
}
