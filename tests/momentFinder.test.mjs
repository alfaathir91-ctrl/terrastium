import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeWindow,
  applyRerank,
  heuristicClips,
  hookStrength,
  normalizeClips,
  rankClips,
  tokenLimitFor,
} from "../.test-build/worker.mjs";

const makeSegments = (text, step = 4) => {
  const words = text.split(/\s+/);
  const segments = [];
  for (let i = 0; i < words.length; i += 8) {
    const start = (i / 8) * step;
    segments.push({
      start,
      end: start + step,
      text: words.slice(i, i + 8).join(" "),
    });
  }
  return segments;
};

test("analyzeWindow rewards a question + payoff arc over filler", () => {
  const strong = analyzeWindow(
    "Kenapa kebanyakan orang gagal bisnis? Ternyata masalahnya bukan modal, tapi mereka tidak pernah menghitung biaya hidup. Hasilnya 90% rugi di tahun pertama.",
    20
  );
  const weak = analyzeWindow(
    "Eh, jadi gitu ya, kayak gitu deh, hmm, oke jadi kita lanjut aja.",
    20
  );
  assert.ok(strong.score > weak.score + 15, `${strong.score} vs ${weak.score}`);
  for (const tag of ["question", "payoff", "numbers"]) {
    assert.ok(strong.tags.includes(tag), `missing ${tag}`);
  }
});

test("analyzeWindow penalizes hesitations", () => {
  const clean = analyzeWindow(
    "Ada tiga kesalahan yang bikin kamu kehilangan pelanggan setiap hari.",
    15
  );
  const hesitant = analyzeWindow(
    "Eh, hmm, ada tiga kesalahan, kayak gitu, yang bikin kamu kehilangan pelanggan, ya kan.",
    15
  );
  assert.ok(clean.score > hesitant.score);
});

test("hookStrength prefers a curious opener over a continuation or outro", () => {
  const curious = hookStrength("Kenapa kebanyakan orang gagal di usia 30?");
  const continuation = hookStrength("Dan itu sebabnya kita lanjut ke bagian berikutnya.");
  const outro = hookStrength("Jangan lupa like dan subscribe ya semua.");
  assert.ok(curious > continuation);
  assert.ok(outro < 0);
  assert.ok(curious > outro + 10);
});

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

test("rankClips spreads picks across the timeline instead of one region", () => {
  const segments = [];
  for (let t = 0; t < 500; t += 4) {
    const block = Math.floor(t / 20);
    segments.push({
      start: t,
      end: t + 4,
      text: `blok${block} unik${block} istilah${block} penjelasan${block} lengkap${block}`,
    });
  }
  const near = [
    candidate(10, 30, "dekat satu"),
    candidate(40, 60, "dekat dua"),
    candidate(70, 90, "dekat tiga"),
    candidate(100, 120, "dekat empat"),
  ];
  const far = candidate(400, 420, "jauh satu");
  const kept = rankClips([...near, far], 3, [], segments);
  assert.equal(kept.length, 3);
  assert.ok(
    kept.some((clip) => clip.start >= 300),
    "expected at least one clip from the far part of the video"
  );
});

test("rankClips never returns overlapping clips", () => {
  const segments = [];
  for (let t = 0; t < 120; t += 4) {
    segments.push({ start: t, end: t + 4, text: `isi segmen ${t} cukup padat untuk lolos` });
  }
  const kept = rankClips(
    [candidate(0, 40, "a"), candidate(20, 60, "b"), candidate(50, 90, "c")],
    3,
    [],
    segments
  );
  for (let i = 0; i < kept.length; i++) {
    for (let j = i + 1; j < kept.length; j++) {
      assert.ok(
        kept[i].end <= kept[j].start || kept[j].end <= kept[i].start,
        "clips overlap"
      );
    }
  }
});

test("heuristicClips returns ordered, non-overlapping clips across the video", () => {
  const lines = [];
  for (let i = 0; i < 60; i++) {
    lines.push(
      i % 6 === 0
        ? `Kenapa langkah ${i} ini penting? Ternyata banyak orang melewatkannya dan hasilnya rugi besar.`
        : `Jadi pada langkah ${i} kita bahas detailnya supaya kamu tidak bingung dan bisa langsung coba.`
    );
  }
  const segments = makeSegments(lines.join(" "), 5);
  const duration = segments[segments.length - 1].end;
  const clips = heuristicClips(
    segments,
    duration,
    5,
    { min: 15, max: 45 }
  );
  assert.ok(clips.length > 0 && clips.length <= 5);
  for (const clip of clips) {
    assert.ok(clip.start >= 0 && clip.end <= duration + 0.01);
    assert.ok(clip.end > clip.start);
  }
  const byStart = [...clips].sort((a, b) => a.start - b.start);
  for (let i = 1; i < byStart.length; i++) {
    assert.ok(byStart[i].start >= byStart[i - 1].end, "heuristic clips overlap");
  }
  assert.ok(
    clips.some((clip) => clip.start > 150),
    "expected a clip from the middle/end"
  );
});

test("normalizeClips snaps AI windows to full sentences", () => {
  const segments = [
    { start: 0, end: 4, text: "Hari ini kita bahas cara membangun kebiasaan membaca." },
    { start: 4, end: 8, text: "Dan itu sebabnya banyak orang gagal di awal." },
    { start: 8, end: 12, text: "Padahal kuncinya cuma konsistensi setiap hari." },
    { start: 12, end: 16, text: "Mulai dari satu halaman" },
    { start: 16, end: 20, text: "lalu tambah pelan-pelan sampai nyaman." },
    { start: 20, end: 24, text: "Itu tips yang paling terbukti." },
  ];
  const raw = JSON.stringify({
    clips: [
      {
        start: 4,
        end: 16,
        title: "Konsistensi",
        hook: "Kuncinya konsistensi",
        reason: "tips",
        virality_score: 80,
        emoji: "🔥",
        keywords: ["konsistensi"],
      },
    ],
  });
  const out = normalizeClips(raw, segments, 60, 1, { min: 8, max: 30 });
  assert.equal(out.length, 1);
  assert.equal(out[0].start, 0, "start should step back to the sentence start");
  assert.equal(out[0].end, 20, "end should extend to the sentence end");
});

test("normalizeClips trims sign-offs and greetings at clip edges", () => {
  const segments = [
    { start: 0, end: 4, text: "Halo semuanya, selamat datang di channel ini." },
    { start: 4, end: 10, text: "Hari ini kita bahas cara menghemat uang." },
    { start: 10, end: 16, text: "Kuncinya catat pengeluaran kecil setiap hari." },
    { start: 16, end: 22, text: "Itu yang paling terbukti membantu." },
    { start: 22, end: 28, text: "Oke kalau begitu jangan lupa like dan subscribe." },
  ];
  const raw = JSON.stringify({
    clips: [
      {
        start: 0,
        end: 28,
        title: "Hemat",
        hook: "Cara menghemat",
        reason: "tips",
        virality_score: 70,
        emoji: "💰",
        keywords: ["hemat"],
      },
    ],
  });
  const out = normalizeClips(raw, segments, 60, 1, { min: 10, max: 45 });
  assert.equal(out.length, 1);
  assert.equal(out[0].start, 4, "greeting should be trimmed from the start");
  assert.equal(out[0].end, 22, "sign-off should be trimmed from the end");
});

test("applyRerank drops rejected clips when enough good ones remain", () => {
  const clips = [
    candidate(0, 20, "a", 80),
    candidate(30, 50, "b", 60),
    candidate(60, 80, "c", 55),
    candidate(90, 110, "d", 50),
  ];
  const out = applyRerank(
    clips,
    [
      { i: 0, keep: true, score: 90 },
      { i: 1, keep: false, score: 20 },
      { i: 2, keep: true, score: 70 },
      { i: 3, keep: false, score: 30 },
    ],
    2
  );
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((c) => c.title).sort(), ["a", "c"]);
  // Blended score: (90 + 80) / 2 and (70 + 55) / 2.
  assert.equal(out.find((c) => c.title === "a").virality, 85);
  assert.equal(out.find((c) => c.title === "c").virality, 63);
});

test("applyRerank keeps rejected clips when too few would survive", () => {
  const clips = [candidate(0, 20, "a", 80), candidate(30, 50, "b", 60)];
  const out = applyRerank(
    clips,
    [
      { i: 0, keep: false, score: 10 },
      { i: 1, keep: true, score: 70 },
    ],
    5
  );
  assert.equal(out.length, 2, "never returns zero/one clip just because QC was harsh");
});

test("applyRerank ignores invalid verdicts", () => {
  const clips = [candidate(0, 20, "a", 80)];
  assert.deepEqual(applyRerank(clips, [], 1), clips);
  assert.deepEqual(
    applyRerank(clips, [{ i: 7, keep: false, score: 1 }], 1),
    clips
  );
});

test("token limits still switch cleanly", () => {
  assert.equal(tokenLimitFor("free", true), Infinity);
  assert.equal(tokenLimitFor("free", false), 150);
});
