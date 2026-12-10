import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";

export type YouTubeHandle = {
  playRange: (start: number, end: number) => void;
  pause: () => void;
};

type Props = {
  videoId: string;
  title?: string;
  poster?: string;
  onReady?: (duration: number) => void;
};

type YTPlayer = {
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
};

type YTNamespace = {
  Player: new (
    element: HTMLElement | string,
    options: Record<string, unknown>
  ) => YTPlayer;
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    const timer = window.setTimeout(() => {
      apiPromise = null;
      reject(new Error("YouTube player timed out"));
    }, 9000);

    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      window.clearTimeout(timer);
      if (window.YT?.Player) resolve(window.YT);
      else {
        apiPromise = null;
        reject(new Error("YouTube player unavailable"));
      }
    };

    if (!document.getElementById("youtube-iframe-api")) {
      const script = document.createElement("script");
      script.id = "youtube-iframe-api";
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timer);
        apiPromise = null;
        reject(new Error("YouTube player failed to load"));
      };
      document.head.appendChild(script);
    }
  });

  return apiPromise;
}

const YouTubePlayer = React.forwardRef<YouTubeHandle, Props>(
  function YouTubePlayer({ videoId, title, poster, onReady }, ref) {
    const { t } = useLanguage();
    const hostRef = React.useRef<HTMLDivElement | null>(null);
    const playerRef = React.useRef<YTPlayer | null>(null);
    const stopRef = React.useRef<number | null>(null);
    const [failed, setFailed] = React.useState(false);
    const [ready, setReady] = React.useState(false);

    React.useImperativeHandle(
      ref,
      () => ({
        playRange(start: number, end: number) {
          const player = playerRef.current;
          if (!player) return;
          stopRef.current = end;
          player.seekTo(Math.max(0, start), true);
          player.playVideo();
        },
        pause() {
          stopRef.current = null;
          playerRef.current?.pauseVideo();
        },
      }),
      []
    );

    React.useEffect(() => {
      let disposed = false;
      let interval = 0;
      setReady(false);
      setFailed(false);
      const host = hostRef.current;
      if (!host) return;

      loadYouTubeApi()
        .then((YT) => {
          if (disposed || !hostRef.current) return;
          const mount = document.createElement("div");
          hostRef.current.replaceChildren(mount);
          playerRef.current = new YT.Player(mount, {
            videoId,
            playerVars: {
              playsinline: 1,
              rel: 0,
              modestbranding: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: (event: { target: YTPlayer }) => {
                if (disposed) return;
                setReady(true);
                const duration = event.target.getDuration();
                if (Number.isFinite(duration) && duration > 0) {
                  onReady?.(duration);
                }
              },
              onError: () => {
                if (!disposed) setFailed(true);
              },
            },
          });

          interval = window.setInterval(() => {
            const stop = stopRef.current;
            const player = playerRef.current;
            if (stop === null || !player) return;
            const now = player.getCurrentTime();
            if (now >= stop - 0.05) {
              player.pauseVideo();
              stopRef.current = null;
            }
          }, 120);
        })
        .catch(() => {
          if (!disposed) setFailed(true);
        });

      return () => {
        disposed = true;
        window.clearInterval(interval);
        try {
          playerRef.current?.destroy();
        } catch {
          // Player may already be gone after an embed error.
        }
        playerRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [videoId]);

    return (
      <div className="yt-shell">
        <div className="yt-frame">
          {failed ? (
            <div className="yt-fallback" role="status">
              <Icon name="youtube" size={26} />
              <p>{t("transcribe.ytBlocked")}</p>
              <a
                className="btn ghost"
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(
                  videoId
                )}`}
                target="_blank"
                rel="noreferrer noopener"
              >
                {t("transcribe.ytOpen")}
                <Icon name="arrow-up-right" size={14} />
              </a>
            </div>
          ) : (
            <>
              <div ref={hostRef} className="yt-mount" />
              {!ready && poster && (
                <img
                  className="yt-poster"
                  src={poster}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              )}
            </>
          )}
        </div>
        <div className="yt-meta">
          <span className="yt-badge">
            <Icon name="youtube" size={13} />
            {t("transcribe.ytSource")}
          </span>
          {title && <strong className="yt-title">{title}</strong>}
          <a
            className="yt-link"
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(
              videoId
            )}`}
            target="_blank"
            rel="noreferrer noopener"
          >
            {t("transcribe.ytOpen")}
            <Icon name="arrow-up-right" size={12} />
          </a>
        </div>
      </div>
    );
  }
);

export default YouTubePlayer;
