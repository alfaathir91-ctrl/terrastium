import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyRerank,
  heuristicClips,
  normalizeClips,
  rankClips,
} from "../.test-build/worker.mjs";

const token = (n) => {
  const alpha = "abcdefghijklmnopqrstuvwxyz";
  let s = "";
  let v = n * 3 + 1;
  for (let k = 0; k < 6; k++) {
    s += alpha[v % 26];
    v = Math.floor(v / 26) + 7;
  }
  return s;
};

// Dense speech cover: one 4s segment per step, distinct text per segment so
// duration/overlap/dedup logic sees real material.
const speechSegments = (duration) => {
  const segments = [];
  for (let t = 0; t < duration; t += 4) {
    segments.push({
      start: t,
      end: Math.min(t + 4, duration),
      text: `${token(t)} ${token(t + 37)} ${token(t + 91)} topik bahasan lengkap.`,
    });
  }
  return segments;
};

const candidate = (start, end, title, virality = 70) => ({
  start,
  end,
  title,
  hook: title,
  reason: "",
  virality,
  emoji: "🎯",
  keywords: [],
  signals: [],
  origin: "ai",
});

test("normalizeClips recovers clips from prose-wrapped JSON fragments", () => {
  const segments = speechSegments(40);
  const raw =
    'Here are the best moments: {"start":4,"end":12,"title":"Pertama","virality_score":80} and another {"start":24,"end":32,"title":"Kedua","virality_score":70} hope this helps';
  const out = normalizeClips(raw, segments, 40, 2, { min: 5, max: 30 });
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((clip) => clip.title).sort(), ["Kedua", "Pertama"]);
});

test("normalizeClips inherits parent meta and filters keywords to the transcript", () => {
  const segments = [];
  for (let i = 0; i < 10; i++) {
    segments.push({
      start: i * 4,
      end: i * 4 + 4,
      text:
        i === 1
          ? "Hook Induk tentang kopi aceh yang terkenal."
          : `${token(i)} ${token(i + 37)} membahas bagian ${i} dengan tenang.`,
    });
  }
  const raw = JSON.stringify({
    title: "Judul Induk",
    hook: "Hook Induk",
    virality_score: 88,
    clips: [{ start: 4, end: 12, keywords: ["kopi", "zzz", "aceh"] }],
  });
  const out = normalizeClips(raw, segments, 40, 1, { min: 5, max: 30 });
  assert.equal(out.length, 1);
  assert.equal(out[0].title, "Judul Induk");
  assert.equal(out[0].hook, "Hook Induk");
  assert.ok(out[0].keywords.includes("kopi"), "transcript word kept");
  assert.ok(out[0].keywords.includes("aceh"), "transcript word kept");
  assert.ok(!out[0].keywords.includes("zzz"), "absent word filtered out");
});

test("normalizeClips rejects reversed and out-of-range windows", () => {
  const segments = [];
  for (let i = 0; i < 10; i++) {
    segments.push({
      start: i * 4,
      end: i * 4 + 4,
      text: `${token(i)} ${token(i + 37)} bagian ${i} dijelaskan lengkap.`,
    });
  }
  const raw = JSON.stringify({
    clips: [
      { start_index: 0, end_index: 10 },
      { start_index: 3, end_index: 1 },
      { start: 16, end: 999 },
    ],
  });
  const out = normalizeClips(raw, segments, 40, 3, { min: 5, max: 30 });
  assert.equal(out.length, 1);
  for (const clip of out) {
    assert.ok(Number.isFinite(clip.start) && Number.isFinite(clip.end));
    assert.ok(clip.start >= 0 && clip.end <= 40);
    assert.ok(clip.end > clip.start);
  }
});

test("rankClips honors blocked ranges", () => {
  const segments = speechSegments(100);
  const kept = rankClips(
    [candidate(10, 30, "a", 90), candidate(40, 60, "b", 80), candidate(60, 80, "c", 70)],
    3,
    [{ start: 40, end: 60 }],
    segments
  );
  assert.ok(!kept.some((clip) => clip.start === 40 && clip.end === 60));
  assert.ok(kept.some((clip) => clip.start === 60 && clip.end === 80));
  assert.ok(kept.some((clip) => clip.start === 10 && clip.end === 30));
});

test("rankClips boosts clips that overlap energy peaks", () => {
  const segments = speechSegments(100);
  const kept = rankClips(
    [candidate(40, 60, "b", 72), candidate(10, 30, "a", 70)],
    2,
    [],
    segments,
    [],
    [{ start: 10, end: 30 }]
  );
  assert.equal(kept[0].start, 10);
});

test("heuristicClips returns unique, sorted, non-overlapping clips within duration", () => {
  const duration = 600;
  const segments = speechSegments(duration);
  const clips = heuristicClips(segments, duration, 6, { min: 15, max: 45 });
  assert.ok(clips.length > 0 && clips.length <= 6);
  const keys = new Set(clips.map((clip) => `${clip.start}-${clip.end}`));
  assert.equal(keys.size, clips.length, "clips are unique");
  for (const clip of clips) {
    assert.ok(Number.isFinite(clip.start) && Number.isFinite(clip.end));
    assert.ok(clip.start >= 0 && clip.end <= duration + 0.01);
    assert.ok(clip.end > clip.start);
  }
  const byStart = [...clips].sort((a, b) => a.start - b.start);
  for (let i = 1; i < byStart.length; i++) {
    assert.ok(byStart[i].start >= byStart[i - 1].end, "clips overlap");
  }
});

test("applyRerank keeps the last verdict per index and ignores non-finite scores", () => {
  const clips = [
    candidate(0, 20, "a", 80),
    candidate(30, 50, "b", 60),
    candidate(60, 80, "c", 55),
  ];
  const out = applyRerank(
    clips,
    [
      { i: 0, keep: true, score: 40 },
      { i: 0, keep: true, score: 90 },
      { i: 1, keep: false, score: 10 },
      { i: 1, keep: true, score: 90 },
      { i: 2, keep: true, score: Infinity },
    ],
    3
  );
  // Last score wins for index 0: (90 + 80) / 2.
  assert.equal(out.find((clip) => clip.title === "a").virality, 85);
  // Last keep wins for index 1: b survives with (90 + 60) / 2.
  assert.equal(out.find((clip) => clip.title === "b").virality, 75);
  // Infinity is not a usable score: c keeps its original virality.
  assert.equal(out.find((clip) => clip.title === "c").virality, 55);
  assert.ok(out.every((clip) => Number.isFinite(clip.virality)));
});
