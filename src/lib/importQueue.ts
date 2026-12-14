/**
 * Hand a video link from the landing page to the studio across navigation.
 */

const KEY = "terrastium-import-url";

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
