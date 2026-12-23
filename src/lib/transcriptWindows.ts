/**
 * Overlapping transcript windows for full-video AI discovery.
 *
 * Long transcripts used to be thinned down to one sampled prompt, so a moment
 * between two samples never reached the model. Windows cover every segment,
 * overlap at the edges for context, and carry stable ids and timestamps.
 */

export type WindowSegment = { start: number; end: number; text: string };

export type TranscriptWindow = {
  /** Deterministic id: w0, w1, ... */
  id: string;
  startIndex: number;
  /** Inclusive. */
  endIndex: number;
  /** Source timestamp of the first and last segment. */
  start: number;
  end: number;
  chars: number;
};

export type WindowPlanOptions = {
  /** Character budget for one prompt (model input limit). */
  maxChars: number;
  /** Segments shared with the next window so boundary sentences keep context. */
  overlapSegments?: number;
  /** Hard cap on analysed windows; selection then reports incomplete coverage. */
  maxWindows?: number;
};

/** Splits the transcript into overlapping windows that cover every segment. */
export function planTranscriptWindows(
  segments: WindowSegment[],
  options: WindowPlanOptions
): TranscriptWindow[] {
  if (!segments?.length) return [];
  const maxChars = Math.max(1000, Math.floor(options.maxChars));
  const overlap = Math.max(0, Math.floor(options.overlapSegments ?? 2));
  const windows: TranscriptWindow[] = [];
  let start = 0;
  while (start < segments.length) {
    let end = start;
    let chars = 0;
    while (end < segments.length) {
      const cost = segments[end].text.length + 1;
      // Always take at least one segment, even when it alone exceeds the cap.
      if (end > start && chars + cost > maxChars) break;
      chars += cost;
      end += 1;
    }
    windows.push({
      id: `w${windows.length}`,
      startIndex: start,
      endIndex: end - 1,
      start: segments[start].start,
      end: segments[end - 1].end,
      chars,
    });
    if (end >= segments.length) break;
    // Overlap backwards but always make progress.
    start = Math.max(start + 1, end - overlap);
  }
  return windows;
}

/**
 * Picks at most `maxWindows` windows spread across the whole video (first and
 * last included) when the transcript needs more windows than the budget. The
 * caller must report incomplete coverage when the result is shorter.
 */
export function selectWindowsForBudget(
  windows: TranscriptWindow[],
  maxWindows: number
): TranscriptWindow[] {
  if (maxWindows <= 0) return [];
  if (windows.length <= maxWindows) return windows;
  if (maxWindows === 1) return [windows[Math.floor((windows.length - 1) / 2)]];
  const picked: TranscriptWindow[] = [];
  for (let i = 0; i < maxWindows; i++) {
    const index = Math.round((i * (windows.length - 1)) / (maxWindows - 1));
    const window = windows[index];
    if (!picked.includes(window)) picked.push(window);
  }
  return picked;
}

/** Prompt-ready transcript lines for one window (original timestamps kept). */
export function windowText(
  window: TranscriptWindow,
  segments: WindowSegment[]
): string {
  return segments
    .slice(window.startIndex, window.endIndex + 1)
    .map(
      (item) => `${item.start.toFixed(1)}-${item.end.toFixed(1)} | ${item.text}`
    )
    .join("\n");
}

/** How many transcript segments the selected windows actually cover. */
export function windowCoverage(
  windows: TranscriptWindow[],
  segments: WindowSegment[]
): { covered: number; total: number; complete: boolean } {
  const covered = new Set<number>();
  for (const window of windows) {
    for (let i = window.startIndex; i <= window.endIndex; i++) covered.add(i);
  }
  return {
    covered: covered.size,
    total: segments.length,
    complete: covered.size === segments.length,
  };
}
