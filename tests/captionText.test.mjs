import { test } from "node:test";
import assert from "node:assert/strict";
import { maskProfanity, normalizeCaptionText } from "../.test-build/captionText.mjs";

test("normalizeCaptionText collapses whitespace and trims", () => {
  assert.equal(normalizeCaptionText("  halo   dunia  "), "Halo dunia");
  assert.equal(normalizeCaptionText("baris satu\nbaris dua"), "Baris satu baris dua");
});

test("normalizeCaptionText fixes punctuation spacing", () => {
  assert.equal(normalizeCaptionText("halo , dunia ! apa kabar ?"), "Halo, dunia! apa kabar?");
  assert.equal(normalizeCaptionText("jangan ; pergi : sekarang"), "Jangan; pergi: sekarang");
  assert.equal(normalizeCaptionText("harga 3.5 juta"), "Harga 3.5 juta");
});

test("normalizeCaptionText collapses repeated punctuation", () => {
  assert.equal(normalizeCaptionText("wow!!!"), "Wow!");
  assert.equal(normalizeCaptionText("apa kabar ?."), "Apa kabar?");
});

test("normalizeCaptionText capitalizes only the first letter", () => {
  assert.equal(normalizeCaptionText("selamat pagi DUNIA"), "Selamat pagi DUNIA");
  assert.equal(normalizeCaptionText("3 hal penting"), "3 hal penting");
  assert.equal(normalizeCaptionText("🎬 aksi seru"), "🎬 aksi seru");
});

test("normalizeCaptionText uppercases standalone English i", () => {
  assert.equal(normalizeCaptionText("so i think i can"), "So I think I can");
  assert.equal(normalizeCaptionText("ini film indonesia"), "Ini film indonesia");
});

test("maskProfanity masks whole words and keeps punctuation", () => {
  assert.equal(maskProfanity("Anjing, dasar!"), "A*****, dasar!");
  assert.equal(maskProfanity("what the fuck?"), "what the f***?");
  assert.equal(maskProfanity("(shit)"), "(s***)");
  assert.equal(maskProfanity("ANJING"), "A*****");
});

test("maskProfanity does not match partial words", () => {
  assert.equal(maskProfanity("class"), "class");
  assert.equal(maskProfanity("classic bass"), "classic bass");
  assert.equal(maskProfanity("ass"), "a**");
});

test("maskProfanity supports custom words and mask", () => {
  assert.equal(maskProfanity("hello world", { words: ["world"] }), "hello w****");
  assert.equal(maskProfanity("damn it", { mask: "#" }), "d### it");
  assert.equal(maskProfanity("hello", { words: [] }), "hello");
});
