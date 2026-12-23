/**
 * Pure timeline math for the offline export path (decode with WebCodecs and
 * encode frame-exactly instead of recording playback in real time).
 *
 * Nothing here touches the DOM, mediabunny or the wall clock: the offline
 * renderer derives every timestamp from the frame index, the sample index and
 * the requested fps, so the same clip always produces the same file. Keeping
 * the math in its own module makes it unit-testable in Node.
 */

export type TimeRange = { start: number; end: number };

/**
 * The parts of a clip's audio that survive the rough cut: `[start, end]` minus
 * the cut ranges. Loudness is measured on these, so removed silence does not
 * inflate the gain applied to the speech that is actually exported.
 */
export function keptAudioRanges(
  start: number,
  end: number,
  cuts: TimeRange[]
): TimeRange[] {
  if (!(end > start)) return [];
  return subtractRanges({ start, end }, mergeCutRanges(cuts));
}

export type PlannedFrame = {
  /** Zero-based output frame index. */
  index: number;
  /** Source time to decode for this frame (clip start + index / fps). */
  mediaTime: number;
  /** Timestamp this frame gets in the exported file (index / fps). */
  outputTime: number;
};

export type PlannedAudioChunk = {
  index: number;
  /** First sample frame (inclusive) of the chunk. */
  startSample: number;
  /** Last sample frame (exclusive) of the chunk. */
  endSample: number;
  sampleCount: number;
  /** Timestamp of the chunk in the exported file. */
  outputTime: number;
  /** Length of the chunk in seconds. */
  duration: number;
};

const EPSILON = 1e-9;

/** fps values arrive from UI state; keep the math finite and positive. */
function cleanFps(fps: number): number {
  return Number.isFinite(fps) && fps > 0 ? fps : 30;
}

/**
 * Frame-exact plan for one clip: one entry per output frame over
 * `[start, end)`, with the source time to decode and the timestamp to encode.
 * The last frame always starts before `end` and the output clock always
 * starts at 0, no matter where the clip starts in the source.
 */
export function planFrames({
  start,
  end,
  fps,
}: {
  start: number;
  end: number;
  fps: number;
}): PlannedFrame[] {
  const rate = cleanFps(fps);
  const from = Number.isFinite(start) ? Math.max(0, start) : 0;
  const to = Number.isFinite(end) ? end : from;
  if (!(to > from)) return [];
  // ceil() but tolerant of float dust: 1s at 30fps is exactly 30 frames.
  const count = Math.max(0, Math.ceil((to - from) * rate - EPSILON));
  const frames: PlannedFrame[] = [];
  for (let index = 0; index < count; index++) {
    frames.push({
      index,
      mediaTime: from + index / rate,
      outputTime: index / rate,
    });
  }
  return frames;
}

/**
 * Splits the audio track of a clip into encoder-friendly chunks of
 * `chunkSize` sample frames (1024 by default, the AAC frame size). The total
 * is derived from the video frame count so audio and video end together.
 */
export function planAudioChunks({
  totalFrames,
  sampleRate,
  fps,
  chunkSize = 1024,
}: {
  totalFrames: number;
  sampleRate: number;
  fps: number;
  chunkSize?: number;
}): PlannedAudioChunk[] {
  const rate = cleanFps(fps);
  const frames = Math.max(
    0,
    Math.floor(Number.isFinite(totalFrames) ? totalFrames : 0)
  );
  const sr =
    Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48_000;
  const size = Math.max(1, Math.floor(chunkSize));
  const totalSamples = Math.round((frames / rate) * sr);
  const chunks: PlannedAudioChunk[] = [];
  for (let index = 0, startSample = 0; startSample < totalSamples; index++) {
    const endSample = Math.min(totalSamples, startSample + size);
    chunks.push({
      index,
      startSample,
      endSample,
      sampleCount: endSample - startSample,
      outputTime: startSample / sr,
      duration: (endSample - startSample) / sr,
    });
    startSample = endSample;
  }
  return chunks;
}

/**
 * Sorts ranges and merges overlapping or near-touching ones (`gap` seconds).
 * The export applies cuts as one merged list so a frame can only fall in one
 * range and the audio splitter never sees overlapping intervals.
 */
export function mergeCutRanges(
  ranges: ReadonlyArray<TimeRange>,
  gap = 0
): TimeRange[] {
  const slack = Number.isFinite(gap) ? Math.max(0, gap) : 0;
  const sorted = ranges
    .filter(
      (range) =>
        Number.isFinite(range.start) &&
        Number.isFinite(range.end) &&
        range.end > range.start
    )
    .map((range) => ({ start: range.start, end: range.end }))
    .sort((a, b) => a.start - b.start);
  const merged: TimeRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end + slack) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push(range);
    }
  }
  return merged;
}

/**
 * Snaps cut ranges inward to the frame grid of a clip. A cut can then only
 * remove whole frames, so the video frame filter and the audio splitter agree
 * on the output timeline and A/V stays in sync around every cut.
 */
export function snapCutRanges(
  ranges: ReadonlyArray<TimeRange>,
  { start, end, fps }: { start: number; end: number; fps: number }
): TimeRange[] {
  const rate = cleanFps(fps);
  const from = Number.isFinite(start) ? start : 0;
  const to = Number.isFinite(end) ? end : from;
  const snapped: TimeRange[] = [];
  for (const range of ranges) {
    const a = Math.max(from, range.start);
    const b = Math.min(to, range.end);
    if (!(b > a)) continue;
    const firstFrame = Math.ceil((a - from) * rate - 1e-6);
    const lastFrame = Math.floor((b - from) * rate + 1e-6);
    if (lastFrame > firstFrame) {
      snapped.push({ start: from + firstFrame / rate, end: from + lastFrame / rate });
    }
  }
  return mergeCutRanges(snapped);
}

/** Whether `time` falls inside one of the (sorted, merged) ranges. */
export function isTimeInRanges(
  time: number,
  ranges: ReadonlyArray<TimeRange>
): boolean {
  for (const range of ranges) {
    if (time < range.start) return false;
    if (time < range.end) return true;
  }
  return false;
}

/** Total duration of all cuts before `time`; maps source time to output time. */
export function cutDurationBefore(
  time: number,
  ranges: ReadonlyArray<TimeRange>
): number {
  let total = 0;
  for (const range of ranges) {
    if (range.start >= time) break;
    total += Math.min(time, range.end) - range.start;
  }
  return Math.max(0, total);
}

export type AudioLevel = {
  /** RMS amplitude in 0..1 (linear). */
  rms: number;
  /** Absolute peak amplitude in 0..1 (linear). */
  peak: number;
};

export type AudioGainOptions = {
  /** Target RMS level (linear). Defaults to -16 dBFS. */
  targetRms?: number;
  /** Highest allowed peak after gain. Defaults to 0.89 (-1 dBFS). */
  ceiling?: number;
  /** Maximum boost. Defaults to 4x (+12 dB). */
  maxGain?: number;
};

/**
 * Gain that brings a clip's speech closer to a consistent streaming level.
 * Quiet recordings are lifted, loud ones are lowered, and the peak ceiling
 * always wins so the boost never clips. Silence stays untouched.
 */
export function audioGainForLevel(
  level: AudioLevel,
  options: AudioGainOptions = {}
): number {
  const targetRms = options.targetRms ?? 0.158; // about -16 dBFS
  const ceiling = options.ceiling ?? 0.89; // about -1 dBFS
  const maxGain = options.maxGain ?? 4;
  const rms = Number.isFinite(level?.rms) ? Math.max(0, level.rms) : 0;
  const peak = Number.isFinite(level?.peak) ? Math.max(0, level.peak) : 0;
  if (rms < 1e-5 || peak < 1e-5) return 1;
  const wanted = targetRms / rms;
  const headroom = ceiling / peak;
  // The peak ceiling wins over the target, and the floor keeps extreme
  // loudness from being crushed by a single noisy sample.
  const gain = Math.min(wanted, headroom, maxGain);
  return Math.max(0.25, Math.min(maxGain, gain));
}

/** `range` minus the cuts, as the list of kept pieces (in order). */
export function subtractRanges(
  range: TimeRange,
  cuts: ReadonlyArray<TimeRange>
): TimeRange[] {
  if (!(range.end > range.start)) return [];
  const pieces: TimeRange[] = [];
  let cursor = range.start;
  for (const cut of cuts) {
    if (cut.end <= cursor) continue;
    if (cut.start >= range.end) break;
    if (cut.start > cursor) {
      pieces.push({ start: cursor, end: Math.min(cut.start, range.end) });
    }
    cursor = Math.max(cursor, cut.end);
    if (cursor >= range.end) break;
  }
  if (cursor < range.end) pieces.push({ start: cursor, end: range.end });
  return pieces;
}
