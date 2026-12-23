import { test } from "node:test";
import assert from "node:assert/strict";
import {
  planTranscriptWindows,
  selectWindowsForBudget,
  windowCoverage,
  windowText,
} from "../.test-build/transcriptWindows.mjs";

const make = (count, seconds = 5, text = "isi segmen yang cukup panjang") =>
  Array.from({ length: count }, (_, i) => ({
    start: i * seconds,
    end: i * seconds + seconds,
    text: `${text} ${i}`,
  }));

test("a short transcript needs only one window", () => {
  const windows = planTranscriptWindows(make(4), { maxChars: 10_000 });
  assert.equal(windows.length, 1);
  assert.deepEqual(
    { id: windows[0].id, startIndex: windows[0].startIndex, endIndex: windows[0].endIndex },
    { id: "w0", startIndex: 0, endIndex: 3 }
  );
});

test("a long transcript is fully covered with no gap", () => {
  const segments = make(200);
  const windows = planTranscriptWindows(segments, {
    maxChars: 1200,
    overlapSegments: 2,
  });
  assert.ok(windows.length > 5, `windows ${windows.length}`);
  assert.equal(windows[0].startIndex, 0);
  assert.equal(windows[windows.length - 1].endIndex, segments.length - 1);
  for (let i = 1; i < windows.length; i++) {
    assert.ok(
      windows[i].startIndex <= windows[i - 1].endIndex + 1,
      `gap between ${i - 1} and ${i}`
    );
  }
  const coverage = windowCoverage(windows, segments);
  assert.equal(coverage.complete, true);
  assert.equal(coverage.covered, segments.length);
});

test("window ids and timestamps are deterministic and preserve source time", () => {
  const segments = make(60);
  const a = planTranscriptWindows(segments, { maxChars: 800 });
  const b = planTranscriptWindows(segments, { maxChars: 800 });
  assert.deepEqual(a, b);
  for (const window of a) {
    assert.equal(window.start, segments[window.startIndex].start);
    assert.equal(window.end, segments[window.endIndex].end);
  }
});

test("overlap is configurable and boundaries keep context", () => {
  const segments = make(80);
  const none = planTranscriptWindows(segments, {
    maxChars: 700,
    overlapSegments: 0,
  });
  const wide = planTranscriptWindows(segments, {
    maxChars: 700,
    overlapSegments: 6,
  });
  assert.ok(wide.length >= none.length);
  for (let i = 1; i < wide.length; i++) {
    assert.ok(wide[i].startIndex <= wide[i - 1].endIndex + 1);
  }
  // The second wide window re-includes the tail of the first one.
  assert.ok(wide[1].startIndex <= wide[0].endIndex);
});

test("one oversized segment still produces a usable window", () => {
  const segments = [
    { start: 0, end: 5, text: "pendek" },
    { start: 5, end: 10, text: "x".repeat(5000) },
    { start: 10, end: 15, text: "pendek lagi" },
  ];
  const windows = planTranscriptWindows(segments, { maxChars: 1000 });
  assert.ok(windows.some((w) => w.startIndex === 1 && w.endIndex === 1));
  assert.equal(windowCoverage(windows, segments).complete, true);
});

test("budget selection spreads windows and reports incomplete coverage", () => {
  const segments = make(300);
  const all = planTranscriptWindows(segments, { maxChars: 900 });
  const picked = selectWindowsForBudget(all, 4);
  assert.equal(picked.length, 4);
  assert.equal(picked[0], all[0]);
  assert.equal(picked[picked.length - 1], all[all.length - 1]);
  assert.equal(windowCoverage(picked, segments).complete, false);
  assert.deepEqual(selectWindowsForBudget(all, all.length), all);
  assert.deepEqual(selectWindowsForBudget(all, 0), []);
});

test("empty and tiny transcripts are handled safely", () => {
  assert.deepEqual(planTranscriptWindows([], { maxChars: 1000 }), []);
  const one = planTranscriptWindows([{ start: 0, end: 2, text: "hai" }], {
    maxChars: 1000,
  });
  assert.equal(one.length, 1);
  assert.equal(windowText(one[0], [{ start: 0, end: 2, text: "hai" }]), "0.0-2.0 | hai");
  assert.deepEqual(windowCoverage([], []), { covered: 0, total: 0, complete: true });
});
