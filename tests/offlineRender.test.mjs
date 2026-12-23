import { test } from "node:test";
import assert from "node:assert/strict";
import {
  audioGainForLevel,
  cutDurationBefore,
  isTimeInRanges,
  keptAudioRanges,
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

test("kept audio ranges exclude the rough-cut removals", () => {
  assert.deepEqual(
    keptAudioRanges(0, 10, [
      { start: 7, end: 8 },
      { start: 2, end: 4 },
    ]),
    [
      { start: 0, end: 2 },
      { start: 4, end: 7 },
      { start: 8, end: 10 },
    ]
  );
  assert.deepEqual(keptAudioRanges(5, 5, []), []);
  assert.deepEqual(keptAudioRanges(0, 10, []), [{ start: 0, end: 10 }]);
});

test("long removed silence no longer inflates the gain", () => {
  // 10s of speech at RMS 0.08 plus 20s of near-silence removed by rough cut.
  const kept = audioGainForLevel({ rms: 0.08, peak: 0.3 });
  const diluted = audioGainForLevel({
    rms: Math.sqrt((0.08 * 0.08 * 10) / 30),
    peak: 0.3,
  });
  assert.ok(
    kept < diluted,
    `kept-range gain ${kept} should be below diluted gain ${diluted}`
  );
});

test("audio gain lifts quiet speech toward the target level", () => {
  const gain = audioGainForLevel({ rms: 0.04, peak: 0.2 });
  assert.ok(gain > 3 && gain <= 4, `gain ${gain}`);
  assert.ok(Math.abs(gain * 0.04 - 0.158) < 0.01);
});

test("audio gain respects the peak ceiling and the boost cap", () => {
  // Loud peaks cap the gain even when RMS is low.
  const capped = audioGainForLevel({ rms: 0.05, peak: 0.8 });
  assert.ok(Math.abs(capped - 0.89 / 0.8) < 1e-6, `gain ${capped}`);
  // Very quiet input never boosts more than 4x.
  const maxed = audioGainForLevel({ rms: 0.001, peak: 0.01 });
  assert.equal(maxed, 4);
});

test("audio gain tames loud clips and leaves silence alone", () => {
  const loud = audioGainForLevel({ rms: 0.5, peak: 0.9 });
  assert.ok(loud < 0.5 && loud > 0.25, `gain ${loud}`);
  assert.equal(audioGainForLevel({ rms: 0, peak: 0 }), 1);
  assert.equal(audioGainForLevel({ rms: 0.158, peak: 0.5 }), 1);
});
