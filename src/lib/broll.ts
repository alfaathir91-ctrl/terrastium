/**
 * B-roll planning: match uploaded stock clips to what is being said, then pick
 * safe overlay windows inside a clip. Pure functions, no DOM and no AI call:
 * the AI's clip idea and keywords steer the matching, the transcript decides
 * where an overlay is allowed.
 */

export type BrollAsset = {
  id: string;
  name: string;
  /** Searchable lowercase tags, from the file name or edited by the user. */
  tags: string[];
  /** Length in seconds when known. */
  duration?: number;
};

/** A stock clip kept in the studio: tags plus the file itself and its URL. */
export type BrollAssetFile = BrollAsset & {
  blob: Blob;
  url?: string;
};

export type BrollPlacement = {
  assetId: string;
  /** Source-timeline seconds (same clock as the clip and segments). */
  start: number;
  end: number;
  /** Seconds into the asset where the overlay starts. */
  offset: number;
  /** Words that connected the asset to this moment. */
  match: string[];
};

export type BrollPlanOptions = {
  clipStart: number;
  clipEnd: number;
  /** The AI's b-roll idea for this clip, e.g. "typing on a laptop at night". */
  visual?: string;
  /** The AI's keywords for this clip. */
  keywords?: string[];
  /** Seconds kept clean at the start (the hook). */
  leadIn?: number;
  /** Seconds kept clean at the end. */
  tailOut?: number;
  minLength?: number;
  maxLength?: number;
  /** Minimum gap between two overlays. */
  minGap?: number;
  /** Maximum share of the clip covered by overlays. */
  maxShare?: number;
  maxPlacements?: number;
};

const BROLL_STOPWORDS = new Set([
  "the", "and", "with", "for", "from", "this", "that", "you", "your", "are",
  "was", "were", "have", "has", "had", "not", "but", "into", "out", "its",
  "yang", "dan", "untuk", "dengan", "ini", "itu", "nya", "kita", "saya",
  "kamu", "akan", "dari", "pada", "adalah", "bisa", "juga", "tidak", "ada",
  "lebih", "saat", "sambil", "sudah", "masih", "hari", "semua",
]);

const WORD_PATTERN = /[\p{L}\p{N}]+/gu;
// Camera and editing prefixes carry no subject: IMG_2041, DSC0002, final_v2.
const BROLL_NOISE = new Set([
  "img", "dsc", "dji", "gopr", "vid", "video", "clip", "stock", "final",
  "copy", "screen", "recording", "export", "1080p", "720p", "2160p",
]);

/**
 * Lowercase content words: no stopwords, no pure numbers and no camera-file
 * noise. Order is kept and duplicates are removed.
 */
export function tokenizeBroll(text: string): string[] {
  const found = (text || "").toLowerCase().match(WORD_PATTERN) || [];
  return [
    ...new Set(
      found.filter(
        (w) =>
          w.length >= 3 &&
          !/^\d+$/.test(w) &&
          !BROLL_STOPWORDS.has(w) &&
          !BROLL_NOISE.has(w)
      )
    ),
  ];
}

/** Tags from a stock file name: "City - Night Walk (4k).mp4" → city, night, walk. */
export function assetTagsFromName(name: string): string[] {
  const base = (name || "").replace(/\.[a-z0-9]{1,5}$/i, "");
  return tokenizeBroll(base);
}

function assetTagSet(asset: BrollAsset): Set<string> {
  const tags = new Set<string>();
  for (const tag of asset.tags ?? []) {
    for (const token of tokenizeBroll(tag)) tags.add(token);
  }
  for (const token of assetTagsFromName(asset.name)) tags.add(token);
  return tags;
}

/** Exact match, or a shared prefix long enough to count ("walk" / "walking"). */
function tagMatchesToken(tag: string, token: string): boolean {
  if (tag === token) return true;
  if (tag.length >= 4 && token.startsWith(tag)) return true;
  if (token.length >= 4 && tag.startsWith(token)) return true;
  return false;
}

/**
 * Assets ordered by how well they match a query. `theme` (the AI idea) only
 * breaks ties: a tag heard in the speech always wins over a tag merely
 * suggested by the clip's overall subject.
 */
export function matchBrollAssets(
  query: string,
  assets: BrollAsset[],
  theme = ""
): Array<{ asset: BrollAsset; score: number; matched: string[] }> {
  const queryTokens = tokenizeBroll(query);
  if (!queryTokens.length || !assets.length) return [];
  const themeTokens = tokenizeBroll(theme);
  const results: Array<{ asset: BrollAsset; score: number; matched: string[] }> =
    [];
  for (const asset of assets) {
    let score = 0;
    let spokenCount = 0;
    const matched: string[] = [];
    for (const tag of assetTagSet(asset)) {
      const spoken = queryTokens.some((token) => tagMatchesToken(tag, token));
      const themed = themeTokens.some((token) => tagMatchesToken(tag, token));
      if (spoken) {
        score += 2;
        spokenCount += 1;
        matched.push(tag);
      } else if (themed) {
        score += 1;
      }
    }
    // The theme only ranks assets that the speech actually mentions: b-roll
    // must be grounded in what is being said, never placed from the topic alone.
    if (spokenCount > 0) results.push({ asset, score, matched });
  }
  return results.sort(
    (a, b) => b.score - a.score || a.asset.id.localeCompare(b.asset.id)
  );
}

type Moment = { start: number; end: number; text: string };

/**
 * Group consecutive transcript segments into moments of at least `minLength`
 * and at most `maxLength` seconds, so an overlay always covers a full thought
 * instead of a one-second slice.
 */
function buildMoments(
  segments: Array<{ start: number; end: number; text: string }>,
  windowStart: number,
  windowEnd: number,
  minLength: number,
  maxLength: number
): Moment[] {
  const moments: Moment[] = [];
  let current: Moment | null = null;
  const flush = () => {
    if (current && current.end - current.start >= minLength) {
      moments.push(current);
    }
    current = null;
  };
  for (const segment of segments) {
    if (segment.end <= windowStart || segment.start >= windowEnd) continue;
    const start = Math.max(segment.start, windowStart);
    const end = Math.min(segment.end, windowEnd);
    if (end <= start) continue;
    if (
      current &&
      start - current.end <= 0.75 &&
      end - current.start <= maxLength
    ) {
      current.end = end;
      current.text += " " + segment.text;
    } else {
      flush();
      current = { start, end, text: segment.text };
    }
    if (current.end - current.start >= minLength) flush();
  }
  flush();
  return moments;
}

/**
 * Picks up to `maxPlacements` non-overlapping b-roll windows for a clip.
 * The hook and the ending stay clean, one asset is used once, and the total
 * coverage stays under `maxShare` of the clip.
 */
export function planBrollPlacements(
  segments: Array<{ start: number; end: number; text: string }>,
  assets: BrollAsset[],
  options: BrollPlanOptions
): BrollPlacement[] {
  const { clipStart, clipEnd } = options;
  if (!(clipEnd > clipStart) || !assets.length) return [];
  const leadIn = options.leadIn ?? 1.2;
  const tailOut = options.tailOut ?? 1;
  const minLength = options.minLength ?? 2.5;
  const maxLength = options.maxLength ?? 4;
  const minGap = options.minGap ?? 1.5;
  const maxShare = options.maxShare ?? 0.3;
  const maxPlacements = options.maxPlacements ?? 3;
  const windowStart = clipStart + leadIn;
  const windowEnd = clipEnd - tailOut;
  if (windowEnd - windowStart < minLength) return [];

  const theme = [options.visual ?? "", ...(options.keywords ?? [])].join(" ");
  const moments = buildMoments(
    segments,
    windowStart,
    windowEnd,
    minLength,
    maxLength
  );
  const scored: Array<{
    moment: Moment;
    asset: BrollAsset;
    score: number;
    matched: string[];
  }> = [];
  for (const moment of moments) {
    for (const match of matchBrollAssets(moment.text, assets, theme)) {
      scored.push({ moment, ...match });
    }
  }
  scored.sort(
    (a, b) => b.score - a.score || a.moment.start - b.moment.start
  );

  const chosen: BrollPlacement[] = [];
  const used = new Set<string>();
  const maxCovered = (clipEnd - clipStart) * maxShare;
  let covered = 0;
  for (const entry of scored) {
    if (chosen.length >= maxPlacements) break;
    if (used.has(entry.asset.id)) continue;
    const start = entry.moment.start;
    const length = Math.min(
      maxLength,
      entry.moment.end - start,
      entry.asset.duration ?? Infinity
    );
    if (length < 1.2) continue;
    const end = start + length;
    if (covered + length > maxCovered + 1e-6) continue;
    if (
      chosen.some(
        (p) => !(start >= p.end + minGap || end + minGap <= p.start)
      )
    ) {
      continue;
    }
    // Stock clips often open on a slate or fade: start a little into the
    // asset, but never past its end (a placement must not freeze the last
    // frame because the asset ran out).
    const maxOffset = Math.max(0, (entry.asset.duration ?? length) - length);
    // Floor, never round up: a 4.06s asset with a 4s placement must keep
    // offset 0 instead of 0.1 and run past the end.
    const offset = Math.floor(Math.min(maxOffset, 2) * 10) / 10;
    chosen.push({
      assetId: entry.asset.id,
      start,
      end,
      offset,
      match: entry.matched,
    });
    used.add(entry.asset.id);
    covered += length;
  }
  return chosen.sort((a, b) => a.start - b.start);
}
