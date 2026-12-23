import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../.test-build/worker.mjs";
import {
  signSession,
  serializeCookie,
  SESSION_COOKIE,
} from "../.test-build/auth.mjs";

const SECRET = "test-secret";

const DB = {
  prepare(sql) {
    const stmt = {
      bind: () => stmt,
      async first() {
        if (sql.includes("FROM token_usage")) return { tokens_used: 0, requests: 0 };
        if (sql.includes("FROM users")) {
          return { plan: "ultra", session_version: 0, role: "user" };
        }
        return null;
      },
      run: async () => ({ success: true }),
      all: async () => ({ results: [] }),
    };
    return stmt;
  },
};

const WORDS =
  "kenapa rahasia modal bisnis pertama gagal karena saya salah hitung uang pelanggan akhirnya untung besar setelah berani mengubah harga produk toko kecil di kampung".split(" ");

/** One five-second line per entry, with its own words and optional padding. */
function makeSegments(lines, charsPerLine = 60) {
  return Array.from({ length: lines }, (_, i) => {
    let text = `Bagian ${i}`;
    for (let w = 0; text.length < charsPerLine; w++) {
      text += ` ${WORDS[(i + w) % WORDS.length]}${i}x${w}`;
    }
    return { start: i * 5, end: i * 5 + 5, text: `${text}.` };
  });
}

/** Reads the transcript lines and the clip budget out of a prompt. */
function parsePrompt(options) {
  const user = options.messages.find((m) => m.role === "user").content;
  const lines = [...user.matchAll(/^(\d+\.\d)-(\d+\.\d) \| /gm)].map((m) => [
    Number(m[1]),
    Number(m[2]),
  ]);
  const wanted = Number(/Pick up to (\d+)/.exec(user)?.[1] ?? 0);
  const blocked = [
    ...(/existing time ranges: ([^.]*(?:\.\d[^.]*)*)\. /.exec(
      options.messages[0].content
    )?.[1] ?? "").matchAll(/([\d.]+)-([\d.]+)s/g),
  ].map((m) => [Number(m[1]), Number(m[2])]);
  return { lines, wanted, blocked };
}

const isQualityPass = (options) =>
  options.messages[0].content.includes("final quality gate");

/** A model that returns the clips asked for, avoiding the blocked ranges. */
function answer(options) {
  const { lines, wanted, blocked } = parsePrompt(options);
  const clips = [];
  for (let i = 0; i + 5 < lines.length && clips.length < wanted; i += 6) {
    const start = lines[i][0];
    const end = lines[i + 5][1];
    if (blocked.some(([a, b]) => start < b && end > a)) continue;
    clips.push({
      start,
      end,
      title: `Momen ${start}`,
      hook: `Pembuka ${start}`,
      reason: "kuat",
      virality_score: 80,
      emoji: "🔥",
      keywords: [],
    });
  }
  return { response: JSON.stringify({ clips }) };
}

async function highlights(run, { segments, count }) {
  const token = await signSession(
    { sub: "u", email: "u@example.com", name: "U", picture: "" },
    SECRET,
    Math.floor(Date.now() / 1000)
  );
  const res = await worker.fetch(
    new Request("https://studio.test/api/highlights", {
      method: "POST",
      headers: {
        cookie: serializeCookie(SESSION_COOKIE, token, { maxAgeSeconds: 3600 }),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        duration: segments.at(-1).end,
        segments,
        count,
      }),
    }),
    { SESSION_SECRET: SECRET, DB, AI: { run } },
    {}
  );
  return { status: res.status, data: await res.json() };
}

test("25 clips from one short transcript run in several AI batches", async () => {
  const asked = [];
  const { status, data } = await highlights(
    async (_model, options) => {
      if (isQualityPass(options)) return { response: "" };
      asked.push(parsePrompt(options));
      return answer(options);
    },
    { segments: makeSegments(300), count: 25 }
  );
  assert.equal(status, 200);
  assert.equal(data.discovery.windowsTotal, 1);
  assert.ok(asked.length >= 3, `only ${asked.length} AI batches`);
  assert.ok(asked.length <= 4);
  assert.equal(asked[0].blocked.length, 0);
  assert.ok(asked[1].blocked.length > 0, "later batches avoid earlier picks");
  assert.equal(data.discovery.windowsAnalyzed, 1);
  assert.equal(data.discovery.windowsFailed, 0);
  const fromAi = data.clips.filter((clip) => clip.origin !== "heuristic");
  assert.ok(fromAi.length > 8, `only ${fromAi.length} AI clips`);
});

test("5 clips from one transcript still use a single batch", async () => {
  let calls = 0;
  const { status } = await highlights(
    async (_model, options) => {
      if (isQualityPass(options)) return { response: "" };
      calls += 1;
      return answer(options);
    },
    { segments: makeSegments(300), count: 5 }
  );
  assert.equal(status, 200);
  assert.equal(calls, 1);
});

test("a long video analyses its windows at the same time, up to four", async () => {
  let running = 0;
  let peak = 0;
  const { status, data } = await highlights(
    async (_model, options) => {
      if (isQualityPass(options)) return { response: "" };
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 20));
      running -= 1;
      return answer(options);
    },
    { segments: makeSegments(900, 300), count: 10 }
  );
  assert.equal(status, 200);
  assert.ok(data.discovery.windowsSelected >= 5);
  assert.equal(peak, 4);
  assert.equal(data.discovery.windowsAnalyzed, data.discovery.windowsSelected);
});

test("one failed window does not lose the others", async () => {
  const { status, data } = await highlights(
    async (_model, options) => {
      if (isQualityPass(options)) return { response: "" };
      if (parsePrompt(options).lines[0][0] === 0) throw new Error("boom");
      return answer(options);
    },
    { segments: makeSegments(900, 300), count: 10 }
  );
  assert.equal(status, 200);
  assert.equal(data.discovery.windowsFailed, 1);
  assert.equal(
    data.discovery.windowsAnalyzed,
    data.discovery.windowsSelected - 1
  );
});

test("an AI outage stops early instead of trying every window", async () => {
  const windowsTried = new Set();
  const { status, data } = await highlights(
    async (_model, options) => {
      windowsTried.add(parsePrompt(options).lines[0][0]);
      throw new Error("service down");
    },
    { segments: makeSegments(1400, 300), count: 10 }
  );
  assert.equal(status, 502);
  assert.equal(data.discovery.windowsSelected, 8);
  assert.ok(windowsTried.size <= 5, `${windowsTried.size} windows were tried`);
  assert.match(data.detail, /service down/);
});

test("signal-based extras never push out a clip the model picked", async () => {
  // Every six lines repeat, so the extras retell the model's own moment.
  const lines = [
    "Kenapa bisnis pertama saya gagal total?",
    "Ternyata saya salah menghitung modal sejak awal.",
    "Saya kehilangan 50 juta rupiah dalam tiga bulan.",
    "Akhirnya saya mengubah harga dan toko langsung untung.",
    "Jangan pernah campur uang pribadi dengan uang usaha.",
    "Pelanggan tidak membeli produk, tetapi membeli kepercayaan.",
  ];
  const segments = Array.from({ length: 17 }, (_, i) => ({
    start: i * 3.5,
    end: i * 3.5 + 3,
    text: lines[i % lines.length],
  }));
  const run = async (_model, options) =>
    isQualityPass(options)
      ? { response: "{}" }
      : {
          response: JSON.stringify({
            clips: [
              {
                start: segments[0].start,
                end: segments[7].end,
                title: "Modal",
                hook: lines[0],
                reason: "kuat",
                virality_score: 88,
                emoji: "🔥",
                keywords: ["modal"],
              },
            ],
          }),
        };
  const { status, data } = await highlights(run, { segments, count: 5 });
  assert.equal(status, 200);
  assert.ok(data.clips.some((clip) => clip.origin === "ai"));
});
