import { test } from "node:test";
import assert from "node:assert/strict";
import {
  exportBitrate,
  segmentTokens,
  buildCues,
  buildWordCues,
} from "../.test-build/exportVideo.mjs";

const closeTo = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`
  );
};

const assertWithinClip = (item, clipStart, clipEnd) => {
  assert.ok(item.start >= clipStart, `start ${item.start} < ${clipStart}`);
  assert.ok(item.end <= clipEnd, `end ${item.end} > ${clipEnd}`);
  assert.ok(item.start <= item.end, `start ${item.start} > end ${item.end}`);
};

// --- exportBitrate -------------------------------------------------------

test("exportBitrate clamps tiny sizes to the 1.5 Mbps floor", () => {
  assert.equal(exportBitrate(64, 64, 30), 1_500_000);
  assert.equal(exportBitrate(320, 180, 30), 1_500_000);
});

test("exportBitrate clamps 4K60 to the 9 Mbps ceiling", () => {
  assert.equal(exportBitrate(3840, 2160, 60), 9_000_000);
});

test("exportBitrate doubles with fps for the same size", () => {
  const at30 = exportBitrate(1280, 720, 30);
  const at60 = exportBitrate(1280, 720, 60);
  // Both are between the clamps, so the raw formula is visible.
  assert.ok(at30 > 1_500_000 && at30 < 9_000_000);
  assert.ok(at60 > 1_500_000 && at60 < 9_000_000);
  assert.equal(at60, at30 * 2);
});

test("exportBitrate does not depend on orientation", () => {
  assert.equal(exportBitrate(720, 1280), exportBitrate(1280, 720));
});

// --- segmentTokens -------------------------------------------------------

test("segmentTokens keeps real word timings when they match the text", () => {
  const segment = {
    start: 0,
    end: 10,
    text: "hello world",
    words: [
      { word: "hello", start: 1, end: 2 },
      { word: "world", start: 2.5, end: 3.5 },
    ],
  };
  assert.deepEqual(segmentTokens(segment, 0, 10), [
    { text: "hello", start: 1, end: 2 },
    { text: "world", start: 2.5, end: 3.5 },
  ]);
});

test("segmentTokens tiles the segment exactly when there are no word timings", () => {
  const segment = { start: 5, end: 9, text: "one two three" };
  const tokens = segmentTokens(segment, 0, 20);
  assert.equal(tokens.length, 3);
  assert.equal(tokens[0].start, segment.start);
  for (let i = 1; i < tokens.length; i += 1) {
    assert.equal(tokens[i].start, tokens[i - 1].end);
  }
  closeTo(tokens[tokens.length - 1].end, segment.end);
});

test("segmentTokens drops tokens outside the clip instead of clamping them in", () => {
  const segment = {
    start: 0,
    end: 10,
    text: "before edge inside after",
    words: [
      { word: "before", start: 0, end: 1 },
      { word: "edge", start: 4, end: 5 },
      { word: "inside", start: 6, end: 7 },
      { word: "after", start: 11, end: 12 },
    ],
  };
  const tokens = segmentTokens(segment, 5, 10);
  // "before" ends before the clip, "edge" touches its start (zero width),
  // "after" starts past its end: all three are dropped, not squeezed in.
  assert.deepEqual(tokens, [{ text: "inside", start: 6, end: 7 }]);
  for (const token of tokens) assertWithinClip(token, 5, 10);
});

// --- buildCues + buildWordCues -------------------------------------------

const THREE_SEGMENTS = [
  {
    start: 0,
    end: 4,
    text: "alpha beta gamma",
    words: [
      { word: "alpha", start: 0.5, end: 1.2 },
      { word: "beta", start: 1.4, end: 2.1 },
      { word: "gamma", start: 2.4, end: 3.8 },
    ],
  },
  { start: 4, end: 8, text: "delta epsilon" },
  { start: 8, end: 12, text: "zeta eta theta iota kappa" },
];

test("buildCues and buildWordCues stay aligned on a 3-segment fixture", () => {
  const clipStart = 1;
  const clipEnd = 11;
  const cues = buildCues(THREE_SEGMENTS, clipStart, clipEnd);
  const wordCues = buildWordCues(THREE_SEGMENTS, clipStart, clipEnd);

  assert.ok(cues.length > 0);
  assert.ok(wordCues.length > 0);

  let nextWordStart = 0;
  let totalCueWords = 0;
  for (const cue of cues) {
    const cueWords = cue.text.split(" ").length;
    assert.equal(cue.wordStart, nextWordStart);
    nextWordStart += cueWords;
    totalCueWords += cueWords;
    assertWithinClip(cue, clipStart, clipEnd);
  }

  // Every token became exactly one word cue, and the cue word counts add up.
  assert.equal(wordCues.length, totalCueWords);
  assert.equal(nextWordStart, wordCues.length);
  for (const wordCue of wordCues) {
    assertWithinClip(wordCue, clipStart, clipEnd);
  }
});

test("buildCues never exceeds 42 chars unless the cue is a single word", () => {
  const longWord = "pneumonoultramicroscopicsilicovolcanoconiosis"; // 45 chars
  const segment = {
    start: 0,
    end: 20,
    text: `one two three four five six seven eight nine ten ${longWord}`,
  };
  const cues = buildCues([segment], 0, 20);
  assert.ok(cues.length > 0);
  for (const cue of cues) {
    if (cue.text.length > 42) {
      assert.equal(
        cue.text.split(" ").length,
        1,
        `multi-word cue over 42 chars: "${cue.text}"`
      );
    }
  }
  assert.ok(cues.some((cue) => cue.text.length > 42));
});
