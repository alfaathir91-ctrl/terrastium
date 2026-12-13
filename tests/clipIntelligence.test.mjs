import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeSilenceRanges,
  speechDensity,
  adjustWindowForScenes,
  clipWordSet,
  jaccardSimilarity,
  isDuplicateTitle,
} from "../.test-build/clipIntelligence.mjs";

const segments = [
  { start: 0, end: 2, text: "halo semua selamat datang di podcast ini" },
  { start: 2.2, end: 4, text: "hari ini kita bahas bisnis kopi" },
  { start: 6, end: 9, text: "kopi specialty dari petani aceh sangat unik" },
  { start: 9.2, end: 12, text: "petani aceh memakai metode fermentasi khusus" },
  { start: 15, end: 18, text: "tips menyeduh kopi di rumah untuk pemula" },
];

test("computeSilenceRanges finds pauses over the threshold", () => {
  const ranges = computeSilenceRanges(segments, 0.8);
  assert.deepEqual(ranges, [
    { start: 4, end: 6 },
    { start: 12, end: 15 },
  ]);
  assert.deepEqual(computeSilenceRanges(segments, 2.9), [{ start: 12, end: 15 }]);
});

test("speechDensity measures covered speech fraction", () => {
  assert.ok(Math.abs(speechDensity(0, 4, segments) - 0.95) < 1e-9);
  assert.ok(speechDensity(4, 6, segments) < 0.1);
  assert.ok(speechDensity(2.2, 12, segments) > 0.75);
});

test("adjustWindowForScenes moves start off a fresh cut", () => {
  // Window starts at segment 0 (t=0); a cut at -0.3 is irrelevant, but a cut
  // at 1.8 puts segment 1 (2.2) inside the guard zone [1.8, 2.5].
  const moved = adjustWindowForScenes(segments, 0, 3, [1.8]);
  assert.equal(moved.startIndex, 0); // start 0 is before the cut: untouched

  // Window starting at segment 1 (2.2) with a cut at 1.8: inside guard zone.
  const shifted = adjustWindowForScenes(segments, 1, 4, [1.8]);
  assert.equal(shifted.startIndex, 2); // next segment starts at 6 >= 2.5
});

test("adjustWindowForScenes moves end off an approaching cut", () => {
  // Window ends at segment 3 (ends 12); cut at 12.4 -> end inside guard zone.
  const shifted = adjustWindowForScenes(segments, 0, 3, [12.4]);
  assert.equal(shifted.endIndex, 2);
  assert.equal(shifted.startIndex, 0);
});

test("clipWordSet and jaccard detect retold moments", () => {
  const a = clipWordSet({ start: 6, end: 12 }, segments);
  const retold = clipWordSet({ start: 6, end: 12 }, segments);
  const different = clipWordSet({ start: 15, end: 18 }, segments);
  assert.ok(a.has("aceh") && a.has("kopi"));
  assert.equal(jaccardSimilarity(a, retold), 1);
  assert.ok(jaccardSimilarity(a, different) < 0.3);
  assert.equal(jaccardSimilarity(new Set(), a), 0);
});

test("isDuplicateTitle catches retitled clips", () => {
  assert.equal(isDuplicateTitle("Tips Kopi Ace root", "tips kopi ace root!"), true);
  assert.equal(isDuplicateTitle("Tips kopi", "Cara menyeduh di rumah untuk pemula"), false);
  assert.equal(isDuplicateTitle("", "anything"), false);
});
