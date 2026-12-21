const DEFAULT_PROFANITY = [
  "anjing",
  "bangsat",
  "kontol",
  "memek",
  "ass",
  "bitch",
  "damn",
  "fuck",
  "shit",
];

export interface MaskProfanityOptions {
  words?: string[];
  mask?: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Tidy caption text: whitespace, punctuation spacing, capitalization and standalone "i". */
export function normalizeCaptionText(text: string): string {
  let out = text.replace(/\s+/g, " ").trim();

  // Collapse runs such as "!!!" or "?." into a single mark.
  out = out.replace(/([.,!?;:])(?:\s*[.,!?;:])+/g, "$1");

  // No space before punctuation.
  out = out.replace(/\s+([.,!?;:])/g, "$1");

  // One space after punctuation; numbers like 3.5, 10,000 and 1:30 stay intact.
  out = out.replace(/([.,!?;:])(?=[^\s.,!?;:])/g, (match, mark: string, offset: number, whole: string) => {
    const before = whole.charAt(offset - 1);
    const after = whole.charAt(offset + 1);
    if (/\d/.test(before) && /\d/.test(after)) return match;
    return `${mark} `;
  });

  out = out.replace(/\s+/g, " ").trim();

  // Capitalize the first character only when it is a letter (numbers and emoji are left alone).
  out = out.replace(/^(\p{Ll})/u, (letter) => letter.toUpperCase());

  // English standalone "i" -> "I", only when a space sits on both sides.
  out = out.replace(/(\s)i(?=\s)/g, "$1I");

  return out;
}

/** Mask whole profane words as their first letter plus mask characters, e.g. "anjing" -> "a*****". */
export function maskProfanity(text: string, options: MaskProfanityOptions = {}): string {
  const words = (options.words ?? DEFAULT_PROFANITY)
    .map((word) => word.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!text || words.length === 0) return text;
  const mask = options.mask ?? "*";
  const alternation = words.map(escapeRegExp).join("|");
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])(${alternation})(?![\\p{L}\\p{N}])`, "giu");
  return text.replace(
    pattern,
    (_match, lead: string, word: string) => lead + word.charAt(0) + mask.repeat(Math.max(0, word.length - 1)),
  );
}
