/**
 * Helpers for stitching a long video's 5-minute transcription windows back
 * onto one timeline. Pure and DOM-free so they can be unit tested.
 */

import { shiftSegment, type SpokenSegment } from "./sentenceSegments";

export type WindowSegment = SpokenSegment;

/**
 * Appends `incoming` (timestamps relative to its window) onto `existing`,
 * shifted by `from` and clamped to `[from, to]` so adjacent windows can never
 * produce overlapping captions. Segments shorter than 50ms are dropped.
 * Mutates and returns `existing`.
 */
export function mergeWindowSegments(
  existing: WindowSegment[],
  incoming: WindowSegment[],
  from: number,
  to: number
): WindowSegment[] {
  for (const segment of incoming) {
    const start = Math.max(from, segment.start + from);
    const end = Math.min(to, segment.end + from);
    if (end - start > 0.05) {
      // Word timings move with the segment: captions and rough cuts use them.
      existing.push({ ...shiftSegment(segment, from), start, end });
    }
  }
  return existing;
}

/** Writes per-second values into a global array at the window offset. */
export function overlayProfile(
  target: number[],
  values: number[] | undefined,
  from: number
): void {
  if (!values?.length) return;
  const offset = Math.max(0, Math.floor(from));
  for (let i = 0; i < values.length; i++) {
    const at = offset + i;
    if (at >= target.length) break;
    if (values[i] > target[at]) target[at] = values[i];
  }
}

/** Scales a profile so its peak is 1 (window profiles are normalized locally). */
export function normalizeProfile(values: number[]): number[] {
  const peak = Math.max(0, ...values);
  if (!(peak > 0)) return values.map(() => 0);
  return values.map((value) => Math.round((value / peak) * 1000) / 1000);
}

/** Which 5-minute windows cover `duration`, as [from, to] pairs. */
export function windowRanges(
  duration: number,
  windowSeconds: number
): Array<[number, number]> {
  if (!(duration > 0) || !(windowSeconds > 0)) return [];
  const ranges: Array<[number, number]> = [];
  for (let from = 0; from < duration - 0.01; from += windowSeconds) {
    ranges.push([from, Math.min(duration, from + windowSeconds)]);
  }
  return ranges;
}
