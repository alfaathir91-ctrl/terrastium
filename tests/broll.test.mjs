import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assetTagsFromName,
  matchBrollAssets,
  planBrollPlacements,
} from "../.test-build/broll.mjs";

const assets = () => [
  { id: "laptop", name: "laptop-typing.mp4", tags: ["laptop", "typing", "work"] },
  { id: "city", name: "city-night.mp4", tags: ["city", "night", "kota", "malam"] },
];

const segments = () => [
  { start: 0, end: 4, text: "Halo semua, hari ini kita akan bahas sesuatu." },
  { start: 4, end: 9, text: "Saya biasanya kerja di laptop sambil menulis kode." },
  {
    start: 9,
    end: 15,
    text: "Kedua, konsistensi itu lebih penting daripada motivasi.",
  },
  { start: 15, end: 20, text: "Sekarang kita lihat kota di malam hari." },
  { start: 20, end: 24, text: "Terima kasih sudah menonton." },
];

test("asset tags come from the file name, without extension or noise", () => {
  assert.deepEqual(assetTagsFromName("City - Night Walk (4k).mp4"), [
    "city",
    "night",
    "walk",
  ]);
  assert.deepEqual(assetTagsFromName("IMG_2041.MOV"), []);
});

test("assets are matched by tag, with word prefixes counted", () => {
  assert.equal(matchBrollAssets("typing on a laptop", assets())[0].asset.id, "laptop");
  assert.equal(
    matchBrollAssets("walking through the city at night", assets())[0].asset.id,
    "city"
  );
  assert.deepEqual(matchBrollAssets("completely unrelated words", assets()), []);
});

test("placements protect the hook and tail, and stay inside the clip", () => {
  const placements = planBrollPlacements(segments(), assets(), {
    clipStart: 0,
    clipEnd: 24,
    leadIn: 1.5,
    tailOut: 1.5,
    minLength: 2.5,
    maxLength: 4,
    minGap: 1.5,
    maxShare: 0.5,
    maxPlacements: 2,
  });
  assert.equal(placements.length, 2);
  assert.equal(placements[0].assetId, "laptop");
  assert.equal(placements[1].assetId, "city");
  assert.ok(placements[0].start >= 4 && placements[0].end <= 9);
  assert.ok(placements[1].start >= 15 && placements[1].end <= 20);
  for (const p of placements) {
    assert.ok(p.start >= 1.5, `start ${p.start}`);
    assert.ok(p.end <= 22.5, `end ${p.end}`);
    assert.ok(p.end > p.start);
  }
});

test("placement respects the coverage cap and the minimum gap", () => {
  const many = Array.from({ length: 16 }, (_, i) => ({
    start: i * 4,
    end: i * 4 + 4,
    text: "Ini laptop lagi dan laptop terus setiap hari.",
  }));
  const capped = planBrollPlacements(many, assets(), {
    clipStart: 0,
    clipEnd: 64,
    leadIn: 0,
    tailOut: 0,
    maxPlacements: 8,
    maxShare: 0.2,
    minGap: 0,
  });
  const covered = capped.reduce((sum, p) => sum + (p.end - p.start), 0);
  assert.ok(covered <= 64 * 0.2 + 1e-6, `covered ${covered}`);

  const close = [
    { start: 0, end: 5, text: "laptop di sini" },
    { start: 6, end: 11, text: "laptop lagi di sini" },
  ];
  const gapped = planBrollPlacements(close, assets(), {
    clipStart: 0,
    clipEnd: 11,
    leadIn: 0,
    tailOut: 0,
    minGap: 3,
    maxPlacements: 4,
    maxShare: 1,
  });
  assert.equal(gapped.length, 1);
});

test("no assets or no matching speech means no placement", () => {
  assert.deepEqual(
    planBrollPlacements(segments(), [], { clipStart: 0, clipEnd: 24 }),
    []
  );
  // The AI's idea alone never forces an overlay: nobody in the clip mentions
  // a mountain, so the mountain asset stays unused even though the theme fits.
  const mountain = [
    { id: "mountain", name: "mountain-drone.mp4", tags: ["mountain"] },
  ];
  assert.deepEqual(
    planBrollPlacements(segments(), mountain, {
      clipStart: 0,
      clipEnd: 24,
      visual: "drone shot of a mountain",
      keywords: ["mountain"],
    }),
    []
  );
});

test("a short asset is never stretched past its own length", () => {
  const short = [{ id: "short", name: "laptop.mp4", tags: ["laptop"], duration: 1.4 }];
  const placements = planBrollPlacements(segments(), short, {
    clipStart: 0,
    clipEnd: 24,
    minLength: 2.5,
    maxLength: 4,
  });
  assert.equal(placements.length, 1);
  assert.ok(placements[0].end - placements[0].start <= 1.4 + 1e-6);
  assert.equal(placements[0].offset, 0, "nothing to skip in a short asset");
});

test("a long stock clip starts a little in and stays inside its duration", () => {
  const long = [{ id: "long", name: "laptop.mp4", tags: ["laptop"], duration: 12 }];
  const [placement] = planBrollPlacements(segments(), long, {
    clipStart: 0,
    clipEnd: 24,
    minLength: 2.5,
    maxLength: 4,
  });
  assert.ok(placement.offset > 0 && placement.offset <= 2, `offset ${placement.offset}`);
  assert.ok(placement.offset + (placement.end - placement.start) <= 12 + 1e-6);
});

test("an asset barely longer than the placement keeps offset 0", () => {
  // 4.06s asset, 4s placement: rounding the 0.06s of headroom up to 0.1 would
  // run 0.04s past the end and freeze the last frame.
  const tight = [{ id: "tight", name: "laptop.mp4", tags: ["laptop"], duration: 4.06 }];
  const [placement] = planBrollPlacements(segments(), tight, {
    clipStart: 0,
    clipEnd: 24,
    minLength: 2.5,
    maxLength: 4,
  });
  assert.equal(placement.offset, 0);
  assert.ok(
    placement.offset + (placement.end - placement.start) <= 4.06 + 1e-6
  );
});

test("the AI visual idea breaks ties between equally matching assets", () => {
  const tied = [
    { id: "a", name: "typing.mp4", tags: ["typing"] },
    { id: "b", name: "typing-office.mp4", tags: ["typing", "office"] },
  ];
  const best = matchBrollAssets("typing on a keyboard", tied, "typing in an office")[0];
  assert.equal(best.asset.id, "b");
});
