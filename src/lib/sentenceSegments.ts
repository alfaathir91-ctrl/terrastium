/**
 * Re-cuts a transcript into sentence-sized segments with real word timings.
 *
 * Speech recognition returns blocks that break wherever its decoder stopped,
 * often mid-sentence. Clips can only start and end on segment boundaries, so
 * sentence-sized segments are what make a clip open and close cleanly.
 */

export type TimedWord = { word: string; start: number; end: number };
export type SpokenSegment = {
  start: number;
  end: number;
  text: string;
  words?: TimedWord[];
};

export type SentenceOptions = {
  /** A silence this long ends a segment even without punctuation. */
  pauseSeconds?: number;
  /** Shorter sentences join the next one, so segments stay readable. */
  minChars?: number;
  /** Longest segment before it is closed at the next word. */
  maxSeconds?: number;
};

const SENTENCE_END = /[.!?…]["'”’)\]]*$/;
/** "Dr." or "No." and single initials do not end a sentence. */
const ABBREVIATION = /^(?:dr|mr|mrs|ms|prof|st|no|vs|dll|dsb|dst|hj?|ir|jl|\p{L})\.$/iu;

const endsSentence = (word: string) =>
  SENTENCE_END.test(word) && !ABBREVIATION.test(word);

/** Moves a segment and its words together on the timeline. */
export function shiftSegment<T extends SpokenSegment>(segment: T, by: number): T {
  if (!by) return segment;
  return {
    ...segment,
    start: segment.start + by,
    end: segment.end + by,
    ...(segment.words
      ? {
          words: segment.words.map((word) => ({
            ...word,
            start: word.start + by,
            end: word.end + by,
          })),
        }
      : {}),
  };
}

/** The words agree with the text, so cutting by word loses nothing. */
function fullyTimed(segment: SpokenSegment): boolean {
  const count = segment.text.split(/\s+/).filter(Boolean).length;
  return Boolean(segment.words?.length) && segment.words!.length === count;
}

export function splitIntoSentences(
  segments: SpokenSegment[],
  options: SentenceOptions = {}
): SpokenSegment[] {
  const pause = options.pauseSeconds ?? 0.7;
  const minChars = options.minChars ?? 45;
  const maxSeconds = options.maxSeconds ?? 14;
  const out: SpokenSegment[] = [];
  let words: TimedWord[] = [];
  let chars = 0;

  const flush = () => {
    if (!words.length) return;
    out.push({
      start: words[0].start,
      end: Math.max(words[words.length - 1].end, words[0].start),
      text: words.map((word) => word.word).join(" "),
      words,
    });
    words = [];
    chars = 0;
  };

  for (const segment of segments) {
    if (!fullyTimed(segment)) {
      // No usable word timing: keep the block exactly as it was.
      flush();
      out.push(segment);
      continue;
    }
    for (const word of segment.words!) {
      const last = words[words.length - 1];
      if (
        last &&
        (word.start - last.end >= pause ||
          word.end - words[0].start > maxSeconds ||
          (endsSentence(last.word) && chars >= minChars))
      ) {
        flush();
      }
      words.push(word);
      chars += word.word.length + 1;
    }
  }
  flush();
  return out;
}
