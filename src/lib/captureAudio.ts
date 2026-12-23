import {
  extractAudioFromMedia,
  type ExtractOptions,
  type ExtractResult,
} from "./extractAudio";

/**
 * Prepares one audio window for transcription. Tries the fast extractor
 * first (minutes of audio in seconds) and falls back to playing the media in
 * real time when the browser or the source cannot do it. The fast path has no
 * video frames, so scene, pose and object hints stay empty there.
 */
export async function captureAudio(
  options: ExtractOptions & { blob?: Blob; mediaDuration?: number }
): Promise<ExtractResult> {
  const { blob, mediaDuration, ...capture } = options;
  const from = Math.max(0, capture.startSeconds ?? 0);
  const to = Math.min(mediaDuration ?? 0, from + capture.maxSeconds);
  if (to - from > 0.5) {
    const { createFastExtractor } = await import("./fastExtract");
    const extractor = await createFastExtractor(
      blob ? { blob } : { url: capture.url }
    );
    try {
      const fast = await extractor?.extractWindow(from, to, {
        onProgress: capture.onProgress,
        signal: capture.signal,
      });
      if (fast) {
        return {
          blob: fast.blob,
          mime: fast.mime,
          duration: to - from,
          scenes: [],
          badVisual: [],
          energyProfile: fast.energyProfile,
          poseProfile: [],
          objects: [],
        };
      }
    } finally {
      extractor?.dispose();
    }
    if (capture.signal?.aborted) throw new Error("ABORTED");
    capture.onProgress?.(0);
  }
  return extractAudioFromMedia(capture);
}
