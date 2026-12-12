import { test } from "node:test";
import assert from "node:assert/strict";
import {
  autoCaptionWords,
  applyAutoCaptions,
  applySmartReframe,
  DEFAULT_EDITOR_DOC,
} from "../.test-build/editor.mjs";

const segments = [
  { start: 0, end: 5, text: "hello world this is a test" },
  { start: 5, end: 10, text: "second clip line here" },
];

test("autoCaptionWords clips segments to the target range", () => {
  const words = autoCaptionWords(segments, 1, 8);
  assert.ok(words.length > 0);
  for (const w of words) {
    assert.ok(w.end > w.start, "word has positive duration");
    assert.ok(w.start >= 1 && w.end <= 8, "word inside target range");
  }
});

test("autoCaptionWords returns empty for an empty range", () => {
  assert.equal(autoCaptionWords(segments, 0, 0).length, 0);
});

test("applyAutoCaptions rebuilds word timings from transcript segments", () => {
  const doc = applyAutoCaptions(
    { ...DEFAULT_EDITOR_DOC, words: [] },
    segments,
    { start: 0, end: 10 }
  );
  assert.ok(doc.words.length > 0);
  assert.equal(doc.words[0].start, 0);
  assert.ok(doc.words[0].end > 0);
});

test("applySmartReframe recenters framing on the word band", () => {
  const base = applyAutoCaptions(
    { ...DEFAULT_EDITOR_DOC, words: [] },
    segments,
    { start: 0, end: 10 }
  );
  const framed = applySmartReframe(base, { start: 0, end: 10 });
  assert.ok(typeof framed.framing.zoom === "number");
  assert.ok(typeof framed.framing.x === "number");
  assert.ok(typeof framed.framing.y === "number");
  // The word band spans the full target, so zoom stays near 1.
  assert.ok(framed.framing.zoom >= 0.5 && framed.framing.zoom <= 2);
});
