import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildGoogleAuthorizeUrl,
  clearCookie,
  constantTimeEqual,
  createOAuthState,
  hashClientKey,
  isValidClientKey,
  isValidEmail,
  isValidUsername,
  normalizeEmail,
  normalizeUsername,
  parseCookie,
  serializeCookie,
  signSession,
  usernameFromEmail,
  verifyGoogleIdToken,
  verifySession,
  SESSION_MAX_AGE_SECONDS,
} from "../.test-build/auth.mjs";
import { deriveClientKey } from "../.test-build/clientAuth.mjs";

const user = {
  sub: "1234567890",
  email: "user@example.com",
  name: "Test User",
  picture: "https://example.com/p.jpg",
};

test("session sign/verify roundtrip", async () => {
  const token = await signSession(user, "test-secret", 1000);
  const out = await verifySession(token, "test-secret", 1000);
  assert.deepEqual(out, user);
});

test("session carries the session version when one is set", async () => {
  const withVersion = await signSession(user, "test-secret", 1000, 3);
  const out = await verifySession(withVersion, "test-secret", 1000);
  assert.deepEqual(out, { ...user, sv: 3 });
  // Version 0 stays implicit so default sessions keep their exact shape.
  const plain = await signSession(user, "test-secret", 1000, 0);
  assert.deepEqual(await verifySession(plain, "test-secret", 1000), user);
});

test("session rejects tampering, wrong secret, and expiry", async () => {
  const token = await signSession(user, "test-secret", 1000);
  const [payload, sig] = token.split(".");
  assert.equal(await verifySession(token, "other-secret", 1000), null);
  assert.equal(await verifySession(`${payload}x.${sig}`, "test-secret", 1000), null);
  assert.equal(await verifySession(`x${payload}.${sig}`, "test-secret", 1000), null);
  assert.equal(await verifySession("not-a-token", "test-secret", 1000), null);
  assert.equal(await verifySession(null, "test-secret", 1000), null);
  const expiredAt = 1000 + SESSION_MAX_AGE_SECONDS + 1;
  assert.equal(await verifySession(token, "test-secret", expiredAt), null);
});

test("authorize URL carries required OAuth params", () => {
  const { state, nonce } = createOAuthState();
  assert.ok(state.length >= 32 && nonce.length >= 24);
  const url = new URL(
    buildGoogleAuthorizeUrl({
      clientId: "client-123",
      redirectUri: "https://app.example.com/api/auth/callback",
      state,
      nonce,
    })
  );
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("client_id"), "client-123");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.equal(url.searchParams.get("state"), state);
  assert.equal(url.searchParams.get("nonce"), nonce);
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "https://app.example.com/api/auth/callback"
  );
});

test("cookie serialize/parse roundtrip and clear", () => {
  const cookie = serializeCookie("sess", "a b", {
    maxAgeSeconds: 60,
    path: "/api/auth",
    secure: true,
  });
  assert.ok(cookie.includes("HttpOnly"));
  assert.ok(cookie.includes("SameSite=Lax"));
  assert.ok(cookie.includes("Secure"));
  assert.ok(cookie.includes("Path=/api/auth"));
  assert.equal(parseCookie(`other=1; sess=a%20b; x=y`, "sess"), "a b");
  assert.equal(parseCookie(null, "sess"), null);
  assert.equal(parseCookie("other=1", "sess"), null);
  assert.ok(clearCookie("sess").includes("Max-Age=0"));
});

async function makeIdToken(claims, header = {}) {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwk.kid = "test-key";
  jwk.alg = "RS256";
  const b64u = (bytes) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  const enc = (obj) => b64u(new TextEncoder().encode(JSON.stringify(obj)));
  const head = enc({ alg: "RS256", kid: "test-key", typ: "JWT", ...header });
  const body = enc(claims);
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    pair.privateKey,
    new TextEncoder().encode(`${head}.${body}`)
  );
  return { token: `${head}.${body}.${b64u(sig)}`, jwks: { keys: [jwk] } };
}

const baseClaims = {
  iss: "https://accounts.google.com",
  aud: "client-123",
  sub: "user-42",
  email: "a@b.co",
  name: "A B",
  picture: "https://x/p.jpg",
  exp: 2000,
  nonce: "nonce-1",
};

test("verifyGoogleIdToken accepts a valid token", async () => {
  const { token, jwks } = await makeIdToken(baseClaims);
  const user = await verifyGoogleIdToken(token, {
    clientId: "client-123",
    nonce: "nonce-1",
    nowSeconds: 1000,
    jwks,
  });
  assert.deepEqual(user, {
    sub: "user-42",
    email: "a@b.co",
    name: "A B",
    picture: "https://x/p.jpg",
  });
});

test("verifyGoogleIdToken rejects bad nonce, audience, expiry, tampering", async () => {
  const good = await makeIdToken(baseClaims);
  assert.equal(
    await verifyGoogleIdToken(good.token, {
      clientId: "client-123",
      nonce: "wrong",
      nowSeconds: 1000,
      jwks: good.jwks,
    }),
    null
  );
  assert.equal(
    await verifyGoogleIdToken(good.token, {
      clientId: "other-client",
      nonce: "nonce-1",
      nowSeconds: 1000,
      jwks: good.jwks,
    }),
    null
  );
  assert.equal(
    await verifyGoogleIdToken(good.token, {
      clientId: "client-123",
      nonce: "nonce-1",
      nowSeconds: 5000,
      jwks: good.jwks,
    }),
    null
  );
  const tampered = good.token.slice(0, -3) + "abc";
  assert.equal(
    await verifyGoogleIdToken(tampered, {
      clientId: "client-123",
      nonce: "nonce-1",
      nowSeconds: 1000,
      jwks: good.jwks,
    }),
    null
  );
});

test("email normalization and validation", () => {
  assert.equal(normalizeEmail("  User@Example.COM "), "user@example.com");
  assert.equal(normalizeEmail(null), "");
  assert.ok(isValidEmail("a@b.co"));
  assert.ok(isValidEmail("first.last+tag@sub.domain.example"));
  assert.equal(isValidEmail(""), false);
  assert.equal(isValidEmail("no-at-sign"), false);
  assert.equal(isValidEmail("a@b"), false);
  assert.equal(isValidEmail("a b@c.co"), false);
});

test("username normalization, validation, and derivation", () => {
  assert.equal(normalizeUsername("  John_Doe "), "john_doe");
  assert.ok(isValidUsername("john_doe"));
  assert.ok(isValidUsername("abc"));
  assert.ok(isValidUsername("a".repeat(24)));
  assert.equal(isValidUsername("ab"), false);
  assert.equal(isValidUsername("a".repeat(25)), false);
  assert.equal(isValidUsername("John"), false);
  assert.equal(isValidUsername("john-doe"), false);
  assert.equal(isValidUsername("john doe"), false);

  for (const email of [
    "john.doe@example.com",
    "a@b.co",
    "x_y+z@example.com",
    "@example.com",
    "Ünïcode@example.com",
  ]) {
    const name = usernameFromEmail(email);
    assert.ok(isValidUsername(name), `${email} -> ${name}`);
  }
  assert.equal(usernameFromEmail("John.Doe@example.com"), "john_doe");
});

test("client key validation", () => {
  const key = Buffer.alloc(32, 7).toString("base64");
  assert.equal(key.length, 44);
  assert.ok(isValidClientKey(key));
  assert.equal(isValidClientKey(key.slice(0, -1)), false);
  assert.equal(isValidClientKey("short"), false);
  assert.equal(isValidClientKey(null), false);
  assert.equal(isValidClientKey(123), false);
});

test("hashClientKey is deterministic, peppered, and 64 hex chars", async () => {
  const key = Buffer.alloc(32, 1).toString("base64");
  const a = await hashClientKey(key, "pepper-one");
  const b = await hashClientKey(key, "pepper-one");
  const c = await hashClientKey(key, "pepper-two");
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("constantTimeEqual compares content and length", () => {
  assert.equal(constantTimeEqual("abc", "abc"), true);
  assert.equal(constantTimeEqual("abc", "abd"), false);
  assert.equal(constantTimeEqual("abc", "ab"), false);
  assert.equal(constantTimeEqual("", ""), true);
});

test("deriveClientKey is deterministic, email-bound, and valid", async () => {
  const a = await deriveClientKey("User@Example.com", "password123", 1000);
  const b = await deriveClientKey("user@example.com", "password123", 1000);
  const otherEmail = await deriveClientKey("other@example.com", "password123", 1000);
  const otherPassword = await deriveClientKey("user@example.com", "password124", 1000);
  assert.ok(isValidClientKey(a));
  assert.equal(a, b);
  assert.notEqual(a, otherEmail);
  assert.notEqual(a, otherPassword);
});
