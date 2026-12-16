/** Parse "90", "1:30" or "1:02:03" into seconds; null when invalid. */
export function parseTimecode(input: string): number | null {
  const raw = input.trim();
  if (!raw) return 0;
  if (!/^\d{1,3}(:\d{1,2}){0,2}$/.test(raw)) return null;
  const parts = raw.split(":").map(Number);
  if (parts.slice(1).some((part) => part > 59)) return null;
  let seconds = 0;
  for (const part of parts) seconds = seconds * 60 + part;
  return seconds;
}

export function formatTimecode(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
