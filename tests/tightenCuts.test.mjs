import { test } from "node:test";
import assert from "node:assert/strict";
import { findTightenCuts } from "../.test-build/tightenCuts.mjs";

const word = (start, end, text) => ({ start, end, text });

test("drops a short filler word and pads into the surrounding silence", () => {
  const cuts = findTightenCuts({
    words: [word(0, 0.8, "Hello"), word(0.9, 1.2, "um,"), word(1.3, 1.7, "world")],
    clipStart: 0,
    clipEnd: 10,
  });
  assert.deepEqual(cuts, [{ start: 0.8, end: 1.3 }]);
});

test("never cuts the first or last word, even when it is a filler", () => {
  assert.deepEqual(
    findTightenCuts({
      words: [word(0, 0.3, "um"), word(0.4, 1.0, "hello"), word(1.1, 1.3, "uh")],
      clipStart: 0,
      clipEnd: 10,
    }),
    []
  );
});

test("keeps a filler that is too long to be safe", () => {
  assert.deepEqual(
    findTightenCuts({
      words: [word(0, 1, "hello"), word(1.1, 1.95, "um"), word(2, 3, "world")],
      clipStart: 0,
      clipEnd: 10,
    }),
    []
  );
});

test("matches multi-word fillers case-insensitively", () => {
  const cuts = findTightenCuts({
    words: [
      word(0, 1, "so"),
      word(1.1, 1.3, "You"),
      word(1.35, 1.55, "know"),
      word(1.6, 2.2, "what"),
    ],
    clipStart: 0,
    clipEnd: 10,
  });
  assert.deepEqual(cuts, [{ start: 1, end: 1.6 }]);
});

test("trims long pauses down to maxPause", () => {
  const cuts = findTightenCuts({
    words: [word(0, 1, "one"), word(2, 3, "two")],
    clipStart: 0,
    clipEnd: 10,
  });
  assert.deepEqual(cuts, [{ start: 1.35, end: 2 }]);
});

test("leaves a pause at the threshold alone", () => {
  assert.deepEqual(
    findTightenCuts({
      words: [word(0, 1, "a"), word(1.6, 2, "b")],
      clipStart: 0,
      clipEnd: 10,
    }),
    []
  );
});

test("honours a custom maxPause", () => {
  const cuts = findTightenCuts({
    words: [word(0, 1, "a"), word(1.8, 2, "b")],
    clipStart: 0,
    clipEnd: 10,
    maxPause: 0.5,
  });
  assert.deepEqual(cuts, [{ start: 1.5, end: 1.8 }]);
});

test("merges overlapping cuts into one sorted range", () => {
  const cuts = findTightenCuts({
    words: [
      word(0, 1, "a"),
      word(1.05, 1.25, "um"),
      word(1.3, 1.45, "uh"),
      word(1.55, 2.5, "b"),
    ],
    clipStart: 0,
    clipEnd: 10,
  });
  assert.deepEqual(cuts, [{ start: 1, end: 1.55 }]);
  assert.equal(cuts.length, 1);
});

test("skips a cut that would leave a kept chunk shorter than minKeep", () => {
  // Head chunk would be 0.55s.
  assert.deepEqual(
    findTightenCuts({
      words: [word(0, 0.2, "a"), word(2, 3, "b")],
      clipStart: 0,
      clipEnd: 10,
    }),
    []
  );
  // Tail chunk would be 0.5s.
  assert.deepEqual(
    findTightenCuts({
      words: [word(7, 8, "a"), word(9.5, 9.8, "b")],
      clipStart: 0,
      clipEnd: 10,
    }),
    []
  );
  // A smaller minKeep lets the same head cut through.
  assert.deepEqual(
    findTightenCuts({
      words: [word(0, 0.2, "a"), word(2, 3, "b")],
      clipStart: 0,
      clipEnd: 10,
      minKeep: 0.4,
    }),
    [{ start: 0.55, end: 2 }]
  );
});

test("keeps cuts 0.4s away from the clip edges", () => {
  const cuts = findTightenCuts({
    words: [
      word(10, 10.02, "a"),
      word(11, 11.5, "b"),
      word(19.0, 19.1, "c"),
      word(19.8, 19.9, "d"),
    ],
    clipStart: 10,
    clipEnd: 20,
    minKeep: 0.2,
  });
  assert.equal(cuts.length, 3);
  const expected = [
    [10.4, 11],
    [11.85, 19],
    [19.45, 19.6],
  ];
  cuts.forEach((cut, i) => {
    assert.ok(Math.abs(cut.start - expected[i][0]) < 1e-6, `start ${cut.start}`);
    assert.ok(Math.abs(cut.end - expected[i][1]) < 1e-6, `end ${cut.end}`);
  });
});

test("sorts unsorted words before analysing", () => {
  const cuts = findTightenCuts({
    words: [word(2, 3, "b"), word(0, 1, "a")],
    clipStart: 0,
    clipEnd: 10,
  });
  assert.deepEqual(cuts, [{ start: 1.35, end: 2 }]);
});

test("returns nothing for empty input or an empty clip", () => {
  assert.deepEqual(
    findTightenCuts({ words: [], clipStart: 0, clipEnd: 10 }),
    []
  );
  assert.deepEqual(
    findTightenCuts({
      words: [word(5, 5.5, "a")],
      clipStart: 5,
      clipEnd: 5,
    }),
    []
  );
});
