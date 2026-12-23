/**
 * Pure metric helpers for the clip-selection benchmark.
 *
 * Kept separate from the runner so every number it prints can be unit-tested.
 * No DOM, no network, no randomness: the same manifest always produces the
 * same report.
 */

export const RUBRIC_KEYS = [
  "hook",
  "context",
  "engagement",
  "payoff",
  "standalone",
  "overall",
];

export const RUBRIC_ANCHORS = {
  hook: "1 flat opening … 5 impossible to scroll past",
  context: "1 needs the rest of the video … 5 fully self-contained",
  engagement: "1 boring … 5 keeps attention throughout",
  payoff: "1 ends before the point … 5 delivers a satisfying answer",
  standalone: "1 confusing alone … 5 clear without the source",
  overall: "1 should not be a clip … 5 genuinely excellent",
};

export const overlaps = (a, b) => a.start < b.end && a.end > b.start;

/** A time range is usable when it is finite, ordered and inside the media. */
export function validateRange(entry, duration) {
  const start = Number(entry?.start);
  const end = Number(entry?.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return { valid: false, reason: "not-finite" };
  }
  if (start < 0) return { valid: false, reason: "negative-start" };
  if (end <= start) return { valid: false, reason: "end-not-after-start" };
  if (Number.isFinite(duration) && duration > 0 && end > duration + 0.01) {
    return { valid: false, reason: "beyond-duration" };
  }
  return { valid: true, reason: null, start, end };
}

/** Clamp a 1-5 rubric object, dropping missing or out-of-range fields. */
export function cleanRubric(rubric) {
  if (!rubric || typeof rubric !== "object") return null;
  const out = {};
  for (const key of RUBRIC_KEYS) {
    const value = Number(rubric[key]);
    if (Number.isFinite(value) && value >= 1 && value <= 5) {
      out[key] = value;
    }
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Validates the manifest shape and returns per-video status. Malformed data is
 * an error; a video without a transcript is only "missing-source".
 */
export function validateManifest(manifest) {
  const errors = [];
  const videos = [];
  if (!manifest || typeof manifest !== "object") {
    return { errors: ["manifest is not an object"], videos };
  }
  if (!Array.isArray(manifest.videos)) {
    return { errors: ["manifest.videos must be an array"], videos };
  }
  const seen = new Set();
  for (const [index, video] of manifest.videos.entries()) {
    const id = typeof video?.id === "string" ? video.id.trim() : "";
    if (!id) errors.push(`videos[${index}]: missing id`);
    else if (seen.has(id)) errors.push(`videos[${index}]: duplicate id "${id}"`);
    seen.add(id);
    const transcript = Array.isArray(video?.transcript)
      ? video.transcript
      : null;
    if (transcript === null) {
      errors.push(`videos[${index}]: transcript must be an array`);
      continue;
    }
    const duration = Number(video?.duration);
    const invalidSegments = transcript
      .map((segment, i) => ({ i, ...validateRange(segment, duration) }))
      .filter((item) => !item.valid);
    if (invalidSegments.length) {
      errors.push(
        `videos[${index}]: ${invalidSegments.length} invalid transcript segment(s)`
      );
    }
    if (!transcript.length) {
      videos.push({
        id,
        category: video?.category ?? "unknown",
        status: "missing-source",
        source: video?.source ?? null,
        synthetic: video?.synthetic === true,
        video,
      });
      continue;
    }
    const human = Array.isArray(video?.human) ? video.human : [];
    const invalidHuman = human
      .map((label, i) => ({ i, ...validateRange(label, duration) }))
      .filter((item) => !item.valid);
    if (invalidHuman.length) {
      errors.push(
        `videos[${index}]: ${invalidHuman.length} invalid human label(s)`
      );
    }
    videos.push({
      id,
      category: video?.category ?? "unknown",
      status: "ready",
      source: video?.source ?? null,
      synthetic: video?.synthetic === true,
      video,
    });
  }
  return { errors, videos };
}

/**
 * Evaluates one system's selected clips against the human labels.
 *
 * - precision: hit selections / valid selections
 * - recall: distinct positive moments hit / positive moments
 * - falsePositiveRate: miss selections / valid selections (no full negative
 *   set exists, so this is the share of selections that hit no good moment)
 * - duplicates: pairs of selections that overlap each other, plus selections
 *   that land on a positive moment another selection already covers
 */
export function evaluateSelections({
  selected,
  human,
  duration,
  minRating = 3,
}) {
  const labels = (human || []).filter(
    (label) => validateRange(label, duration).valid
  );
  const positive = labels.filter((label) => Number(label.rating) >= minRating);
  const valid = [];
  let invalid = 0;
  for (const clip of selected || []) {
    if (validateRange(clip, duration).valid) valid.push(clip);
    else invalid += 1;
  }

  const bestLabelFor = (clip) => {
    let best = null;
    for (const label of labels) {
      if (!overlaps(clip, label)) continue;
      if (!best || Number(label.rating) > Number(best.rating)) best = label;
    }
    return best;
  };

  const details = valid.map((clip, index) => {
    const label = bestLabelFor(clip);
    return {
      index,
      start: clip.start,
      end: clip.end,
      candidateId: clip.candidateId ?? null,
      reason: clip.reason ?? "",
      human: label
        ? {
            start: label.start,
            end: label.end,
            rating: Number(label.rating),
            rubric: cleanRubric(label.rubric),
            note: label.note ?? "",
          }
        : null,
      ai: cleanRubric(clip.aiAssessment),
    };
  });

  const hit = details.filter(
    (item) => item.human && item.human.rating >= minRating
  );
  const falsePositives = details.filter(
    (item) => !item.human || item.human.rating < minRating
  );
  const matchedPositive = new Set(
    hit.map((item) => `${item.human.start}-${item.human.end}`)
  );
  const missed = positive
    .filter((label) => !matchedPositive.has(`${label.start}-${label.end}`))
    .map((label) => ({
      start: label.start,
      end: label.end,
      rating: Number(label.rating),
      note: label.note ?? "",
    }));

  let duplicatePairs = 0;
  for (let i = 0; i < valid.length; i++) {
    for (let j = i + 1; j < valid.length; j++) {
      if (overlaps(valid[i], valid[j])) duplicatePairs += 1;
    }
  }
  const covered = new Set();
  for (const item of hit) {
    const key = `${item.human.start}-${item.human.end}`;
    if (covered.has(key)) duplicatePairs += 1;
    covered.add(key);
  }

  const meanRubric = (items) => {
    const out = {};
    for (const key of RUBRIC_KEYS) {
      // Human entries carry their scores under `rubric`; AI entries are the
      // rubric itself.
      const values = items
        .map((item) => (item?.rubric ?? item)?.[key])
        .filter((value) => Number.isFinite(value));
      out[key] = values.length
        ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) /
          100
        : null;
    }
    return out;
  };

  const denominator = valid.length;
  return {
    selected: denominator,
    invalidSelected: invalid,
    labelledGood: positive.length,
    truePositives: hit.length,
    falsePositives: falsePositives.length,
    precision: denominator ? hit.length / denominator : null,
    recall: positive.length ? matchedPositive.size / positive.length : null,
    falsePositiveRate: denominator
      ? falsePositives.length / denominator
      : null,
    duplicates: duplicatePairs,
    missed,
    humanRubric: meanRubric(hit.map((item) => item.human)),
    aiRubric: meanRubric(details.map((item) => item.ai)),
    details,
  };
}

/** Mean of a metric across videos, ignoring unavailable (null) values. */
export function meanMetric(results, key) {
  const values = results
    .map((result) => result?.[key])
    .filter((value) => Number.isFinite(value));
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** A - B for one metric; null when either side is unavailable. */
export function delta(systemA, systemB, key) {
  const a = systemA?.[key];
  const b = systemB?.[key];
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return a - b;
}

/** Formats a 0-1 metric as a percentage, or "n/a". */
export function pct(value) {
  return Number.isFinite(value) ? `${Math.round(value * 100)}%` : "n/a";
}

/**
 * Selected moments per quarter of the video. Reveals whether discovery only
 * worked at the beginning even when the total count looks fine.
 */
export function positionDistribution(selected, duration, buckets = 4) {
  const counts = new Array(Math.max(1, buckets)).fill(0);
  if (!(Number(duration) > 0)) return counts;
  for (const clip of selected || []) {
    const mid = (Number(clip?.start) + Number(clip?.end)) / 2;
    if (!Number.isFinite(mid)) continue;
    const index = Math.max(
      0,
      Math.min(counts.length - 1, Math.floor((mid / duration) * counts.length))
    );
    counts[index] += 1;
  }
  return counts;
}

/** Share of planned windows actually analysed, from the API's discovery block. */
export function coveragePercent(discovery) {
  const total = Number(discovery?.windowsTotal);
  const analyzed = Number(discovery?.windowsAnalyzed);
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(analyzed)) {
    return null;
  }
  return Math.max(0, Math.min(1, analyzed / total));
}
