/**
 * Minimal class-name joiner with the same call signature as shadcn's `cn`.
 * The project does not ship clsx/tailwind-merge yet; when it adopts shadcn,
 * this file is the single place to swap in the canonical implementation.
 */
export type ClassValue = string | false | null | undefined;

export function cn(...values: ClassValue[]) {
  return values.filter(Boolean).join(" ");
}
