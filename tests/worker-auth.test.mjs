import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../.test-build/worker.mjs";
import {
  signSession,
  serializeCookie,
  SESSION_COOKIE,
} from "../.test-build/auth.mjs";

const SECRET = "test-secret";
const user = {
  sub: "session-user",
  email: "user@example.com",
  name: "Session User",
  picture: "",
};

// No DB/AI needed: these requests must be rejected at the auth gate before
// any binding is touched. A valid session must get past that gate.
function makeEnv(secret = SECRET) {
  return {
    SESSION_SECRET: secret,
    DB: null,
    AI: null,
    ASSETS: { fetch: async () => new Response("asset") },
  };
}

async function sessionCookie() {
  const token = await signSession(user, SECRET, Math.floor(Date.now() / 1000));
  return serializeCookie(SESSION_COOKIE, token, { maxAgeSeconds: 3600 });
}

async function call(path, { cookie, env = makeEnv(), method = "GET", body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await worker.fetch(
    new Request(`https://studio.test${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    {}
  );
  return { status: res.status, text: await res.text(), headers: res.headers };
}

const STUDIO_ENDPOINTS = [
  "/api/quota",
  "/api/health",
  "/api/db",
  "/api/proxy-media?url=https%3A%2F%2Fexample.com%2Fclip.mp4",
  "/api/youtube/metadata?url=https%3A%2F%2Fyoutu.be%2Fabcdefghijk",
  "/api/youtube/transcript?url=https%3A%2F%2Fyoutu.be%2Fabcdefghijk",
  "/api/youtube/streams?url=https%3A%2F%2Fyoutu.be%2Fabcdefghijk",
  "/api/yt-media?videoId=abcdefghijk&itag=140",
  "/api/transcribe?duration=10",
  "/api/highlights",
];

test("every studio API rejects anonymous requests", async () => {
  for (const path of STUDIO_ENDPOINTS) {
    const res = await call(path);
    assert.equal(res.status, 401, `${path} should be gated`);
    assert.deepEqual(JSON.parse(res.text), { error: "unauthorized" });
  }
});

test("a valid session gets past the gate (no 401)", async () => {
  const cookie = await sessionCookie();
  // An unsupported method stops at the method check, so this proves the
  // session passed the gate without calling AI, D1 or any upstream resolver.
  for (const path of STUDIO_ENDPOINTS) {
    const res = await call(path, { cookie, method: "PATCH" });
    assert.notEqual(res.status, 401, `${path} accepted the session`);
  }
});

test("invalid, tampered and secret-less sessions are rejected", async () => {
  const cookie = await sessionCookie();
  const [pair] = cookie.split(";");
  const tampered = `${pair}tampered`;

  assert.equal((await call("/api/quota", { cookie: tampered })).status, 401);
  assert.equal(
    (await call("/api/quota", { cookie, env: makeEnv("other-secret") })).status,
    401
  );
  // No server secret means fail closed, even with a well-formed cookie.
  assert.equal(
    (await call("/api/quota", { cookie, env: makeEnv("") })).status,
    401
  );
});

test("auth status endpoint stays public and reflects the session", async () => {
  const anon = await call("/api/auth/me");
  assert.equal(anon.status, 200);
  assert.equal(JSON.parse(anon.text).authenticated, false);

  const authed = await call("/api/auth/me", { cookie: await sessionCookie() });
  assert.equal(authed.status, 200);
  assert.equal(JSON.parse(authed.text).authenticated, true);
});

test("API responses and preflight do not allow cross-origin access", async () => {
  const res = await call("/api/auth/me");
  assert.equal(res.headers.get("access-control-allow-origin"), null);

  const preflight = await worker.fetch(
    new Request("https://studio.test/api/quota", { method: "OPTIONS" }),
    makeEnv(),
    {}
  );
  assert.equal(preflight.headers.get("access-control-allow-origin"), null);
});

test("logout clears the session cookie", async () => {
  const res = await call("/api/auth/logout", {
    cookie: await sessionCookie(),
    method: "POST",
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers.get("set-cookie") || "";
  assert.ok(setCookie.includes(`${SESSION_COOKIE}=`));
  assert.ok(setCookie.includes("Max-Age=0"));
});

test("health endpoint exposes no deployment details", async () => {
  const res = await call("/api/health", { cookie: await sessionCookie() });
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(res.text)).sort(), [
    "status",
    "timestamp",
  ]);
});
