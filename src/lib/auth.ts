/**
 * Dependency-free auth helpers shared by the Worker: signed session cookies
 * (HMAC-SHA256), Google OAuth helpers, and id_token verification (RS256
 * against Google's JWKS). No Node APIs — runs on Workers and in tests.
 */

export type SessionUser = {
  sub: string;
  email: string;
  name: string;
  picture: string;
};

// `sv` is the user's session version at sign time. Logout bumps the stored
// version, which invalidates every older cookie for that user.
type SessionPayload = SessionUser & { exp: number; sv?: number };

export type SessionClaim = SessionUser & { sv?: number };

export const SESSION_COOKIE = "terrastium_session";
export const OAUTH_STATE_COOKIE = "terrastium_oauth_state";
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 3600;

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(bin)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signSession(
  user: SessionUser,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  sessionVersion = 0
): Promise<string> {
  const payload: SessionPayload = {
    ...user,
    exp: nowSeconds + SESSION_MAX_AGE_SECONDS,
    ...(sessionVersion > 0 ? { sv: sessionVersion } : {}),
  };
  const payloadB64 = bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify(payload))
  );
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payloadB64)
  );
  return `${payloadB64}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

export async function verifySession(
  token: unknown,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<SessionClaim | null> {
  if (typeof token !== "string" || !token || !secret) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  try {
    const key = await hmacKey(secret);
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlToBytes(sigB64) as BufferSource,
      new TextEncoder().encode(payloadB64)
    );
    if (!ok) return null;
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlToBytes(payloadB64))
    );
    if (typeof payload?.exp !== "number" || payload.exp <= nowSeconds) {
      return null;
    }
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    return {
      sub: payload.sub,
      email: String(payload.email || ""),
      name: String(payload.name || ""),
      picture: String(payload.picture || ""),
      ...(typeof payload.sv === "number" && payload.sv > 0
        ? { sv: payload.sv }
        : {}),
    };
  } catch {
    return null;
  }
}

export function createOAuthState(): { state: string; nonce: string } {
  const rand = (n: number) => {
    const arr = new Uint8Array(n);
    crypto.getRandomValues(arr);
    return bytesToBase64Url(arr);
  };
  return { state: rand(32), nonce: rand(24) };
}

export function buildGoogleAuthorizeUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
}): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", opts.clientId);
  url.searchParams.set("redirect_uri", opts.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", opts.state);
  url.searchParams.set("nonce", opts.nonce);
  url.searchParams.set("access_type", "online");
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

export function parseCookie(
  header: string | null | undefined,
  name: string
): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) === name) {
      try {
        return decodeURIComponent(trimmed.slice(eq + 1));
      } catch {
        return trimmed.slice(eq + 1);
      }
    }
  }
  return null;
}

export function serializeCookie(
  name: string,
  value: string,
  opts: {
    maxAgeSeconds: number;
    path?: string;
    secure?: boolean;
  }
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${opts.path || "/"}`,
    `Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookie(name: string, path = "/"): string {
  return serializeCookie(name, "", { maxAgeSeconds: 0, path });
}

// --- Email/password accounts ---
// Passwords never reach the Worker: the browser runs PBKDF2 and sends a
// derived key, which the Worker hashes once more with a server-side pepper
// before storing it. A database leak alone therefore cannot verify guesses.

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return (
    email.length >= 3 &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

export function normalizeUsername(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidUsername(username: string): boolean {
  return new RegExp(
    `^[a-z0-9_]{${USERNAME_MIN},${USERNAME_MAX}}$`
  ).test(username);
}

/** Turn an email into a valid starting username (uniqueness handled by caller). */
export function usernameFromEmail(email: string): string {
  const local = normalizeEmail(email).split("@")[0] || "";
  let base = local
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+/, "")
    .slice(0, USERNAME_MAX);
  if (base.length < USERNAME_MIN) base = `${base}user`.slice(0, USERNAME_MAX);
  return base || "user";
}

/** A PBKDF2-derived key from the browser: 32 bytes, standard base64. */
export function isValidClientKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9+/]{43}=$/.test(value);
}

export async function hashClientKey(
  clientKey: string,
  pepper: string
): Promise<string> {
  const data = new TextEncoder().encode(
    `terrastium-pw-v1:${pepper}:${clientKey}`
  );
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

type JsonWebKeyLike = {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
  alg?: string;
};

function decodeJsonSegment(segment: string): any {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment)));
}

/**
 * Verify a Google id_token: RS256 signature against the given JWKS, issuer,
 * audience, expiry, and (when provided) the nonce sent in the authorize URL.
 */
export async function verifyGoogleIdToken(
  token: string,
  opts: {
    clientId: string;
    nonce?: string;
    nowSeconds?: number;
    jwks: unknown;
  }
): Promise<SessionUser | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headB64, payloadB64, sigB64] = parts;
    const header = decodeJsonSegment(headB64);
    if (header?.alg !== "RS256" || typeof header?.kid !== "string") {
      return null;
    }
    const keys: JsonWebKeyLike[] = Array.isArray((opts.jwks as any)?.keys)
      ? (opts.jwks as any).keys
      : [];
    const jwk = keys.find((k) => k.kid === header.kid && k.kty === "RSA");
    if (!jwk?.n || !jwk?.e) return null;

    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256" } as JsonWebKey,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const verified = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      base64UrlToBytes(sigB64) as BufferSource,
      new TextEncoder().encode(`${headB64}.${payloadB64}`)
    );
    if (!verified) return null;

    const claims = decodeJsonSegment(payloadB64);
    const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (
      claims?.iss !== "https://accounts.google.com" &&
      claims?.iss !== "accounts.google.com"
    ) {
      return null;
    }
    if (claims?.aud !== opts.clientId) return null;
    if (typeof claims?.exp !== "number" || claims.exp <= now) return null;
    if (opts.nonce && claims?.nonce !== opts.nonce) return null;
    if (typeof claims?.sub !== "string" || !claims.sub) return null;
    return {
      sub: claims.sub,
      email: String(claims.email || ""),
      name: String(claims.name || ""),
      picture: String(claims.picture || ""),
    };
  } catch {
    return null;
  }
}
