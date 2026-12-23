import { test } from "node:test";
import assert from "node:assert/strict";
import worker, {
  applyEditorCut,
  padClip,
  safeHeadline,
} from "../.test-build/worker.mjs";
import {
  signSession,
  serializeCookie,
  SESSION_COOKIE,
} from "../.test-build/auth.mjs";

const RANGE = { min: 10, max: 45 };
/** Five-second lines with a half-second gap before the next one. */
const lines = (count) =>
  Array.from({ length: count }, (_, i) => ({
    start: i * 5,
    end: i * 5 + 4.5,
    text: `Kalimat nomor ${i} tentang topik${i} yang berbeda${i}.`,
  }));
const clip = (from, to, extra = {}) => ({
  start: from * 5,
  end: to * 5 + 4.5,
  title: `Klip ${from}`,
  hook: `Kalimat nomor ${from}`,
  reason: "",
  virality: 70,
  emoji: "",
  keywords: [],
  signals: [],
  origin: "ai",
  ...extra,
});

test("the editor can trim lines and gets a hook that is still spoken", () => {
  const segments = lines(20);
  const out = applyEditorCut(clip(4, 9), { from: 6, to: 8 }, segments, RANGE);
  assert.equal(out.start, 30);
  assert.equal(out.end, 44.5);
  assert.match(out.hook, /nomor [678]/);
});

test("the editor may only reach two lines outward and stays in range", () => {
  const segments = lines(30);
  const base = clip(10, 13);
  assert.equal(applyEditorCut(base, { from: 8, to: 13 }, segments, RANGE).start, 40);
  // Too far out, too short, too long, reversed, or on top of another clip.
  for (const [cut, taken] of [
    [{ from: 7, to: 13 }],
    [{ from: 10, to: 10 }],
    [{ from: 13, to: 10 }],
    [{ from: 9, to: 13 }, [{ start: 40, end: 48 }]],
  ]) {
    const out = applyEditorCut(base, cut, segments, RANGE, taken);
    assert.equal(out.start, base.start);
    assert.equal(out.end, base.end);
  }
});

test("a headline may not state a figure the clip never says", () => {
  assert.equal(safeHeadline('"Rugi 100 juta dalam sehari"', "saya rugi 100 juta"), "Rugi 100 juta dalam sehari");
  assert.equal(safeHeadline("Rugi 500 juta", "saya rugi 100 juta"), undefined);
  assert.equal(safeHeadline("x".repeat(80), ""), undefined);
  assert.equal(safeHeadline(null, ""), undefined);
});

test("padding uses the silence around a clip, never the next line", () => {
  const segments = lines(10);
  const out = padClip(clip(2, 5), segments, 100);
  assert.equal(out.start, 9.9);
  assert.equal(out.end, 29.85);
  const tight = segments.map((s) => ({ ...s, end: s.start + 5 }));
  const same = padClip({ ...clip(2, 5), end: 30 }, tight, 100);
  assert.equal(same.start, 10);
  assert.equal(same.end, 30);
});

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

test("a shortlist is judged and only the best clips are returned", async () => {
  const segments = Array.from({ length: 120 }, (_, i) => ({
    start: i * 5,
    end: i * 5 + 4.5,
    text: `Baris ${i} kata${i}a kata${i}b kata${i}c kata${i}d kata${i}e.`,
  }));
  let asked = 0;
  let reviewed = 0;
  const run = async (_model, options) => {
    const system = options.messages[0].content;
    const user = options.messages[1].content;
    if (!system.includes("final quality gate")) {
      asked = Number(/Pick up to (\d+)/.exec(user)[1]);
      return {
        response: JSON.stringify({
          clips: Array.from({ length: asked }, (_, i) => ({
            start: i * 60,
            end: i * 60 + 24.5,
            title: `Momen ${i} unik${i}`,
            hook: `Baris ${i * 12}`,
            reason: "",
            virality_score: 90 - i,
            emoji: "",
            keywords: [],
          })),
        }),
      };
    }
    const found = [...user.matchAll(/^CLIP i=(\d+) from=(\d+) to=(\d+)/gm)].map((m) =>
      m.slice(1).map(Number)
    );
    reviewed += found.length;
    return {
      response: JSON.stringify({
        // The discovery favourites are judged worst.
        clips: found.map(([i, from, to]) => ({
          i,
          keep: true,
          score: Math.min(100, 20 + from),
          from,
          to: to - 1,
          headline: `Judul layar baris ${from}`,
        })),
      }),
    };
  };
  const token = await signSession(
    { sub: "u", email: "u@example.com", name: "U", picture: "" },
    "test-secret",
    Math.floor(Date.now() / 1000)
  );
  const res = await worker.fetch(
    new Request("https://x.test/api/highlights", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: serializeCookie(SESSION_COOKIE, token, 3600),
      },
      body: JSON.stringify({ duration: 600, segments, count: 3 }),
    }),
    { AI: { run }, DB, SESSION_SECRET: "test-secret" },
    {}
  );
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  assert.ok(asked > 3, `asked for ${asked}`);
  assert.ok(reviewed > 3, `reviewed ${reviewed}`);
  assert.equal(data.clips.length, 3);
  assert.equal(data.qc, "applied");
  assert.ok(data.clips.every((c) => c.start >= 100), JSON.stringify(data.clips.map((c) => c.start)));
  assert.ok(data.clips.every((c) => /^Judul layar baris/.test(c.headline)));
});
