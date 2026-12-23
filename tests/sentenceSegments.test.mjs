import { test } from "node:test";
import assert from "node:assert/strict";
import { shiftSegment, splitIntoSentences } from "../.test-build/sentenceSegments.mjs";
import { mergeWindowSegments } from "../.test-build/windowMerge.mjs";
import { buildCues, buildWordCues } from "../.test-build/exportVideo.mjs";

/** One segment whose words are spaced evenly from `start`. */
function spoken(text, start, step = 0.4) {
  const words = text.split(" ").map((word, i) => ({
    word,
    start: start + i * step,
    end: start + (i + 1) * step,
  }));
  return { start, end: words[words.length - 1].end, text, words };
}

test("a block holding two sentences is cut at the sentence end", () => {
  const block = spoken(
    "Saya pernah rugi seratus juta karena salah hitung modal. Ternyata masalahnya cuma satu kolom di catatan keuangan saya.",
    10
  );
  const out = splitIntoSentences([block]);
  assert.equal(out.length, 2);
  assert.match(out[0].text, /modal\.$/);
  assert.match(out[1].text, /^Ternyata/);
  assert.equal(out[1].start, out[1].words[0].start);
});

test("a sentence split over two blocks is joined again", () => {
  const first = spoken("Jadi rahasia paling besar dari bisnis ini", 0);
  const second = spoken("adalah menjaga pelanggan lama tetap kembali.", first.end);
  const out = splitIntoSentences([first, second]);
  assert.equal(out.length, 1);
  assert.match(out[0].text, /ini adalah menjaga/);
});

test("a long pause ends a segment without punctuation", () => {
  const out = splitIntoSentences([
    spoken("halo semuanya", 0),
    spoken("kita mulai sekarang", 3),
  ]);
  assert.equal(out.length, 2);
});

test("abbreviations and short sentences do not create fragments", () => {
  const out = splitIntoSentences([
    spoken("Oke. Menurut Dr. Budi itu salah besar dan harus dihindari semua orang.", 0),
  ]);
  assert.equal(out.length, 1);
});

test("no word is lost and untimed blocks stay untouched", () => {
  const untimed = { start: 20, end: 24, text: "tanpa waktu per kata" };
  const mismatch = { ...spoken("satu dua tiga", 30), text: "satu dua tiga empat" };
  const input = [spoken("Satu dua tiga empat lima enam tujuh.", 0), untimed, mismatch];
  const out = splitIntoSentences(input);
  assert.equal(
    out.map((s) => s.text).join(" "),
    input.map((s) => s.text).join(" ")
  );
  assert.deepEqual(out[1], untimed);
  assert.deepEqual(out[2], mismatch);
});

test("captions survive after the first transcription window", () => {
  const merged = mergeWindowSegments([], [spoken("halo semua orang", 10)], 300, 600);
  assert.equal(merged[0].words[0].start, 310);
  assert.equal(buildCues(merged, 305, 320).length, 1);
  assert.equal(buildWordCues(merged, 305, 320).length, 3);
  assert.deepEqual(shiftSegment({ start: 1, end: 2, text: "a" }, 5), {
    start: 6,
    end: 7,
    text: "a",
  });
});
