import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeWindow,
  applyQualityFloor,
  applyRerank,
  bestHookSentence,
  candidatePromptLines,
  clipSubScores,
  declarativeHookScore,
  heuristicClips,
  hookStrength,
  normalizeClips,
  openingHookScore,
  parseClipSubScores,
  rankClips,
  subScoreComposite,
  tokenLimitFor,
  topicSpanBonus,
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

test("analyzeWindow matches hook words through Indonesian stems", () => {
  const stemmed = analyzeWindow(
    "Rahasianya ternyata sederhana: konsisten setiap hari.",
    12
  );
  assert.ok(stemmed.tags.includes("hook"), `tags ${stemmed.tags.join(",")}`);
});

test("analyzeWindow counts spelled-out quantities like digits", () => {
  const spoken = analyzeWindow(
    "Coba dua menit setiap hari untuk hasil yang nyata.",
    12
  );
  const plain = analyzeWindow("Coba setiap hari untuk hasil yang nyata.", 12);
  assert.ok(spoken.tags.includes("numbers"));
  assert.ok(spoken.score > plain.score);
});

test("arc bonus needs a payoff after the question", () => {
  const answered = analyzeWindow(
    "Bukan bakat, tapi latihan. Kenapa banyak orang gagal? Mereka berhenti, dan hasilnya nol.",
    20
  );
  assert.ok(answered.tags.includes("arc"), `tags ${answered.tags.join(",")}`);
  const payoffOnlyBefore = analyzeWindow(
    "Hasilnya nol. Kenapa banyak orang gagal? Mereka berhenti saja.",
    20
  );
  assert.ok(
    !payoffOnlyBefore.tags.includes("arc"),
    `tags ${payoffOnlyBefore.tags.join(",")}`
  );
});

test("spelled-out ninety percent counts as a number", () => {
  const spoken = analyzeWindow("Naik sembilan puluh persen tahun ini.", 12);
  assert.ok(spoken.tags.includes("numbers"), `tags ${spoken.tags.join(",")}`);
});

test("emoji humor is recognised", () => {
  assert.ok(declarativeHookScore("😂😂") >= 4);
});

test("numeric variants score the same", () => {
  const percent = analyzeWindow(
    "Kami menganalisis 90% kasus ini dengan hati-hati.",
    12
  );
  const words = analyzeWindow(
    "Kami menganalisis 90 persen kasus ini dengan hati-hati.",
    12
  );
  assert.equal(percent.score, words.score);
});

test("analyzeWindow does not pin the whole top of the scale at 100", () => {
  const crammed = analyzeWindow(
    "Tahukah kamu rahasia ini? Ternyata 90% orang gagal, tapi ada 3 langkah: pertama luar biasa, kedua mengejutkan, ketiga terbukti. Jadi hasilnya dua menit setiap hari.",
    20
  );
  assert.ok(crammed.score <= 95, `score ${crammed.score}`);
  assert.ok(crammed.score >= 85, `score ${crammed.score}`);
  assert.ok(
    crammed.score > analyzeWindow("Ada satu tips kecil hari ini.", 20).score,
    "a signal-rich clip still outranks a thin one"
  );
});

test("a paraphrase of the same idea keeps a similar sub-score", () => {
  const original = [
    { start: 0, end: 5, text: "Kenapa 90% orang gagal membangun kebiasaan?" },
    {
      start: 5,
      end: 10,
      text: "Ternyata masalahnya bukan modal, tapi konsistensi.",
    },
  ];
  const paraphrase = [
    { start: 0, end: 5, text: "Mengapa 90 persen orang gagal membuat kebiasaan?" },
    {
      start: 5,
      end: 10,
      text: "Masalahnya bukan uang, melainkan konsistensi.",
    },
  ];
  const a = clipSubScores(original, 0, 10, true);
  const b = clipSubScores(paraphrase, 0, 10, true);
  assert.ok(
    Math.abs(a.composite - b.composite) <= 12,
    `composite ${a.composite} vs ${b.composite}`
  );
  assert.ok(
    Math.abs(a.value - b.value) <= 15,
    `value ${a.value} vs ${b.value}`
  );
});

test("conversation format does not dominate equal content", () => {
  const dialogue = clipSubScores(
    [
      { start: 0, end: 5, text: "Kamu pernah gagal membangun kebiasaan?" },
      { start: 5, end: 10, text: "Iya, sering. Kenapa itu terjadi?" },
      {
        start: 10,
        end: 15,
        text: "Karena kamu mulai dari target besar. Coba dua menit saja.",
      },
    ],
    0,
    15,
    true
  );
  const monologue = clipSubScores(
    [
      {
        start: 0,
        end: 5,
        text: "Kebiasaan gagal dibangun karena target terlalu besar.",
      },
      { start: 5, end: 10, text: "Mulai dari dua menit setiap hari." },
      {
        start: 10,
        end: 15,
        text: "Konsistensi kecil mengalahkan motivasi besar.",
      },
    ],
    0,
    15,
    true
  );
  assert.ok(
    dialogue.composite - monologue.composite <= 12,
    `dialogue ${dialogue.composite} vs monologue ${monologue.composite}`
  );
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
  const segments = [];
  for (let t = 0; t < 500; t += 4) {
    const block = Math.floor(t / 40);
    segments.push({
      start: t,
      end: t + 4,
      text: `${token(block)} ${token(block + 100)} ${token(block + 200)}`,
    });
  }
  const near = [
    candidate(10, 30, "dekat satu"),
    candidate(50, 70, "dekat dua"),
    candidate(90, 110, "dekat tiga"),
    candidate(130, 150, "dekat empat"),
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

test("rankClips prefers the cleaner stand-alone thought", () => {
  // Same virality, same opener, same topic block: only the ending differs.
  // The first candidate dangles mid-sentence, the second is finished.
  const segments = [
    { start: 0, end: 4, text: "Kopi robusta punya rasa yang kuat" },
    { start: 4, end: 8, text: "dan rasanya bertahan sampai cangkir terakhir" },
    { start: 20, end: 24, text: "Kopi robusta punya rasa yang kuat." },
  ];
  const rough = candidate(0, 8, "Potongan menggantung");
  const clean = candidate(20, 24, "Kalimat utuh");
  const kept = rankClips([rough, clean], 1, [], segments);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].title, "Kalimat utuh");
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

test("applyRerank never resurrects a rejected clip", () => {
  const clips = [candidate(0, 20, "a", 80), candidate(30, 50, "b", 60)];
  const out = applyRerank(
    clips,
    [
      { i: 0, keep: false, score: 10 },
      { i: 1, keep: true, score: 70 },
    ],
    5
  );
  assert.deepEqual(out.map((c) => c.title), ["b"]);
});

test("applyRerank with 10 clips and 7 rejected returns only the 3 survivors", () => {
  const clips = Array.from({ length: 10 }, (_, i) =>
    candidate(i * 30, i * 30 + 20, `clip ${i}`, 90 - i * 3)
  );
  const verdicts = clips.map((_, i) => ({
    i,
    keep: i >= 7,
    score: i >= 7 ? 80 : 20,
  }));
  const out = applyRerank(clips, verdicts, 10);
  assert.deepEqual(
    out.map((c) => c.title).sort(),
    ["clip 7", "clip 8", "clip 9"]
  );
});

test("applyRerank returns nothing when every clip is rejected", () => {
  const clips = [candidate(0, 20, "a", 80), candidate(30, 50, "b", 60)];
  const out = applyRerank(
    clips,
    clips.map((_, i) => ({ i, keep: false, score: 5 })),
    2
  );
  assert.deepEqual(out, []);
});

test("applyRerank keeps a partially rejected set sorted by blended score", () => {
  const clips = [
    candidate(0, 20, "a", 80),
    candidate(30, 50, "b", 60),
    candidate(60, 80, "c", 55),
    candidate(90, 110, "d", 50),
  ];
  const out = applyRerank(
    clips,
    [
      { i: 0, keep: true, score: 60 },
      { i: 1, keep: false, score: 90 },
      { i: 2, keep: true, score: 95 },
      { i: 3, keep: true, score: 40 },
    ],
    4
  );
  // a = (60+80)/2 = 70, c = (95+55)/2 = 75, d = (40+50)/2 = 45
  assert.deepEqual(out.map((c) => c.title), ["c", "a", "d"]);
  assert.deepEqual(out.map((c) => c.virality), [75, 70, 45]);
});

test("applyRerank ignores invalid verdicts", () => {
  const clips = [candidate(0, 20, "a", 80)];
  assert.deepEqual(applyRerank(clips, [], 1), clips);
  assert.deepEqual(
    applyRerank(clips, [{ i: 7, keep: false, score: 1 }], 1),
    clips
  );
});

test("bestHookSentence picks the most intriguing line, not the first", () => {
  const text =
    "Halo semuanya, selamat datang di channel ini. Hari ini kita bahas bisnis. Kenapa 90% bisnis kecil mati di tahun pertama? Ternyata masalahnya bukan modal.";
  const hook = bestHookSentence(text, 100);
  assert.ok(
    hook.includes("Kenapa") || hook.includes("Ternyata"),
    `weak hook picked: ${hook}`
  );
  assert.ok(!hook.startsWith("Halo"));
});

test("heuristicClips does not stretch across long pauses", () => {
  const segments = [];
  let t = 0;
  for (let i = 0; i < 30; i++) {
    if (i === 12) t += 5; // a long pause between topics
    segments.push({
      start: t,
      end: t + 4,
      text:
        i % 5 === 0
          ? `Kenapa bagian ${i} ini penting? Ternyata banyak yang salah paham dan rugi besar.`
          : `Bagian ${i} menjelaskan detail langkah supaya kamu paham dan bisa langsung coba.`,
    });
    t += 4;
  }
  const duration = segments[segments.length - 1].end;
  const gapStart = segments[11].end;
  const gapEnd = segments[12].start;
  const clips = heuristicClips(segments, duration, 4, { min: 15, max: 45 });
  assert.ok(clips.length > 0);
  for (const clip of clips) {
    const spansGap = clip.start < gapStart - 0.01 && clip.end > gapEnd + 0.01;
    assert.ok(
      !spansGap,
      `clip ${clip.start}-${clip.end} spans the pause ${gapStart}-${gapEnd}`
    );
  }
});

test("topicSpanBonus rewards a clip that stays inside one topic", () => {
  const blocks = [
    { startIndex: 0, endIndex: 4, start: 0, end: 40 },
    { startIndex: 5, endIndex: 9, start: 40, end: 80 },
    { startIndex: 10, endIndex: 14, start: 80, end: 120 },
  ];
  assert.equal(topicSpanBonus(blocks, 5, 30), 4);
  assert.equal(topicSpanBonus(blocks, 45, 75), 4);
  // Ending exactly on the next topic's start still counts as one topic.
  assert.equal(topicSpanBonus(blocks, 20, 40), 4);
});

test("topicSpanBonus penalizes a clip that jumps across three topics", () => {
  const blocks = [
    { startIndex: 0, endIndex: 4, start: 0, end: 40 },
    { startIndex: 5, endIndex: 9, start: 40, end: 80 },
    { startIndex: 10, endIndex: 14, start: 80, end: 120 },
  ];
  assert.equal(topicSpanBonus(blocks, 10, 110), -4);
  assert.equal(topicSpanBonus(blocks, 10, 60), 0, "two topics are neutral");
});

test("topicSpanBonus is neutral without topic structure", () => {
  assert.equal(topicSpanBonus([], 0, 30), 0);
  assert.equal(
    topicSpanBonus([{ startIndex: 0, endIndex: 9, start: 0, end: 80 }], 5, 30),
    4
  );
});

test("token limits still switch cleanly", () => {
  assert.equal(tokenLimitFor("free", true), Infinity);
  assert.equal(tokenLimitFor("free", false), 250);
});

test("openingHookScore prefers a question opener over a continuation", () => {
  const segments = [
    { start: 0, end: 4, text: "Dan itu sebabnya kita lanjut ke bagian berikutnya." },
    { start: 4, end: 8, text: "Kenapa kebanyakan orang gagal di usia 30?" },
  ];
  const continuation = openingHookScore(segments, 0, 4);
  const question = openingHookScore(segments, 4, 8);
  assert.ok(
    question > continuation + 10,
    `question ${question} vs continuation ${continuation}`
  );
});

test("clipSubScores rewards a question hook with payoff over a continuation", () => {
  const segments = [
    { start: 0, end: 4, text: "Dan itu sebabnya kita lanjut ke bagian berikutnya." },
    { start: 4, end: 8, text: "Padahal ini cuma detail kecil yang sering dilewatkan." },
    { start: 20, end: 24, text: "Kenapa 90% orang gagal membangun kebiasaan?" },
    { start: 24, end: 28, text: "Ternyata masalahnya bukan modal, tapi konsistensi." },
  ];
  const weak = clipSubScores(segments, 0, 8);
  const strong = clipSubScores(segments, 20, 28);
  for (const scores of [weak, strong]) {
    for (const key of ["hook", "flow", "value", "composite"]) {
      assert.ok(
        scores[key] >= 0 && scores[key] <= 100,
        `${key} out of range: ${scores[key]}`
      );
    }
  }
  assert.ok(
    strong.composite > weak.composite,
    `strong ${strong.composite} vs weak ${weak.composite}`
  );
  assert.ok(strong.hook > weak.hook, "question opener should beat a continuation");
});

test("clipSubScores composite follows the 45/30/25 weights", () => {
  const segments = [
    { start: 0, end: 4, text: "Kenapa kamu selalu kehilangan waktu di pagi hari?" },
    { start: 4, end: 8, text: "Ternyata ada tiga kebiasaan kecil yang bisa kamu ubah." },
  ];
  const scores = clipSubScores(segments, 0, 8);
  assert.equal(
    scores.composite,
    Math.round(0.45 * scores.hook + 0.3 * scores.flow + 0.25 * scores.value)
  );
});

test("clipSubScores keeps a sign-off opener's hook low", () => {
  const segments = [
    { start: 0, end: 4, text: "Jangan lupa like dan subscribe ya semua." },
    { start: 20, end: 24, text: "Kenapa 90% orang gagal membangun kebiasaan?" },
  ];
  const signOff = clipSubScores(segments, 0, 4);
  const question = clipSubScores(segments, 20, 24);
  assert.ok(signOff.hook <= 20, `sign-off hook ${signOff.hook}`);
  assert.ok(question.hook > signOff.hook + 50);
});

test("normalizeClips trims a warm-up start back to the hook line", () => {
  const segments = [
    { start: 0, end: 5, text: "Oke kita mulai dari pembahasan santai hari ini." },
    { start: 5, end: 10, text: "Sebelum itu saya cerita sedikit dulu." },
    { start: 10, end: 15, text: "Kenapa 90% orang gagal membangun kebiasaan?" },
    { start: 15, end: 20, text: "Ternyata masalahnya bukan modal." },
    { start: 20, end: 25, text: "Kuncinya adalah konsistensi kecil setiap hari." },
    { start: 25, end: 30, text: "Itu yang paling terbukti." },
  ];
  const raw = JSON.stringify({
    clips: [{ start: 0, end: 29, title: "Kebiasaan", virality_score: 70 }],
  });
  const out = normalizeClips(raw, segments, 30, 1, { min: 10, max: 45 });
  assert.equal(out.length, 1);
  assert.equal(out[0].start, 10, "warm-up lines should be skipped");
  assert.ok(out[0].end - out[0].start >= 10);
});

test("quality floor drops weak clips but always keeps one", () => {
  const weak = [candidate(0, 20, "a", 20), candidate(30, 50, "b", 25)];
  const floored = applyQualityFloor(weak);
  assert.equal(floored.length, 1);
  assert.equal(floored[0].title, "b", "best of the weak clips is kept");
  const mixed = [
    candidate(0, 20, "a", 80),
    candidate(30, 50, "b", 34),
    candidate(60, 80, "c", 35),
  ];
  assert.deepEqual(
    applyQualityFloor(mixed).map((clip) => clip.title),
    ["a", "c"]
  );
  assert.equal(applyQualityFloor([candidate(0, 20, "solo", 10)]).length, 1);
});

test("subScoreComposite follows weights and renormalises partial replies", () => {
  assert.equal(
    subScoreComposite({ hook: 80, flow: 70, value: 60, emotion: 50 }),
    Math.round(80 * 0.35 + 70 * 0.3 + 60 * 0.25 + 50 * 0.1)
  );
  assert.equal(subScoreComposite({ hook: 80, flow: 60 }), 71);
  assert.equal(subScoreComposite(null), null);
  assert.equal(subScoreComposite({}), null);
});

test("parseClipSubScores reads clip fields and falls back to the parent", () => {
  assert.deepEqual(
    parseClipSubScores({
      hook_score: 88,
      flowScore: "70",
      value_score: 120,
      emotion_score: -4,
    }),
    { hook: 88, flow: 70, value: 100, emotion: 0 }
  );
  assert.deepEqual(parseClipSubScores({}, { scores: { hook: 60 } }), { hook: 60 });
  assert.equal(parseClipSubScores({}, {}), null);
});

test("candidatePromptLines numbers candidates with times and opening line", () => {
  const segments = [
    { start: 0, end: 4, text: "Kenapa 90% orang gagal membangun kebiasaan?" },
    { start: 4, end: 8, text: "Ternyata masalahnya bukan modal." },
    { start: 20, end: 24, text: "Ini rahasia yang jarang dibahas." },
  ];
  const lines = candidatePromptLines(
    [candidate(0, 8, "a", 78), candidate(20, 24, "b", 64)],
    segments,
    2
  );
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^1\. 0-8s \(8s, score 78\) "Kenapa 90%/);
  assert.match(lines[1], /^2\. 20-24s \(4s, score 64\) "Ini rahasia/);
});

test("normalizeClips honours candidate_id and rejects unrelated windows", () => {
  const segments = [
    { start: 0, end: 4, text: "Oke kita mulai dari pembahasan santai hari ini." },
    { start: 4, end: 8, text: "Sebelum itu saya cerita sedikit dulu." },
    { start: 10, end: 14, text: "Kenapa 90% orang gagal membangun kebiasaan?" },
    { start: 14, end: 18, text: "Ternyata masalahnya bukan modal." },
    { start: 18, end: 22, text: "Kuncinya adalah konsistensi kecil setiap hari." },
    { start: 22, end: 26, text: "Itu yang paling terbukti." },
    { start: 40, end: 44, text: "Bagian lain yang sama sekali tidak terkait." },
  ];
  const anchor = candidate(10, 26, "Kebiasaan", 70);
  // The model picks candidate 1 but pastes a timestamp from somewhere else:
  // the candidate window must win.
  const raw = JSON.stringify({
    clips: [
      {
        candidate_id: 1,
        start: 40,
        end: 46,
        title: "Kebiasaan",
        virality_score: 80,
      },
    ],
  });
  const out = normalizeClips(
    raw,
    segments,
    60,
    1,
    { min: 10, max: 45 },
    [],
    [],
    [],
    [anchor]
  );
  assert.equal(out.length, 1);
  assert.ok(out[0].start >= 10 && out[0].end <= 26, `${out[0].start}-${out[0].end}`);
  assert.equal(out[0].subScores?.hook, clipSubScores(segments, out[0].start, out[0].end).hook);
});

test("normalizeClips uses model sub-scores when virality_score is omitted", () => {
  const segments = [
    { start: 0, end: 4, text: "Kenapa 90% orang gagal membangun kebiasaan?" },
    { start: 4, end: 8, text: "Ternyata masalahnya bukan modal, tapi konsistensi." },
    { start: 8, end: 12, text: "Mulai dari satu langkah kecil setiap hari." },
  ];
  const raw = JSON.stringify({
    clips: [
      {
        start: 0,
        end: 12,
        title: "Kebiasaan",
        hook_score: 90,
        flow_score: 80,
        value_score: 70,
        emotion_score: 60,
      },
    ],
  });
  const out = normalizeClips(raw, segments, 12, 1, { min: 8, max: 30 });
  assert.equal(out.length, 1);
  assert.equal(out[0].subScores.hook, 90);
  assert.equal(out[0].subScores.emotion, 60);
  // The composite (80) is blended with the local signal nudge, so it lands
  // near 80 instead of the flat fallback score.
  assert.ok(out[0].virality >= 70 && out[0].virality <= 90, `score ${out[0].virality}`);
});

const topicBlock = (base, words, question) => [
  { start: base, end: base + 4, text: question },
  {
    start: base + 4,
    end: base + 8,
    text: `Ternyata ${words} butuh langkah kecil setiap hari.`,
  },
  {
    start: base + 8,
    end: base + 12,
    text: `Itu sebabnya ${words} sangat penting.`,
  },
];

// Two clips of the same topic (alpha/beta/gamma), then a second topic whose
// wording is genuinely different (otherwise the duplicate guard drops it).
const omegaBlock = (base) => [
  { start: base, end: base + 4, text: "Omega sigma punya pola yang berbeda." },
  { start: base + 4, end: base + 8, text: "Padahal tau sering diabaikan orang." },
  { start: base + 8, end: base + 12, text: "Hasilnya omega tetap jadi pilihan." },
];
const twoTopicSegments = () => [
  ...topicBlock(0, "alpha beta gamma", "Kenapa alpha beta gamma selalu gagal?"),
  { start: 12, end: 16, text: "Kenapa alpha dan beta sering diabaikan?" },
  { start: 16, end: 20, text: "Ternyata gamma butuh proses panjang." },
  { start: 20, end: 24, text: "Itu sebabnya alpha tetap penting." },
  // Far enough away to sit in a different timeline bucket: this test is about
  // topic diversity, not the bucket spread.
  ...omegaBlock(160),
  ...omegaBlock(172),
];

test("rankClips keeps a much stronger same-topic clip over a weak new topic", () => {
  const kept = rankClips(
    [
      candidate(0, 12, "Alpha satu", 95),
      candidate(12, 24, "Alpha dua", 92),
      candidate(160, 172, "Omega", 40),
    ],
    2,
    [],
    twoTopicSegments()
  );
  assert.deepEqual(
    kept.map((clip) => clip.title).sort(),
    ["Alpha dua", "Alpha satu"],
    "a 40-point clip must not beat a 92-point clip just because its topic is new"
  );
});

test("rankClips keeps topic variety when quality is comparable", () => {
  const kept = rankClips(
    [
      candidate(0, 12, "Alpha satu", 95),
      candidate(12, 24, "Alpha dua", 92),
      candidate(160, 172, "Omega", 88),
    ],
    2,
    [],
    twoTopicSegments()
  );
  assert.ok(
    kept.some((clip) => clip.title === "Omega"),
    `expected a topic spread, got ${kept.map((clip) => clip.title)}`
  );
});

test("rankClips applies no topic penalty when the video has one topic", () => {
  const segments = topicBlock(0, "alpha beta gamma", "Kenapa alpha beta gamma selalu gagal?");
  const clips = [
    candidate(0, 4, "Awal", 95),
    candidate(4, 8, "Tengah", 90),
    candidate(8, 12, "Akhir", 60),
  ];
  const kept = rankClips(clips, 2, [], segments);
  assert.deepEqual(kept.map((clip) => clip.title).sort(), ["Awal", "Tengah"]);
});

test("rankClips drops a near-duplicate moment even when its title differs", () => {
  const text = "Ternyata kebiasaan kecil yang konsisten mengalahkan motivasi besar.";
  const segments = [
    { start: 0, end: 6, text },
    { start: 6, end: 12, text: "Mulai dari dua menit setiap hari." },
    { start: 20, end: 26, text },
    { start: 26, end: 32, text: "Mulai dari dua menit setiap hari." },
  ];
  const kept = rankClips(
    [candidate(0, 12, "Pertama", 80), candidate(20, 32, "Judul lain", 78)],
    2,
    [],
    segments
  );
  assert.equal(kept.length, 1, "the retold moment must not appear twice");
});

test("a concrete declarative hook can beat a weak question", () => {
  const declarative = hookStrength("Ternyata 90% orang salah soal ini.");
  const question = hookStrength("Pernahkah kamu merasa bingung?");
  assert.ok(declarative > question, `${declarative} vs ${question}`);
  assert.ok(
    declarativeHookScore("Ternyata 90% orang salah soal ini.") >
      declarativeHookScore("Oke kita lanjut ke bagian berikutnya.")
  );
});

test("a coherent payoff beats a keyword-heavy but empty moment", () => {
  const coherent = analyzeWindow(
    "Kenapa kita selalu gagal? Ternyata masalahnya bukan niat, tapi sistem yang tidak pernah kita ubah. Hasilnya, satu langkah kecil setiap hari berubah jadi kebiasaan.",
    25
  );
  const keywordSoup = analyzeWindow(
    "Rahasia! Tips! Trik! Jangan! Penting! Wajib! Gratis! Terbukti!",
    25
  );
  assert.ok(
    coherent.score > keywordSoup.score,
    `${coherent.score} vs ${keywordSoup.score}`
  );
});

test("a funny story beats a meaningless loud reaction", () => {
  const funny = clipSubScores(
    [
      {
        start: 0,
        end: 6,
        text: "Tadi saya lihat tukang parkir menebak plat nomor mobil dengan mata tertutup.",
      },
      {
        start: 6,
        end: 12,
        text: "Ternyata dia cuma melihat bayangan, tapi tebakannya tepat tiga kali berturut-turut. Lucu tapi jenius.",
      },
    ],
    0,
    12,
    true
  );
  const loud = clipSubScores(
    [
      { start: 0, end: 6, text: "WOOO GILA! ANJIR! WOOO!" },
      { start: 6, end: 12, text: "GILA GILA! WOOO! ANJIR!" },
    ],
    0,
    12,
    true
  );
  assert.ok(funny.composite > loud.composite, `${funny.composite} vs ${loud.composite}`);
});

test("a real gameplay moment beats ordinary gameplay commentary", () => {
  const moment = clipSubScores(
    [
      {
        start: 0,
        end: 5,
        text: "Lihat ini, dia sembunyi di balik tembok lalu tiba-tiba ambush tiga orang sekaligus!",
      },
      {
        start: 5,
        end: 10,
        text: "Ternyata dia sudah tahu posisi musuh dari suara langkah.",
      },
    ],
    0,
    10,
    true
  );
  const ordinary = clipSubScores(
    [
      {
        start: 0,
        end: 5,
        text: "Oke kita jalan ke depan, ambil item, terus ke kanan.",
      },
      { start: 5, end: 10, text: "Sekarang kita tunggu di sini aja." },
    ],
    0,
    10,
    true
  );
  assert.ok(
    moment.composite > ordinary.composite,
    `${moment.composite} vs ${ordinary.composite}`
  );
});

test("a podcast insight beats filler conversation", () => {
  const insight = clipSubScores(
    [
      {
        start: 0,
        end: 6,
        text: "Kebanyakan orang gagal karena mencoba mengubah segalanya sekaligus.",
      },
      {
        start: 6,
        end: 12,
        text: "Ternyata satu kebiasaan kecil yang konsisten lebih terbukti daripada motivasi besar.",
      },
    ],
    0,
    12,
    true
  );
  const filler = clipSubScores(
    [
      { start: 0, end: 6, text: "Eh, jadi gitu ya, kemarin itu gimana." },
      { start: 6, end: 12, text: "Ya kan, terus oke deh lanjut aja." },
    ],
    0,
    12,
    true
  );
  assert.ok(
    insight.composite > filler.composite,
    `${insight.composite} vs ${filler.composite}`
  );
});

test("normalizeClips keeps the structured assessment, validated", () => {
  const segments = [
    { start: 0, end: 5, text: "Kenapa kebiasaan kecil sering gagal?" },
    { start: 5, end: 10, text: "Karena targetnya terlalu besar sejak awal." },
    { start: 10, end: 15, text: "Mulai dari dua menit setiap hari." },
  ];
  const raw = JSON.stringify({
    clips: [
      {
        start: 0,
        end: 15,
        title: "Kebiasaan",
        virality_score: 80,
        context_summary: "Pembahasan soal kebiasaan",
        moment_description: "Pertanyaan dibuka lalu dijawab",
        hook_reason: "Pertanyaan konkret",
        payoff_description: "Solusi dua menit",
        standalone_explanation: "Tidak butuh video aslinya",
        engagement_signals: ["pertanyaan", "solusi"],
        weaknesses: ["terlalu singkat", "", "generik"],
        confidence: 0.82,
      },
    ],
  });
  const out = normalizeClips(raw, segments, 15, 1, { min: 8, max: 30 });
  assert.equal(out.length, 1);
  assert.equal(out[0].context, "Pembahasan soal kebiasaan");
  assert.equal(out[0].moment, "Pertanyaan dibuka lalu dijawab");
  assert.equal(out[0].hookReason, "Pertanyaan konkret");
  assert.equal(out[0].payoff, "Solusi dua menit");
  assert.equal(out[0].standaloneWhy, "Tidak butuh video aslinya");
  assert.deepEqual(out[0].engagement, ["pertanyaan", "solusi"]);
  assert.deepEqual(out[0].weaknesses, ["terlalu singkat", "generik"]);
  assert.equal(out[0].confidence, 82);
});

test("normalizeClips clamps confidence and falls back to quality_score", () => {
  const segments = [
    { start: 0, end: 6, text: "Ternyata kopi robusta lebih kuat karena kafeinnya." },
    { start: 6, end: 12, text: "Itu sebabnya banyak orang memilihnya pagi hari." },
    { start: 20, end: 26, text: "Bagian lain tentang teh hijau dan manfaatnya." },
    { start: 26, end: 32, text: "Teh hijau punya kafein lebih sedikit." },
  ];
  const raw = JSON.stringify({
    clips: [
      {
        start: 0,
        end: 12,
        title: "Kopi",
        quality_score: 88,
        confidence: 120,
      },
      {
        start: 20,
        end: 32,
        title: "Teh",
        virality_score: 60,
        confidence: 1,
      },
    ],
  });
  const out = normalizeClips(raw, segments, 32, 2, { min: 8, max: 30 });
  const coffee = out.find((clip) => clip.title === "Kopi");
  const tea = out.find((clip) => clip.title === "Teh");
  assert.ok(coffee, "quality_score-only clip kept");
  assert.equal(coffee.confidence, 100);
  assert.ok(coffee.virality >= 75, `score ${coffee.virality}`);
  // The prompt asks for 0-100: a literal 1 is 1%, not a fraction.
  assert.equal(tea.confidence, 1);
});

test("normalizeClips keeps recommended timestamps inside the anchor", () => {
  const segments = [
    { start: 0, end: 5, text: "Pembuka santai sebelum topik." },
    { start: 10, end: 15, text: "Kenapa kebiasaan kecil sering gagal?" },
    { start: 15, end: 20, text: "Ternyata targetnya terlalu besar." },
    { start: 20, end: 25, text: "Mulai dari dua menit setiap hari." },
    { start: 40, end: 45, text: "Bagian lain yang tidak terkait." },
  ];
  const anchor = candidate(10, 25, "Kebiasaan", 70);
  const raw = JSON.stringify({
    clips: [
      {
        candidate_id: 1,
        recommended_start: 40,
        recommended_end: 46,
        title: "Kebiasaan",
        virality_score: 80,
      },
    ],
  });
  const out = normalizeClips(
    raw,
    segments,
    60,
    1,
    { min: 8, max: 30 },
    [],
    [],
    [],
    [anchor]
  );
  assert.equal(out.length, 1);
  assert.ok(out[0].start >= 10 && out[0].end <= 25, `${out[0].start}-${out[0].end}`);
});

test("normalizeClips extends a clip that ends on a setup before the payoff", () => {
  const segments = [
    { start: 0, end: 5, text: "Kenapa kopi bisa bikin ngantuk?" },
    {
      start: 5,
      end: 10,
      text: "Kafein bekerja dengan cara yang aneh pada tubuh.",
    },
    { start: 10, end: 15, text: "Hasilnya, tidur jadi lebih sulit malam itu." },
    { start: 15, end: 20, text: "Bagian lain yang tidak terkait." },
  ];
  const raw = JSON.stringify({
    clips: [{ start: 0, end: 10, title: "Kopi", virality_score: 70 }],
  });
  const out = normalizeClips(raw, segments, 20, 1, { min: 5, max: 30 });
  assert.equal(out.length, 1);
  assert.ok(out[0].end >= 15, `ended at ${out[0].end}, before the payoff`);
});

test("a strong moment near the end of a long video is not lost", () => {
  const segments = Array.from({ length: 400 }, (_, i) => ({
    start: i * 5,
    end: i * 5 + 5,
    text:
      i >= 380
        ? `Kenapa bagian ${i} ini penting? Ternyata banyak yang melewatkannya.`
        : `Bagian ${i} berisi penjelasan biasa yang cukup panjang.`,
  }));
  const raw = JSON.stringify({
    clips: [{ start: 1900, end: 1925, title: "Akhir", virality_score: 80 }],
  });
  const out = normalizeClips(raw, segments, 2000, 1, { min: 15, max: 45 });
  assert.equal(out.length, 1);
  assert.ok(out[0].start >= 1800, `start ${out[0].start}`);
  assert.ok(out[0].end <= 2000);
});

test("rankClips is deterministic for the same input", () => {
  const clips = () => [
    candidate(0, 12, "Alpha satu", 95),
    candidate(12, 24, "Alpha dua", 92),
    candidate(160, 172, "Omega", 40),
  ];
  const first = rankClips(clips(), 2, [], twoTopicSegments()).map((c) => c.title);
  const second = rankClips(clips(), 2, [], twoTopicSegments()).map((c) => c.title);
  assert.deepEqual(first, second);
});

test("normalizeClips ignores malformed or out-of-bounds model output", () => {
  const segments = [
    { start: 0, end: 5, text: "Isi segmen pertama." },
    { start: 5, end: 10, text: "Isi segmen kedua." },
  ];
  assert.deepEqual(
    normalizeClips('{"clips":[{"start":"x"}]}', segments, 10, 1, { min: 5, max: 20 }),
    []
  );
  assert.deepEqual(
    normalizeClips("no json here", segments, 10, 1, { min: 5, max: 20 }),
    []
  );
  const out = normalizeClips(
    JSON.stringify({ clips: [{ start: -5, end: 999, title: "x", virality_score: 70 }] }),
    segments,
    10,
    1,
    { min: 5, max: 20 }
  );
  assert.equal(out.length, 1);
  assert.ok(out[0].start >= 0 && out[0].end <= 10, `${out[0].start}-${out[0].end}`);
});
