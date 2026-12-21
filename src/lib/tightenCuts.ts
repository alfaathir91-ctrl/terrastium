export type CutRange = { start: number; end: number };

export type TightenCutsOptions = {
  words: Array<{ start: number; end: number; text: string }>;
  clipStart: number;
  clipEnd: number;
  /** Silence kept on each side of a trimmed pause (default 0.35s). */
  maxPause?: number;
  /** Shortest kept chunk allowed between cuts (default 0.6s). */
  minKeep?: number;
};

/** Words (or short phrases) that carry no meaning and can be dropped. */
const FILLER_PHRASES = [
  "um",
  "uh",
  "uhm",
  "hmm",
  "mm",
  "eh",
  "em",
  "erm",
  "ehm",
  "kayak gitu",
  "gitu ya",
  "ya kan",
  "you know",
  "i mean",
  "sort of",
];

/** Cuts never come closer than this to the clip's own edges. */
const EDGE_MARGIN = 0.4;
/** How far a filler cut may reach into the surrounding silence. */
const FILLER_PAD = 0.15;
/** Longer "fillers" are usually real words (or a dragged timing), keep them. */
const FILLER_MAX_DURATION = 0.7;

function normalizeWord(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Finds the ranges of a clip that a rough cut can drop: filler words and the
 * excess of long pauses. Pure and DOM-free so it is unit-testable; the export
 * applies the ranges only when it can splice (MP4 sink).
 */
export function findTightenCuts(options: TightenCutsOptions): CutRange[] {
  const { words, clipStart, clipEnd } = options;
  if (!words.length || clipEnd <= clipStart) return [];
  const maxPause = options.maxPause ?? 0.35;
  const minKeep = options.minKeep ?? 0.6;

  const sorted = [...words].sort((a, b) => a.start - b.start || a.end - b.end);
  const candidates: CutRange[] = [];

  // Fillers: only short ones, never the first or last word, padded into the
  // surrounding silence by at most 0.15s per side (never into real speech).
  const tokens = sorted.map((word) => normalizeWord(word.text));
  const consumed = new Set<number>();
  for (let i = 1; i < sorted.length - 1; i++) {
    if (consumed.has(i)) continue;
    let matchLength = 0;
    for (const phrase of FILLER_PHRASES) {
      const parts = phrase.split(" ");
      if (parts.length <= matchLength) continue;
      if (i + parts.length - 1 >= sorted.length - 1) continue;
      if (parts.every((part, k) => tokens[i + k] === part)) {
        matchLength = parts.length;
      }
    }
    if (!matchLength) continue;
    const first = sorted[i];
    const last = sorted[i + matchLength - 1];
    if (last.end - first.start >= FILLER_MAX_DURATION) continue;
    const start = Math.max(first.start - FILLER_PAD, sorted[i - 1].end);
    const end = Math.min(last.end + FILLER_PAD, sorted[i + matchLength].start);
    for (let k = 0; k < matchLength; k++) consumed.add(i + k);
    if (end > start) candidates.push({ start, end });
  }

  // Pauses: keep at most maxPause of any silence longer than maxPause + 0.25.
  // The epsilon keeps float noise (1.6 - 1 = 0.6000000000000001) at the
  // threshold from triggering a cut.
  for (let i = 0; i < sorted.length - 1; i++) {
    const gap = sorted[i + 1].start - sorted[i].end;
    if (gap > maxPause + 0.25 + 1e-6) {
      candidates.push({
        start: sorted[i].end + maxPause,
        end: sorted[i + 1].start,
      });
    }
  }

  // Merge overlapping or touching cuts, then keep them off the clip edges.
  candidates.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: CutRange[] = [];
  for (const cut of candidates) {
    const previous = merged[merged.length - 1];
    if (previous && cut.start <= previous.end + 1e-3) {
      previous.end = Math.max(previous.end, cut.end);
    } else {
      merged.push({ ...cut });
    }
  }

  const lower = clipStart + EDGE_MARGIN;
  const upper = clipEnd - EDGE_MARGIN;
  const clamped: CutRange[] = [];
  for (const cut of merged) {
    const start = Math.max(cut.start, lower);
    const end = Math.min(cut.end, upper);
    if (end - start > 0.01) clamped.push({ start, end });
  }

  // Greedy minKeep guard: a cut is kept only when the chunk before it (since
  // the last kept point) and the chunk after it (up to the next candidate or
  // the clip end) both stay at least minKeep long, so no tiny fragments are
  // left behind.
  const result: CutRange[] = [];
  let keptFrom = clipStart;
  for (let i = 0; i < clamped.length; i++) {
    const cut = clamped[i];
    if (cut.start - keptFrom < minKeep) continue;
    const nextStart = i + 1 < clamped.length ? clamped[i + 1].start : clipEnd;
    if (nextStart - cut.end < minKeep) continue;
    result.push(cut);
    keptFrom = cut.end;
  }
  return result;
}
