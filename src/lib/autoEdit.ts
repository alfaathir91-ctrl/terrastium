/**
 * The automatic edit of a clip: where the camera cuts closer, where sound
 * effects land, and how the opening title and progress bar move. Pure and
 * DOM-free: every value comes from the clip clock, so the same clip always
 * renders the same edit and the plan can be unit tested.
 */

type Range = { start: number; end: number };
type Word = { start: number; end: number; text: string };

/** From `at` onwards the frame is shown at `scale`. */
export type ZoomBeat = {
  at: number;
  scale: number;
  /** A hard cut hides a removed pause; the others glide. */
  hard: boolean;
};

export type SoundKind = "whoosh" | "pop";
/** Sound effect at a time on the finished clip, in seconds. */
export type SoundCue = { at: number; kind: SoundKind };

const WIDE = 1;
const CLOSE = 1.13;
const EMPHASIS = 1.2;
/** Zoom changes closer together than this feel nervous. */
const MIN_SHOT = 2.2;
/** A shot held longer than this feels unedited. */
const MAX_SHOT = 5;
const GLIDE_SECONDS = 0.28;

const normalize = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Alternates wide and close shots. Removed pauses always get a hard change
 * when the shot is long enough, because the jump is visible anyway; sentence
 * starts, keywords and numbers carry the rest.
 */
export function planZoomBeats(options: {
  start: number;
  end: number;
  words: Word[];
  cuts?: Range[];
  keywords?: string[];
}): ZoomBeat[] {
  const { start, end, words, cuts = [], keywords = [] } = options;
  if (!(end > start)) return [];
  const keys = new Set(
    keywords
      .flatMap((item) => item.split(/\s+/))
      .map(normalize)
      .filter((item) => item.length >= 4)
  );
  type Spot = { at: number; hard: boolean; strong: boolean; rank: number };
  const spots: Spot[] = cuts.map((cut) => ({
    at: cut.end,
    hard: true,
    strong: false,
    rank: 3,
  }));
  words.forEach((word, i) => {
    const plain = normalize(word.text);
    const strong = keys.has(plain) || /\d/.test(plain);
    const opens =
      i > 0 &&
      (word.start - words[i - 1].end > 0.25 ||
        /[.!?…]$/.test(words[i - 1].text));
    if (strong || opens || i % 4 === 0) {
      spots.push({
        at: word.start,
        hard: false,
        strong,
        rank: strong ? 2 : opens ? 1 : 0,
      });
    }
  });
  spots.sort((a, b) => a.at - b.at);

  const beats: ZoomBeat[] = [];
  let last = start;
  let scale = WIDE;
  // No change in the last moments: the closing line should land calmly.
  const stop = end - 1.2;
  while (true) {
    const options = spots.filter(
      (spot) =>
        spot.at >= last + MIN_SHOT && spot.at <= last + MAX_SHOT && spot.at <= stop
    );
    // The best reason to cut wins; between equals, the earliest.
    let next = options.reduce<Spot | null>(
      (best, spot) => (!best || spot.rank > best.rank ? spot : best),
      null
    );
    if (!next) {
      const later = spots.find((spot) => spot.at > last + MAX_SHOT && spot.at <= stop);
      if (!later) break;
      next = later;
    }
    scale = scale > WIDE ? WIDE : next.strong ? EMPHASIS : CLOSE;
    beats.push({ at: next.at, scale, hard: next.hard });
    last = next.at;
  }
  return beats;
}

/** Zoom at `time`, plus a slow push so a held shot never looks frozen. */
export function zoomAt(beats: ZoomBeat[], start: number, time: number): number {
  const slowPush = (seconds: number) => Math.min(0.03, seconds * 0.006);
  let from = WIDE;
  let current: ZoomBeat = { at: start, scale: WIDE, hard: true };
  for (const beat of beats) {
    if (beat.at > time) break;
    // Glide on from where the last shot really was, push included.
    from = current.scale + slowPush(beat.at - current.at);
    current = beat;
  }
  const age = Math.max(0, time - current.at);
  const glide = current.hard ? 1 : Math.min(1, age / GLIDE_SECONDS);
  const eased = 1 - Math.pow(1 - glide, 3);
  return from + (current.scale - from) * eased + slowPush(age);
}

export type TitleMotion = { opacity: number; scale: number; lift: number };

/** Seconds the opening title stays, long enough to read it once. */
export function titleSeconds(title: string, clipSeconds: number): number {
  const words = title.split(/\s+/).filter(Boolean).length;
  return Math.min(Math.max(2.4, 1.4 + words * 0.32), 4.5, clipSeconds * 0.4);
}

/**
 * Opening title: readable from the very first frame, because that frame is
 * the thumbnail in most feeds, with a small settle and a quick exit upwards.
 */
export function titleMotion(age: number, seconds: number): TitleMotion | null {
  if (age < 0 || age >= seconds) return null;
  const enter = Math.min(1, age / 0.3);
  const settle = 1 - Math.pow(1 - enter, 3);
  const exit = Math.max(0, (age - (seconds - 0.25)) / 0.25);
  return {
    opacity: 1 - exit,
    scale: 1.08 - 0.08 * settle,
    lift: exit * exit,
  };
}

/**
 * Top edge of the title card, as a fraction of the frame. It sits near the
 * top unless the speaker's head is there; then it moves under the chin, as
 * long as it stays clear of the captions. All values are frame fractions.
 */
export function titleTop(
  cardHeight: number,
  vertical: boolean,
  face: { top: number; bottom: number } | null
): number {
  const top = vertical ? 0.13 : 0.07;
  if (!face) return top;
  const size = face.bottom - face.top;
  // Detectors box the face only: add hair above and a little chin below.
  const head = face.top - size * 0.45;
  const chin = face.bottom + size * 0.2;
  if (top + cardHeight <= head || top >= chin) return top;
  const lowest = (vertical ? 0.63 : 0.72) - cardHeight;
  return chin <= lowest ? Math.max(chin, Math.min(lowest, vertical ? 0.42 : 0.5)) : top;
}

/**
 * Sound effects on the finished timeline: a whoosh when the title leaves and
 * when stock footage enters, a soft pop on emphasised words. Sparse on
 * purpose, because effects on every cut sound cheap.
 */
export function planSoundCues(options: {
  start: number;
  end: number;
  beats: ZoomBeat[];
  brollStarts?: number[];
  titleEnd?: number | null;
  /** Maps a source time to the finished clip (after removed pauses). */
  toOutput: (time: number) => number;
}): SoundCue[] {
  const { start, end, beats, brollStarts = [], titleEnd, toOutput } = options;
  const wanted: SoundCue[] = [];
  const add = (time: number, kind: SoundKind, lead = 0) => {
    if (time < start || time >= end - 0.5) return;
    wanted.push({ at: Math.max(0, toOutput(time) - lead), kind });
  };
  if (titleEnd != null) add(titleEnd, "whoosh", 0.22);
  for (const at of brollStarts) add(at, "whoosh", 0.12);
  for (const beat of beats) if (beat.scale >= EMPHASIS) add(beat.at, "pop");
  wanted.sort((a, b) => a.at - b.at);
  const kept: SoundCue[] = [];
  for (const cue of wanted) {
    const previous = kept[kept.length - 1];
    if (!previous || cue.at - previous.at >= 1.5) kept.push(cue);
  }
  return kept;
}

/** Deterministic noise, so exporting twice gives the same file. */
function noise(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2147483648 - 1;
  };
}

/** Synthesised effect (no licensed audio involved), peaking near `level`. */
export function synthSound(kind: SoundKind, sampleRate: number): Float32Array {
  const seconds = kind === "whoosh" ? 0.42 : 0.11;
  const level = kind === "whoosh" ? 0.16 : 0.14;
  const out = new Float32Array(Math.round(seconds * sampleRate));
  const random = noise(kind === "whoosh" ? 7 : 11);
  let low = 0;
  let lower = 0;
  let phase = 0;
  let peak = 1e-6;
  for (let i = 0; i < out.length; i++) {
    const t = i / out.length;
    if (kind === "whoosh") {
      // Band of noise that opens and closes.
      const sweep = Math.sin(Math.PI * t);
      const cutoff = 300 + 2600 * sweep;
      const a = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
      const b = 1 - Math.exp((-2 * Math.PI * cutoff * 0.25) / sampleRate);
      const value = random();
      low += a * (value - low);
      lower += b * (value - lower);
      out[i] = (low - lower) * sweep * sweep;
    } else {
      const frequency = 520 - 300 * t;
      phase += (2 * Math.PI * frequency) / sampleRate;
      out[i] = Math.sin(phase) * Math.min(1, t * 30) * Math.exp(-6 * t) * (1 - t);
    }
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < out.length; i++) out[i] *= level / peak;
  return out;
}

/**
 * Lowest caption centre on a vertical video. TikTok, Reels and Shorts cover
 * roughly the bottom quarter with the account name, text and buttons.
 */
export function safeCaptionY(y: number, width: number, height: number): number {
  return height > width ? Math.min(y, 0.7) : y;
}

/**
 * The spoken words with their punctuation, which word cues drop. A cue the
 * user rewrote to another length keeps the plain words.
 */
export function punctuatedWords(
  words: Word[],
  cues: Array<{ text: string; wordStart?: number }>
): Word[] {
  const out = words.map((word) => ({ ...word }));
  cues.forEach((cue, i) => {
    const from = cue.wordStart;
    if (from === undefined) return;
    const to = cues[i + 1]?.wordStart ?? words.length;
    const tokens = cue.text.split(/\s+/).filter(Boolean);
    if (tokens.length !== to - from) return;
    tokens.forEach((token, j) => {
      if (out[from + j]) out[from + j].text = token;
    });
  });
  return out;
}

/** Adds every cue that overlaps this block of finished audio to `plane`. */
export function mixSounds(
  plane: Float32Array,
  outputTime: number,
  sampleRate: number,
  cues: SoundCue[],
  sounds: Record<SoundKind, Float32Array>
): void {
  const first = Math.round(outputTime * sampleRate);
  for (const cue of cues) {
    const sound = sounds[cue.kind];
    const offset = Math.round(cue.at * sampleRate) - first;
    const from = Math.max(0, offset);
    const to = Math.min(plane.length, offset + sound.length);
    for (let i = from; i < to; i++) {
      plane[i] = Math.max(-1, Math.min(1, plane[i] + sound[i - offset]));
    }
  }
}

/** Fade around a removed pause, so the splice does not click. */
export const SPLICE_FADE_SECONDS = 0.008;

/**
 * Gain at `time` inside a kept piece: ramps up after a splice and down before
 * the next one. Clip edges count as splices too.
 */
export function spliceGain(time: number, piece: Range): number {
  const edge = Math.min(time - piece.start, piece.end - time);
  return Math.max(0, Math.min(1, edge / SPLICE_FADE_SECONDS));
}
