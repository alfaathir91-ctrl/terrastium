/**
 * Shared, dependency-free URL parsing for the Terrastium import flow.
 * Used by both the Cloudflare Worker and the React dashboard so the client
 * and server agree on what is a valid YouTube URL.
 *
 * This module never fetches or returns audiovisual content. It only parses
 * identifiers and validates hosts.
 */

export type YouTubeTarget = {
  provider: "youtube";
  videoId: string;
  format: "watch" | "shorts" | "short";
  url: string;
};

export type DirectMediaTarget = {
  provider: "direct";
  url: string;
};

export type ImportTarget = YouTubeTarget | DirectMediaTarget;

export type ParseFailureCode =
  | "EMPTY_INPUT"
  | "INVALID_URL"
  | "UNSUPPORTED_PROVIDER"
  | "UNSUPPORTED_YOUTUBE_URL"
  | "INVALID_VIDEO_ID"
  | "UNSUPPORTED_MEDIA_URL";

export type ParseResult =
  | { ok: true; target: ImportTarget }
  | { ok: false; code: ParseFailureCode };

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const DIRECT_MEDIA_RE = /\.(mp4|webm|mov|m4v|mp3|wav|m4a|ogg|aac|flac)(\?|#|$)/i;

/** Returns true for any host owned by YouTube. Used by the Worker to block AV proxying. */
export function isYouTubeHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return YOUTUBE_HOSTS.has(host) || host.endsWith(".youtube.com");
}

function fail(code: ParseFailureCode): ParseResult {
  return { ok: false, code };
}

function normalize(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^[a-z0-9.-]+\.[a-z]{2,}([/:?#]|$)/i.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Parse a user-supplied URL into a supported import target.
 * Server code must call this again before doing anything with the URL.
 */
export function parseImportUrl(raw: string): ParseResult {
  if (!raw || !raw.trim()) return fail("EMPTY_INPUT");
  const url = normalize(raw);
  if (!url) return fail("INVALID_URL");
  if (!url.hostname) return fail("INVALID_URL");

  const host = url.hostname.toLowerCase().replace(/^www\./, "");

  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] || "";
    if (!VIDEO_ID_RE.test(id)) return fail("INVALID_VIDEO_ID");
    return {
      ok: true,
      target: { provider: "youtube", videoId: id, format: "short", url: url.toString() },
    };
  }

  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    let id = "";
    let format: YouTubeTarget["format"] = "watch";

    if (parts[0] === "watch") {
      // Canonical watch URLs carry ?v=ID; some share links use /watch/ID.
      id = url.searchParams.get("v") || parts[1] || "";
      format = "watch";
    } else if (parts[0] === "shorts") {
      id = parts[1] || "";
      format = "shorts";
    } else if (parts[0] === "live") {
      // Premiere/livestream share links: youtube.com/live/ID
      id = parts[1] || "";
      format = "watch";
    } else if (parts[0] === "embed" || parts[0] === "v") {
      // Embed/share variants: youtube.com/embed/ID, youtube.com/v/ID
      id = parts[1] || "";
      format = "watch";
    } else {
      return fail("UNSUPPORTED_YOUTUBE_URL");
    }

    if (!VIDEO_ID_RE.test(id)) return fail("INVALID_VIDEO_ID");
    return {
      ok: true,
      target: { provider: "youtube", videoId: id, format, url: url.toString() },
    };
  }

  if (isYouTubeHost(url.hostname)) return fail("UNSUPPORTED_YOUTUBE_URL");

  if (DIRECT_MEDIA_RE.test(`${url.pathname}${url.search}`)) {
    return { ok: true, target: { provider: "direct", url: url.toString() } };
  }

  return fail("UNSUPPORTED_PROVIDER");
}

/** Parse ISO 8601 durations used by the YouTube Data API (PT1H2M3S). */
export function parseIsoDuration(value: string): number {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(
    String(value || "")
  );
  if (!match) return 0;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  return hours * 3600 + minutes * 60 + seconds;
}
