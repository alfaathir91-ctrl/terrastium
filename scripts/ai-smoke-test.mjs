#!/usr/bin/env node
/**
 * AI discovery smoke test against a real Terrastium deployment.
 *
 * It exercises the production highlight path (windowing -> HIGHLIGHT_MODEL ->
 * global ranking -> QC) and records coverage, requests, retries and latency.
 * It never invents a success: with missing configuration it exits NOT VERIFIED,
 * and it never prints the session cookie.
 *
 * Required environment:
 *   TERRASTIUM_BASE_URL   e.g. https://terrastium.alfaathir91.workers.dev
 *   TERRASTIUM_SESSION    Cookie header value of a signed-in test account
 *   TERRASTIUM_PAYLOAD    Path to the exact JSON body the studio sends
 *                         (segments, duration, count, ...). Capture it from
 *                         the browser network panel or export it from a test.
 *
 * Optional:
 *   TERRASTIUM_HIGHLIGHTS_ENDPOINT  default /api/highlights
 *
 * Usage:
 *   node scripts/ai-smoke-test.mjs --dry-run
 *   node scripts/ai-smoke-test.mjs
 */
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const baseUrl = process.env.TERRASTIUM_BASE_URL;
const session = process.env.TERRASTIUM_SESSION;
const payloadPath = process.env.TERRASTIUM_PAYLOAD;
const endpoint =
  process.env.TERRASTIUM_HIGHLIGHTS_ENDPOINT || "/api/highlights";

const missing = [
  ["TERRASTIUM_BASE_URL", baseUrl],
  ["TERRASTIUM_SESSION", session],
  ["TERRASTIUM_PAYLOAD", payloadPath],
]
  .filter(([, value]) => !value)
  .map(([name]) => name);

if (missing.length) {
  console.error(
    `NOT VERIFIED: missing ${missing.join(", ")}. Nothing was sent.`
  );
  process.exit(2);
}

let payload;
try {
  payload = JSON.parse(readFileSync(payloadPath, "utf8").replace(/^\uFEFF/, ""));
} catch (error) {
  console.error(`NOT VERIFIED: cannot read payload (${error.message}).`);
  process.exit(2);
}
const url = `${baseUrl.replace(/\/+$/, "")}${endpoint}`;
if (dryRun) {
  console.log(`DRY RUN: would POST ${url}`);
  console.log(`payload keys: ${Object.keys(payload).join(", ")}`);
  console.log("session: configured (not printed)");
  process.exit(0);
}

const startedAt = performance.now();
let response;
try {
  response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: session,
    },
    body: JSON.stringify(payload),
  });
} catch (error) {
  console.error(`FAILED: request error ${error.message}`);
  process.exit(1);
}
const latencyMs = Math.round(performance.now() - startedAt);
const text = await response.text();
let data = null;
try {
  data = JSON.parse(text);
} catch {
  // Keep the raw body for the report below.
}

console.log(
  JSON.stringify(
    {
      endpoint: url,
      httpStatus: response.status,
      latencyMs,
      mode: data?.model ? "actual-provider" : "unknown",
      model: data?.model ?? null,
      qc: data?.qc ?? null,
      clips: Array.isArray(data?.clips) ? data.clips.length : null,
      clipWindows: Array.isArray(data?.clips)
        ? data.clips.map((clip) => clip.windowId ?? null)
        : null,
      discovery: data?.discovery ?? null,
      error: data?.error ?? (data ? undefined : text.slice(0, 300)),
    },
    null,
    2
  )
);

if (!response.ok) process.exit(1);
const coverageComplete = data?.discovery?.coverageComplete === true;
if (!coverageComplete) {
  console.error(
    "PARTIAL: coverageComplete is not true; the whole video was not analysed."
  );
  process.exit(1);
}
console.log("PASS: AI discovery completed with full coverage.");
