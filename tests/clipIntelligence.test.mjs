import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeSilenceRanges,
  speechDensity,
  adjustWindowForScenes,
  clipWordSet,
  jaccardSimilarity,
  isDuplicateTitle,
  aggregateBadVisualSamples,
  adjustWindowForBadVisuals,
  badVisualFraction,
  peakOverlapFraction,
  rangeCoverageFraction,
  findEnergyPeaks,
  summarizeObjectRanges,
  overlapCoefficient,
  trigramSimilarity,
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

test("speechDensity counts overlapping segments once", () => {
  const overlapping = [
    { start: 0, end: 3.5, text: "satu" },
    { start: 2, end: 5.5, text: "dua" },
  ];
  // Union covers 5.5s of the 10s window; double counting would report 0.7.
  assert.ok(Math.abs(speechDensity(0, 10, overlapping) - 0.55) < 1e-9);
  assert.equal(
    speechDensity(0, 4, [
      { start: 0, end: 4, text: "a" },
      { start: 1, end: 3, text: "a" },
    ]),
    1
  );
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

test("adjustWindowForScenes iterates over dense cuts", () => {
  const dense = [
    { start: 0, end: 3, text: "satu" },
    { start: 3.2, end: 6, text: "dua" },
    { start: 6.2, end: 9, text: "tiga" },
    { start: 9.2, end: 12, text: "empat" },
    { start: 12.2, end: 15, text: "lima" },
  ];
  // End 12 is in the guard of cut 12 -> retreat to segment 2 (ends 9),
  // which is itself in the guard of cut 9.05 -> retreat again to segment 1.
  const shifted = adjustWindowForScenes(dense, 0, 3, [9.05, 12]);
  assert.equal(shifted.endIndex, 1);
});

test("adjustWindowForScenes moves end off an approaching cut", () => {
  // Window ends at segment 3 (ends 12); cut at 12.4 -> end inside guard zone.
  const shifted = adjustWindowForScenes(segments, 0, 3, [12.4]);
  assert.equal(shifted.endIndex, 2);
  assert.equal(shifted.startIndex, 0);
});

test("adjustWindowForScenes guards both sides of a cut", () => {
  // Start 2.2 sits just BEFORE cut 2.4 (inside [1.7, 2.4)) -> moves forward.
  assert.equal(adjustWindowForScenes(segments, 1, 4, [2.4]).startIndex, 2);
  // End 12 sits just AFTER cut 11.9 (inside (11.9, 12.6]) -> moves back.
  const backed = adjustWindowForScenes(segments, 0, 3, [11.9]);
  assert.equal(backed.endIndex, 2);
  assert.equal(backed.startIndex, 0);
  // Under 5s would remain: the guard is not applied.
  assert.equal(adjustWindowForScenes(segments, 1, 1, [2.4]).startIndex, 1);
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

test("aggregateBadVisualSamples merges sustained bad stretches only", () => {
  const samples = [];
  for (let t = 0; t <= 3; t += 0.25) {
    samples.push({
      t,
      dark: t >= 1 && t <= 2.25,
      blurry: t >= 2.5 && t <= 3,
    });
  }
  // Dark (1.0-2.25) flows straight into blurry (2.5-3.0): one merged bad
  // run, reason by majority (dark). End is padded one sample interval.
  assert.deepEqual(aggregateBadVisualSamples(samples), [
    { start: 1, end: 3.25, reason: "dark" },
  ]);
  const blurryRun = [0, 0.25, 0.5, 0.75, 1, 1.25].map((t) => ({
    t,
    dark: false,
    blurry: true,
  }));
  assert.deepEqual(aggregateBadVisualSamples(blurryRun), [
    { start: 0, end: 1.5, reason: "blurry" },
  ]);
});

test("adjustWindowForBadVisuals moves windows out of dark ranges", () => {
  const longSegs = [
    ...segments,
    { start: 18.2, end: 22, text: "tambahan satu" },
    { start: 22.2, end: 26, text: "tambahan dua" },
  ];
  const bad = [{ start: 5, end: 13, reason: "dark" }];
  // Starts at segment 2 (t=6, inside dark) -> advance past 13: segment 4 (15),
  // leaving 26-15=11s which clears the 5s guard.
  const shifted = adjustWindowForBadVisuals(longSegs, 2, 6, bad);
  assert.equal(shifted.startIndex, 4);
  // Ends at segment 5 (ends 22, inside dark 20-24) -> retreat to segment 4.
  const backed = adjustWindowForBadVisuals(
    longSegs,
    0,
    5,
    [{ start: 20, end: 24, reason: "dark" }]
  );
  assert.equal(backed.endIndex, 4);
});

test("badVisualFraction and peakOverlapFraction measure coverage", () => {
  assert.equal(
    badVisualFraction({ start: 0, end: 10 }, [{ start: 2, end: 6, reason: "dark" }]),
    0.4
  );
  assert.equal(peakOverlapFraction({ start: 2.5, end: 7.5 }, [{ start: 0, end: 5 }]), 0.5);
  assert.equal(peakOverlapFraction({ start: 0, end: 5 }, []), 0);
});

test("rangeCoverageFraction counts overlapping ranges once", () => {
  assert.equal(
    rangeCoverageFraction(0, 10, [
      { start: 0, end: 3 },
      { start: 2, end: 5 },
    ]),
    0.5
  );
  assert.equal(
    rangeCoverageFraction(0, 4, [
      { start: 0, end: 4 },
      { start: 1, end: 2 },
    ]),
    1
  );
});

test("findEnergyPeaks groups loud seconds and merges 1s dips", () => {
  assert.deepEqual(findEnergyPeaks([0.1, 0.9, 0.95, 0.2, 0.85, 0.1]), [
    { start: 1, end: 5 },
  ]);
  // Peaks are relative to the loudest second, so a quiet profile still has one.
  assert.deepEqual(findEnergyPeaks([0.1, 0.2, 0.15]), [{ start: 1, end: 2 }]);
  assert.deepEqual(findEnergyPeaks([]), []);
  assert.deepEqual(findEnergyPeaks([0, 0, 0]), []);
});

test("summarizeObjectRanges groups sustained sightings per label", () => {
  const entries = [
    { t: 0, objects: ["person"] },
    { t: 1, objects: ["person", "car"] },
    { t: 2, objects: ["person"] },
    { t: 5, objects: ["person"] },
    { t: 6, objects: ["person", "dog"] },
    { t: 20, objects: ["dog"] },
  ];
  const ranges = summarizeObjectRanges(entries);
  const person = ranges.find((r) => r.label === "person");
  assert.deepEqual(person, { label: "person", start: 0, end: 7 });
  // Single-second sightings are below the 2s minimum.
  assert.equal(ranges.some((r) => r.label === "car"), false);
  assert.equal(ranges.some((r) => r.label === "dog"), false);
  assert.deepEqual(summarizeObjectRanges([]), []);
});

test("overlapCoefficient catches subset duplicates Jaccard misses", () => {
  const big = new Set(["never", "gonna", "give", "let", "down", "run", "desert", "cry"]);
  const subset = new Set(["never", "gonna", "give"]);
  assert.equal(overlapCoefficient(big, subset), 1);
  assert.ok(jaccardSimilarity(big, subset) < 0.55);
  assert.equal(overlapCoefficient(new Set(), big), 0);
});

test("isDuplicateTitle catches retitled clips", () => {
  assert.equal(isDuplicateTitle("Tips Kopi Ace root", "tips kopi ace root!"), true);
  assert.equal(isDuplicateTitle("Tips kopi", "Cara menyeduh di rumah untuk pemula"), false);
  assert.equal(isDuplicateTitle("", "anything"), false);
});

test("trigramSimilarity catches retold duplicates", () => {
  assert.equal(
    trigramSimilarity("resep kopi susu hangat untuk pagi", "resep kopi susu hangat untuk pagi"),
    1
  );
  assert.ok(
    trigramSimilarity(
      "bisnis kecil sering mati karena kas habis",
      "bisnis kecil biasanya mati gara-gara kas habis"
    ) > 0.5
  );
  assert.ok(trigramSimilarity("resep kopi susu", "cara investasi saham") < 0.2);
  assert.equal(trigramSimilarity("", "apa"), 0);
});

test("trigramSimilarity ignores texts with too few shared grams", () => {
  // "hello world" has only 11 trigrams: identical, but too short to trust.
  assert.equal(trigramSimilarity("hello world", "hello world"), 0);
  assert.equal(trigramSimilarity("kopi enak", "kopi enak"), 0);
});
