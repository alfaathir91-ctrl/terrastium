/**
 * AI Auto Layout: decides how a clip is framed from what is actually in the
 * video (faces, active speaker, facecam, screen content, motion) instead of a
 * fixed template. Pure and DOM-free so it can be unit tested.
 */

export type LayoutKind =
  | "fill"
  | "fit"
  | "split"
  | "three"
  | "four"
  | "screenshare"
  | "gameplay"
  | "bubble";

export const LAYOUT_KINDS: LayoutKind[] = [
  "fill",
  "fit",
  "split",
  "three",
  "four",
  "screenshare",
  "gameplay",
  "bubble",
];

/** `auto` lets the planner decide; anything else pins one layout. */
export type LayoutMode = "auto" | LayoutKind;

export type LayoutSample = {
  /** Source time in seconds. */
  t: number;
  /** Tracked faces present in the frame. */
  faces: number;
  /** Faces whose mouth is moving (active speaker estimate). */
  speaking: number;
  /** A small corner webcam face was detected. */
  facecam?: boolean;
  /** 0..1 screen-recording / presentation score. */
  screen?: number;
  /** 0..1 inter-frame motion score. */
  motion?: number;
  /** Source frame is wider than tall. */
  landscape?: boolean;
  /** A hard scene cut happened at this sample. */
  sceneCut?: boolean;
};

export type LayoutDecision = {
  layout: LayoutKind;
  confidence: number;
  reason: string;
};

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/**
 * Single-sample layout choice. Order matters: a streamer facecam outranks a
 * screen, a screen outranks a single talking face, and multi-speaker layouts
 * are only chosen when that many faces actually exist.
 */
export function decideLayout(sample: LayoutSample): LayoutDecision {
  const faces = Math.max(0, Math.round(sample.faces || 0));
  const speaking = Math.min(faces, Math.max(0, sample.speaking || 0));
  const screen = clamp01(sample.screen ?? 0);

  if (sample.facecam) {
    // Vertical source: keep the gameplay full-frame with a PIP face bubble
    // (the reference streamer style). Landscape source: stack gameplay and a
    // facecam close-up so the wide gameplay area is preserved.
    if (sample.landscape) {
      return { layout: "gameplay", confidence: 0.9, reason: "facecam+landscape" };
    }
    return { layout: "bubble", confidence: 0.85, reason: "facecam+vertical" };
  }

  if (screen >= 0.55 && faces <= 1) {
    return { layout: "screenshare", confidence: 0.6 + screen * 0.35, reason: "screen" };
  }

  if (faces >= 4) return { layout: "four", confidence: 0.9, reason: "4 faces" };
  if (faces === 3) return { layout: "three", confidence: 0.85, reason: "3 faces" };
  if (faces === 2) {
    return {
      layout: "split",
      confidence: speaking >= 2 ? 0.92 : speaking === 1 ? 0.8 : 0.65,
      reason: "2 faces",
    };
  }
  if (faces === 1) {
    return {
      layout: "fill",
      confidence: speaking >= 1 ? 0.85 : 0.7,
      reason: "1 face",
    };
  }
  // Nobody to follow: show the whole frame when it is wide, otherwise fill.
  if (sample.landscape) {
    return { layout: "fit", confidence: 0.6, reason: "no face, landscape" };
  }
  return { layout: "fill", confidence: 0.5, reason: "no face" };
}

export type LayoutPlanEntry = {
  start: number;
  end: number;
  layout: LayoutKind;
};

export type PlannerOptions = {
  /** Minimum seconds one layout stays before another can replace it. */
  minHold?: number;
  /** Seconds a competing layout must be observed before it takes over. */
  pendingHold?: number;
  /** Crossfade duration applied by the renderer. */
  blend?: number;
  /** Pin one layout instead of deciding. */
  fixed?: LayoutKind;
};

export type LayoutTransition = {
  layout: LayoutKind;
  from: LayoutKind | null;
  /** 0..1 progress of the crossfade from `from` into `layout`. */
  weight: number;
};

/**
 * Online layout planner with hysteresis. It watches the per-frame analysis
 * and only commits a change after the new layout has been sustained, so a
 * blink of a second face or a cut to a slide never makes the framing jump.
 */
export class LayoutPlanner {
  private current: LayoutKind | null = null;
  private currentSince = 0;
  private pending: LayoutKind | null = null;
  private pendingSince = 0;
  private pendingConfidence = 0;
  private previous: LayoutKind | null = null;
  private lastSwitch = -Infinity;
  private lastSceneCut = -Infinity;
  private entries: LayoutPlanEntry[] = [];
  private finalized = false;
  private readonly minHold: number;
  private readonly pendingHold: number;
  private readonly blend: number;
  private readonly fixed?: LayoutKind;

  constructor(options: PlannerOptions = {}) {
    this.minHold = options.minHold ?? 2.4;
    this.pendingHold = options.pendingHold ?? 1.4;
    this.blend = options.blend ?? 0.45;
    this.fixed = options.fixed;
  }

  /** Feed one analysis sample (call once per frame or detection tick). */
  update(sample: LayoutSample): void {
    if (this.fixed) {
      if (this.current !== this.fixed) {
        this.commit(this.fixed, sample.t, sample.t);
      }
      return;
    }
    const decision = decideLayout(sample);
    const t = Math.max(0, sample.t);
    if (sample.sceneCut) this.lastSceneCut = t;
    if (!this.current) {
      this.commit(decision.layout, t, t);
      return;
    }
    if (decision.layout === this.current) {
      this.pending = null;
      this.pendingConfidence = 0;
      return;
    }
    if (decision.confidence < 0.5) return;
    if (this.pending !== decision.layout) {
      this.pending = decision.layout;
      this.pendingSince = t;
      this.pendingConfidence = decision.confidence;
      return;
    }
    this.pendingConfidence = Math.max(this.pendingConfidence, decision.confidence);
    const held = t - this.currentSince;
    const sustained = t - this.pendingSince;
    // Before the first switch the planner may have committed a neutral
    // fallback ("fit" while the first face is still being detected), so it
    // settles faster in the opening seconds instead of letterboxing a couple
    // of seconds of every clip.
    const warmup = this.entries.length === 0 && t < 4;
    const minHold = warmup ? Math.min(this.minHold, 1) : this.minHold;
    const pendingHold = warmup
      ? Math.min(this.pendingHold, 0.6)
      : this.pendingHold;
    // A hard scene cut is a natural place to change framing, so it may switch
    // sooner when the evidence is strong; otherwise both holds must pass.
    const sceneSwitch =
      t - this.lastSceneCut <= 1 &&
      this.pendingConfidence >= 0.7 &&
      held >= 1.2;
    if ((sustained >= pendingHold && held >= minHold) || sceneSwitch) {
      this.commit(decision.layout, t, this.pendingSince);
    }
  }

  private commit(layout: LayoutKind, t: number, _observedSince: number) {
    if (this.current) {
      this.entries.push({
        start: this.currentSince,
        end: Math.max(this.currentSince, t),
        layout: this.current,
      });
      this.previous = this.current;
      this.lastSwitch = t;
    }
    this.current = layout;
    this.currentSince = t;
    this.pending = null;
    this.pendingConfidence = 0;
  }

  /** Clear all state, e.g. between clips of a multi-clip export. */
  reset(): void {
    this.current = null;
    this.currentSince = 0;
    this.pending = null;
    this.pendingSince = 0;
    this.pendingConfidence = 0;
    this.previous = null;
    this.lastSwitch = -Infinity;
    this.lastSceneCut = -Infinity;
    this.entries = [];
    this.finalized = false;
  }

  /** Close the plan at the clip end. Safe to call more than once. */
  finalize(end: number): LayoutPlanEntry[] {
    if (this.current && !this.finalized) {
      this.entries.push({
        start: this.currentSince,
        end: Math.max(this.currentSince, end),
        layout: this.current,
      });
      this.finalized = true;
    }
    return this.plan;
  }

  get plan(): LayoutPlanEntry[] {
    return this.entries.map((entry) => ({ ...entry }));
  }

  get layout(): LayoutKind {
    return this.current ?? "fill";
  }

  /** Layout plus crossfade progress for the current source time. */
  transitionAt(t: number): LayoutTransition {
    if (!this.current) return { layout: "fill", from: null, weight: 1 };
    const elapsed = t - this.lastSwitch;
    if (this.previous && elapsed >= 0 && elapsed < this.blend) {
      return {
        layout: this.current,
        from: this.previous,
        weight: clamp01(elapsed / this.blend),
      };
    }
    return { layout: this.current, from: null, weight: 1 };
  }
}

/**
 * Gameplay + facecam framing for an output size. Vertical output stacks the
 * gameplay panel (58% of the available height) above the facecam with a small
 * gap; landscape output keeps them side by side. `seamY` is the height
 * fraction of the divider, where a caption reads without covering a face.
 */
export function gameplayLayout(
  width: number,
  height: number
): { vertical: boolean; seamY: number } {
  const vertical = height >= width;
  const gap = Math.max(4, Math.round(Math.min(width, height) * 0.014));
  if (!vertical) return { vertical, seamY: 0.5 };
  const gameH = Math.round((height - gap) * 0.58);
  return { vertical, seamY: (gameH + gap / 2) / height };
}

/**
 * Caption baseline for a layout. Multi-panel layouts put the caption on the
 * seam between panels; single-panel layouts keep the style's own position.
 */
export function layoutCaptionY(
  layout: LayoutKind,
  baseY: number,
  width: number,
  height: number
): number {
  const vertical = height >= width;
  switch (layout) {
    case "split":
      // Landscape split is side by side, so the middle of the frame crosses
      // both speakers' faces; only stacked (vertical) panels meet at 0.5.
      return vertical ? 0.5 : baseY;
    case "three":
      return 0.5;
    case "four":
      return 0.5;
    case "gameplay": {
      const gameplay = gameplayLayout(width, height);
      return gameplay.vertical ? gameplay.seamY : baseY;
    }
    default:
      return baseY;
  }
}

/** Human-readable layout name for the live badge (i18n maps the key). */
export function layoutLabelKey(layout: LayoutKind): string {
  return `layout.${layout}`;
}
