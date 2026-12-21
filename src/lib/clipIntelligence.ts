/**
 * Pure helpers for clip selection intelligence: speech/silence structure,
 * scene-cut boundary handling, and duplicate detection. Used by the Worker
 * highlight pipeline; kept dependency-free so it can be unit tested.
 */

export type IntelligenceSegment = { start: number; end: number; text: string };
export type ClipSpan = { start: number; end: number };

/** Pauses longer than `minGapSeconds` between consecutive speech segments. */
export function computeSilenceRanges(
  segments: IntelligenceSegment[],
  minGapSeconds = 0.8
): ClipSpan[] {
  const ranges: ClipSpan[] = [];
  for (let i = 1; i < segments.length; i++) {
    const gapStart = segments[i - 1].end;
    const gapEnd = segments[i].start;
    if (gapEnd - gapStart > minGapSeconds) {
      ranges.push({ start: gapStart, end: gapEnd });
    }
  }
  return ranges;
}

/** Length of [start, end] covered by `ranges`, counting overlaps once. */
function unionCoverage(start: number, end: number, ranges: ClipSpan[]): number {
  const clipped: ClipSpan[] = [];
  for (const r of ranges) {
    const a = Math.max(r.start, start);
    const b = Math.min(r.end, end);
    if (b > a) clipped.push({ start: a, end: b });
  }
  if (!clipped.length) return 0;
  clipped.sort((x, y) => x.start - y.start);
  let covered = 0;
  let runStart = clipped[0].start;
  let runEnd = clipped[0].end;
  for (let i = 1; i < clipped.length; i++) {
    const r = clipped[i];
    if (r.start <= runEnd) {
      if (r.end > runEnd) runEnd = r.end;
    } else {
      covered += runEnd - runStart;
      runStart = r.start;
      runEnd = r.end;
    }
  }
  return covered + runEnd - runStart;
}

/** Fraction of [start, end] covered by actual speech segments (0-1). */
export function speechDensity(
  start: number,
  end: number,
  segments: IntelligenceSegment[]
): number {
  if (end <= start) return 0;
  return Math.min(1, unionCoverage(start, end, segments) / (end - start));
}

/**
 * Move a segment window off scene cuts: a clip should not begin or end
 * inside the guard zone on either side of a cut. Only adjusts when the
 * remaining window stays >= 5s.
 */
export function adjustWindowForScenes(
  segments: IntelligenceSegment[],
  startIndex: number,
  endIndex: number,
  scenes: number[],
  guardSeconds = 0.7
): { startIndex: number; endIndex: number } {
  let s = startIndex;
  let e = endIndex;
  if (!scenes?.length || !segments.length) return { startIndex: s, endIndex: e };
  if (s < 0 || e >= segments.length || e < s) return { startIndex: s, endIndex: e };

  // Iterate: with dense cuts, retreating from one cut can land in the
  // guard zone of the previous one. Indices only move inward, so this
  // always terminates.
  for (let iter = 0; iter < 4; iter++) {
    const beforeS = s;
    const beforeE = e;
    const startTime = segments[s].start;
    for (const cut of scenes) {
      const afterCut = startTime > cut && startTime < cut + guardSeconds;
      const beforeCut = startTime >= cut - guardSeconds && startTime < cut;
      if (afterCut || beforeCut) {
        let j = s + 1;
        while (j <= e && segments[j].start < cut + guardSeconds) j++;
        if (j <= e && segments[e].end - segments[j].start >= 5) s = j;
        break;
      }
    }
    const endTime = segments[e].end;
    for (const cut of scenes) {
      const beforeCut = endTime > cut - guardSeconds && endTime <= cut;
      const afterCut = endTime > cut && endTime <= cut + guardSeconds;
      if (beforeCut || afterCut) {
        let j = e - 1;
        while (j >= s && segments[j].end > cut - guardSeconds) j--;
        if (j >= s && segments[j].end - segments[s].start >= 5) e = j;
        break;
      }
    }
    if (s === beforeS && e === beforeE) break;
  }
  return { startIndex: s, endIndex: e };
}

const STOPWORDS = new Set(
  (
    "the and for are but not you all any can had her was one our out day get has him his how man new now old see two way who did its let put say she too use ada akan atau adalah antara dapat dari dengan di dalam itu ini juga jangan karena kalau kenapa ketika lagi lain lebih mereka mungkin namun untuk pada saat saja sama saya sedang selalu sampai sangat saya telah tidak tentang yang"
      .split(/\s+/)
      .filter(Boolean)
  )
);

/** Content words spoken inside a clip span (stopwords/short words removed). */
export function clipWordSet(
  clip: ClipSpan,
  segments: IntelligenceSegment[]
): Set<string> {
  const words = new Set<string>();
  for (const segment of segments) {
    if (segment.end < clip.start || segment.start > clip.end) continue;
    const found = segment.text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
    for (const w of found) {
      if (w.length >= 3 && !STOPWORDS.has(w)) words.add(w);
    }
  }
  return words;
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const w of a) {
    if (b.has(w)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}

/**
 * Overlap coefficient |intersection| / min(|a|, |b|): catches subset
 * duplicates (a short repeated chorus inside a longer clip) that plain
 * Jaccard under-rates.
 */
export function overlapCoefficient(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const w of a) {
    if (b.has(w)) inter += 1;
  }
  return inter / Math.min(a.size, b.size);
}

export type BadVisualReason = "dark" | "blurry";
export type BadVisualRange = { start: number; end: number; reason: BadVisualReason };
export type VisualSample = { t: number; dark: boolean; blurry: boolean };

/**
 * Merge consecutive bad-visual samples into ranges. A run must span at
 * least `minDurationSeconds` to count (single-frame glitches are ignored).
 * The end is padded by one sample interval (0.25s).
 */
export function aggregateBadVisualSamples(
  samples: VisualSample[],
  minDurationSeconds = 1
): BadVisualRange[] {
  const ranges: BadVisualRange[] = [];
  let runStart: number | null = null;
  let runEnd = 0;
  let darkCount = 0;
  let blurryCount = 0;
  const flush = () => {
    if (runStart === null) return;
    if (runEnd - runStart >= minDurationSeconds) {
      ranges.push({
        start: Math.round(runStart * 100) / 100,
        end: Math.round((runEnd + 0.25) * 100) / 100,
        reason: darkCount >= blurryCount ? "dark" : "blurry",
      });
    }
    runStart = null;
    darkCount = 0;
    blurryCount = 0;
  };
  for (const s of samples) {
    if (s.dark || s.blurry) {
      if (runStart === null) runStart = s.t;
      runEnd = s.t;
      if (s.dark) darkCount += 1;
      else blurryCount += 1;
    } else {
      flush();
    }
  }
  flush();
  return ranges;
}

/**
 * Move a segment window out of bad-visual ranges: clips should not start
 * inside a dark/blurry stretch nor end inside one. Only adjusts when the
 * remaining window stays >= 5s.
 */
export function adjustWindowForBadVisuals(
  segments: IntelligenceSegment[],
  startIndex: number,
  endIndex: number,
  bad: BadVisualRange[]
): { startIndex: number; endIndex: number } {
  let s = startIndex;
  let e = endIndex;
  if (!bad?.length || !segments.length) return { startIndex: s, endIndex: e };
  if (s < 0 || e >= segments.length || e < s) return { startIndex: s, endIndex: e };

  for (let iter = 0; iter < 4; iter++) {
    const beforeS = s;
    const beforeE = e;
    const startTime = segments[s].start;
    for (const range of bad) {
      if (startTime >= range.start && startTime < range.end) {
        let j = s + 1;
        while (j <= e && segments[j].start < range.end) j++;
        if (j <= e && segments[e].end - segments[j].start >= 5) s = j;
        break;
      }
    }
    const endTime = segments[e].end;
    for (const range of bad) {
      if (endTime > range.start && endTime <= range.end) {
        let j = e - 1;
        while (j >= s && segments[j].end > range.start) j--;
        if (j >= s && segments[j].end - segments[s].start >= 5) e = j;
        break;
      }
    }
    if (s === beforeS && e === beforeE) break;
  }
  return { startIndex: s, endIndex: e };
}

/** Fraction of [start, end] covered by the given ranges (0-1). */
export function rangeCoverageFraction(
  start: number,
  end: number,
  ranges: ClipSpan[]
): number {
  if (end <= start || !ranges?.length) return 0;
  return Math.min(1, unionCoverage(start, end, ranges) / (end - start));
}

export function badVisualFraction(clip: ClipSpan, bad: BadVisualRange[]): number {
  return rangeCoverageFraction(clip.start, clip.end, bad);
}

export function peakOverlapFraction(clip: ClipSpan, peaks: ClipSpan[]): number {
  return rangeCoverageFraction(clip.start, clip.end, peaks);
}

/**
 * Group per-second energy values into high-energy ranges. Seconds at or
 * above `thresholdRatio` of the loudest second form peaks; peaks separated
 * by a single quiet second are merged.
 */
export function findEnergyPeaks(
  profile: number[],
  thresholdRatio = 0.75
): ClipSpan[] {
  if (!profile?.length) return [];
  const max = Math.max(...profile);
  if (!(max > 0)) return [];
  const threshold = max * thresholdRatio;
  const ranges: ClipSpan[] = [];
  let start: number | null = null;
  for (let i = 0; i < profile.length; i++) {
    if (profile[i] >= threshold) {
      if (start === null) start = i;
    } else if (start !== null) {
      ranges.push({ start, end: i });
      start = null;
    }
  }
  if (start !== null) ranges.push({ start, end: profile.length });
  const merged: ClipSpan[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start - last.end <= 1) last.end = r.end;
    else merged.push({ ...r });
  }
  return merged;
}

export type ObjectProfileEntry = { t: number; objects: string[] };
export type ObjectRange = { label: string; start: number; end: number };

/**
 * Group per-second object sightings into sustained presence ranges.
 * Seconds for the same label merge across gaps up to `mergeGapSeconds`;
 * ranges shorter than `minDurationSeconds` are dropped.
 */
export function summarizeObjectRanges(
  entries: ObjectProfileEntry[],
  minDurationSeconds = 2,
  mergeGapSeconds = 2
): ObjectRange[] {
  const byLabel = new Map<string, number[]>();
  for (const entry of entries || []) {
    for (const label of entry.objects || []) {
      const arr = byLabel.get(label) || [];
      arr.push(entry.t);
      byLabel.set(label, arr);
    }
  }
  const ranges: ObjectRange[] = [];
  for (const [label, times] of byLabel) {
    times.sort((a, b) => a - b);
    let start = times[0];
    let prev = times[0];
    const flush = () => {
      const end = prev + 1;
      if (end - start >= minDurationSeconds) {
        ranges.push({ label, start, end });
      }
    };
    for (let i = 1; i < times.length; i++) {
      if (times[i] - prev > mergeGapSeconds + 1) {
        flush();
        start = times[i];
      }
      prev = times[i];
    }
    flush();
  }
  ranges.sort((a, b) => b.end - b.start - (a.end - a.start));
  return ranges;
}

/** Same clip retitled: normalized titles equal or one contains the other. */
export function isDuplicateTitle(a: string, b: string): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .replace(/\s+/g, " ");
  const x = norm(a || "");
  const y = norm(b || "");
  if (!x || !y) return false;
  return x === y || (x.length > 8 && y.includes(x)) || (y.length > 8 && x.includes(y));
}

/** Shared trigrams needed before the ratio is trusted on short texts. */
const MIN_SHARED_TRIGRAMS = 12;

/**
 * Character-trigram similarity (0..1). Unlike word-set overlap this still
 * recognises the same moment retold with slightly different wording or
 * inflections, which is how duplicate clips usually sneak in. Very short
 * texts share too few grams to be a reliable duplicate signal.
 */
export function trigramSimilarity(a: string, b: string): number {
  const grams = (value: string) => {
    const clean = ` ${value
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()} `;
    const set = new Set<string>();
    for (let i = 0; i + 3 <= clean.length; i++) set.add(clean.slice(i, i + 3));
    return set;
  };
  const x = grams(a || "");
  const y = grams(b || "");
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const gram of x) if (y.has(gram)) shared += 1;
  if (shared < MIN_SHARED_TRIGRAMS) return 0;
  return shared / Math.min(x.size, y.size);
}
