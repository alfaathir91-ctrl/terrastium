/**
 * Clips found from a link, or restored without their media, can be exported
 * once the original file is attached. Their times only fit that same video.
 */
const TOLERANCE_SECONDS = 3;

export function fitsOriginal(check: {
  /** Length of the attached file. */
  fileSeconds: number;
  /** Known length of the analysed video; 0 when unknown. */
  expectedSeconds: number;
  /** End of the last clip that must exist in the file. */
  lastClipEnd: number;
  /** The expected length is the full video, so a longer file is another one. */
  exact: boolean;
}): boolean {
  const { fileSeconds, expectedSeconds, lastClipEnd, exact } = check;
  if (!Number.isFinite(fileSeconds) || fileSeconds <= 0) return false;
  if (fileSeconds < lastClipEnd - 1) return false;
  if (expectedSeconds <= 0) return true;
  if (fileSeconds < expectedSeconds - TOLERANCE_SECONDS) return false;
  return !exact || fileSeconds <= expectedSeconds + TOLERANCE_SECONDS;
}

/** Tokens one full run costs: transcription plus the clip search. */
export function runTokens(seconds: number, clipCount: number): number {
  return Math.ceil(Math.max(0, seconds) / 10) + 5 + Math.max(1, clipCount);
}
