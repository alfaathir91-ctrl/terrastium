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
  segmentTopics,
  topicIndexFor,
  standaloneScore,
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

test("clipWordSet stems Indonesian affixes consistently", () => {
  const one = (text) =>
    clipWordSet({ start: 0, end: 4 }, [{ start: 0, end: 4, text }]);
  assert.deepEqual(one("memasak kopi"), one("masaknya kopi"));
  // Words shorter than the 6-char stem minimum are left alone.
  assert.deepEqual([...one("kopi")], ["kopi"]);
});

test("clipWordSet drops shared Indonesian stopwords", () => {
  const words = clipWordSet({ start: 0, end: 4 }, [
    { start: 0, end: 4, text: "kamu bisa sudah memasak kopi juga" },
  ]);
  for (const stop of ["kamu", "bisa", "sudah", "juga"]) {
    assert.equal(words.has(stop), false);
  }
  assert.ok(words.has("kopi"));
  assert.ok(words.has("masak"));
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

test("findEnergyPeaks finds sustained loud regions and drops short spikes", () => {
  // The lone 0.9 at index 6 is smoothed away and too short to be a peak.
  assert.deepEqual(findEnergyPeaks([0.1, 0.8, 0.8, 0.8, 0.1, 0.1, 0.9, 0.1]), [
    { start: 1, end: 4 },
  ]);
  // A one-second peak is below the default 2s minimum...
  assert.deepEqual(findEnergyPeaks([0.1, 0.2, 0.15]), []);
  // ...unless minPeakSeconds is lowered.
  assert.deepEqual(findEnergyPeaks([0.1, 0.2, 0.15], 0.4, 1), [{ start: 2, end: 3 }]);
  assert.deepEqual(findEnergyPeaks([]), []);
  assert.deepEqual(findEnergyPeaks([0, 0, 0]), []);
});

test("findEnergyPeaks: one loud spike does not hide normal speech peaks", () => {
  const speech = () => Array(10).fill(0.5);
  const quiet = () => Array(10).fill(0.1);
  const profile = [
    ...speech(),
    ...quiet(),
    ...speech(),
    ...speech(),
    ...quiet(),
    ...speech(),
  ];
  const spiked = profile.slice();
  spiked[30] = 1; // 0.75 * max would have hidden everything else
  const peaks = findEnergyPeaks(spiked);
  assert.equal(peaks.length, 3);
  assert.deepEqual(peaks, findEnergyPeaks(profile));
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
  // Exact after normalization, even for short titles.
  assert.equal(isDuplicateTitle("Tips Kopi Ace root", "tips kopi ace root!"), true);
  assert.equal(isDuplicateTitle("Kopi", "kopi"), true);
  // Containment with a long enough overlap (length ratio >= 0.6).
  assert.equal(isDuplicateTitle("tips kopi aceh", "tips kopi aceh panjang"), true);
  // Containment alone is not enough: low length ratio, low token overlap.
  assert.equal(isDuplicateTitle("tips kopi", "tips kopi aceh panjang sekali"), false);
  // ...but high token Jaccard rescues a low length ratio.
  assert.equal(
    isDuplicateTitle("satu dua tiga empat", "satu dua tiga empat xxxxxxxxxxxxxxxxxxxx"),
    true
  );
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

// Six segments about coffee, then six about taxes, two seconds each.
const coffeeTaxSegments = [
  { start: 0, end: 2, text: "kopi arabika tumbuh subur di dataran tinggi" },
  { start: 2, end: 4, text: "petani memanen biji kopi arabika dengan hati hati" },
  { start: 4, end: 6, text: "biji kopi kemudian dijemur di bawah matahari" },
  { start: 6, end: 8, text: "setelah kering biji kopi disangrai sampai matang" },
  { start: 8, end: 10, text: "biji kopi sangrai digiling halus sebelum diseduh" },
  { start: 10, end: 12, text: "seduhan kopi arabika punya aroma yang kuat" },
  { start: 12, end: 14, text: "pajak penghasilan dihitung dari pendapatan kena pajak" },
  { start: 14, end: 16, text: "wajib pajak melaporkan laporan penghasilan setiap tahun" },
  { start: 16, end: 18, text: "tarif pajak progresif berlaku untuk penghasilan tinggi" },
  { start: 18, end: 20, text: "pajak pertambahan nilai dikenakan pada penghasilan dan jasa" },
  { start: 20, end: 22, text: "kantor pajak memeriksa laporan wajib pajak" },
  { start: 22, end: 24, text: "denda pajak muncul jika laporan pajak terlambat" },
];

test("segmentTopics returns no blocks for empty input", () => {
  assert.deepEqual(segmentTopics([]), []);
});

test("segmentTopics keeps a short coherent transcript as one block", () => {
  const short = [
    { start: 0, end: 2, text: "kopi arabika tumbuh di dataran tinggi" },
    { start: 2, end: 4, text: "petani memanen biji kopi arabika" },
  ];
  assert.deepEqual(segmentTopics(short), [
    { startIndex: 0, endIndex: 1, start: 0, end: 4 },
  ]);
});

test("segmentTopics splits where the topic clearly changes", () => {
  const blocks = segmentTopics(coffeeTaxSegments);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].endIndex, 5);
  assert.equal(blocks[1].startIndex, 6);
});

test("segmentTopics covers all segments contiguously", () => {
  const blocks = segmentTopics(coffeeTaxSegments);
  assert.equal(blocks[0].startIndex, 0);
  assert.equal(blocks[0].start, coffeeTaxSegments[0].start);
  const last = blocks[blocks.length - 1];
  assert.equal(last.endIndex, coffeeTaxSegments.length - 1);
  assert.equal(last.end, coffeeTaxSegments[coffeeTaxSegments.length - 1].end);
  for (let i = 1; i < blocks.length; i++) {
    assert.equal(blocks[i].startIndex, blocks[i - 1].endIndex + 1);
  }
});

test("segmentTopics respects minSegments and maxSegments", () => {
  const capped = segmentTopics(coffeeTaxSegments, { maxSegments: 4 });
  for (const block of capped) {
    assert.ok(block.endIndex - block.startIndex + 1 <= 4);
  }
  // A change two segments in is ignored until the block reaches minSegments.
  const shortRun = [...coffeeTaxSegments.slice(0, 2), ...coffeeTaxSegments.slice(6)];
  const floored = segmentTopics(shortRun, { minSegments: 4 });
  for (let i = 0; i < floored.length - 1; i++) {
    assert.ok(floored[i].endIndex - floored[i].startIndex + 1 >= 4);
  }
});

test("standaloneScore rates a clean full thought highly", () => {
  const clean = [
    { start: 0, end: 3, text: "Kenapa banyak bisnis kecil gagal di tahun pertama?" },
    { start: 3, end: 6, text: "Mereka menghitung modal tapi lupa biaya hidup." },
    { start: 6, end: 9, text: "Ternyata arus kas yang habis adalah penyebab utamanya." },
  ];
  const result = standaloneScore(clean, 0, 2);
  assert.ok(result.score >= 0.7, `score ${result.score}`);
  assert.ok(result.reasons.includes("payoff"));
  assert.ok(result.reasons.includes("enough-context"));
  assert.ok(!result.reasons.includes("open-question"));
});

test("standaloneScore flags a clip that opens mid-thought", () => {
  const continued = [
    { start: 0, end: 3, text: "Dan itu sebabnya kita lanjut ke bagian berikutnya." },
    { start: 3, end: 6, text: "Semua sudah dijelaskan dengan lengkap." },
  ];
  const result = standaloneScore(continued, 0, 1);
  assert.ok(result.reasons.includes("continues"));
  assert.ok(result.score <= 0.35, `score ${result.score}`);
  // Lowercase ASR output only counts as mid-thought when casing is trusted.
  const lower = [{ start: 0, end: 3, text: "dan itu sebabnya kita lanjut." }];
  assert.ok(standaloneScore(lower, 0, 0).reasons.includes("mid-thought"));
  assert.ok(!standaloneScore(lower, 0, 0, false).reasons.includes("mid-thought"));
});

test("standaloneScore penalizes an unfinished ending", () => {
  const unfinished = [
    { start: 0, end: 3, text: "Kita bahas cara menyeduh kopi yang enak." },
    { start: 3, end: 6, text: "Pertama panaskan air sampai" },
  ];
  const result = standaloneScore(unfinished, 0, 1);
  assert.ok(result.reasons.includes("unfinished"));
  assert.ok(
    !standaloneScore([{ start: 0, end: 3, text: "Kopi selesai." }], 0, 0).reasons.includes(
      "unfinished"
    )
  );
});

test("standaloneScore penalizes a question left open", () => {
  const open = [
    { start: 0, end: 3, text: "Kenapa kopi terasa pahit?" },
    { start: 3, end: 6, text: "Kita akan bahas nanti di video lain." },
  ];
  const result = standaloneScore(open, 0, 1);
  assert.ok(result.reasons.includes("open-question"));
  assert.ok(!result.reasons.includes("payoff"));
  assert.ok(result.score < 0.5, `score ${result.score}`);
});

test("standaloneScore prefers a complete moment over a context-dependent line", () => {
  const segments = [
    { start: 0, end: 4, text: "Dan itu sebabnya hasilnya selalu sama." },
    { start: 10, end: 14, text: "Kenapa kopi robusta terasa lebih kuat?" },
    { start: 14, end: 18, text: "Ternyata kadar kafeinnya lebih tinggi." },
  ];
  const dependent = standaloneScore(segments, 0, 0);
  const complete = standaloneScore(segments, 1, 2);
  assert.ok(
    complete.score > dependent.score,
    `${complete.score} vs ${dependent.score}`
  );
});

test("standaloneScore recognises a resolution without a payoff keyword", () => {
  const resolved = standaloneScore(
    [{ start: 0, end: 6, text: "Masalahnya bukan uang, melainkan konsistensi." }],
    0,
    0
  );
  const open = standaloneScore(
    [{ start: 0, end: 6, text: "Masalahnya bukan uang." }],
    0,
    0
  );
  assert.ok(resolved.reasons.includes("payoff"));
  assert.ok(resolved.score > open.score, `${resolved.score} vs ${open.score}`);
});

test("topicIndexFor finds the block for a time and clamps", () => {
  const blocks = [
    { startIndex: 0, endIndex: 2, start: 0, end: 6 },
    { startIndex: 3, endIndex: 5, start: 6, end: 12 },
  ];
  assert.equal(topicIndexFor(blocks, 3), 0);
  assert.equal(topicIndexFor(blocks, 7), 1);
  assert.equal(topicIndexFor(blocks, 99), 1); // clamped to the last block
  assert.equal(topicIndexFor(blocks, -1), 0); // clamped to the first block
  assert.equal(topicIndexFor([], 5), -1);
});
