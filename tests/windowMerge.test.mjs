import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mergeWindowSegments,
  normalizeProfile,
  overlayProfile,
  windowRanges,
} from "../.test-build/windowMerge.mjs";

test("windowRanges covers the whole video including the tail", () => {
  assert.deepEqual(windowRanges(12, 5), [
    [0, 5],
    [5, 10],
    [10, 12],
  ]);
  assert.deepEqual(windowRanges(10, 5), [
    [0, 5],
    [5, 10],
  ]);
  assert.deepEqual(windowRanges(3, 5), [[0, 3]]);
  assert.deepEqual(windowRanges(0, 5), []);
});

test("mergeWindowSegments shifts and clamps to the window", () => {
  const out = mergeWindowSegments(
    [],
    [
      { start: 1, end: 3, text: "a" },
      { start: 4.5, end: 6.5, text: "b" }, // spills past the window end
      { start: 2, end: 2.01, text: "tiny" }, // dropped: under 50ms
    ],
    300,
    305
  );
  assert.deepEqual(out, [
    { start: 301, end: 303, text: "a" },
    { start: 304.5, end: 305, text: "b" },
  ]);
});

test("mergeWindowSegments keeps windows from overlapping", () => {
  const merged = mergeWindowSegments(
    [{ start: 299, end: 300, text: "first" }],
    [{ start: 0, end: 2, text: "next" }],
    300,
    600
  );
  assert.equal(merged.length, 2);
  assert.ok(merged[1].start >= merged[0].end);
});

test("overlayProfile writes at the offset and keeps the louder value", () => {
  const target = [0, 0, 0, 0, 0];
  overlayProfile(target, [0.4, 0.9, 0.2], 2);
  assert.deepEqual(target, [0, 0, 0.4, 0.9, 0.2]);
  overlayProfile(target, [0.5], 2);
  assert.equal(target[2], 0.5);
  overlayProfile(target, [0.1], 2);
  assert.equal(target[2], 0.5);
});

test("overlayProfile ignores values past the end", () => {
  const target = [0, 0];
  overlayProfile(target, [0.3, 0.6, 0.9], 1);
  assert.deepEqual(target, [0, 0.3]);
});

test("normalizeProfile scales the peak to 1", () => {
  assert.deepEqual(normalizeProfile([2, 4, 1]), [0.5, 1, 0.25]);
  assert.deepEqual(normalizeProfile([0, 0]), [0, 0]);
});
