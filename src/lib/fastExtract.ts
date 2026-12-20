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

// Only the formats people actually upload; importing mediabunny's full format
// list would pull every demuxer into the lazy chunk.
const INPUT_FORMATS = [MP4, QTFF, WEBM, MATROSKA, WAVE, OGG, MP3, FLAC];

export type FastExtractResult = { blob: Blob; mime: string };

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
