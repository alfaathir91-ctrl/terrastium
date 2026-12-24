import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import { useStudioView } from "../hooks/useStudioView";
import type { StudioView } from "../lib/studioTypes";
import StudioNav from "./StudioNav";
import StudioOverview from "./StudioOverview";
import TranscriptPanel from "./TranscriptPanel";
import StudioSettings from "./StudioSettings";
import Highlights from "./Highlights";
import type { HighlightClip } from "./Highlights";
import ExportModal from "./ExportModal";
import ExportMultiModal from "./ExportMultiModal";
import ClipPreviewModal from "./ClipPreviewModal";
import type { GenSettings } from "./GenerationSettings";
import { CAPTION_STYLES } from "../lib/exportVideo";
import {
  assetTagsFromName,
  type BrollAssetFile,
} from "../lib/broll";
import YouTubePlayer from "./YouTubePlayer";
import Icon from "./Icon";
import { parseImportUrl } from "../lib/youtube";
import { takeQueuedVideoImport } from "../lib/importQueue";
import { parseTimecode, formatTimecode } from "../lib/timecode";
import {
  mergeWindowSegments,
  normalizeProfile,
  overlayProfile,
  windowRanges,
} from "../lib/windowMerge";
import { fitsOriginal, runTokens } from "../lib/originalFile";
import { shiftSegment } from "../lib/sentenceSegments";
import {
  clearHistory,
  clearStoredProject,
  deleteHistoryEntry,
  loadHistory,
  loadStoredProject,
  saveHistoryEntry,
  saveStoredProject,
  type HistoryEntry,
} from "../lib/projectStore";
import {
  canExtractAudio,
  createSceneSampler,
  extractAudioFromMedia,
} from "../lib/extractAudio";
import { captureAudio } from "../lib/captureAudio";
import {
  highlightSeconds,
  loadRates,
  minuteRange,
  recordStage,
  totalSeconds,
  transcriptSeconds,
} from "../lib/timeEstimate";
import TimeLeft from "./TimeLeft";
import type {
  BadVisualRange,
  ObjectProfileEntry,
} from "../lib/clipIntelligence";

// The source video never leaves the browser (only a 5-minute audio window is
// sent for transcription), so this cap only bounds what the media element
// must stream. It is deliberately generous for long VODs.
const MAX_SOURCE_BYTES = 8 * 1024 * 1024 * 1024;
const HISTORY_DAYS = 7;

function historyIdFor(kind: string, name: string, duration: number) {
  return `${kind}:${name}:${Math.round(duration)}`;
}
const MAX_SOURCE_LABEL = "8 GB";
// Media above this size is not persisted to IndexedDB, keeping the saved
// project and the 7-day history light.
const PERSIST_MEDIA_MAX = 300 * 1024 * 1024;

const GEN_SETTINGS_KEY = "terrastium-gen-settings";
const DEFAULT_GEN_SETTINGS: GenSettings = {
  clipCount: 5,
  aspect: "9:16",
  style: "hormozi",
  focus: "",
};

function loadGenSettings(): GenSettings {
  try {
    const raw = localStorage.getItem(GEN_SETTINGS_KEY);
    if (!raw) return DEFAULT_GEN_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<GenSettings>;
    return {
      clipCount: [5, 10, 15, 20, 25].includes(Number(parsed.clipCount))
        ? Number(parsed.clipCount)
        : DEFAULT_GEN_SETTINGS.clipCount,
      aspect: (["9:16", "1:1", "16:9"] as GenSettings["aspect"][]).includes(
        parsed.aspect as GenSettings["aspect"]
      )
        ? (parsed.aspect as GenSettings["aspect"])
        : DEFAULT_GEN_SETTINGS.aspect,
      style: CAPTION_STYLES.includes(parsed.style as GenSettings["style"])
        ? (parsed.style as GenSettings["style"])
        : DEFAULT_GEN_SETTINGS.style,
      focus:
        typeof parsed.focus === "string" ? parsed.focus.slice(0, 120) : "",
    };
  } catch {
    return DEFAULT_GEN_SETTINGS;
  }
}

type Segment = {
  start: number;
  end: number;
  text: string;
  words?: Array<{ word: string; start: number; end: number }>;
};

type TranscribeResult = {
  text: string;
  word_count: number;
  language: string | null;
  language_probability: number | null;
  vtt: string;
  duration: number;
  segments: Segment[];
};

type Quota = {
  day: string;
  plan?: string;
  unlimited?: boolean;
  tokens_limit: number;
  tokens_used: number;
  tokens_remaining: number;
  seconds_used: number;
  seconds_limit: number;
  seconds_remaining: number;
  requests: number;
  max_request_seconds: number;
  max_bytes: number;
  highlight_limit: number;
  highlight_remaining: number;
};

type Source = {
  name: string;
  size: number;
  kind: "audio" | "video" | "youtube";
  url: string;
  youtubeId?: string;
  poster?: string;
  author?: string | null;
  durationSeconds?: number;
  embeddable?: boolean;
  /** Same-origin /api/yt-media paths resolved after rights confirmation. */
  streamVideoUrl?: string;
  streamAudioUrl?: string;
};

type FlowState =
  | "idle"
  | "validating"
  | "resolving"
  | "preview"
  | "sourceRequired"
  | "processing"
  | "ready"
  | "error";

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function extractionErrorKey(message: string) {
  if (message.includes("UNSUPPORTED")) return "transcribe.errorUnsupported";
  if (message.includes("NO_AUDIO") || message.includes("EMPTY_AUDIO")) {
    return "transcribe.errorNoAudio";
  }
  return "transcribe.errorExtract";
}

// Browser-side fallback: some resolver instances refuse datacenter egress
// but answer the user's own browser fine (CORS-enabled instance). The signed
// format URLs are registered with our Worker, which range-proxies them.
const BROWSER_RESOLVER_INSTANCES = [
  "https://invidious.darkness.services",
  "https://invi.susurrando.com",
  "https://echostreamz.com",
  "https://yt.chocolatemoo53.com",
];
const BROWSER_AUDIO_ITAGS = [140, 139, 251, 249, 250];
const BROWSER_VIDEO_ITAGS = [136, 137, 135, 134, 248, 247, 271, 18];

async function resolveViaBrowser(
  videoId: string
): Promise<{ videoUrl: string; audioUrl: string } | null> {
  for (const instance of BROWSER_RESOLVER_INSTANCES) {
    try {
      const res = await fetch(`${instance}/api/v1/videos/${videoId}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const body: any = await res.json();
      const all = [
        ...(Array.isArray(body?.adaptiveFormats) ? body.adaptiveFormats : []),
        ...(Array.isArray(body?.formatStreams) ? body.formatStreams : []),
      ];
      const pick = (itags: number[]) => {
        for (const itag of itags) {
          const found = all.find(
            (item: any) =>
              Number(item?.itag) === itag && typeof item?.url === "string" && item.url
          );
          if (found) return { itag, url: String(found.url) };
        }
        return null;
      };
      const video = pick(BROWSER_VIDEO_ITAGS);
      if (!video) continue;
      const audio = pick(BROWSER_AUDIO_ITAGS) || (video.itag === 18 ? video : null);
      if (!audio) continue;
      const reg = await fetch("/api/yt-media/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId,
          audioItag: audio.itag,
          audioUrl: audio.url,
          videoItag: video.itag,
          videoUrl: video.url,
        }),
      });
      const data: any = await reg.json().catch(() => null);
      if (reg.ok && data?.videoUrl && data?.audioUrl) {
        return { videoUrl: String(data.videoUrl), audioUrl: String(data.audioUrl) };
      }
    } catch {
      // try the next instance
    }
  }
  return null;
}

function mediaKindOf(file: File): "audio" | "video" | null {
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (["mp4", "mov", "m4v", "webm", "mkv"].includes(ext)) return "video";
  if (["mp3", "wav", "m4a", "ogg", "aac", "flac"].includes(ext)) return "audio";
  return null;
}

/** Length of a local media file in seconds; 0 when it cannot be read. */
function mediaSeconds(url: string, kind: "audio" | "video"): Promise<number> {
  return new Promise((resolve) => {
    const probe = document.createElement(kind);
    const finish = (seconds: number) => {
      window.clearTimeout(timer);
      probe.removeAttribute("src");
      resolve(seconds);
    };
    const timer = window.setTimeout(() => finish(0), 20000);
    probe.preload = "metadata";
    probe.onloadedmetadata = () =>
      finish(Number.isFinite(probe.duration) ? probe.duration : 0);
    probe.onerror = () => finish(0);
    probe.src = url;
  });
}

export default function Transcribe() {
  const { t } = useLanguage();
  const { view, navigate } = useStudioView();
  const [railOpen, setRailOpen] = React.useState(false);
  const [clips, setClips] = React.useState<HighlightClip[]>([]);
  const [seedClips, setSeedClips] = React.useState<HighlightClip[] | null>(
    null
  );
  const [history, setHistory] = React.useState<HistoryEntry[]>([]);
  const sourceBlobCacheRef = React.useRef<{ key: string; blob: Blob } | null>(
    null
  );
  const handleClipsChange = React.useCallback(
    (next: HighlightClip[]) => {
      setClips(next);
      // A restored seed is consumed by its first report so later
      // regenerations run the API again instead of re-seeding.
      setSeedClips((prev) => (prev ? null : prev));
    },
    []
  );
  const [source, setSource] = React.useState<Source | null>(null);
  const [upload, setUpload] = React.useState<File | null>(null);
  const [sceneCuts, setSceneCuts] = React.useState<number[]>([]);
  const [badVisual, setBadVisual] = React.useState<BadVisualRange[]>([]);
  const [energyProfile, setEnergyProfile] = React.useState<number[]>([]);
  const [poseProfile, setPoseProfile] = React.useState<number[]>([]);
  const [objectProfile, setObjectProfile] = React.useState<ObjectProfileEntry[]>([]);
  const [duration, setDuration] = React.useState(0);
  const [mediaReady, setMediaReady] = React.useState(false);
  const [extracting, setExtracting] = React.useState(false);
  const [extractPct, setExtractPct] = React.useState(0);
  const [extractRun, setExtractRun] = React.useState(0);
  const [startAtInput, setStartAtInput] = React.useState("");
  const captureOffsetRef = React.useRef(0);
  const [batch, setBatch] = React.useState<{
    index: number;
    total: number;
    from: number;
    to: number;
    stage: "extracting" | "transcribing";
    pct: number;
    overall: number;
  } | null>(null);
  const batchAbortRef = React.useRef<AbortController | null>(null);
  // Original local file, kept for faster-than-realtime window extraction.
  const sourceFileRef = React.useRef<Blob | null>(null);
  // Source URL whose whole-video run already started automatically.
  const autoBatchRef = React.useRef<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState<TranscribeResult | null>(null);
  const [resultId, setResultId] = React.useState(0);
  const [quota, setQuota] = React.useState<Quota | null>(null);
  const mediaRef = React.useRef<HTMLMediaElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const previewStopRef = React.useRef<number | null>(null);
  const [playhead, setPlayhead] = React.useState(0);
  const [exportTarget, setExportTarget] = React.useState<HighlightClip | null>(
    null
  );
  const [exportMultiTarget, setExportMultiTarget] = React.useState<
    HighlightClip[] | null
  >(null);
  const [previewRange, setPreviewRange] = React.useState<{
    start: number;
    end: number;
    title?: string;
    clip?: HighlightClip;
  } | null>(null);
  const [clipLayouts, setClipLayouts] = React.useState<Record<string, string>>(
    {}
  );
  const [brollAssets, setBrollAssets] = React.useState<BrollAssetFile[]>([]);
  const brollUrlsRef = React.useRef<string[]>([]);
  const [genSettings, setGenSettings] =
    React.useState<GenSettings>(loadGenSettings);
  const [regenerateCount, setRegenerateCount] = React.useState(0);
  const [forceRegenerate, setForceRegenerate] = React.useState(false);
  const [urlInput, setUrlInput] = React.useState("");
  const [flowState, setFlowState] = React.useState<FlowState>("idle");
  // The transcript is ready before the clips are: keep saying "processing"
  // until the clip search is over.
  const [findingClips, setFindingClips] = React.useState(false);
  const shownState: FlowState =
    flowState === "ready" && findingClips ? "processing" : flowState;
  const [rightsConfirmed, setRightsConfirmed] = React.useState(false);
  const [ytResolving, setYtResolving] = React.useState(false);
  const autoRunRef = React.useRef<File | null>(null);
  const ytAbortRef = React.useRef<AbortController | null>(null);
  const hasResultRef = React.useRef(false);
  const sourceRef = React.useRef<HTMLInputElement | null>(null);
  const originalRef = React.useRef<HTMLInputElement | null>(null);

  function cancelYouTubeExtraction() {
    ytAbortRef.current?.abort();
    ytAbortRef.current = null;
  }

  hasResultRef.current = !!result;
  const viewRef = React.useRef(view);
  viewRef.current = view;

  React.useEffect(() => {
    try {
      localStorage.setItem(GEN_SETTINGS_KEY, JSON.stringify(genSettings));
    } catch {
      // Storage unavailable; settings still apply for this session.
    }
  }, [genSettings]);

  // Stock b-roll library. Files stay on the device and live for this session;
  // tags come from the file name and can be edited to match what is said.
  const addBrollFiles = React.useCallback(async (files: File[]) => {
    const added: BrollAssetFile[] = [];
    for (const file of files) {
      if (!file.type.startsWith("video/")) continue;
      const url = URL.createObjectURL(file);
      brollUrlsRef.current.push(url);
      const duration = await new Promise<number | undefined>((resolve) => {
        const probe = document.createElement("video");
        probe.preload = "metadata";
        probe.onloadedmetadata = () => {
          resolve(Number.isFinite(probe.duration) ? probe.duration : undefined);
          probe.src = "";
        };
        probe.onerror = () => resolve(undefined);
        probe.src = url;
      });
      added.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        tags: assetTagsFromName(file.name),
        duration,
        blob: file,
        url,
      });
    }
    if (added.length) setBrollAssets((prev) => [...prev, ...added]);
  }, []);

  const removeBrollAsset = React.useCallback((id: string) => {
    setBrollAssets((prev) => {
      const target = prev.find((asset) => asset.id === id);
      if (target?.url) {
        URL.revokeObjectURL(target.url);
        brollUrlsRef.current = brollUrlsRef.current.filter(
          (url) => url !== target.url
        );
      }
      return prev.filter((asset) => asset.id !== id);
    });
  }, []);

  const updateBrollTags = React.useCallback((id: string, tags: string[]) => {
    setBrollAssets((prev) =>
      prev.map((asset) => (asset.id === id ? { ...asset, tags } : asset))
    );
  }, []);

  React.useEffect(
    () => () => {
      for (const url of brollUrlsRef.current) URL.revokeObjectURL(url);
      brollUrlsRef.current = [];
    },
    []
  );

  const maxRequestSeconds = quota?.max_request_seconds ?? 300;
  const maxRequestBytes = quota?.max_bytes ?? 5 * 1024 * 1024;
  const maxMin = Math.round((maxRequestSeconds / 60) * 10) / 10;
  const maxSecondsRef = React.useRef(maxRequestSeconds);
  maxSecondsRef.current = maxRequestSeconds;

  const loadQuota = React.useCallback(async () => {
    try {
      const res = await fetch("/api/quota");
      if (res.ok) setQuota((await res.json()) as Quota);
    } catch {
      // Quota meter is optional; ignore network failures here.
    }
  }, []);

  React.useEffect(() => {
    loadQuota();
  }, [loadQuota]);

  // Warn before leaving while transcription/capture work would be lost.
  React.useEffect(() => {
    if (!busy && !extracting) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [busy, extracting]);

  React.useEffect(() => {
    if (!railOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRailOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [railOpen]);

  // Restore the last completed project (if any) without re-spending quota:
  // the extraction guard sees an existing result, and Highlights is seeded
  // with the stored clips instead of auto-calling the API again.
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const entries = await loadHistory();
      if (!cancelled) setHistory(entries);
      const stored = await loadStoredProject();
      if (cancelled || !stored?.result || !stored.sourceMeta) return;
      const meta = stored.sourceMeta;
      const restoredResult = stored.result as TranscribeResult;
      if (Array.isArray(stored.sceneCuts)) setSceneCuts(stored.sceneCuts);
      if (Array.isArray(stored.badVisual))
        setBadVisual(stored.badVisual as BadVisualRange[]);
      if (Array.isArray(stored.energyProfile))
        setEnergyProfile(stored.energyProfile);
      if (Array.isArray(stored.poseProfile)) setPoseProfile(stored.poseProfile);
      if (Array.isArray(stored.objectProfile))
        setObjectProfile(stored.objectProfile as ObjectProfileEntry[]);
      if (stored.genSettings && typeof stored.genSettings === "object") {
        setGenSettings((prev) => ({ ...prev, ...(stored.genSettings as Partial<GenSettings>) }));
      }
      if (meta.kind === "youtube") {
        setSource({
          name: meta.name,
          size: 0,
          kind: "youtube",
          url: "",
          youtubeId: meta.youtubeId,
          poster: meta.poster,
          author: meta.author ?? null,
          durationSeconds: meta.durationSeconds,
          embeddable: meta.embeddable,
          streamVideoUrl: meta.streamVideoUrl,
          streamAudioUrl: meta.streamAudioUrl,
        });
        setDuration(meta.durationSeconds || stored.duration || 0);
      } else if (stored.fileBlob) {
        sourceFileRef.current = stored.fileBlob;
        setSource({
          name: meta.name,
          size: stored.fileBlob.size,
          kind: meta.kind,
          url: URL.createObjectURL(stored.fileBlob),
        });
        setDuration(stored.duration || restoredResult.duration || 0);
      } else {
        // Too large to keep in the browser: the clips are back, the file is not.
        setDuration(stored.duration || restoredResult.duration || 0);
      }
      if (stored.uploadBlob) {
        setUpload(
          new File(
            [stored.uploadBlob],
            stored.uploadName || "audio.webm",
            { type: stored.uploadType || stored.uploadBlob.type }
          )
        );
      }
      if (Array.isArray(stored.clips) && stored.clips.length) {
        setSeedClips(stored.clips as HighlightClip[]);
      }
      setResult(restoredResult);
      setResultId(1);
      setFlowState("ready");
    })();
    return () => {
      cancelled = true;
    };
    // Restore once on mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist completed projects so a refresh restores them (debounced).
  React.useEffect(() => {
    if (!result || !source) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          let fileBlob: Blob | undefined;
          if (
            source.kind !== "youtube" &&
            source.size <= PERSIST_MEDIA_MAX &&
            source.url.startsWith("blob:")
          ) {
            const cached = sourceBlobCacheRef.current;
            if (cached && cached.key === source.url) {
              fileBlob = cached.blob;
            } else {
              const res = await fetch(source.url);
              fileBlob = await res.blob();
              sourceBlobCacheRef.current = { key: source.url, blob: fileBlob };
            }
          }
          await saveStoredProject({
            version: 1,
            savedAt: Date.now(),
            sourceMeta: {
              name: source.name,
              kind: source.kind,
              youtubeId: source.youtubeId,
              poster: source.poster,
              author: source.author ?? null,
              durationSeconds: source.durationSeconds,
              embeddable: source.embeddable,
              streamVideoUrl: source.streamVideoUrl,
              streamAudioUrl: source.streamAudioUrl,
            },
            fileBlob,
            uploadBlob: upload ?? undefined,
            uploadName: upload?.name,
            uploadType: upload?.type,
            result,
            clips,
            genSettings,
            duration,
            sceneCuts,
            badVisual,
            energyProfile,
            poseProfile,
            objectProfile,
          });
          const entry: HistoryEntry = {
            id: historyIdFor(source.kind, source.name, duration),
            savedAt: Date.now(),
            name: source.name,
            kind: source.kind,
            duration,
            clipCount: clips.length,
            result,
            clips,
            genSettings,
          };
          await saveHistoryEntry(entry);
          setHistory((prev) =>
            [entry, ...prev.filter((item) => item.id !== entry.id)]
              .sort((a, b) => b.savedAt - a.savedAt)
              .slice(0, 20)
          );
        } catch {
          // Persistence is a convenience; never break the studio for it.
        }
      })();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    result,
    clips,
    genSettings,
    source,
    upload,
    duration,
    sceneCuts,
    badVisual,
    energyProfile,
    poseProfile,
    objectProfile,
  ]);

  // A link submitted from the landing page is waiting for the studio.
  React.useEffect(() => {
    const pending = takeQueuedVideoImport();
    if (pending) setUrlInput(pending);
  }, []);

  React.useEffect(() => {
    if (!source?.url) return;
    return () => URL.revokeObjectURL(source.url);
  }, [source]);

  React.useEffect(() => {
    if (!source || source.kind === "youtube" || !mediaReady) return;
    // A YouTube transcript already exists: the attached file is only the export
    // source, so there is no need to re-extract or re-transcribe it.
    if (hasResultRef.current) return;
    // Long sources are processed end to end automatically: every AI window,
    // not just the first one. Runs once per source (a failed/empty run stays
    // put instead of looping).
    if (
      duration > maxSecondsRef.current + 1 &&
      captureOffsetRef.current === 0
    ) {
      if (autoBatchRef.current === source.url) return;
      autoBatchRef.current = source.url;
      void processWholeVideo();
      return;
    }
    // Video always needs an audio track, and large audio files need to be cut
    // and compressed locally before they fit the AI request limit.
    // Small audio is sent as-is, unless the user asked for a start offset.
    if (
      source.kind === "audio" &&
      source.size <= maxRequestBytes &&
      captureOffsetRef.current === 0
    ) {
      return;
    }
    const controller = new AbortController();
    let cancelled = false;

    setExtracting(true);
    setExtractPct(0);
    setError("");

    const captureStartedAt = performance.now();
    captureAudio({
      url: source.url,
      blob: sourceFileRef.current ?? undefined,
      mediaDuration: duration,
      maxSeconds: maxSecondsRef.current,
      kind: source.kind,
      startSeconds: captureOffsetRef.current,
      onProgress: (pct) => {
        if (!cancelled) setExtractPct(pct);
      },
      signal: controller.signal,
    })
      .then(({ blob, mime, duration: extractedDuration, scenes, badVisual, energyProfile, poseProfile, objects }) => {
        if (scenes?.length) setSceneCuts(scenes);
        if (badVisual?.length) setBadVisual(badVisual);
        if (energyProfile?.length) setEnergyProfile(energyProfile);
        if (poseProfile?.length) setPoseProfile(poseProfile);
        if (objects?.length) setObjectProfile(objects);
        if (cancelled) return;
        recordStage(
          "extract",
          (performance.now() - captureStartedAt) / 1000,
          extractedDuration
        );
        const ext = mime.includes("mp4")
          ? "m4a"
          : mime.includes("ogg")
            ? "ogg"
            : "webm";
        const base = source.name.replace(/\.[^.]+$/, "");
        setUpload(new File([blob], `${base}.${ext}`, { type: mime }));
        if (extractedDuration > 0) setDuration(extractedDuration);
        setExtractPct(100);
      })
      .catch((err) => {
        if (cancelled) return;
        const message = String(err?.message || err);
        if (message.includes("ABORTED")) return;
        setError(t(extractionErrorKey(message)));
      })
      .finally(() => {
        if (!cancelled) setExtracting(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, mediaReady, maxRequestBytes, extractRun]);

  function applyFile(picked: File) {
    if (picked.size > MAX_SOURCE_BYTES) {
      setError(t("transcribe.errorTooBig", { max: MAX_SOURCE_LABEL }));
      return;
    }

    const kind = mediaKindOf(picked);
    if (!kind) {
      setError(t("transcribe.errorType"));
      return;
    }
    if (
      (kind === "video" || picked.size > maxRequestBytes) &&
      !canExtractAudio()
    ) {
      setError(t("transcribe.errorUnsupported"));
      return;
    }

    // The authorized file becomes the processing source. No transcript or
    // clips exist yet for a YouTube URL, so the normal pipeline runs next.
    cancelYouTubeExtraction();
    void clearStoredProject();
    captureOffsetRef.current = 0;
    setStartAtInput("");
    setError("");
    setResult(null);
    setClips([]);
    setRightsConfirmed(false);
    setExportTarget(null);
    setExportMultiTarget(null);
    setDuration(0);
    setExtractPct(0);
    setExtracting(false);
    setMediaReady(false);
    autoRunRef.current = null;
    setSceneCuts([]);
    setBadVisual([]);
    setEnergyProfile([]);
    setPoseProfile([]);
    setObjectProfile([]);
    setUpload(kind === "audio" && picked.size <= maxRequestBytes ? picked : null);
    sourceFileRef.current = picked;
    setSource({
      name: picked.name,
      size: picked.size,
      kind,
      url: URL.createObjectURL(picked),
    });
    setFlowState("processing");
  }

  // The transcript and clips are already there; the file only supplies the
  // media to export, so nothing is analysed or billed again.
  async function attachOriginal(picked: File) {
    const kind = mediaKindOf(picked);
    if (!kind) {
      setError(t("transcribe.errorType"));
      return;
    }
    if (picked.size > MAX_SOURCE_BYTES) {
      setError(t("transcribe.errorTooBig", { max: MAX_SOURCE_LABEL }));
      return;
    }
    const url = URL.createObjectURL(picked);
    const fileSeconds = await mediaSeconds(url, kind);
    if (!fileSeconds) {
      URL.revokeObjectURL(url);
      setError(t("transcribe.errorAudio"));
      return;
    }
    const fromLink = source?.kind === "youtube";
    const expectedSeconds = fromLink ? source.durationSeconds || 0 : duration;
    const fits = fitsOriginal({
      fileSeconds,
      expectedSeconds,
      lastClipEnd: clips.reduce((last, clip) => Math.max(last, clip.end), 0),
      exact: fromLink,
    });
    if (!fits) {
      URL.revokeObjectURL(url);
      setError(
        t("transcribe.originalMismatch", {
          file: formatTimecode(fileSeconds),
          expected: formatTimecode(expectedSeconds),
        })
      );
      return;
    }
    cancelYouTubeExtraction();
    setError("");
    setUpload(null);
    setMediaReady(false);
    sourceFileRef.current = picked;
    setSource({ name: picked.name, size: picked.size, kind, url });
    setDuration(fileSeconds);
    setFlowState("ready");
  }

  function onOriginalPick(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (picked) void attachOriginal(picked);
  }

  function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (picked) applyFile(picked);
  }

  function onAuthorizedPick(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked) return;
    if (!rightsConfirmed) {
      setError(t("transcribe.ytRightsRequired"));
      return;
    }
    if (result) void attachOriginal(picked);
    else applyFile(picked);
  }

  function reset() {
    cancelYouTubeExtraction();
    void clearStoredProject();
    captureOffsetRef.current = 0;
    setStartAtInput("");
    autoRunRef.current = null;
    setClips([]);
    setSource(null);
    sourceFileRef.current = null;
    setUpload(null);
    setDuration(0);
    setMediaReady(false);
    setExtracting(false);
    setExtractPct(0);
    setResult(null);
    setExportTarget(null);
    setExportMultiTarget(null);
    setSceneCuts([]);
    setBadVisual([]);
    setEnergyProfile([]);
    setPoseProfile([]);
    setObjectProfile([]);
    setError("");
    setUrlInput("");
    setPlayhead(0);
    setRightsConfirmed(false);
    setFlowState("idle");
  }

  async function loadFromUrl() {
    const raw = urlInput.trim();
    if (!raw) return;
    cancelYouTubeExtraction();
    void clearStoredProject();
    captureOffsetRef.current = 0;
    setStartAtInput("");

    setFlowState("validating");
    setError("");
    const parsed = parseImportUrl(raw);
    if (!parsed.ok) {
      setFlowState("error");
      const code = "code" in parsed ? parsed.code : "INVALID_URL";
      setError(t(`transcribe.importError.${code}`));
      return;
    }

    setResult(null);
    setClips([]);
    setExportTarget(null);
    setExportMultiTarget(null);
    setDuration(0);
    setExtractPct(0);
    setExtracting(false);
    setMediaReady(false);
    setUpload(null);
    setSceneCuts([]);
    setBadVisual([]);
    setEnergyProfile([]);
    setPoseProfile([]);
    setObjectProfile([]);
    autoRunRef.current = null;

    // Direct public media URLs keep the existing import path.
    if (parsed.target.provider === "direct") {
      setFlowState("resolving");
      try {
        const res = await fetch(
          `/api/proxy-media?url=${encodeURIComponent(parsed.target.url)}`
        );
        if (!res.ok) throw new Error("proxy");
        const blob = await res.blob();
        const contentType = blob.type || "video/mp4";
        const kind: "audio" | "video" = contentType.startsWith("audio/")
          ? "audio"
          : "video";
        const name =
          new URL(parsed.target.url).pathname.split("/").pop() ||
          "media-from-url";
        const file = new File([blob], name, { type: contentType });
        setUpload(
          kind === "audio" && blob.size <= maxRequestBytes ? file : null
        );
        setSource({
          name,
          size: blob.size,
          kind,
          url: URL.createObjectURL(file),
        });
        setFlowState("processing");
      } catch {
        setSource({ name: "media-url", size: 0, kind: "video", url: parsed.target.url });
        setError(t("transcribe.directLinkFailed"));
        setFlowState("error");
      }
      return;
    }

    // YouTube: metadata + preview only. No audiovisual content is fetched.
    setFlowState("resolving");
    try {
      const res = await fetch(
        `/api/youtube/metadata?url=${encodeURIComponent(parsed.target.url)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(
          t(`transcribe.importError.${data?.code || "API_UNAVAILABLE"}`)
        );
        setFlowState("error");
        return;
      }

      setRightsConfirmed(false);
      setSource({
        name: String(data.title || `YouTube ${data.videoId}`),
        size: 0,
        kind: "youtube",
        url: "",
        youtubeId: String(data.videoId),
        poster:
          data.thumbnail ||
          `https://i.ytimg.com/vi/${data.videoId}/hqdefault.jpg`,
        author: data.channelTitle || null,
        durationSeconds: Number(data.durationSeconds) || 0,
        embeddable: data.embeddable !== false,
      });
      setDuration(Number(data.durationSeconds) || 0);
      setFlowState("preview");
    } catch {
      setError(t("transcribe.importError.API_UNAVAILABLE"));
      setFlowState("error");
    }
  }

  // Direct link import: resolve streams through the Worker, extract the
  // opening minutes of audio in the browser, then let the normal auto-run
  // transcribe pipeline take over from the prepared upload.
  async function useYouTubeLink() {
    if (!source?.youtubeId || ytResolving || extracting) return;
    if (!rightsConfirmed) {
      setError(t("transcribe.ytRightsRequired"));
      return;
    }
    if (!canExtractAudio()) {
      setError(t("transcribe.errorUnsupported"));
      return;
    }
    // Do not spend minutes capturing audio the daily quota cannot pay for.
    const remainingSeconds = quota?.seconds_remaining;
    if (
      typeof remainingSeconds === "number" &&
      remainingSeconds < 30
    ) {
      setError(t("transcribe.errorQuota"));
      return;
    }
    const captureCapSeconds = Math.max(
      30,
      Math.min(
        maxSecondsRef.current,
        typeof remainingSeconds === "number"
          ? Math.floor(remainingSeconds)
          : maxSecondsRef.current
      )
    );
    const controller = new AbortController();
    ytAbortRef.current = controller;
    const videoId = source.youtubeId;
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    setYtResolving(true);
    setError("");
    let streamVideoUrl = "";
    let streamAudioUrl = "";
    let serverVideoItag = 0;
    try {
      const res = await fetch(
        `/api/youtube/streams?url=${encodeURIComponent(watchUrl)}`
      );
      const data = await res.json().catch(() => null);
      if (res.ok) {
        streamVideoUrl = String(data?.videoUrl || "");
        streamAudioUrl = String(data?.audioUrl || "");
        serverVideoItag = Number(data?.videoItag || 0);
      }
    } catch {
      // fall back to browser-side resolution below
    }
    // Server resolvers may only offer muxed 360p; the browser often reaches
    // adaptive formats the datacenter cannot. Try to upgrade, keep 360p if not.
    if (streamVideoUrl && serverVideoItag === 18) {
      const upgraded = await resolveViaBrowser(videoId);
      if (upgraded) {
        streamVideoUrl = upgraded.videoUrl;
        streamAudioUrl = upgraded.audioUrl;
      }
    }
    if (!streamVideoUrl || !streamAudioUrl) {
      const viaBrowser = await resolveViaBrowser(videoId);
      if (viaBrowser) {
        streamVideoUrl = viaBrowser.videoUrl;
        streamAudioUrl = viaBrowser.audioUrl;
      }
    }
    if (!streamVideoUrl || !streamAudioUrl) {
      if (ytAbortRef.current === controller) ytAbortRef.current = null;
      setError(t("transcribe.ytLinkFailed"));
      setYtResolving(false);
      return;
    }
    setSource((prev) =>
      prev && prev.youtubeId === videoId
        ? { ...prev, streamVideoUrl, streamAudioUrl }
        : prev
    );

    setExtracting(true);
    setExtractPct(0);
    // Sample scene cuts from a parallel muted video element while the audio
    // extraction runs in realtime (same duration, no extra waiting).
    const sceneVideo = document.createElement("video");
    sceneVideo.crossOrigin = "anonymous";
    sceneVideo.src = streamVideoUrl;
    sceneVideo.muted = true;
    sceneVideo.playsInline = true;
    sceneVideo.preload = "auto";
    sceneVideo.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
    document.body.appendChild(sceneVideo);
    const sampler = createSceneSampler(() => sceneVideo);
    const sceneTimer = window.setInterval(() => {
      sampler.sample(sceneVideo.currentTime);
      void sampler.analyze(performance.now());
    }, 250);
    void sceneVideo.play().catch(() => {});
    try {
      // Speech preflight: transcribe only the first minute before committing
      // to a full realtime capture, so music/no-speech sources stop early
      // instead of burning the whole daily quota. When the sample already
      // covers the whole capture (short video or tight quota), reuse it.
      const sampleCapSeconds = Math.min(60, captureCapSeconds);
      const sample = await captureAudio({
        url: streamAudioUrl,
        mediaDuration: source.durationSeconds,
        maxSeconds: sampleCapSeconds,
        kind: "audio",
        onProgress: (pct) =>
          setExtractPct(
            sampleCapSeconds >= captureCapSeconds
              ? pct
              : Math.round(pct * 0.25)
          ),
        signal: controller.signal,
      });
      const preRes = await fetch(
        `/api/transcribe?duration=${encodeURIComponent(sample.duration.toFixed(2))}`,
        {
          method: "POST",
          headers: { "Content-Type": sample.blob.type || sample.mime },
          body: sample.blob,
        }
      );
      const preData = await preRes.json().catch(() => null);
      loadQuota();
      if (!preRes.ok) {
        setError(
          preData?.code === "AI_DAILY_LIMIT"
            ? t("transcribe.errorAiLimit")
            : preRes.status === 429
            ? t("transcribe.errorQuota")
            : t("transcribe.errorGeneric")
        );
        setFlowState("error");
        return;
      }
      if (!preData?.segments?.length) {
        setError(t("transcribe.noSpeech"));
        setFlowState("error");
        return;
      }
      const metaDuration = source.durationSeconds || 0;
      const sampleCoversAll =
        sampleCapSeconds >= captureCapSeconds ||
        (metaDuration > 0 && sample.duration >= metaDuration - 2);
      if (sampleCoversAll) {
        const sampleExt = sample.mime.includes("mp4")
          ? "m4a"
          : sample.mime.includes("ogg")
            ? "ogg"
            : "webm";
        const sampleBase = (source.name || `youtube-${videoId}`).replace(
          /\.[^.]+$/,
          ""
        );
        setUpload(
          new File([sample.blob], `${sampleBase}.${sampleExt}`, {
            type: sample.mime,
          })
        );
        if (sample.energyProfile?.length) setEnergyProfile(sample.energyProfile);
        if (sample.duration > 0) setDuration(sample.duration);
        setResult(preData as TranscribeResult);
        setResultId((id) => id + 1);
        setFlowState("ready");
        followToClips();
        return;
      }
      setExtractPct(25);
      const { blob, mime, duration: extractedDuration, energyProfile: ytEnergy } =
        await captureAudio({
          url: streamAudioUrl,
          mediaDuration: source.durationSeconds,
          maxSeconds: captureCapSeconds,
          kind: "audio",
          onProgress: (pct) => setExtractPct(25 + Math.round(pct * 0.75)),
          signal: controller.signal,
        });
      const ext = mime.includes("mp4")
        ? "m4a"
        : mime.includes("ogg")
          ? "ogg"
          : "webm";
      const base = (source.name || `youtube-${videoId}`).replace(/\.[^.]+$/, "");
      setUpload(new File([blob], `${base}.${ext}`, { type: mime }));
      if (ytEnergy?.length) setEnergyProfile(ytEnergy);
      if (extractedDuration > 0) setDuration(extractedDuration);
    } catch (err) {
      const message = String((err as Error)?.message || err);
      if (!message.includes("ABORTED")) {
        setError(t(extractionErrorKey(message)));
      }
    } finally {
      if (ytAbortRef.current === controller) ytAbortRef.current = null;
      window.clearInterval(sceneTimer);
      try {
        sceneVideo.pause();
        sceneVideo.removeAttribute("src");
        sceneVideo.load();
        sceneVideo.remove();
      } catch {
        // ignore
      }
      if (sampler.cuts.length) setSceneCuts(sampler.cuts);
      const bad = sampler.badVisual();
      if (bad.length) setBadVisual(bad);
      const pose = sampler.poseProfile();
      if (pose.length) setPoseProfile(pose);
      const objs = sampler.objects();
      if (objs.length) setObjectProfile(objs);
      setExtracting(false);
      setYtResolving(false);
    }
  }

  // Someone still waiting on the import page is taken to the clip search, where
  // the countdown continues; anyone who moved on stays where they are.
  function followToClips() {
    if (viewRef.current === "import") navigate("highlights");
  }

  function onMediaError() {
    setError(t("transcribe.errorAudio"));
    setFlowState("error");
  }

  function onMediaReady(event: React.SyntheticEvent<HTMLMediaElement>) {
    const mediaDuration = event.currentTarget.duration;
    if (Number.isFinite(mediaDuration) && mediaDuration > 0) {
      setDuration(mediaDuration);
    }
    setMediaReady(true);
  }

  function onTimeUpdate(event: React.SyntheticEvent<HTMLMediaElement>) {
    setPlayhead(event.currentTarget.currentTime);
    const stop = previewStopRef.current;
    if (stop !== null && event.currentTarget.currentTime >= stop) {
      event.currentTarget.pause();
      previewStopRef.current = null;
    }
  }

  function previewClip(start: number, end: number, title?: string) {
    const hasYoutubeEmbed =
      source?.kind === "youtube" &&
      Boolean(source.youtubeId) &&
      source.embeddable !== false;
    const hasVideo = Boolean(
      source?.kind === "youtube" ? source?.streamVideoUrl : source?.url
    );
    const hasAudio = Boolean(
      source?.kind === "youtube" ? source?.streamAudioUrl : source?.url
    );
    if (!hasYoutubeEmbed && !hasVideo && !hasAudio) {
      setError(t("transcribe.previewNeedsStream"));
      return;
    }
    setError("");
    const matched = clips.find(
      (clip) =>
        Math.abs(clip.start - start) < 0.01 && Math.abs(clip.end - end) < 0.01
    );
    setPreviewRange({ start, end, title, clip: matched });
  }

  // The preview only carries the range, so rebuild a full clip when the
  // previewed range did not come from a highlight card.
  function exportFromPreview() {
    if (!previewRange) return;
    const clip = previewRange.clip ?? {
      start: previewRange.start,
      end: previewRange.end,
      title: previewRange.title || source?.name || t("export.title"),
      hook: "",
      reason: "",
      virality: 0,
      emoji: "🎬",
      keywords: [],
    };
    setPreviewRange(null);
    setExportTarget(clip);
  }

  function openHistory(entry: HistoryEntry) {
    const currentId = source
      ? historyIdFor(source.kind, source.name, duration)
      : null;
    // Media only belongs to the latest project; older ones reopen without it.
    if (entry.id !== currentId) {
      setSource(null);
      sourceFileRef.current = null;
      setUpload(null);
      setMediaReady(false);
      setExtracting(false);
      setDuration(entry.duration || 0);
      captureOffsetRef.current = 0;
      setStartAtInput("");
    }
    setResult(entry.result as TranscribeResult);
    setSeedClips((entry.clips as HighlightClip[]) || []);
    setGenSettings((prev) => ({
      ...prev,
      ...(entry.genSettings as Partial<GenSettings>),
    }));
    setExportTarget(null);
    setExportMultiTarget(null);
    setError("");
    setFlowState("ready");
    setResultId((value) => value + 1);
    goTo("transcript");
  }

  async function removeHistory(id: string) {
    await deleteHistoryEntry(id);
    setHistory((prev) => prev.filter((entry) => entry.id !== id));
  }

  async function removeAllHistory() {
    await clearHistory();
    setHistory([]);
  }

  // Re-capture the 5-minute AI window from a chosen timestamp so long VODs
  // can be clipped anywhere, not just from the beginning.
  function reprocessFromOffset() {
    const parsed = parseTimecode(startAtInput);
    if (parsed === null) {
      setError(t("transcribe.errorStartAt"));
      return;
    }
    if (duration > 0 && parsed >= duration - 1) {
      setError(t("transcribe.errorStartAt"));
      return;
    }
    captureOffsetRef.current = parsed;
    setUpload(null);
    setResult(null);
    setClips([]);
    setSeedClips(null);
    setExportTarget(null);
    setExportMultiTarget(null);
    setFlowState("processing");
    setExtractRun((run) => run + 1);
  }

  /**
   * Transcribe the whole source window by window and merge the results.
   * The AI request is capped at a few minutes, so a long VOD is captured
   * 0:00-5:00, 5:00-10:00, ... instead of only the beginning. Windows are
   * sequential because capture happens in realtime in one media element.
   */
  async function processWholeVideo() {
    if (!source || busy || extracting || batch) return;
    if (duration <= 0) {
      setError(t("transcribe.errorGeneric"));
      return;
    }
    if (source.kind === "youtube" && !rightsConfirmed) {
      setError(t("transcribe.ytRightsRequired"));
      return;
    }
    const windowSeconds = Math.max(30, maxSecondsRef.current);
    const ranges = windowRanges(duration, windowSeconds);
    if (ranges.length <= 1) return;
    const total = ranges.length;

    // Never spend half a balance on a video the rest cannot pay for.
    const needed = runTokens(duration, genSettings.clipCount);
    if (quota && !quota.unlimited && needed > quota.tokens_remaining) {
      setError(
        t("transcribe.errorQuotaRun", {
          needed,
          left: Math.max(0, Math.floor(quota.tokens_remaining)),
        })
      );
      setFlowState("error");
      return;
    }

    let mediaUrl = source.url;
    let mediaKind: "audio" | "video" =
      source.kind === "audio" ? "audio" : "video";
    if (source.kind === "youtube") {
      try {
        const res = await fetch(
          `/api/youtube/streams?url=${encodeURIComponent(
            `https://www.youtube.com/watch?v=${source.youtubeId}`
          )}`
        );
        const data = await res.json().catch(() => null);
        mediaUrl = String(data?.audioUrl || data?.videoUrl || "");
        mediaKind = "audio";
        if (!mediaUrl) throw new Error("STREAM_FAILED");
      } catch {
        setError(t("transcribe.ytLinkFailed"));
        setFlowState("error");
        return;
      }
    }

    const controller = new AbortController();
    batchAbortRef.current = controller;
    setBusy(true);
    setError("");
    setClips([]);
    setSeedClips(null);
    setExportTarget(null);
    setExportMultiTarget(null);
    setFlowState("processing");
    setResult(null);

    const merged: Segment[] = [];
    const scenes: number[] = [];
    const bucketCount = Math.max(1, Math.ceil(duration));
    const energy = new Array<number>(bucketCount).fill(0);
    const pose = new Array<number>(bucketCount).fill(0);
    let lastPayload: TranscribeResult | null = null;
    let failed = false;
    let transcribed = 0;
    // Half of the bar is preparing audio, the other half is transcribing it.
    const overallPct = (prepared: number) =>
      Math.round(((prepared + transcribed) / (2 * total)) * 100);

    const transcribeWindow = async (
      blob: Blob,
      mime: string,
      seconds: number,
      from: number,
      to: number
    ) => {
      const startedAt = performance.now();
      const res = await fetch(
        `/api/transcribe?duration=${encodeURIComponent(seconds.toFixed(2))}`,
        {
          method: "POST",
          headers: { "Content-Type": mime || "application/octet-stream" },
          body: blob,
          signal: controller.signal,
        }
      );
      const data = (await res.json().catch(() => null)) as
        | (TranscribeResult & { detail?: string; code?: string })
        | null;
      if (!res.ok) {
        setError(
          data?.code === "AI_DAILY_LIMIT"
            ? t("transcribe.errorAiLimit")
            : res.status === 429
            ? t("transcribe.errorQuota")
            : data?.detail || t("transcribe.errorGeneric")
        );
        failed = true;
        return;
      }
      recordStage(
        "transcribe",
        (performance.now() - startedAt) / 1000,
        seconds / 60
      );
      lastPayload = data;
      mergeWindowSegments(merged, data?.segments || [], from, to);
      transcribed += 1;
      loadQuota();
    };
    // The window being transcribed while the next one is prepared. It settles
    // instead of rejecting, so a failure is reported where it is awaited.
    let inFlight: Promise<unknown> = Promise.resolve(null);
    const settleInFlight = async () => {
      const problem = await inFlight;
      inFlight = Promise.resolve(null);
      if (problem) throw problem;
    };

    // Faster-than-realtime path: decode/encode each window with WebCodecs.
    // Falls back to realtime capture per window when unavailable. Imported
    // lazily so the media-encoding chunk stays out of the main bundle.
    const { createFastExtractor } = await import("../lib/fastExtract");
    const fastExtractor = source.kind === "youtube"
      ? mediaUrl
        ? await createFastExtractor({ url: mediaUrl })
        : null
      : sourceFileRef.current
        ? await createFastExtractor({ blob: sourceFileRef.current })
        : null;

    try {
      for (let i = 0; i < total; i++) {
        if (controller.signal.aborted) break;
        const [from, to] = ranges[i];
        setBatch({
          index: i + 1,
          total,
          from,
          to,
          stage: "extracting",
          pct: 0,
          overall: overallPct(i),
        });
        const extractStartedAt = performance.now();
        const onExtractProgress = (pct: number) =>
          setBatch((prev) =>
            prev
              ? {
                  ...prev,
                  pct,
                  overall: overallPct(i + pct / 100),
                }
              : prev
          );
        const fastWindow = fastExtractor
          ? await fastExtractor.extractWindow(from, to, {
              onProgress: onExtractProgress,
              signal: controller.signal,
            })
          : null;
        let windowBlob: Blob;
        let windowMime: string;
        let windowDuration: number;
        if (fastWindow) {
          windowBlob = fastWindow.blob;
          windowMime = fastWindow.mime;
          windowDuration = to - from;
          overlayProfile(energy, fastWindow.energyProfile, from);
        } else {
          const window = await extractAudioFromMedia({
            url: mediaUrl,
            maxSeconds: to - from,
            kind: mediaKind,
            startSeconds: from,
            onProgress: onExtractProgress,
            signal: controller.signal,
          });
          if (window.scenes?.length) scenes.push(...window.scenes);
          overlayProfile(energy, window.energyProfile, from);
          overlayProfile(pose, window.poseProfile, from);
          windowBlob = window.blob;
          windowMime = window.mime;
          windowDuration = window.duration;
        }
        if (controller.signal.aborted) break;
        recordStage(
          "extract",
          (performance.now() - extractStartedAt) / 1000,
          windowDuration
        );
        setBatch((prev) =>
          prev
            ? {
                ...prev,
                stage: "transcribing",
                pct: 100,
                overall: overallPct(i + 1),
              }
            : prev
        );
        // One transcription at a time keeps the transcript in order.
        await settleInFlight();
        if (failed) break;
        inFlight = transcribeWindow(
          windowBlob,
          windowMime,
          windowDuration,
          from,
          to
        ).then(
          () => null,
          (err) => err
        );
      }
      await settleInFlight();
    } catch (err) {
      const message = String((err as Error)?.message || err);
      if (!message.includes("ABORTED")) {
        setError(t(extractionErrorKey(message)));
      }
      failed = true;
    } finally {
      // Never leave a transcription writing into a finished run.
      await inFlight;
      fastExtractor?.dispose();
      batchAbortRef.current = null;
      setBatch(null);
      setBusy(false);
      if (scenes.length) setSceneCuts(scenes.sort((a, b) => a - b));
      if (energy.some((value) => value > 0)) setEnergyProfile(normalizeProfile(energy));
      if (pose.some((value) => value > 0)) setPoseProfile(normalizeProfile(pose));
      if (merged.length && lastPayload) {
        merged.sort((a, b) => a.start - b.start);
        setResult({
          ...lastPayload,
          duration,
          segments: merged,
          text: merged.map((segment) => segment.text).join(" ").trim(),
        });
        setResultId((id) => id + 1);
        setFlowState(failed ? "error" : "ready");
        if (!failed) followToClips();
      } else if (!failed) {
        setError(t("transcribe.noSpeech"));
        setFlowState("error");
      }
    }
  }

  async function transcribe() {
    if (!upload || busy || extracting) return;
    if (upload.size > maxRequestBytes) {
      setError(t("transcribe.errorRequestTooBig"));
      return;
    }
    if (duration > maxRequestSeconds) {
      setError(t("transcribe.errorTooLong", { maxMin }));
      return;
    }
    if (duration <= 0) {
      setError(t("transcribe.errorGeneric"));
      return;
    }

    setBusy(true);
    setError("");
    const startedAt = performance.now();

    try {
      const res = await fetch(
        `/api/transcribe?duration=${encodeURIComponent(duration.toFixed(2))}`,
        {
          method: "POST",
          headers: {
            "Content-Type": upload.type || "application/octet-stream",
          },
          body: upload,
        }
      );
      const data = await res.json();

      if (!res.ok) {
        if (data?.code === "AI_DAILY_LIMIT") {
          setError(t("transcribe.errorAiLimit"));
        } else if (res.status === 429) setError(t("transcribe.errorQuota"));
        else if (res.status === 413) setError(t("transcribe.errorRequestTooBig"));
        else {
          setError(
            data?.detail || data?.error || t("transcribe.errorGeneric")
          );
        }
        return;
      }

      recordStage(
        "transcribe",
        (performance.now() - startedAt) / 1000,
        duration / 60
      );
      // Segments come back relative to the captured window; shift them onto
      // the original video timeline so preview/export line up.
      const offset = captureOffsetRef.current;
      const payload = data as TranscribeResult;
      const shifted: TranscribeResult =
        offset > 0
          ? {
              ...payload,
              duration: offset + (Number(payload.duration) || 0),
              segments: (payload.segments || []).map((segment) =>
                shiftSegment(segment, offset)
              ),
            }
          : payload;
      setResult(shifted);
      setResultId((id) => id + 1);
      setFlowState("ready");
      followToClips();
      setExportTarget(null);
      loadQuota();
    } catch {
      setError(t("transcribe.errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  React.useEffect(() => {
    if (!upload || busy || extracting || result || duration <= 0) return;
    if (autoRunRef.current === upload) return;
    autoRunRef.current = upload;
    void transcribe();
    // Auto-run once per uploaded file so the dashboard goes straight to clips.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upload, busy, extracting, duration, result]);

  const usedPct =
    quota && !quota.unlimited
      ? Math.min(
          100,
          Math.round((quota.seconds_used / Math.max(1, quota.seconds_limit)) * 100)
        )
      : 0;

  const ytEstimateSeconds =
    source?.kind === "youtube" && source.durationSeconds
      ? Math.max(
          0,
          Math.min(
            source.durationSeconds,
            maxRequestSeconds,
            quota?.seconds_remaining
              ? Math.floor(quota.seconds_remaining)
              : source.durationSeconds
          )
        )
      : 0;

  // Read again whenever a stage starts or ends, so finished stages count.
  const rates = React.useMemo(
    () => loadRates(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, extracting, busy, resultId]
  );
  const { clipCount } = genSettings;
  // A YouTube link is captured up to the request limit; files run end to end.
  const jobSeconds =
    source?.kind === "youtube" ? ytEstimateSeconds : duration;
  const jobRange =
    jobSeconds > 0
      ? minuteRange(
          totalSeconds(
            {
              duration: jobSeconds,
              count: clipCount,
              windowSeconds: maxRequestSeconds,
            },
            rates
          )
        )
      : null;
  const findSeconds = highlightSeconds(clipCount, jobSeconds, rates);
  const captureSeconds = Math.min(jobSeconds, maxRequestSeconds);

  // A link only recommends moments. Exports always come from the user's file.
  const exportSourceUrl =
    source && source.kind !== "youtube" ? source.url : undefined;
  const exportKind: "audio" | "video" =
    source?.kind === "audio" ? "audio" : "video";
  const needsOriginal = Boolean(
    result?.segments.length && clips.length && !exportSourceUrl
  );

  let actionHint = t("transcribe.audioReady");
  if (source?.kind === "video") {
    if (extracting) actionHint = t("transcribe.extracting");
    else if (upload) actionHint = t("transcribe.videoNote", { maxMin });
    else actionHint = t("transcribe.preparing");
  } else if (source?.kind === "audio") {
    if (extracting) actionHint = t("transcribe.preparing");
    else if (upload && source.size > maxRequestBytes) {
      actionHint = t("transcribe.audioNote", { maxMin });
    }
  }

  const goTo = (next: StudioView) => {
    navigate(next);
    setRailOpen(false);
    if (next === "import") {
      window.setTimeout(() => {
        document
          .querySelector<HTMLInputElement>(".url-row input")
          ?.focus({ preventScroll: true });
      }, 60);
    }
  };

  const openNewImport = () => {
    // Keep the current project until a new file is actually chosen, so
    // cancelling the file dialog does not destroy the user's work.
    inputRef.current?.click();
    goTo("import");
  };

  const viewStyle = (target: StudioView) =>
    view === target ? undefined : { display: "none" as const };

  const segmentCount = result?.segments.length ?? 0;

  return (
    <>
      <div className="studio-shell">
        <button
          type="button"
          className="icon-btn studio-rail-toggle"
          onClick={() => setRailOpen((open) => !open)}
          aria-label={t("studio.nav.toggle")}
          aria-expanded={railOpen}
        >
          <Icon name={railOpen ? "close" : "menu"} size={19} />
        </button>

        {railOpen && (
          <button
            type="button"
            className="studio-rail-backdrop"
            aria-label={t("studio.nav.toggle")}
            onClick={() => setRailOpen(false)}
          />
        )}

        <StudioNav
          view={view}
          onNavigate={goTo}
          projectName={source?.name || null}
          flowLabel={t(`transcribe.state.${shownState}`)}
          flowState={shownState}
          segmentCount={segmentCount}
          clipCount={clips.length}
          quota={quota}
          onNewImport={openNewImport}
          className={railOpen ? "open" : ""}
        />

        <div className="studio-main">
          <header className="studio-hero" data-has-source={Boolean(source)}>
            <div className="studio-hero-copy">
              <span className="eyebrow">
                <span className="eyebrow-dot" />
                {t("dashboard.kicker")}
              </span>
              <h1>{t("dashboard.title")}</h1>
              <p>{t("dashboard.subtitle")}</p>
            </div>
            <div className="studio-hero-meta">
              {source && (
                <span className="studio-hero-source mono" title={source.name}>
                  {source.name}
                </span>
              )}
              <span className="studio-hero-fact">
                <span>{t("studio.overview.statLength")}</span>
                <strong className="mono">
                  {duration > 0 ? formatTime(duration) : "00:00"}
                </strong>
              </span>
              <span className="studio-hero-fact">
                <span>{t("studio.overview.statSegments")}</span>
                <strong className="mono">{segmentCount}</strong>
              </span>
              <span className="studio-hero-fact">
                <span>{t("studio.overview.statClips")}</span>
                <strong className="mono">{clips.length}</strong>
              </span>
            </div>
          </header>

          <div className="studio-content">
            <div
              className="studio-view"
              data-active={view === "overview"}
              style={viewStyle("overview")}
            >
              <div className="studio-panel">
                <StudioOverview
                  source={source}
                  duration={duration}
                  segmentCount={segmentCount}
                  clips={clips}
                  quota={quota}
                  history={history}
                  historyDays={HISTORY_DAYS}
                  onOpenHistory={openHistory}
                  onDeleteHistory={removeHistory}
                  onClearHistory={removeAllHistory}
                  onPick={openNewImport}
                  onNavigate={goTo}
                />
              </div>
            </div>

            <div
              className="studio-view"
              data-active={view === "import"}
              style={viewStyle("import")}
            >
              <section
                className="tool glass studio-panel"
                aria-busy={busy || extracting}
              >
                <span className="panel-aurora" aria-hidden="true" />

                <header className="tool-head">
        <div className="tool-title">
          <span className="tool-icon">
            <Icon name="wand" size={21} />
          </span>
          <div>
            <span className="eyebrow">{t("transcribe.kicker")}</span>
            <h2>{t("transcribe.title")}</h2>
            <p className="muted">{t("transcribe.subtitle")}</p>
          </div>
        </div>
        <div className="head-badges">
          <span className="flow-state" data-state={shownState} role="status">
            {t(`transcribe.state.${shownState}`)}
          </span>
          <button
            type="button"
            className="btn ghost"
            onClick={() => goTo("settings")}
          >
            <Icon name="settings" size={14} />
            {t("transcribe.settings")}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              setForceRegenerate(true);
              setRegenerateCount((c) => c + 1);
            }}
            disabled={!result}
          >
            <Icon name="rotate-ccw" size={14} />
            {t("transcribe.regenerate")}
          </button>
        </div>
      </header>

      {quota && (
        <div className="quota">
          <div className="quota-row">
            <span className="quota-label">
              <Icon name="waveform" size={15} />
              {t("transcribe.quota")}
            </span>
            <span className="mono">
              {quota.unlimited ? (
                t("studio.quotaUnlimited")
              ) : (
                <>
                  {Math.round(quota.tokens_remaining)} {t("transcribe.tokens")}{" "}
                  {t("transcribe.remaining")}
                </>
              )}
            </span>
          </div>
          <div
            className="quota-bar"
            role="progressbar"
            aria-label={t("transcribe.quota")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={usedPct}
          >
            <div style={{ width: `${usedPct}%` }} />
          </div>
          <div className="quota-foot">
            <span>
              {quota.unlimited
                ? t("studio.settings.unlimitedHint")
                : `${quota.highlight_remaining} ${t("highlights.quota")}`}
            </span>
            {!quota.unlimited && (
              <span>
                {t("transcribe.limit")} {Math.round(quota.tokens_limit)}{" "}
                {t("transcribe.tokens")}
              </span>
            )}
          </div>
        </div>
      )}

      {!source && (
        <div className="upload-grid">
          <div className="upload-main">
            <button
              type="button"
              className="dropzone"
              onClick={() => inputRef.current?.click()}
            >
              <span className="dropzone-orbit" aria-hidden="true">
                <span className="dropzone-icon">
                  <Icon name="upload" size={24} />
                </span>
              </span>
              <span className="dropzone-title">{t("transcribe.choose")}</span>
              <span className="muted dropzone-hint">
                {t("transcribe.dropHint", { max: MAX_SOURCE_LABEL, maxMin })}
              </span>
              <span className="dropzone-cta">
                {t("transcribe.browse")}
                <Icon name="arrow" size={15} />
              </span>
            </button>

            <div className="url-row">
              <span className="url-icon">
                <Icon name="globe" size={16} />
              </span>
              <input
                className="trim-input"
                placeholder={t("transcribe.urlPlaceholder")}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                aria-label={t("transcribe.urlPlaceholder")}
              />
              <button
                type="button"
                className="btn ghost"
                onClick={loadFromUrl}
                disabled={
                  flowState === "validating" ||
                  flowState === "resolving" ||
                  !urlInput.trim()
                }
              >
                {flowState === "validating" || flowState === "resolving"
                  ? t("transcribe.urlLoading")
                  : t("transcribe.urlLoad")}
              </button>
            </div>
            <p className="muted tiny url-note">{t("transcribe.urlNote")}</p>
          </div>

          <aside className="upload-aside">
            <span className="eyebrow">{t("transcribe.nextTitle")}</span>
            <ol className="mini-flow">
              <li>
                <span className="mini-flow-num">01</span>
                <span>{t("transcribe.next1")}</span>
              </li>
              <li>
                <span className="mini-flow-num">02</span>
                <span>{t("transcribe.next2")}</span>
              </li>
              <li>
                <span className="mini-flow-num">03</span>
                <span>{t("transcribe.next3")}</span>
              </li>
            </ol>
            <div className="privacy-note">
              <Icon name="shield" size={16} />
              <p>{t("transcribe.privacy")}</p>
            </div>
          </aside>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="audio/*,video/mp4,video/quicktime,video/webm,video/x-matroska"
        hidden
        onChange={onPick}
      />

      {busy && !result && !batch && (
        <div className="processing-card" role="status">
          <span className="spinner" />
          <div>
            <strong>{t("transcribe.processing")}</strong>
            <span className="muted">{t("transcribe.processingHint")}</span>
            <TimeLeft
              seconds={(captureSeconds / 60) * rates.transcribe}
              after={findSeconds}
            />
          </div>
          <span className="processing-bars" aria-hidden="true">
            {Array.from({ length: 9 }).map((_, i) => (
              <i key={i} style={{ "--i": i } as React.CSSProperties} />
            ))}
          </span>
        </div>
      )}

      {source && (
        <div className="file-card">
          <div className="file-meta">
            <div className="file-title">
              <span className="file-icon">
                <Icon
                  name={
                    source.kind === "video"
                      ? "film"
                      : source.kind === "youtube"
                        ? "youtube"
                        : "waveform"
                  }
                  size={18}
                />
              </span>
              <div>
                <strong>{source.name}</strong>
                <div className="muted mono">
                  {source.kind === "youtube"
                    ? `YouTube${source.author ? ` · ${source.author}` : ""}`
                    : `${(source.size / 1024 / 1024).toFixed(2)} MB`}
                  {duration > 0 && ` · ${formatTime(duration)}`}
                  {source.kind === "video" && ` · ${t("transcribe.video")}`}
                </div>
              </div>
            </div>
            <button type="button" className="btn ghost" onClick={reset}>
              <Icon name="close" size={14} />
              {t("transcribe.reset")}
            </button>
          </div>

          {source.kind === "youtube" && source.youtubeId ? (
            <>
              <YouTubePlayer
                videoId={source.youtubeId}
                title={source.name}
                thumbnail={source.poster || null}
                durationSeconds={source.durationSeconds || 0}
                channelTitle={source.author}
                embeddable={source.embeddable !== false}
              />
              <div className="rights-panel">
                <p className="muted tiny yt-limit-note">
                  {t("transcribe.ytLimitNote")}
                </p>
                {jobRange && !result && (
                  <p className="job-estimate">
                    <Icon name="clock" size={14} />
                    {t("eta.total", { ...jobRange, count: clipCount })}
                  </p>
                )}
                {ytEstimateSeconds > 0 && (
                  <p className="muted tiny yt-limit-note">
                    {t("transcribe.ytEstimate", {
                      seconds: Math.round(ytEstimateSeconds),
                    })}
                  </p>
                )}
                <label className="rights-check">
                  <input
                    type="checkbox"
                    checked={rightsConfirmed}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setRightsConfirmed(checked);
                      setError("");
                      setFlowState(checked ? "sourceRequired" : "preview");
                    }}
                  />
                  <span>{t("transcribe.ytRightsLabel")}</span>
                </label>
                <div className="tool-actions rights-actions">
                  <button
                    type="button"
                    className="btn primary"
                    disabled={
                      !rightsConfirmed ||
                      ytResolving ||
                      extracting ||
                      !!source.streamAudioUrl
                    }
                    onClick={useYouTubeLink}
                  >
                    <Icon name="youtube" size={15} />
                    {ytResolving
                      ? t("transcribe.ytResolving")
                      : source.streamAudioUrl
                        ? t("transcribe.ytLinkReady")
                        : t("transcribe.ytUseLink")}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={!rightsConfirmed}
                    onClick={() => sourceRef.current?.click()}
                  >
                    <Icon name="upload" size={15} />
                    {t("transcribe.ytAttach")}
                  </button>
                  <span className="muted tiny">
                    {t("transcribe.dropHint", { max: MAX_SOURCE_LABEL, maxMin })}
                  </span>
                  <input
                    ref={sourceRef}
                    type="file"
                    accept="audio/*,video/mp4,video/quicktime,video/webm,video/x-matroska"
                    hidden
                    onChange={onAuthorizedPick}
                  />
                </div>
              </div>
              {/* Hidden player so clip previews can seek the resolved stream
                  (audio-only resolution is common for live videos). */}
              {source.streamVideoUrl ? (
                <video
                  ref={mediaRef as React.RefObject<HTMLVideoElement>}
                  src={source.streamVideoUrl}
                  preload="metadata"
                  playsInline
                  hidden
                  onTimeUpdate={onTimeUpdate}
                />
              ) : source.streamAudioUrl ? (
                <audio
                  ref={mediaRef as React.RefObject<HTMLAudioElement>}
                  src={source.streamAudioUrl}
                  preload="metadata"
                  hidden
                  onTimeUpdate={onTimeUpdate}
                />
              ) : null}
            </>
          ) : source.url ? (
            source.kind === "video" ? (
              <video
                ref={mediaRef as React.RefObject<HTMLVideoElement>}
                src={source.url}
                controls
                playsInline
                preload="metadata"
                onLoadedMetadata={onMediaReady}
                onTimeUpdate={onTimeUpdate}
                onError={onMediaError}
              />
            ) : (
              <audio
                ref={mediaRef as React.RefObject<HTMLAudioElement>}
                src={source.url}
                controls
                preload="metadata"
                onLoadedMetadata={onMediaReady}
                onTimeUpdate={onTimeUpdate}
                onError={onMediaError}
              />
            )
          ) : (
            <p className="muted tiny">{t("transcribe.transcriptOnly")}</p>
          )}

          {source.kind !== "youtube" && jobRange && !result && (
            <p className="job-estimate">
              <Icon name="clock" size={14} />
              {t("eta.total", { ...jobRange, count: clipCount })}
            </p>
          )}

          {source.kind !== "youtube" && (
            <div className="offset-row">
              <label className="offset-field">
                <span>{t("transcribe.startAt")}</span>
                <input
                  className="trim-input"
                  value={startAtInput}
                  onChange={(event) => setStartAtInput(event.target.value)}
                  placeholder="0:00"
                  inputMode="numeric"
                  aria-label={t("transcribe.startAt")}
                />
              </label>
              <button
                type="button"
                className="btn ghost"
                onClick={reprocessFromOffset}
                disabled={extracting || busy}
              >
                {t("transcribe.startAtApply")}
              </button>
              <span className="muted tiny">{t("transcribe.startAtHint")}</span>
            </div>
          )}

          {duration > maxRequestSeconds + 1 && (
            <div className="offset-row">
              <button
                type="button"
                className="btn btn-glass"
                onClick={() => void processWholeVideo()}
                disabled={
                  extracting ||
                  busy ||
                  (source.kind === "youtube" ? !rightsConfirmed : !source.url)
                }
                title={
                  source.kind === "youtube" && !rightsConfirmed
                    ? t("transcribe.ytRightsRequired")
                    : undefined
                }
              >
                <Icon name="wand" size={15} />
                {t("transcribe.processAll", {
                  count: Math.ceil(duration / Math.max(30, maxRequestSeconds)),
                })}
              </button>
              <span className="muted tiny">{t("transcribe.processAllHint")}</span>
            </div>
          )}

          {batch && (
            <div className="extract">
              <div className="quota-row">
                <span>
                  {t("transcribe.batchWindow", {
                    index: batch.index,
                    total: batch.total,
                    from: formatTimecode(batch.from),
                    to: formatTimecode(batch.to),
                  })}
                </span>
                <span className="mono">{batch.overall}%</span>
              </div>
              <div
                className="quota-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={batch.overall}
              >
                <div style={{ width: `${Math.max(2, batch.overall)}%` }} />
              </div>
              <div className="quota-row">
                <TimeLeft
                  seconds={transcriptSeconds(
                    duration,
                    maxRequestSeconds,
                    rates
                  )}
                  pct={batch.overall}
                  after={findSeconds}
                />
                <span className="muted tiny">
                  {batch.stage === "extracting"
                    ? t("transcribe.extractingHint")
                    : t("transcribe.batchTranscribing")}
                </span>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => batchAbortRef.current?.abort()}
                >
                  {t("transcribe.batchCancel")}
                </button>
              </div>
            </div>
          )}

          {extracting && (
            <div className="extract">
              <div className="quota-row">
                <span>
                  {source.kind === "audio"
                    ? t("transcribe.preparing")
                    : t("transcribe.extracting")}
                </span>
                <span className="mono">{Math.round(extractPct)}%</span>
              </div>
              <div
                className="quota-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(extractPct)}
              >
                <div style={{ width: `${Math.max(2, extractPct)}%` }} />
              </div>
              <TimeLeft
                seconds={captureSeconds * rates.extract}
                pct={extractPct}
                after={(captureSeconds / 60) * rates.transcribe + findSeconds}
              />
              <span className="muted tiny">
                {t("transcribe.extractingHint")}
              </span>
            </div>
          )}

          {(source.kind !== "youtube" || !!upload) &&
            (!result || !!error) &&
            !busy && (
            <div className="tool-actions file-actions">
              <button
                type="button"
                className="btn primary"
                onClick={transcribe}
                disabled={extracting || !upload || duration <= 0}
              >
                {t("transcribe.start")}
                <Icon name="sparkles" size={16} />
              </button>
              <span className="muted">{actionHint}</span>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="status error studio-alert" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="icon-btn studio-alert-close"
            onClick={() => setError("")}
            aria-label={t("studio.dismiss")}
            title={t("studio.dismiss")}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {source && (
        <p className="muted tiny studio-footnote">{t("transcribe.privacy")}</p>
      )}
              </section>
            </div>

            <div
              className="studio-view"
              data-active={view === "transcript"}
              style={viewStyle("transcript")}
            >
              <div className="studio-panel">
                {result ? (
                  <TranscriptPanel
                    text={result.text}
                    vtt={result.vtt}
                    currentTime={playhead}
                    segments={result.segments}
                    duration={result.duration}
                    language={result.language}
                    wordCount={result.word_count}
                    canPreview={Boolean(
                      source?.url ||
                        source?.streamVideoUrl ||
                        source?.streamAudioUrl ||
                        (source?.kind === "youtube" &&
                          source.youtubeId &&
                          source.embeddable !== false)
                    )}
                    onPreview={previewClip}
                    onGoImport={openNewImport}
                    onContinue={() => goTo("highlights")}
                  />
                ) : (
                  <div className="studio-empty">
                    <span className="studio-empty-icon">
                      <Icon name="captions" size={22} />
                    </span>
                    <strong>{t("studio.transcript.label")}</strong>
                    <p className="muted tiny">{t("studio.overview.step2Body")}</p>
                    <button
                      type="button"
                      className="btn btn-glass"
                      onClick={openNewImport}
                    >
                      <Icon name="upload" size={15} />
                      {t("studio.overview.openImport")}
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div
              className="studio-view"
              data-active={view === "highlights"}
              style={viewStyle("highlights")}
            >
              {result ? (
                <div className="result">
                  <p className="muted tiny generation-summary">
                    {t("transcribe.generationSummary", {
                      count: genSettings.clipCount,
                      aspect: genSettings.aspect,
                      style: t(`export.${genSettings.style}`),
                    })}
                  </p>
                  {result.segments.length === 0 ? (
                    <div className="studio-panel studio-empty">
                      <span className="studio-empty-icon">
                        <Icon name="captions" size={22} />
                      </span>
                      <strong>{t("transcribe.noSpeech")}</strong>
                      <p className="muted tiny">
                        {t("transcribe.noSpeechHint")}
                      </p>
                      <button
                        type="button"
                        className="btn btn-glass"
                        onClick={openNewImport}
                      >
                        <Icon name="upload" size={15} />
                        {t("studio.overview.openImport")}
                      </button>
                    </div>
                  ) : (
                    <>
                    {needsOriginal && (
                      <div className="original-needed">
                        <span className="original-needed-copy">
                          <strong>{t("transcribe.originalTitle")}</strong>
                          <span className="muted tiny">
                            {source?.kind === "youtube"
                              ? t("transcribe.originalFromLink")
                              : t("transcribe.originalMissing")}
                          </span>
                          {error && (
                            <span className="original-needed-error" role="alert">
                              {error}
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          className="btn primary"
                          onClick={() => originalRef.current?.click()}
                        >
                          <Icon name="upload" size={15} />
                          {t("transcribe.originalAttach")}
                        </button>
                      </div>
                    )}
                    <Highlights
                      key={`${resultId}-${regenerateCount}`}
                      segments={result.segments}
                      duration={result.duration}
                      language={result.language}
                      highlightRemaining={
                        quota?.unlimited ? null : quota?.highlight_remaining ?? null
                      }
                      initialClipCount={genSettings.clipCount}
                      initialFocus={genSettings.focus}
                      scenes={sceneCuts}
                      badVisual={badVisual}
                      energyProfile={energyProfile}
                      poseProfile={poseProfile}
                      objects={objectProfile}
                      autoRun
                      force={forceRegenerate}
                      onPreview={previewClip}
                      onExport={
                        exportSourceUrl
                          ? (clip) => setExportTarget(clip)
                          : undefined
                      }
                      onExportMulti={
                        exportSourceUrl
                          ? (next) => setExportMultiTarget(next)
                          : undefined
                      }
                      onClipsChange={handleClipsChange}
                      onSearching={setFindingClips}
                      canPreview={Boolean(
                        source?.url ||
                          source?.streamVideoUrl ||
                          source?.streamAudioUrl ||
                          (source?.kind === "youtube" &&
                            source.youtubeId &&
                            source.embeddable !== false)
                      )}
                      initialClips={seedClips ?? undefined}
                      onGoImport={openNewImport}
                      poster={
                        source?.kind === "youtube"
                          ? source.poster ||
                            (source.youtubeId
                              ? `https://i.ytimg.com/vi/${source.youtubeId}/hqdefault.jpg`
                              : null)
                          : null
                      }
                      mediaUrl={
                        source?.kind === "youtube"
                          ? source.streamVideoUrl || null
                          : source?.url || null
                      }
                      mediaKind={source?.kind ?? null}
                      clipLayouts={clipLayouts}
                      watchUrl={
                        source?.kind === "youtube" && source.youtubeId
                          ? (start) =>
                              `https://www.youtube.com/watch?v=${source.youtubeId}&t=${Math.floor(start)}s`
                          : undefined
                      }
                    />
                    </>
                  )}
                </div>
              ) : (
                <div className="studio-panel studio-empty">
                  <span className="studio-empty-icon">
                    <Icon name="sparkles" size={22} />
                  </span>
                  <strong>{t("highlights.title")}</strong>
                  <p className="muted tiny">{t("studio.overview.step3Body")}</p>
                  <button
                    type="button"
                    className="btn btn-glass"
                    onClick={openNewImport}
                  >
                    <Icon name="upload" size={15} />
                    {t("studio.overview.openImport")}
                  </button>
                </div>
              )}
            </div>

            <div
              className="studio-view"
              data-active={view === "settings"}
              style={viewStyle("settings")}
            >
              <div className="studio-panel">
                <StudioSettings
                  settings={genSettings}
                  quota={quota}
                  brollAssets={brollAssets}
                  onAddBroll={addBrollFiles}
                  onRemoveBroll={removeBrollAsset}
                  onUpdateBrollTags={updateBrollTags}
                  onApply={(next) => {
                    setGenSettings(next);
                    if (
                      next.clipCount !== genSettings.clipCount ||
                      next.focus !== genSettings.focus
                    ) {
                      setForceRegenerate(false);
                      setRegenerateCount((count) => count + 1);
                      if (result) goTo("highlights");
                    }
                  }}
                  onPickSource={openNewImport}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <input
        ref={originalRef}
        type="file"
        accept="audio/*,video/mp4,video/quicktime,video/webm,video/x-matroska"
        hidden
        onChange={onOriginalPick}
      />

      {exportTarget && source && exportSourceUrl && (
        <ExportModal
          clip={exportTarget}
          sourceUrl={exportSourceUrl}
          sourceBlob={sourceFileRef.current ?? undefined}
          kind={exportKind}
          segments={result?.segments ?? []}
          aspectRatio={genSettings.aspect}
          initialStyle={genSettings.style}
          brollAssets={brollAssets}
          onLayoutDetected={(layout) =>
            setClipLayouts((prev) => ({
              ...prev,
              [`${exportTarget.start}-${exportTarget.end}`]: layout,
            }))
          }
          onClose={() => setExportTarget(null)}
        />
      )}
      {exportMultiTarget && source && exportSourceUrl && (
        <ExportMultiModal
          clips={exportMultiTarget}
          sourceUrl={exportSourceUrl}
          sourceBlob={sourceFileRef.current ?? undefined}
          kind={exportKind}
          segments={result?.segments ?? []}
          aspectRatio={genSettings.aspect}
          initialStyle={genSettings.style}
          brollAssets={brollAssets}
          onLayoutDetected={(clip, layout) =>
            setClipLayouts((prev) => ({
              ...prev,
              [`${clip.start}-${clip.end}`]: layout,
            }))
          }
          onClose={() => setExportMultiTarget(null)}
        />
      )}
      {previewRange && source && (
        <ClipPreviewModal
          start={previewRange.start}
          end={previewRange.end}
          title={previewRange.title || source.name}
          youtubeId={
            source.kind === "youtube" ? source.youtubeId ?? null : null
          }
          embeddable={source.embeddable !== false}
          videoUrl={
            source.kind === "youtube"
              ? source.streamVideoUrl ?? null
              : source.kind === "video"
                ? source.url || null
                : null
          }
          audioUrl={
            source.kind === "youtube"
              ? source.streamAudioUrl ?? null
              : source.kind === "audio"
                ? source.url || null
                : null
          }
          onExport={exportSourceUrl ? exportFromPreview : undefined}
          onClose={() => setPreviewRange(null)}
        />
      )}
    </>
  );
}
