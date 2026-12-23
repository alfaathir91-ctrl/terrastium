import { test } from "node:test";
import assert from "node:assert/strict";
import {
  batchFileName,
  batchProgress,
  runExportQueue,
} from "../.test-build/batchExport.mjs";
import { fitsOriginal, runTokens } from "../.test-build/originalFile.mjs";

test("clips with the same title get different file names", () => {
  assert.equal(batchFileName(0, "Judul Sama!", "mp4"), "01-judul-sama.mp4");
  assert.equal(batchFileName(1, "Judul Sama!", "mp4"), "02-judul-sama.mp4");
});

test("one failed clip does not stop the others", async () => {
  const states = {};
  await runExportQueue(
    [0, 1, 2],
    async (i) => {
      if (i === 1) throw new Error("boom");
    },
    (i, state) => (states[i] = state)
  );
  assert.deepEqual(states, { 0: "done", 1: "failed", 2: "done" });
});

test("a retry only runs the clips it is given", async () => {
  const ran = [];
  await runExportQueue([1], async (i) => void ran.push(i), () => {});
  assert.deepEqual(ran, [1]);
});

test("stopping keeps finished clips and returns the current one to waiting", async () => {
  const controller = new AbortController();
  const states = {};
  await runExportQueue(
    [0, 1, 2],
    async (i) => {
      if (i === 1) {
        controller.abort();
        throw new Error("ABORTED");
      }
    },
    (i, state) => (states[i] = state),
    controller.signal
  );
  assert.deepEqual(states, { 0: "done", 1: "waiting" });
});

test("batch progress is weighted by clip length", () => {
  assert.equal(batchProgress([30, 10], ["done", "waiting"], 0), 75);
  assert.equal(batchProgress([30, 10], ["running", "waiting"], 50), 37.5);
  assert.equal(batchProgress([30, 10], ["done", "failed"], 0), 100);
});

test("an attached original must be the analysed video", () => {
  const base = { expectedSeconds: 600, lastClipEnd: 300, exact: true };
  assert.equal(fitsOriginal({ ...base, fileSeconds: 601.4 }), true);
  assert.equal(fitsOriginal({ ...base, fileSeconds: 640 }), false);
  assert.equal(fitsOriginal({ ...base, fileSeconds: 500 }), false);
  assert.equal(fitsOriginal({ ...base, exact: false, fileSeconds: 640 }), true);
  assert.equal(
    fitsOriginal({ ...base, expectedSeconds: 0, fileSeconds: 200 }),
    false
  );
  assert.equal(fitsOriginal({ ...base, fileSeconds: NaN }), false);
});

test("a full run costs transcription plus the clip search", () => {
  assert.equal(runTokens(600, 5), 70);
  assert.equal(runTokens(3600, 5), 370);
});
