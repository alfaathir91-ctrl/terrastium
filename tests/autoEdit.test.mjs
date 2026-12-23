import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mixSounds,
  planSoundCues,
  planZoomBeats,
  punctuatedWords,
  safeCaptionY,
  spliceGain,
  synthSound,
  titleMotion,
  titleSeconds,
  titleTop,
  zoomAt,
} from "../.test-build/autoEdit.mjs";

const words = (count, start = 100, step = 0.4) =>
  Array.from({ length: count }, (_, i) => ({
    start: start + i * step,
    end: start + i * step + 0.35,
    text: i % 9 === 8 ? `kata${"abcdefghij"[i % 10]}.` : "kata",
  }));

test("shots change regularly, alternate, and leave the ending calm", () => {
  const end = 130;
  const beats = planZoomBeats({ start: 100, end, words: words(75) });
  assert.ok(beats.length >= 5);
  let last = 100;
  beats.forEach((beat, i) => {
    assert.ok(beat.at - last >= 2.2 - 1e-9 && beat.at - last <= 5 + 1e-9);
    assert.ok(beat.at <= end - 1.2);
    assert.equal(beat.scale > 1, i % 2 === 0);
    last = beat.at;
  });
});

test("a removed pause becomes a hard shot change and numbers get emphasis", () => {
  const cut = planZoomBeats({
    start: 100,
    end: 130,
    words: words(75),
    cuts: [{ start: 103, end: 104 }],
  });
  assert.deepEqual(cut[0], { at: 104, scale: 1.13, hard: true });
  const list = words(75);
  list[8].text = "500";
  assert.equal(planZoomBeats({ start: 100, end: 130, words: list })[0].scale, 1.2);
});

test("zoom is continuous on a glide and immediate on a hard cut", () => {
  const beats = [
    { at: 3, scale: 1.13, hard: false },
    { at: 7, scale: 1, hard: true },
  ];
  assert.ok(Math.abs(zoomAt(beats, 0, 3) - zoomAt(beats, 0, 2.999)) < 0.001);
  assert.ok(zoomAt(beats, 0, 6.9) > 1.13);
  assert.equal(zoomAt(beats, 0, 7), 1);
});

test("the title is readable on the first frame and leaves on time", () => {
  const seconds = titleSeconds("Rugi seratus juta karena satu kolom", 30);
  assert.ok(seconds >= 2.4 && seconds <= 4.5);
  assert.equal(titleMotion(0, seconds).opacity, 1);
  assert.equal(titleMotion(seconds, seconds), null);
  assert.ok(titleSeconds("Judul", 5) <= 2);
});

test("sound cues follow the finished timeline and stay sparse", () => {
  const cues = planSoundCues({
    start: 100,
    end: 130,
    beats: [
      { at: 106, scale: 1.2, hard: false },
      { at: 110, scale: 1, hard: true },
    ],
    brollStarts: [106.5],
    titleEnd: 103,
    toOutput: (time) => time - 100 - (time > 104 ? 1 : 0),
  });
  assert.deepEqual(cues.map((c) => c.kind), ["whoosh", "pop"]);
  assert.equal(cues[1].at, 5);
});

test("effects are quiet, repeatable and split cleanly over audio blocks", () => {
  const rate = 48000;
  const sounds = { whoosh: synthSound("whoosh", rate), pop: synthSound("pop", rate) };
  assert.deepEqual(sounds.whoosh, synthSound("whoosh", rate));
  assert.ok(Math.max(...sounds.whoosh.map(Math.abs)) <= 0.161);
  const cues = [{ at: 0.01, kind: "pop" }];
  const whole = new Float32Array(2048);
  mixSounds(whole, 0, rate, cues, sounds);
  const a = new Float32Array(1024);
  const b = new Float32Array(1024);
  mixSounds(a, 0, rate, cues, sounds);
  mixSounds(b, 1024 / rate, rate, cues, sounds);
  assert.deepEqual([...a, ...b], [...whole]);
});

test("splices fade, captions stay above the app controls", () => {
  const piece = { start: 1, end: 2 };
  assert.equal(spliceGain(1, piece), 0);
  assert.equal(spliceGain(1.5, piece), 1);
  assert.equal(safeCaptionY(0.86, 720, 1280), 0.7);
  assert.equal(safeCaptionY(0.86, 1280, 720), 0.86);
});

test("punctuation returns to the words unless the cue was rewritten", () => {
  const list = [
    { start: 0, end: 1, text: "halo" },
    { start: 1, end: 2, text: "semua" },
    { start: 2, end: 3, text: "ayo" },
  ];
  const out = punctuatedWords(list, [
    { text: "halo semua.", wordStart: 0 },
    { text: "ayo kita mulai", wordStart: 2 },
  ]);
  assert.deepEqual(out.map((w) => w.text), ["halo", "semua.", "ayo"]);
});

test("the title moves under a face near the top and never onto captions", () => {
  assert.equal(titleTop(0.12, true, null), 0.13);
  assert.equal(titleTop(0.12, true, { top: 0.5, bottom: 0.6 }), 0.13);
  const moved = titleTop(0.12, true, { top: 0.18, bottom: 0.4 });
  assert.ok(moved >= 0.4 && moved + 0.12 <= 0.63 + 1e-9);
  // A face that fills the frame leaves no free spot: keep the usual place.
  assert.equal(titleTop(0.12, true, { top: 0.15, bottom: 0.6 }), 0.13);
});
