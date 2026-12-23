import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_RATES,
  exportSeconds,
  highlightWaves,
  learnRate,
  loadRates,
  minuteRange,
  recordStage,
  roundedLeft,
  secondsLeft,
  totalSeconds,
  transcriptSeconds,
} from "../.test-build/timeEstimate.mjs";

test("a longer video and more clips always take longer", () => {
  const job = (minutes, count) =>
    totalSeconds({ duration: minutes * 60, count, windowSeconds: 300 });
  assert.ok(job(30, 5) > job(10, 5));
  assert.ok(job(10, 10) > job(10, 5));
  assert.equal(job(0, 5), 0);
});

test("windows overlap: the next one is prepared while one is transcribed", () => {
  const rates = { ...DEFAULT_RATES, extract: 0.1, transcribe: 4 };
  // Two 5-minute windows: 30 s to prepare and 20 s to transcribe each.
  assert.equal(transcriptSeconds(600, 300, rates), 30 + 20 + 30);
});

test("AI waves follow the server's windows, parallelism and batches", () => {
  assert.equal(highlightWaves(5, 600), 1);
  assert.equal(highlightWaves(25, 600), 4);
  assert.equal(highlightWaves(5, 0, 36_000 * 4), 1);
  assert.equal(highlightWaves(5, 0, 36_000 * 20), 2);
});

test("minute range is ordered and never zero", () => {
  assert.deepEqual(minuteRange(0), { low: 1, high: 2 });
  assert.deepEqual(minuteRange(300), { low: 4, high: 7 });
});

test("time left trusts real progress more as it advances", () => {
  assert.equal(secondsLeft(100, 10), 90);
  // Half done after 100 s: 100 s left, whatever the first estimate said.
  assert.equal(secondsLeft(20, 100, 50), 100);
  assert.ok(secondsLeft(20, 30) < 0);
});

test("time left is rounded up", () => {
  assert.deepEqual(roundedLeft(121), { unit: "minutes", value: 3 });
  assert.deepEqual(roundedLeft(42), { unit: "seconds", value: 45 });
  assert.deepEqual(roundedLeft(0), { unit: "seconds", value: 5 });
});

test("a finished stage teaches the estimate, within bounds", () => {
  const first = learnRate(DEFAULT_RATES, "export", 2, false);
  assert.equal(first.export, 2);
  assert.equal(learnRate(first, "export", 1, true).export, 1.5);
  assert.equal(learnRate(DEFAULT_RATES, "export", 999, false).export, 8);
  assert.equal(learnRate(DEFAULT_RATES, "export", 0, true), DEFAULT_RATES);
});

test("rates survive storage and ignore damaged values", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  };
  try {
    recordStage("highlights", 40, 2);
    assert.equal(loadRates().highlights, 20);
    assert.equal(loadRates().export, DEFAULT_RATES.export);
    store.set("terrastium-stage-rates", '{"export":"x","extract":-4}');
    assert.deepEqual(loadRates(), DEFAULT_RATES);
    store.set("terrastium-stage-rates", "{broken");
    assert.deepEqual(loadRates(), DEFAULT_RATES);
  } finally {
    delete globalThis.localStorage;
  }
  assert.deepEqual(loadRates(), DEFAULT_RATES);
  assert.ok(exportSeconds(60) > 0);
});
