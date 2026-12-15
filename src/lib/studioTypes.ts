export const STUDIO_VIEWS = [
  "overview",
  "import",
  "transcript",
  "highlights",
  "settings",
] as const;

export type StudioView = (typeof STUDIO_VIEWS)[number];

export function isStudioView(value: string): value is StudioView {
  return (STUDIO_VIEWS as readonly string[]).includes(value);
}
