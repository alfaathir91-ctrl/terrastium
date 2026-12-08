const DAILY_SECONDS_LIMIT = 300; // conservative free-tier guard (5 min/day)
const MAX_AUDIO_SECONDS = 180; // 3 min per request
const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB

const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";

type Segment = { start: number; end: number; text: string };

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function todayUTC() {
  return new Date().toISOString().slice(0, 10);
}

function toBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function usageForDay(env: any, day: string) {
  const row = await env.DB.prepare(
    "SELECT seconds_used, requests FROM ai_usage WHERE day = ?"
  )
    .bind(day)
    .first();
  return {
    seconds: row ? Number(row.seconds_used) : 0,
    requests: row ? Number(row.requests) : 0,
  };
}

async function addUsage(env: any, day: string, seconds: number) {
  await env.DB.prepare(
    "INSERT INTO ai_usage (day, seconds_used, requests) VALUES (?, ?, 1) " +
      "ON CONFLICT(day) DO UPDATE SET " +
      "seconds_used = seconds_used + excluded.seconds_used, requests = requests + 1"
  )
    .bind(day, seconds)
    .run();
}

function extractSegments(result: any): Segment[] {
  if (Array.isArray(result?.segments) && result.segments.length) {
    return result.segments
      .map((s: any) => ({
        start: Number(s.start ?? 0),
        end: Number(s.end ?? s.start ?? 0),
        text: String(s.text ?? "").trim(),
      }))
      .filter((s: Segment) => s.text.length > 0);
  }

  const words = Array.isArray(result?.words) ? result.words : [];
  if (!words.length) return [];
  const segments: Segment[] = [];
  let current: Segment | null = null;
  for (const w of words) {
    const start = Number(w.start ?? 0);
    const end = Number(w.end ?? start);
    const text = String(w.word ?? "").trim();
    if (!text) continue;
    if (!current) {
      current = { start, end, text };
    } else if (end - current.start <= 8) {
      current.end = end;
      current.text += " " + text;
    } else {
      segments.push(current);
      current = { start, end, text };
    }
  }
  if (current) segments.push(current);
  return segments;
}

export default {
  async fetch(request: Request, env: any, _ctx: any) {
    const url = new URL(request.url);

    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    if (url.pathname === "/api/health") {
      return json({
        status: "ok",
        timestamp: Date.now(),
        version: "M1",
        ai: Boolean(env.AI),
        db: Boolean(env.DB),
      });
    }

    if (url.pathname === "/api/db") {
      const result = await env.DB.prepare("SELECT 1 AS ok").all();
      return json({ ok: result.results[0].ok });
    }

    if (url.pathname === "/api/quota") {
      const day = todayUTC();
      const usage = await usageForDay(env, day);
      return json({
        day,
        seconds_used: usage.seconds,
        seconds_limit: DAILY_SECONDS_LIMIT,
        seconds_remaining: Math.max(0, DAILY_SECONDS_LIMIT - usage.seconds),
        requests: usage.requests,
        max_request_seconds: MAX_AUDIO_SECONDS,
        max_bytes: MAX_AUDIO_BYTES,
      });
    }

    if (url.pathname === "/api/transcribe") {
      if (request.method !== "POST") {
        return json({ error: "Method not allowed." }, 405);
      }

      if (!env.AI) {
        return json({ error: "Workers AI binding is not configured." }, 503);
      }

      const contentLength = Number(request.headers.get("content-length") || "0");
      if (contentLength > MAX_AUDIO_BYTES) {
        return json({ error: "Audio too large (max 2 MB)." }, 413);
      }

      const duration = Number(url.searchParams.get("duration") || "0");
      if (!Number.isFinite(duration) || duration <= 0) {
        return json({ error: "Missing or invalid duration." }, 400);
      }
      if (duration > MAX_AUDIO_SECONDS) {
        return json(
          { error: `Audio too long (max ${MAX_AUDIO_SECONDS} seconds).` },
          413
        );
      }

      const day = todayUTC();
      const usage = await usageForDay(env, day);
      if (usage.seconds + duration > DAILY_SECONDS_LIMIT) {
        return json(
          {
            error: "Daily AI quota exceeded. Try again tomorrow (UTC).",
            seconds_used: usage.seconds,
            seconds_limit: DAILY_SECONDS_LIMIT,
          },
          429
        );
      }

      const audio = await request.arrayBuffer();
      if (audio.byteLength === 0) {
        return json({ error: "Empty audio body." }, 400);
      }
      if (audio.byteLength > MAX_AUDIO_BYTES) {
        return json({ error: "Audio too large (max 2 MB)." }, 413);
      }

      let result: any;
      try {
        result = await env.AI.run(WHISPER_MODEL, {
          audio: toBase64(audio),
          task: "transcribe",
          vad_filter: true,
        });
      } catch (e: any) {
        return json(
          {
            error: "Transcription failed.",
            detail: String(e?.message || e).slice(0, 300),
          },
          502
        );
      }

      const billedSeconds = Number(
        result?.transcription_info?.duration ?? duration
      );

      try {
        await addUsage(env, day, billedSeconds);
      } catch {
        // Never lose a successful transcription because usage logging failed.
      }

      return json({
        text: result?.text ?? "",
        word_count: result?.word_count ?? 0,
        language: result?.transcription_info?.language ?? null,
        language_probability:
          result?.transcription_info?.language_probability ?? null,
        vtt: result?.vtt ?? "",
        duration: billedSeconds,
        segments: extractSegments(result),
      });
    }

    return json({ error: "Not Found" }, 404);
  },
};
