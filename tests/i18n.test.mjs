import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const en = JSON.parse(
  readFileSync(new URL("../src/i18n/en.json", import.meta.url), "utf8")
);
const id = JSON.parse(
  readFileSync(new URL("../src/i18n/id.json", import.meta.url), "utf8")
);

function flatten(value, prefix, out) {
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === "object" && !Array.isArray(child)) {
      flatten(child, path, out);
    } else {
      out.set(path, child);
    }
  }
  return out;
}

const enFlat = flatten(en, "", new Map());
const idFlat = flatten(id, "", new Map());

test("EN and ID dictionaries have identical keys", () => {
  assert.deepEqual([...idFlat.keys()].sort(), [...enFlat.keys()].sort());
});

test("critical UI keys exist in both dictionaries", () => {
  const critical = [
    "nav.skip",
    "nav.pricing",
    "landing.hero.micro",
    "landing.pricing.title",
    "landing.pricing.ctaFree",
    "studio.transcript.downloadSrt",
    "studio.transcript.searchPlaceholder",
    "studio.settings.resetsAt",
    "studio.settings.planLabel",
    "studio.nav.toggle",
    "transcribe.ytEstimate",
    "transcribe.directLinkFailed",
    "transcribe.tokens",
    "auth.errorRateLimited",
    "studio.sourceKind.audio",
    "studio.sourceKind.video",
    "studio.sourceKind.youtube",
    "studio.history.clear",
    "studio.settings.admin.title",
    "landing.faq.q4",
    "landing.pricing.costHint",
  ];
  for (const key of critical) {
    assert.ok(enFlat.has(key), `en missing ${key}`);
    assert.ok(idFlat.has(key), `id missing ${key}`);
  }
});

test("every translation string is non-empty", () => {
  for (const [label, dict] of [
    ["en", enFlat],
    ["id", idFlat],
  ]) {
    const empty = [...dict.entries()]
      .filter(([, value]) => typeof value !== "string" || value.trim() === "")
      .map(([key]) => key);
    assert.deepEqual(empty, [], `${label} has empty translations`);
  }
});
