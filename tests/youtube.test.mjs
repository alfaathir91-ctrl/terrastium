import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isYouTubeHost,
  parseImportUrl,
  parseIsoDuration,
} from "../.test-build/youtube.mjs";

const ID = "dQw4w9WgXcQ";

test("accepts youtube.com/watch with v", () => {
  const result = parseImportUrl(`https://www.youtube.com/watch?v=${ID}`);
  assert.equal(result.ok, true);
  assert.equal(result.target.provider, "youtube");
  assert.equal(result.target.videoId, ID);
  assert.equal(result.target.format, "watch");
});

test("accepts youtube.com/watch with other params before v", () => {
  const result = parseImportUrl(
    `https://youtube.com/watch?feature=share&v=${ID}&t=10`
  );
  assert.equal(result.ok, true);
  assert.equal(result.target.videoId, ID);
});

test("accepts youtu.be short links", () => {
  const result = parseImportUrl(`https://youtu.be/${ID}?t=5`);
  assert.equal(result.ok, true);
  assert.equal(result.target.format, "short");
  assert.equal(result.target.videoId, ID);
});

test("accepts youtube.com/shorts", () => {
  const result = parseImportUrl(`https://www.youtube.com/shorts/${ID}`);
  assert.equal(result.ok, true);
  assert.equal(result.target.format, "shorts");
  assert.equal(result.target.videoId, ID);
});

test("accepts live, embed, v, and /watch/ID share links", () => {
  const links = [
    `https://www.youtube.com/live/${ID}?si=share`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube.com/v/${ID}`,
    `https://www.youtube.com/watch/${ID}`,
  ];
  for (const link of links) {
    const result = parseImportUrl(link);
    assert.equal(result.ok, true, link);
    assert.equal(result.target.videoId, ID, link);
  }
});

test("accepts mobile and music hosts", () => {
  for (const host of ["m.youtube.com", "music.youtube.com"]) {
    const result = parseImportUrl(`https://${host}/watch?v=${ID}`);
    assert.equal(result.ok, true, host);
    assert.equal(result.target.videoId, ID);
  }
});

test("normalizes a bare domain without a scheme", () => {
  const result = parseImportUrl(`youtube.com/watch?v=${ID}`);
  assert.equal(result.ok, true);
  assert.equal(result.target.videoId, ID);
});

test("rejects empty and malformed input", () => {
  assert.deepEqual(parseImportUrl("   "), { ok: false, code: "EMPTY_INPUT" });
  assert.deepEqual(parseImportUrl("not a url"), { ok: false, code: "INVALID_URL" });
  assert.deepEqual(parseImportUrl("ftp://youtube.com/watch?v=" + ID), {
    ok: false,
    code: "INVALID_URL",
  });
});

test("rejects missing or malformed video IDs", () => {
  assert.deepEqual(parseImportUrl("https://www.youtube.com/watch"), {
    ok: false,
    code: "INVALID_VIDEO_ID",
  });
  assert.deepEqual(parseImportUrl("https://www.youtube.com/watch?v=short"), {
    ok: false,
    code: "INVALID_VIDEO_ID",
  });
  assert.deepEqual(parseImportUrl("https://www.youtube.com/watch?v=abc!defghi"), {
    ok: false,
    code: "INVALID_VIDEO_ID",
  });
});

test("rejects unsupported YouTube paths with a clear code", () => {
  // embed/live/watch-ID are accepted (see above); these are not videos.
  for (const path of ["clip", "channel", "playlist", "results"]) {
    const result = parseImportUrl(`https://www.youtube.com/${path}/${ID}`);
    assert.deepEqual(result, { ok: false, code: "UNSUPPORTED_YOUTUBE_URL" }, path);
  }
});

test("rejects unsupported providers", () => {
  for (const url of [
    "https://vimeo.com/123456789",
    "https://www.tiktok.com/@user/video/123",
    "https://twitch.tv/clip/name",
  ]) {
    assert.deepEqual(parseImportUrl(url), {
      ok: false,
      code: "UNSUPPORTED_PROVIDER",
    }, url);
  }
});

test("accepts direct public media URLs", () => {
  const result = parseImportUrl("https://cdn.example.com/clip.mp4?token=1");
  assert.equal(result.ok, true);
  assert.equal(result.target.provider, "direct");
});

test("rejects a direct media URL hosted on YouTube", () => {
  const result = parseImportUrl(`https://www.youtube.com/media/${ID}.mp4`);
  assert.equal(result.ok, false);
});

test("detects YouTube hosts for SSRF protection", () => {
  assert.equal(isYouTubeHost("www.youtube.com"), true);
  assert.equal(isYouTubeHost("m.youtube.com"), true);
  assert.equal(isYouTubeHost("youtu.be"), true);
  assert.equal(isYouTubeHost("evil-youtube.com"), false);
  assert.equal(isYouTubeHost("example.com"), false);
});

test("parses ISO 8601 durations", () => {
  assert.equal(parseIsoDuration("PT19S"), 19);
  assert.equal(parseIsoDuration("PT1M30S"), 90);
  assert.equal(parseIsoDuration("PT1H2M3S"), 3723);
  assert.equal(parseIsoDuration("PT4M"), 240);
  assert.equal(parseIsoDuration("nonsense"), 0);
});
