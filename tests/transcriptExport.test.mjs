import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatSrtTimestamp,
  segmentsToSrt,
} from "../.test-build/transcriptExport.mjs";

test("formatSrtTimestamp renders HH:MM:SS,mmm", () => {
  assert.equal(formatSrtTimestamp(0), "00:00:00,000");
  assert.equal(formatSrtTimestamp(61.5), "00:01:01,500");
  assert.equal(formatSrtTimestamp(3661.25), "01:01:01,250");
  assert.equal(formatSrtTimestamp(-5), "00:00:00,000");
  assert.equal(formatSrtTimestamp(Number.NaN), "00:00:00,000");
});

test("segmentsToSrt numbers cues and trims text", () => {
  const srt = segmentsToSrt([
    { start: 0, end: 2.5, text: "  Hello world. " },
    { start: 2.5, end: 4, text: "Second line." },
  ]);
  assert.equal(
    srt,
    "1\n00:00:00,000 --> 00:00:02,500\nHello world.\n\n2\n00:00:02,500 --> 00:00:04,000\nSecond line.\n\n"
  );
});

test("segmentsToSrt of nothing is empty", () => {
  assert.equal(segmentsToSrt([]), "");
});
