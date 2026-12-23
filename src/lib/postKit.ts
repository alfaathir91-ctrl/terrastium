/** Ready-to-paste text and file names for an exported clip. */

export type PostClip = {
  title: string;
  hook: string;
  headline?: string;
  keywords: string[];
  virality: number;
};

const WEAK_HASHTAGS = new Set([
  "need", "want", "get", "make", "just", "know", "think", "say", "go",
  "come", "see", "look", "thing", "things", "people", "time", "way",
  "day", "one", "two", "really", "much", "every", "some", "your",
  "our", "their", "this", "that", "with", "from", "have", "has", "had",
]);

export function hashtagsFor(clip: PostClip): string[] {
  const unique = new Set<string>();
  for (const keyword of clip.keywords) {
    const clean = keyword.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
    if (clean.length > 2 && !WEAK_HASHTAGS.has(clean)) {
      unique.add(`#${clean}`);
    }
  }
  // Stable platform tags. No invented trend metrics.
  unique.add("#shorts");
  unique.add("#fyp");
  if (Math.round(Number(clip.virality) || 0) >= 70) unique.add("#viral");
  return [...unique].slice(0, 8);
}

export function hashtagsText(clip: PostClip): string {
  return hashtagsFor(clip).join(" ");
}

export function buildCaption(clip: PostClip): string {
  return [clip.hook || clip.title, hashtagsText(clip)]
    .filter(Boolean)
    .join("\n\n");
}

/** File name from the title, safe on every system. */
export function clipFileName(title: string, extension: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `${slug || "terrastium-clip"}.${extension}`;
}
