/**
 * How long clip creation will take. The first estimate uses measured or
 * assumed defaults; every finished stage then teaches it the real speed of
 * this computer and connection. Pure except for the small localStorage helpers.
 */

export type StageRates = {
  /** Seconds of work per second of audio prepared. */
  extract: number;
  /** Seconds of waiting per minute of audio transcribed. */
  transcribe: number;
  /** Seconds of waiting per wave of AI requests that find the clips. */
  highlights: number;
  /** Seconds of work per second of finished clip. */
  export: number;
};

export type Stage = keyof StageRates;

/**
 * `extract` and `export` come from a local measurement (720p, mid-range
 * laptop). `transcribe` and `highlights` depend on the AI service and are
 * assumptions until the first real run replaces them.
 */
export const DEFAULT_RATES: StageRates = {
  extract: 0.08,
  transcribe: 4,
  highlights: 30,
  export: 1.1,
};

/** Learned rates stay within these bounds, so one odd run cannot break them. */
const RATE_LIMITS: Record<Stage, [number, number]> = {
  extract: [0.01, 1.3],
  transcribe: [0.5, 60],
  highlights: [3, 240],
  export: [0.1, 8],
};

/** Typical clip length, used before the real clips are known. */
export const TYPICAL_CLIP_SECONDS = 35;

// Mirrors the server: transcript characters per AI window, windows analysed
// per video, windows analysed at once, and clips one request can return.
const WINDOW_CHARS = 36_000;
const MAX_WINDOWS = 8;
const PARALLEL_WINDOWS = 4;
const CLIPS_PER_REQUEST = 8;
/** Transcript characters per second of ordinary speech. */
const CHARS_PER_SECOND = 15;

const positive = (value: number) =>
  Number.isFinite(value) && value > 0 ? value : 0;

/** Seconds until every audio window is prepared and transcribed. */
export function transcriptSeconds(
  duration: number,
  windowSeconds: number,
  rates: StageRates = DEFAULT_RATES
): number {
  const total = positive(duration);
  if (!total) return 0;
  const size = Math.max(30, positive(windowSeconds) || 300);
  const windows = Math.max(1, Math.ceil(total / size));
  const audio = total / windows;
  const extract = audio * rates.extract;
  const transcribe = (audio / 60) * rates.transcribe;
  // The next window is prepared while the previous one is transcribed.
  return extract + transcribe + (windows - 1) * Math.max(extract, transcribe);
}

/** How many waves of AI requests the server needs, one after another. */
export function highlightWaves(
  count: number,
  duration: number,
  transcriptChars?: number
): number {
  const chars =
    positive(transcriptChars ?? 0) || positive(duration) * CHARS_PER_SECOND;
  const windows = Math.min(
    MAX_WINDOWS,
    Math.max(1, Math.ceil(chars / WINDOW_CHARS))
  );
  const rounds = Math.max(
    1,
    Math.ceil(positive(count) / (CLIPS_PER_REQUEST * windows))
  );
  return Math.ceil(windows / PARALLEL_WINDOWS) * rounds;
}

export function highlightSeconds(
  count: number,
  duration: number,
  rates: StageRates = DEFAULT_RATES,
  transcriptChars?: number
): number {
  return highlightWaves(count, duration, transcriptChars) * rates.highlights;
}

export function exportSeconds(
  clipSeconds: number,
  rates: StageRates = DEFAULT_RATES
): number {
  return positive(clipSeconds) * rates.export;
}

/** From a chosen source to `count` exported clips. */
export function totalSeconds(
  job: { duration: number; count: number; windowSeconds: number },
  rates: StageRates = DEFAULT_RATES
): number {
  if (!positive(job.duration)) return 0;
  return (
    transcriptSeconds(job.duration, job.windowSeconds, rates) +
    highlightSeconds(job.count, job.duration, rates) +
    // Clips cannot be longer than the video they come from.
    exportSeconds(
      Math.min(positive(job.duration), job.count * TYPICAL_CLIP_SECONDS),
      rates
    )
  );
}

/** An honest range in whole minutes; the low end is at least one minute. */
export function minuteRange(seconds: number): { low: number; high: number } {
  const low = Math.max(1, Math.floor((positive(seconds) * 0.8) / 60));
  const high = Math.max(low + 1, Math.ceil((positive(seconds) * 1.3) / 60));
  return { low, high };
}

/**
 * Seconds left in the running stage. Trusts the estimate at first and the
 * observed progress more and more as it advances.
 */
export function secondsLeft(
  estimate: number,
  elapsed: number,
  pct?: number
): number {
  let total = positive(estimate);
  if (pct !== undefined && pct >= 5) {
    const observed = elapsed / (Math.min(100, pct) / 100);
    const trust = Math.min(1, pct / 40);
    total = total * (1 - trust) + observed * trust;
  }
  return total - elapsed;
}

/** Rounds up so the shown time is never shorter than the estimate. */
export function roundedLeft(seconds: number): {
  unit: "minutes" | "seconds";
  value: number;
} {
  if (seconds > 90) {
    return { unit: "minutes", value: Math.ceil(seconds / 60) };
  }
  return {
    unit: "seconds",
    value: Math.max(5, Math.ceil(positive(seconds) / 5) * 5),
  };
}

/** Blends one finished stage into the remembered rates. */
export function learnRate(
  rates: StageRates,
  stage: Stage,
  observed: number,
  known: boolean
): StageRates {
  if (!positive(observed)) return rates;
  const [min, max] = RATE_LIMITS[stage];
  const value = Math.max(min, Math.min(max, observed));
  return { ...rates, [stage]: known ? (rates[stage] + value) / 2 : value };
}

const STORAGE_KEY = "terrastium-stage-rates";

function readStored(): Partial<StageRates> {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const stored: Partial<StageRates> = {};
    for (const stage of Object.keys(DEFAULT_RATES) as Stage[]) {
      const [min, max] = RATE_LIMITS[stage];
      const value = Number(parsed?.[stage]);
      if (value >= min && value <= max) stored[stage] = value;
    }
    return stored;
  } catch {
    return {};
  }
}

export function loadRates(): StageRates {
  return { ...DEFAULT_RATES, ...readStored() };
}

/** Remembers how long a finished stage took: `seconds` for `units` of work. */
export function recordStage(stage: Stage, seconds: number, units: number): void {
  if (!positive(seconds) || !positive(units)) return;
  const stored = readStored();
  const next = learnRate(
    { ...DEFAULT_RATES, ...stored },
    stage,
    seconds / units,
    stored[stage] !== undefined
  );
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...stored, [stage]: next[stage] })
    );
  } catch {
    // The estimate just stays at its defaults.
  }
}
