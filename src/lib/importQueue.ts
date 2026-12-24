/**
 * Hands an import from the landing page to the studio. A link survives a full
 * page load (sign-in); a file only lives in memory, so it needs openPage().
 */

const KEY = "terrastium-import-url";
let queuedFile: File | null = null;

export function queueVideoImport(value: string): void {
  try {
    sessionStorage.setItem(KEY, value.trim());
  } catch {
    // Storage can be unavailable; the studio still accepts a pasted link.
  }
}

export function takeQueuedVideoImport(): string | null {
  try {
    const value = sessionStorage.getItem(KEY);
    if (value) sessionStorage.removeItem(KEY);
    return value;
  } catch {
    return null;
  }
}

export function queueFileImport(file: File): void {
  queuedFile = file;
}

export function takeQueuedFile(): File | null {
  const file = queuedFile;
  queuedFile = null;
  return file;
}
