import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { isAiAllocationError, tokenLimitFor } from "../.test-build/worker.mjs";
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
  assert.equal(ultraBody.unlimited, false);
  assert.equal(ultraBody.tokens_used, 40);
  assert.equal(ultraBody.tokens_remaining, 460);

  const free = await call("/api/quota", {
    cookie,
    env: { ...makeEnv(), DB: fakeTokenDb({ plan: "free", tokensUsed: 0 }) },
  });
  const freeBody = JSON.parse(free.text);
  assert.equal(freeBody.plan, "free");
  assert.equal(freeBody.tokens_limit, 250);
  assert.equal(freeBody.unlimited, false);
  assert.equal(freeBody.tokens_remaining, 250);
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

test("token limits are enforced by default", () => {
  assert.equal(tokenLimitFor("free"), 250);
  assert.equal(tokenLimitFor("ultra"), 500);
  assert.equal(tokenLimitFor("free", true), Infinity);
  assert.equal(tokenLimitFor("ultra", true), Infinity);
  assert.equal(tokenLimitFor("free", false), 250);
  assert.equal(tokenLimitFor("ultra", false), 500);
});

async function transcribeWith(env) {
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
  return { status: res.status, body: await res.json() };
}

test("transcribe stops before the AI runs once the balance cannot pay", async () => {
  let aiCalls = 0;
  const AI = {
    run: async () => {
      aiCalls += 1;
      return { text: "hi", segments: [] };
    },
  };
  // 300 seconds cost 30 tokens; 490 of 500 are gone.
  const blocked = await transcribeWith({
    ...makeEnv(),
    DB: fakeTokenDb({ plan: "ultra", tokensUsed: 490 }),
    AI,
  });
  assert.equal(blocked.status, 429);
  assert.equal(aiCalls, 0);

  const allowed = await transcribeWith({
    ...makeEnv(),
    DB: fakeTokenDb({ plan: "ultra", tokensUsed: 470 }),
    AI,
  });
  assert.equal(allowed.status, 200);
  assert.equal(aiCalls, 1);
});

test("the owner (admin) has no daily limit, everyone else keeps one", async () => {
  const AI = { run: async () => ({ text: "hi", segments: [] }) };
  const spent = (role) => ({
    ...makeEnv(),
    DB: fakeTokenDb({ plan: "free", role, tokensUsed: 9000 }),
    AI,
  });
  const res = await call("/api/quota", {
    cookie: await sessionCookie(),
    env: spent("admin"),
  });
  const quota = JSON.parse(res.text);
  assert.equal(quota.unlimited, true);
  assert.equal(quota.tokens_used, 9000);
  assert.ok(quota.tokens_remaining > 0);
  assert.equal((await transcribeWith(spent("admin"))).status, 200);
  assert.equal((await transcribeWith(spent("user"))).status, 429);
});

test("a spent free AI allocation is reported as such", async () => {
  assert.equal(isAiAllocationError("AiError: 3036: Account limited"), true);
  assert.equal(isAiAllocationError("5007: No such model"), false);
  const res = await transcribeWith({
    ...makeEnv(),
    DB: fakeTokenDb({ plan: "ultra" }),
    AI: {
      run: async () => {
        throw new Error(
          "you have used up your daily free allocation of 10,000 neurons"
        );
      },
    },
  });
  assert.equal(res.status, 503);
  assert.equal(res.body.code, "AI_DAILY_LIMIT");
});

// A users table with real rows, so registration rules are tested end to end.
function accountDb(rows = [], { failCount = false } = {}) {
  return {
    rows,
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) {
          args = a;
          return stmt;
        },
        async first() {
          if (sql.includes("COUNT(*)")) {
            if (failCount) throw new Error("D1 down");
            return { total: rows.length };
          }
          const column = /FROM users WHERE (\w+) = \?/.exec(sql)?.[1];
          return column ? rows.find((r) => r[column] === args[0]) || null : null;
        },
        async run() {
          if (sql.startsWith("INSERT INTO users")) {
            const names = /\(([^)]+)\) VALUES/.exec(sql)[1].split(", ");
            rows.push(Object.fromEntries(names.map((n, k) => [n, args[k]])));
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

const KEY = Buffer.from("x".repeat(32)).toString("base64");
const register = (env, name) =>
  call("/api/auth/register", {
    env,
    method: "POST",
    body: { email: `${name}@example.com`, username: name, key: KEY },
  });

test("registration is closed once an account exists; that account still signs in", async () => {
  const env = { ...makeEnv(), DB: accountDb() };
  assert.equal(JSON.parse((await call("/api/auth/me", { env })).text).signups, true);
  assert.equal((await register(env, "owner")).status, 200);

  const stranger = await register(env, "stranger");
  assert.equal(stranger.status, 403);
  assert.equal(JSON.parse(stranger.text).error, "signup_closed");
  assert.equal(env.DB.rows.length, 1);
  assert.equal(JSON.parse((await call("/api/auth/me", { env })).text).signups, false);

  const login = await call("/api/auth/login", {
    env,
    method: "POST",
    body: { email: "owner@example.com", key: KEY },
  });
  assert.equal(login.status, 200);
  assert.ok(login.headers.get("set-cookie").includes(SESSION_COOKIE));
});

test("registration stays closed when accounts cannot be counted, and reopens by variable", async () => {
  const down = { ...makeEnv(), DB: accountDb([], { failCount: true }) };
  assert.equal((await register(down, "someone")).status, 403);

  const open = {
    ...makeEnv(),
    SIGNUPS_OPEN: "true",
    DB: accountDb([{ sub: "local:1", email: "a@example.com", username: "a" }]),
  };
  assert.equal((await register(open, "second")).status, 200);
});

test("Google sign-in lets known accounts in and turns new ones away", async () => {
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"]
  );
  const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1" };
  const b64 = (value) => Buffer.from(value).toString("base64url");
  const idToken = async (sub) => {
    const head = b64(JSON.stringify({ alg: "RS256", kid: "k1" }));
    const claims = b64(
      JSON.stringify({
        iss: "https://accounts.google.com",
        aud: "client",
        exp: Math.floor(Date.now() / 1000) + 600,
        nonce: "n",
        sub,
        email: `${sub}@example.com`,
        name: sub,
      })
    );
    const sig = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      privateKey,
      Buffer.from(`${head}.${claims}`)
    );
    return `${head}.${claims}.${b64(Buffer.from(sig))}`;
  };
  const env = {
    ...makeEnv(),
    GOOGLE_CLIENT_ID: "client",
    GOOGLE_CLIENT_SECRET: "test",
    DB: accountDb([
      { sub: "owner", email: "owner@example.com", username: "owner" },
    ]),
  };
  const realFetch = globalThis.fetch;
  const signIn = async (sub) => {
    const token = await idToken(sub);
    globalThis.fetch = async (input) =>
      String(input).includes("/token")
        ? Response.json({ id_token: token })
        : Response.json({ keys: [jwk] });
    try {
      return await call("/api/auth/callback?code=c&state=s", {
        env,
        cookie: "terrastium_oauth_state=s.n",
      });
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  const owner = await signIn("owner");
  assert.equal(owner.headers.get("location"), "/dashboard");
  assert.ok(owner.headers.get("set-cookie").includes(SESSION_COOKIE));

  const stranger = await signIn("stranger");
  assert.equal(stranger.headers.get("location"), "/login?error=signup_closed");
  assert.equal(env.DB.rows.some((row) => row.sub === "stranger"), false);
});
