import React from "react";
import {
  drawCaptionFrame,
  QUALITY_SIZES,
  type CaptionStyle,
} from "../lib/exportVideo";

type Cue = { start: number; end: number; text: string; wordStart?: number };

type Props = {
  sourceUrl: string;
  kind: "audio" | "video";
  start: number;
  end: number;
  aspect: "9:16" | "1:1" | "16:9";
  style: CaptionStyle;
  cues: Cue[];
  words: Array<{ start: number; end: number }>;
  keywords: string[];
  /** Horizontal crop shift, -1 to 1, as in the export. */
  offsetX: number;
  headline?: string;
};

/**
 * Plays the clip in its final frame with the chosen caption style on top, so
 * style, trim and text can be judged before anything is rendered.
 */
export default function LiveFrame({
  sourceUrl,
  kind,
  start,
  end,
  aspect,
  style,
  cues,
  words,
  keywords,
  offsetX,
  headline,
}: Props) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [cue, setCue] = React.useState(0);
  const [word, setWord] = React.useState(0);
  const [opening, setOpening] = React.useState(true);
  const { width, height } = QUALITY_SIZES["720p"][aspect];

  React.useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const rewind = () => {
      video.currentTime = start;
      void video.play().catch(() => {
        // Autoplay can be refused; the first frame still shows the framing.
      });
    };
    const follow = () => {
      const now = video.currentTime;
      if (now >= end || now < start - 0.5) {
        rewind();
        return;
      }
      setOpening(now - start < 3);
      const index = cues.findIndex((item) => now < item.end);
      const shown = index < 0 ? cues.length - 1 : index;
      setCue(shown);
      const next = words.findIndex((item) => now < item.end);
      const active = next < 0 ? words.length - 1 : next;
      setWord(Math.max(0, active - (cues[shown]?.wordStart ?? 0)));
    };
    if (video.readyState >= 1) rewind();
    video.addEventListener("loadedmetadata", rewind);
    video.addEventListener("timeupdate", follow);
    return () => {
      video.removeEventListener("loadedmetadata", rewind);
      video.removeEventListener("timeupdate", follow);
    };
  }, [sourceUrl, start, end, cues, words]);

  const text = cues[Math.max(0, cue)]?.text ?? "";
  // An edited caption can have fewer words than were spoken.
  const active = Math.min(word, text.split(/\s+/).filter(Boolean).length - 1);
  React.useEffect(() => {
    if (!canvasRef.current) return;
    let live = true;
    const draw = () => {
      if (live && canvasRef.current) {
        drawCaptionFrame(canvasRef.current, style, text, keywords, active);
      }
    };
    draw();
    // Caption fonts load on first use; draw again once they are there.
    void document.fonts?.ready.then(draw);
    return () => {
      live = false;
    };
  }, [style, text, active, keywords, width, height]);

  return (
    <div
      className="live-frame"
      data-aspect={aspect}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      {kind === "video" && (
        <video
          ref={videoRef}
          src={sourceUrl}
          muted
          playsInline
          preload="auto"
          style={{ objectPosition: `${50 + offsetX * 50}% 50%` }}
        />
      )}
      {headline?.trim() && opening && (
        <span className="live-headline">{headline.trim()}</span>
      )}
      <canvas ref={canvasRef} width={width} height={height} />
    </div>
  );
}
