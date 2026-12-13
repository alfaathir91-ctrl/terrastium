import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildGoogleAuthorizeUrl,
  clearCookie,
  createOAuthState,
  parseCookie,
  serializeCookie,
  signSession,
  verifyGoogleIdToken,
  verifySession,
  SESSION_MAX_AGE_SECONDS,
} from "../.test-build/auth.mjs";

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
