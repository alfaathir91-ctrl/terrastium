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

/**
 * Shared function-word list (Indonesian + English) for keyword extraction.
 * Exported so the Worker can reuse the same vocabulary clipWordSet drops.
 */
export const STOPWORDS = new Set(
  [
    // Indonesian pronouns, particles, modals and connectives.
    "ada adalah agar akan anda antara apa atau bagaimana bahwa bagi banyak belum bisa bukan dalam dari dengan di dia dua empat harus hanya ini itu juga jangan jadi jauh kalau kamu kami karena ke kepada kenapa ketika kita lagi lain lima lebih mereka mungkin namun masih mau oleh pada para punya saat saja sama sangat satu saya sebuah sedang seorang setiap selalu semua sudah sampai tentang telah tidak tiga untuk waktu yang memang banget gitu kayak sih dong pun pernah aku engkau beliau",
    // English function words.
    "the and for are but not you your all any can had her was one our out day get has him his how man new now old see two way who did its let put say she too use with this that were have from they will about into than then them their what when why just got also very",
  ]
    .join(" ")
    .split(/\s+/)
    .filter(Boolean)
);

const ID_PREFIXES = ["mem", "men", "meng", "meny", "me", "di", "ter", "ber", "pe", "per"];
const ID_SUFFIXES = ["kan", "nya", "lah", "kah"];
const MIN_STEM_LENGTH = 4;

/**
 * Conservative Indonesian stemmer: for words of 6+ characters strip at most
 * one suffix and one prefix, and only while 4+ characters remain. When
 * several prefixes match, the shortest one wins ("memasak" -> "masak",
 * not "asak"), which keeps the stem close to the surface form.
 */
export function stemWord(word: string): string {
  if (word.length < 6) return word;
  let stem = word;
  for (const suffix of ID_SUFFIXES) {
    if (stem.endsWith(suffix) && stem.length - suffix.length >= MIN_STEM_LENGTH) {
      stem = stem.slice(0, -suffix.length);
      break;
    }
  }
  let best: string | null = null;
  for (const prefix of ID_PREFIXES) {
    if (!stem.startsWith(prefix)) continue;
    const rest = stem.slice(prefix.length);
    if (rest.length < MIN_STEM_LENGTH) continue;
    if (best === null || rest.length > best.length) best = rest;
  }
  return best ?? stem;
}

/** Content words spoken inside a clip span (stopwords/short words removed). */
export function clipWordSet(
  clip: ClipSpan,
  segments: IntelligenceSegment[]
): Set<string> {
  const words = new Set<string>();
  for (const segment of segments) {
    // Only segments with real overlap: a segment touching the boundary
    // contributes no word inside the clip, and including it made two
    // adjacent clips look like the same moment.
    if (segment.end <= clip.start || segment.start >= clip.end) continue;
    const found = segment.text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
    for (const w of found) {
      if (w.length >= 3 && !STOPWORDS.has(w)) {
        const stem = stemWord(w);
        if (stem.length >= 3 && !STOPWORDS.has(stem)) words.add(stem);
      }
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

/** Linearly interpolated percentile (p in 0..1) of an unsorted array. */
function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = p * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.min(sorted.length - 1, lower + 1);
  const fraction = index - lower;
  return sorted[lower] + fraction * (sorted[upper] - sorted[lower]);
}

/**
 * Group per-second energy values into high-energy ranges. The profile is
 * smoothed with a 3-point moving average first, then thresholded at
 * max(85th percentile of non-zero seconds, `thresholdRatio` * loudest
 * second): one loud spike can no longer hide normal speech peaks. Peaks
 * shorter than `minPeakSeconds` are dropped; peaks separated by a single
 * quiet second are merged.
 */
export function findEnergyPeaks(
  profile: number[],
  thresholdRatio = 0.4,
  minPeakSeconds = 2
): ClipSpan[] {
  if (!profile?.length) return [];
  const smoothed = profile.map((_, i) => {
    const from = Math.max(0, i - 1);
    const to = Math.min(profile.length - 1, i + 1);
    let sum = 0;
    for (let j = from; j <= to; j++) sum += profile[j];
    return sum / (to - from + 1);
  });
  const max = Math.max(...smoothed);
  if (!(max > 0)) return [];
  const nonZero = smoothed.filter((value) => value > 0);
  const threshold = Math.max(percentile(nonZero, 0.85), max * thresholdRatio);
  const ranges: ClipSpan[] = [];
  let start: number | null = null;
  for (let i = 0; i < smoothed.length; i++) {
    if (smoothed[i] >= threshold) {
      if (start === null) start = i;
    } else if (start !== null) {
      ranges.push({ start, end: i });
      start = null;
    }
  }
  if (start !== null) ranges.push({ start, end: smoothed.length });
  const merged: ClipSpan[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start - last.end <= 1) last.end = r.end;
    else merged.push({ ...r });
  }
  return merged.filter((r) => r.end - r.start >= minPeakSeconds);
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

/**
 * Same clip retitled: normalized titles equal, or one contains the other
 * and is long enough to be the same title - length ratio >= 0.6 or token
 * Jaccard >= 0.8 - so "tips kopi" inside a long unrelated title is not a
 * duplicate.
 */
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
  if (x === y) return true;
  const [shorter, longer] = x.length <= y.length ? [x, y] : [y, x];
  if (!longer.includes(shorter)) return false;
  if (shorter.length / longer.length >= 0.6) return true;
  const tokens = (s: string) => new Set(s.split(" ").filter(Boolean));
  return jaccardSimilarity(tokens(shorter), tokens(longer)) >= 0.8;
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

export type TopicBlock = { startIndex: number; endIndex: number; start: number; end: number };

/** Content words of a segment: lowercase, punctuation stripped, stopwords dropped. */
function topicWords(text: string): Set<string> {
  const words = new Set<string>();
  const found = (text || "").toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
  for (const w of found) {
    if (w.length >= 3 && !STOPWORDS.has(w)) words.add(w);
  }
  return words;
}

/** EWMA decay per segment: the topic vocabulary remembers the last few segments. */
const TOPIC_DECAY = 0.7;
const TOPIC_MIN_WEIGHT = 0.1;

/** Decay the running vocabulary, then add this segment's words. */
function updateTopicVocabulary(vocab: Map<string, number>, words: Set<string>): void {
  for (const [word, weight] of vocab) {
    const next = weight * TOPIC_DECAY;
    if (next < TOPIC_MIN_WEIGHT) vocab.delete(word);
    else vocab.set(word, next);
  }
  for (const word of words) vocab.set(word, (vocab.get(word) ?? 0) + (1 - TOPIC_DECAY));
}

/**
 * Split segments into contiguous topic blocks. Each segment's content words
 * are folded into an EWMA vocabulary; a block ends when the next segment's
 * Jaccard similarity to that vocabulary drops below `similarityThreshold`.
 * Blocks stay between `minSegments` and `maxSegments` long.
 */
export function segmentTopics(
  segments: IntelligenceSegment[],
  options: { minSegments?: number; maxSegments?: number; similarityThreshold?: number } = {}
): TopicBlock[] {
  if (!segments?.length) return [];
  const minSegments = Math.max(1, Math.floor(options.minSegments ?? 3));
  const maxSegments = Math.max(minSegments, Math.floor(options.maxSegments ?? 40));
  const threshold = options.similarityThreshold ?? 0.08;

  const blocks: TopicBlock[] = [];
  const vocab = new Map<string, number>();
  let blockStart = 0;

  const pushBlock = (startIndex: number, endIndex: number) => {
    blocks.push({
      startIndex,
      endIndex,
      start: segments[startIndex].start,
      end: segments[endIndex].end,
    });
  };

  for (let i = 0; i < segments.length; i++) {
    const words = topicWords(segments[i].text);
    if (i - blockStart >= minSegments && words.size) {
      const similarity = jaccardSimilarity(words, new Set(vocab.keys()));
      if (similarity < threshold) {
        pushBlock(blockStart, i - 1);
        blockStart = i;
        vocab.clear();
      }
    }
    updateTopicVocabulary(vocab, words);
    if (i - blockStart + 1 >= maxSegments && i < segments.length - 1) {
      pushBlock(blockStart, i);
      blockStart = i + 1;
      vocab.clear();
    }
  }
  pushBlock(blockStart, segments.length - 1);
  return blocks;
}

/** Index of the topic block containing `seconds`; clamps to the first/last block. */
export function topicIndexFor(blocks: TopicBlock[], seconds: number): number {
  if (!blocks?.length) return -1;
  for (let i = 0; i < blocks.length; i++) {
    if (seconds <= blocks[i].end) return i;
  }
  return blocks.length - 1;
}

export type StandaloneResult = { score: number; reasons: string[] };

/** A line opening with one of these only makes sense with the previous line in mind. */
const CONTINUATION_OPEN_RE =
  /^(?:dan|tapi|jadi|karena|itu|ini|dia|mereka|hal ini|and|but|so|because|this|that|it|they|he|she)\b/i;

const QUESTION_WORD_RE =
  /^(?:apa|apakah|kenapa|mengapa|bagaimana|gimana|siapa|kapan|berapa|where|why|how|what|who|when|which|do|does|did|have|has|can|could|would|should|is|are)\b/i;

const STANDALONE_PAYOFF_RE =
  /\b(?:ternyata|akhirnya|hasilnya|intinya|kesimpulannya|turns out|in the end|that'?s why)\b|\b(?:bukan|not)\b[^.!?]{0,80}?\b(?:tapi|melainkan|but|instead)\b/i;

/**
 * How well the segment window [startIndex, endIndex] reads on its own: a
 * complete thought with a payoff scores high, a continuation opener or a
 * dangling ending scores low. `cased` is false for all-lowercase ASR output,
 * where a lowercase first letter says nothing about starting mid-thought.
 */
export function standaloneScore(
  segments: IntelligenceSegment[],
  startIndex: number,
  endIndex: number,
  cased = true
): StandaloneResult {
  const reasons: string[] = [];
  let score = 0.5;
  if (!segments?.length) return { score, reasons };
  const start = Math.max(0, Math.min(Math.floor(startIndex), segments.length - 1));
  const end = Math.max(start, Math.min(Math.floor(endIndex), segments.length - 1));
  const window = segments.slice(start, end + 1);
  const firstText = String(window[0].text || "").trim();
  const lastText = String(window[window.length - 1].text || "").trim();

  if (CONTINUATION_OPEN_RE.test(firstText)) {
    score -= 0.25;
    reasons.push("continues");
  }
  const core = firstText.replace(/^[^\p{L}\p{N}]+/u, "");
  if (cased && /^\p{Ll}/u.test(core)) {
    score -= 0.15;
    reasons.push("mid-thought");
  }
  if (lastText && !/[.!?…]["'”’)\]]?$/.test(lastText)) {
    score -= 0.2;
    reasons.push("unfinished");
  }

  // Character offsets of the first question and the first payoff marker.
  let questionAt = -1;
  let payoffAt = -1;
  let cursor = 0;
  for (const segment of window) {
    const text = String(segment.text || "");
    if (questionAt === -1) {
      const mark = text.search(/\?/);
      if (mark >= 0) questionAt = cursor + mark;
      else if (QUESTION_WORD_RE.test(text.trim())) questionAt = cursor;
    }
    if (payoffAt === -1) {
      const match = text.search(STANDALONE_PAYOFF_RE);
      if (match >= 0) payoffAt = cursor + match;
    }
    cursor += text.length + 1;
  }
  const totalLength = Math.max(1, cursor - 1);
  const hasQuestion = questionAt >= 0;
  const answeredLater =
    hasQuestion && questionAt < totalLength / 2 && payoffAt > questionAt;

  if (payoffAt >= 0 || answeredLater) {
    score += 0.2;
    reasons.push("payoff");
  }
  if (window.length >= 3) {
    score += 0.1;
    reasons.push("enough-context");
  }
  if (hasQuestion && !(payoffAt > questionAt)) {
    score -= 0.1;
    reasons.push("open-question");
  }

  return {
    score: Math.round(Math.max(0, Math.min(1, score)) * 100) / 100,
    reasons,
  };
}
