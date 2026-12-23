/** Several clips exported one after another, each into its own file. */

import { clipFileName } from "./postKit";

export type ExportJobState = "waiting" | "running" | "done" | "failed";

/** `01-title.mp4`: numbered, so equal titles never overwrite each other. */
export function batchFileName(
  index: number,
  title: string,
  extension: string
): string {
  return `${String(index + 1).padStart(2, "0")}-${clipFileName(title, extension)}`;
}

/** Progress over all clips, weighted by their length. */
export function batchProgress(
  seconds: number[],
  states: ExportJobState[],
  runningPct: number
): number {
  let total = 0;
  let ready = 0;
  seconds.forEach((value, index) => {
    const length = Math.max(0.1, value);
    total += length;
    if (states[index] === "done" || states[index] === "failed") ready += length;
    else if (states[index] === "running") {
      ready += (length * Math.max(0, Math.min(100, runningPct))) / 100;
    }
  });
  return total > 0 ? (ready / total) * 100 : 0;
}

/**
 * Runs the given clips in order. One failed clip never stops or removes the
 * others; stopping puts the clip in progress back to waiting.
 */
export async function runExportQueue(
  indexes: number[],
  run: (index: number) => Promise<void>,
  onState: (index: number, state: ExportJobState, error?: unknown) => void,
  signal?: AbortSignal
): Promise<void> {
  for (const index of indexes) {
    if (signal?.aborted) return;
    onState(index, "running");
    try {
      await run(index);
      onState(index, "done");
    } catch (error) {
      if (signal?.aborted) {
        onState(index, "waiting");
        return;
      }
      onState(index, "failed", error);
    }
  }
}
