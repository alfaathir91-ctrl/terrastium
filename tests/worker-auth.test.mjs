import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { tokenLimitFor } from "../.test-build/worker.mjs";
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

function fakeDb() {
  const attempts = new Map();
  return {
    attempts,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) {
          args = a;
          return stmt;
        },
        async first() {
          if (sql.includes("auth_attempts")) {
            const row = attempts.get(args[0]);
            return row ? { n: row.n, w: row.w } : null;
          }
          return null;
        },
        async run() {
          if (sql.includes("INSERT INTO auth_attempts")) {
            attempts.set(args[0], { n: args[1], w: args[2] });
          }
          return { success: true };
        },
        async all() {
          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

test("login attempts are rate limited after 10 tries per email", async () => {
  const env = { ...makeEnv(), DB: fakeDb() };
  const key = Buffer.from("x".repeat(32)).toString("base64");
  const statuses = [];
  let lastBody = null;
  for (let i = 0; i < 11; i++) {
    const res = await call("/api/auth/login", {
      env,
      method: "POST",
      body: { email: "victim@example.com", key },
    });
    statuses.push(res.status);
    lastBody = JSON.parse(res.text);
  }
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.equal(statuses[10], 429);
  assert.equal(lastBody.error, "rate_limited");

  // A different email is not affected by the first email's limit.
  const other = await call("/api/auth/login", {
    env,
    method: "POST",
    body: { email: "other@example.com", key },
  });
  assert.equal(other.status, 401);
});

function fakeTokenDb({
  plan = "free",
  tokensUsed = 0,
  sessionVersion = 0,
  role = "user",
  users = [],
  existingUser = null,
  missingUser = false,
} = {}) {
  return {
    prepare(sql) {
      const stmt = {
        bind() {
          return stmt;
        },
        async first() {
          if (sql.includes("FROM token_usage")) {
            return { tokens_used: tokensUsed, requests: 1 };
          }
          if (sql.includes("FROM users")) {
            if (sql.includes("WHERE email")) return existingUser;
            if (missingUser) return null;
            return { plan, session_version: sessionVersion, role };
          }
          return null;
        },
        async run() {
          return { success: true };
        },
        async all() {
          if (sql.includes("FROM users")) return { results: users };
          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

test("quota reports per-plan daily token balances", async () => {
  const cookie = await sessionCookie();
  const ultra = await call("/api/quota", {
    cookie,
    env: { ...makeEnv(), DB: fakeTokenDb({ plan: "ultra", tokensUsed: 40 }) },
  });
  assert.equal(ultra.status, 200);
  const ultraBody = JSON.parse(ultra.text);
  assert.equal(ultraBody.plan, "ultra");
  assert.equal(ultraBody.tokens_limit, 500);
  // Tokens are unlimited for now (UNLIMITED_TOKENS in the worker): the
  // configured plan limit is reported as remaining and usage is still
  // recorded. When the cap is turned back on, remaining becomes 460 here.
  assert.equal(ultraBody.unlimited, true);
  assert.equal(ultraBody.tokens_used, 40);
  assert.equal(ultraBody.tokens_remaining, 500);

  const free = await call("/api/quota", {
    cookie,
    env: { ...makeEnv(), DB: fakeTokenDb({ plan: "free", tokensUsed: 0 }) },
  });
  const freeBody = JSON.parse(free.text);
  assert.equal(freeBody.plan, "free");
  assert.equal(freeBody.tokens_limit, 150);
  assert.equal(freeBody.unlimited, true);
  assert.equal(freeBody.tokens_remaining, 150);
});

test("admin endpoints require the admin role", async () => {
  const cookie = await sessionCookie();
  assert.equal((await call("/api/admin/users")).status, 401);

  const forbidden = await call("/api/admin/users", {
    cookie,
    env: { ...makeEnv(), DB: fakeTokenDb({ role: "user" }) },
  });
  assert.equal(forbidden.status, 403);

  const admin = await call("/api/admin/users", {
    cookie,
    env: {
      ...makeEnv(),
      DB: fakeTokenDb({
        role: "admin",
        users: [{ email: "owner@example.com", plan: "ultra", role: "admin" }],
      }),
    },
  });
  assert.equal(admin.status, 200);
  assert.equal(JSON.parse(admin.text).users.length, 1);

  const planUpdate = await call("/api/admin/plan", {
    cookie,
    env: { ...makeEnv(), DB: fakeTokenDb({ role: "admin" }) },
    method: "POST",
    body: { email: "someone@example.com", plan: "ultra" },
  });
  // Fake DB has no such user row, so the API reports not_found, not 403.
  assert.equal(planUpdate.status, 404);
});

test("admin plan update validates input and updates an existing user", async () => {
  const cookie = await sessionCookie();

  const invalid = await call("/api/admin/plan", {
    cookie,
    env: { ...makeEnv(), DB: fakeTokenDb({ role: "admin" }) },
    method: "POST",
    body: { email: "someone@example.com", plan: "gold" },
  });
  assert.equal(invalid.status, 400);

  const updated = await call("/api/admin/plan", {
    cookie,
    env: {
      ...makeEnv(),
      DB: fakeTokenDb({
        role: "admin",
        existingUser: { sub: "local:target", email: "target@example.com" },
      }),
    },
    method: "POST",
    body: { email: "target@example.com", plan: "ultra" },
  });
  assert.equal(updated.status, 200);
  assert.deepEqual(JSON.parse(updated.text), {
    ok: true,
    email: "target@example.com",
    plan: "ultra",
  });
});

test("sessions for deleted accounts are rejected", async () => {
  const res = await call("/api/quota", {
    cookie: await sessionCookie(),
    env: { ...makeEnv(), DB: fakeTokenDb({ missingUser: true }) },
  });
  assert.equal(res.status, 401);
});

test("a session signed before logout is rejected after the version bumps", async () => {
  const cookie = await sessionCookie();
  const stale = await call("/api/quota", {
    cookie,
    env: { ...makeEnv(), DB: fakeTokenDb({ sessionVersion: 1 }) },
  });
  assert.equal(stale.status, 401);

  const current = await call("/api/quota", {
    cookie,
    env: { ...makeEnv(), DB: fakeTokenDb({ sessionVersion: 0 }) },
  });
  assert.equal(current.status, 200);
});

test("token limits: unlimited now, caps still defined for later", () => {
  // One switch flips the whole economy back; both modes are tested here so
  // turning the cap on later is a config change, not a rewrite.
  assert.equal(tokenLimitFor("free", true), Infinity);
  assert.equal(tokenLimitFor("ultra", true), Infinity);
  assert.equal(tokenLimitFor("free", false), 150);
  assert.equal(tokenLimitFor("ultra", false), 500);
});

test("transcribe is never quota-blocked while tokens are unlimited", async () => {
  const env = {
    ...makeEnv(),
    DB: fakeTokenDb({ plan: "ultra", tokensUsed: 490 }),
    AI: {},
  };
  const res = await worker.fetch(
    new Request("https://studio.test/api/transcribe?duration=300", {
      method: "POST",
      headers: {
        cookie: await sessionCookie(),
        "content-type": "application/octet-stream",
      },
      body: new Uint8Array([1, 2, 3]),
    }),
    env,
    {}
  );
  // With the cap off, the 429 quota gate must not fire (the AI stub then
  // fails downstream, which is fine for this assertion).
  assert.notEqual(res.status, 429);
});
