export type TranscriptSegment = { start: number; end: number; text: string };

export function formatSrtTimestamp(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds)
    ? Math.max(0, totalSeconds)
    : 0;
  const ms = Math.round(safe * 1000);
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  const pad = (value: number, length = 2) =>
    String(value).padStart(length, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
}

export function segmentsToSrt(segments: TranscriptSegment[]): string {
  if (!segments?.length) return "";
  return segments
    .map(
      (segment, index) =>
        `${index + 1}\n${formatSrtTimestamp(
          segment.start
        )} --> ${formatSrtTimestamp(segment.end)}\n${segment.text.trim()}\n\n`
    )
    .join("");
}
