import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatTimecode,
  parseTimecode,
} from "../.test-build/timecode.mjs";

test("parseTimecode accepts seconds, mm:ss and h:mm:ss", () => {
  assert.equal(parseTimecode(""), 0);
  assert.equal(parseTimecode("90"), 90);
  assert.equal(parseTimecode("1:30"), 90);
  assert.equal(parseTimecode("1:02:03"), 3723);
  assert.equal(parseTimecode(" 2:00 "), 120);
});

test("parseTimecode rejects malformed input", () => {
  for (const bad of ["abc", "1:75", "1:2:3:4", "-5", "1.5"]) {
    assert.equal(parseTimecode(bad), null, bad);
  }
});

test("formatTimecode mirrors the studio clock", () => {
  assert.equal(formatTimecode(0), "0:00");
  assert.equal(formatTimecode(90), "1:30");
  assert.equal(formatTimecode(3723), "1:02:03");
});
