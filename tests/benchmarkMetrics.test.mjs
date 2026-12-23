import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanRubric,
  coveragePercent,
  delta,
  evaluateSelections,
  meanMetric,
  overlaps,
  pct,
  positionDistribution,
  validateManifest,
  validateRange,
} from "../scripts/benchmarkMetrics.mjs";

const human = () => [
  {
    start: 10,
    end: 20,
    rating: 4,
    rubric: { hook: 5, context: 4, engagement: 4, payoff: 4, standalone: 5, overall: 4 },
  },
  {
    start: 40,
    end: 50,
    rating: 2,
    rubric: { hook: 2, context: 3, engagement: 2, payoff: 2, standalone: 3, overall: 2 },
  },
  {
    start: 70,
    end: 80,
    rating: 5,
    rubric: { hook: 5, context: 5, engagement: 5, payoff: 5, standalone: 5, overall: 5 },
  },
];

test("precision, recall, false positives and misses on known overlaps", () => {
  const result = evaluateSelections({
    selected: [
      { start: 12, end: 18, candidateId: 1 },
      { start: 42, end: 48, candidateId: 2 },
      { start: 72, end: 78, candidateId: 3, aiAssessment: { hook: 4, overall: 4 } },
      { start: 90, end: 96, candidateId: 4 },
      { start: 100, end: 100, candidateId: 5 },
    ],
    human: human(),
    duration: 100,
    minRating: 3,
  });
  assert.equal(result.selected, 4);
  assert.equal(result.invalidSelected, 1);
  assert.equal(result.labelledGood, 2);
  assert.equal(result.truePositives, 2);
  assert.equal(result.falsePositives, 2);
  assert.equal(result.precision, 0.5);
  assert.equal(result.recall, 1);
  assert.equal(result.falsePositiveRate, 0.5);
  assert.equal(result.duplicates, 0);
  assert.deepEqual(result.missed, []);
  // Rubric means come from the matched human labels of hit clips only.
  assert.equal(result.humanRubric.hook, 5);
  assert.equal(result.humanRubric.overall, 4.5);
  // AI rubric comes from every valid selection that returned one (only #3).
  assert.equal(result.aiRubric.hook, 4);
});

test("a missed high-quality moment is reported", () => {
  const result = evaluateSelections({
    selected: [{ start: 12, end: 18 }],
    human: human(),
    duration: 100,
  });
  assert.equal(result.recall, 0.5);
  assert.deepEqual(
    result.missed.map((m) => [m.start, m.end, m.rating]),
    [[70, 80, 5]]
  );
});

test("missing labels leave recall unavailable instead of guessing", () => {
  const result = evaluateSelections({
    selected: [{ start: 0, end: 10 }],
    human: [],
    duration: 100,
  });
  assert.equal(result.recall, null);
  assert.equal(result.precision, 0);
  assert.equal(result.falsePositiveRate, 1);
  assert.equal(result.humanRubric.hook, null);
});

test("overlapping selections and repeated coverage count as duplicates", () => {
  const result = evaluateSelections({
    selected: [
      { start: 10, end: 20 },
      { start: 12, end: 18 },
      { start: 14, end: 19 },
    ],
    human: [{ start: 10, end: 20, rating: 4 }],
    duration: 100,
  });
  // 3 overlapping pairs + 2 extra selections on the same human moment.
  assert.equal(result.duplicates, 5);
});

test("invalid timestamps are rejected, valid ones are kept", () => {
  const check = (entry) => validateRange(entry, 100).reason;
  assert.equal(validateRange({ start: 5, end: 9 }, 100).valid, true);
  assert.equal(check({ start: -1, end: 9 }), "negative-start");
  assert.equal(check({ start: 9, end: 9 }), "end-not-after-start");
  assert.equal(check({ start: 5, end: 200 }), "beyond-duration");
  assert.equal(check({ start: "x", end: 9 }), "not-finite");
});

test("manifest validation separates errors from unexecutable sources", () => {
  const ok = validateManifest({
    videos: [{ id: "a", category: "podcast", transcript: [] }],
  });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.videos[0].status, "missing-source");

  const ready = validateManifest({
    videos: [
      {
        id: "b",
        duration: 30,
        transcript: [{ start: 0, end: 5, text: "halo" }],
        human: [{ start: 0, end: 5, rating: 4 }],
      },
    ],
  });
  assert.deepEqual(ready.errors, []);
  assert.equal(ready.videos[0].status, "ready");

  const bad = validateManifest({
    videos: [
      { id: "c", transcript: [{ start: 5, end: 2, text: "rusak" }] },
      { id: "c", transcript: [] },
    ],
  });
  assert.ok(bad.errors.some((e) => /invalid transcript/.test(e)));
  assert.ok(bad.errors.some((e) => /duplicate id/.test(e)));

  assert.deepEqual(validateManifest({ videos: "nope" }).errors, [
    "manifest.videos must be an array",
  ]);
});

test("rubric values are clamped to 1-5 and malformed fields dropped", () => {
  assert.deepEqual(cleanRubric({ hook: 9, context: 3, payoff: "x", overall: 0 }), {
    context: 3,
  });
  assert.equal(cleanRubric(null), null);
  assert.equal(cleanRubric({}), null);
});

test("position distribution exposes beginning-only discovery", () => {
  assert.deepEqual(
    positionDistribution(
      [
        { start: 0, end: 10 },
        { start: 20, end: 30 },
        { start: 150, end: 160 },
      ],
      200
    ),
    [2, 0, 0, 1]
  );
  assert.deepEqual(positionDistribution([], 200), [0, 0, 0, 0]);
  assert.deepEqual(positionDistribution([{ start: 0, end: 1 }], 0), [0, 0, 0, 0]);
});

test("coverage comes only from real discovery diagnostics", () => {
  assert.equal(coveragePercent({ windowsTotal: 4, windowsAnalyzed: 3 }), 0.75);
  assert.equal(coveragePercent({ windowsTotal: 0, windowsAnalyzed: 0 }), null);
  assert.equal(coveragePercent(null), null);
});

test("paired deltas and means ignore unavailable values", () => {
  assert.equal(delta({ precision: 0.5 }, { precision: 0.25 }, "precision"), 0.25);
  assert.equal(delta({ precision: 0.5 }, {}, "precision"), null);
  assert.equal(
    meanMetric([{ recall: 0.5 }, { recall: null }, { recall: 1 }], "recall"),
    0.75
  );
  assert.equal(meanMetric([{ recall: null }], "recall"), null);
  assert.equal(pct(0.5), "50%");
  assert.equal(pct(null), "n/a");
  assert.equal(overlaps({ start: 0, end: 5 }, { start: 5, end: 9 }), false);
  assert.equal(overlaps({ start: 0, end: 5 }, { start: 4, end: 9 }), true);
});
