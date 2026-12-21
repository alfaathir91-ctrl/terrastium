import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cutDurationBefore,
  isTimeInRanges,
  mergeCutRanges,
  planAudioChunks,
  planFrames,
  snapCutRanges,
  subtractRanges,
} from "../.test-build/offlineRender.mjs";

test("plans exactly one second of frames at 30fps", () => {
  const frames = planFrames({ start: 0, end: 1, fps: 30 });
  assert.equal(frames.length, 30);
  assert.deepEqual(frames[0], { index: 0, mediaTime: 0, outputTime: 0 });
  assert.deepEqual(frames[29], { index: 29, mediaTime: 29 / 30, outputTime: 29 / 30 });
});

test("never plans a frame at or past the end", () => {
  for (const duration of [0.5, 1, 1.5, 2.03]) {
    const frames = planFrames({ start: 12.4, end: 12.4 + duration, fps: 30 });
    for (const frame of frames) {
      assert.ok(frame.mediaTime < 12.4 + duration, `frame ${frame.index} past end`);
    }
    assert.equal(frames.length, Math.ceil(duration * 30 - 1e-9));
  }
});

test("output time starts at 0 even when the clip starts mid-video", () => {
  const frames = planFrames({ start: 42.5, end: 43.5, fps: 25 });
  assert.equal(frames.length, 25);
  assert.equal(frames[0].outputTime, 0);
  assert.equal(frames[0].mediaTime, 42.5);
  assert.ok(Math.abs(frames[24].mediaTime - (42.5 + 24 / 25)) < 1e-12);
});

test("empty or inverted ranges plan nothing", () => {
  assert.deepEqual(planFrames({ start: 5, end: 5, fps: 30 }), []);
  assert.deepEqual(planFrames({ start: 5, end: 4, fps: 30 }), []);
});

test("audio chunks cover the clip exactly", () => {
  const chunks = planAudioChunks({ totalFrames: 30, sampleRate: 48_000, fps: 30 });
  assert.equal(
    chunks.reduce((sum, chunk) => sum + chunk.sampleCount, 0),
    48_000
  );
  assert.equal(chunks[0].startSample, 0);
  assert.equal(chunks[0].outputTime, 0);
  assert.equal(chunks[chunks.length - 1].endSample, 48_000);
  for (let i = 1; i < chunks.length; i++) {
    assert.equal(chunks[i].startSample, chunks[i - 1].endSample);
    assert.ok(chunks[i].outputTime > chunks[i - 1].outputTime);
  }
});

test("audio chunks honour a custom chunk size and short tails", () => {
  const chunks = planAudioChunks({
    totalFrames: 10,
    sampleRate: 1000,
    fps: 10,
    chunkSize: 300,
  });
  assert.deepEqual(
    chunks.map((chunk) => chunk.sampleCount),
    [300, 300, 300, 100]
  );
  assert.equal(chunks[3].duration, 0.1);
});

test("merges overlapping and touching cut ranges", () => {
  assert.deepEqual(
    mergeCutRanges([
      { start: 3, end: 4 },
      { start: 1, end: 2.5 },
      { start: 2.4, end: 3.2 },
      { start: 5, end: 6 },
    ]),
    [
      { start: 1, end: 4 },
      { start: 5, end: 6 },
    ]
  );
  assert.deepEqual(
    mergeCutRanges([{ start: 0, end: 1 }, { start: 1.05, end: 2 }], 0.1),
    [{ start: 0, end: 2 }]
  );
});

test("snaps cuts inward to frame boundaries", () => {
  assert.deepEqual(snapCutRanges([{ start: 0.81, end: 1.29 }], { start: 0, end: 5, fps: 30 }), [
    { start: 25 / 30, end: 38 / 30 },
  ]);
  // Shorter than one frame after snapping: dropped.
  assert.deepEqual(snapCutRanges([{ start: 0.01, end: 0.02 }], { start: 0, end: 5, fps: 30 }), []);
});

test("frame membership and output mapping agree with the snapped cuts", () => {
  const cuts = snapCutRanges([{ start: 0.5, end: 1 }], { start: 0, end: 3, fps: 30 });
  assert.equal(cuts.length, 1);
  assert.equal(isTimeInRanges(0.49, cuts), false);
  assert.equal(isTimeInRanges(0.5, cuts), true);
  assert.equal(isTimeInRanges(cuts[0].end, cuts), false);
  assert.equal(cutDurationBefore(0.25, cuts), 0);
  assert.equal(cutDurationBefore(2, cuts), 0.5);
});

test("subtracts cuts from an audio range", () => {
  assert.deepEqual(
    subtractRanges({ start: 0, end: 10 }, [
      { start: 2, end: 3 },
      { start: 5, end: 7 },
    ]),
    [
      { start: 0, end: 2 },
      { start: 3, end: 5 },
      { start: 7, end: 10 },
    ]
  );
  assert.deepEqual(subtractRanges({ start: 2.5, end: 6 }, [{ start: 2, end: 3 }, { start: 5, end: 7 }]), [
    { start: 3, end: 5 },
  ]);
});
