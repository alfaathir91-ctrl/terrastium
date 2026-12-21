import {
  BufferTarget,
  CanvasSource,
  MediaStreamAudioTrackSource,
  Mp4OutputFormat,
  Output,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";

/** What the exported file actually is (shown in the UI, never faked). */
export type ExportFormatInfo = {
  container: "mp4" | "webm";
  video: string;
  audio: string | null;
  width: number;
  height: number;
  videoBitrate: number;
};

export type Mp4Sink = {
  format: ExportFormatInfo;
  /** performance.now() when the output (and audio capture) started. */
  startedAt: number;
  /** Pause audio capture during dead air (seeking between clips, transitions). */
  pauseAudio(): void;
  /** Begin capturing audio; call right before playback so the audio clock
   *  and the first video frame share an origin (no leading silence). */
  resumeAudio(): void;
  /** Queue one canvas frame (timestamps in seconds, on the export clock). */
  addFrame(timestamp: number, duration?: number): Promise<void>;
  /** Flush both encoders and return the muxed MP4. */
  finish(): Promise<Blob>;
  /** Release encoders without writing a file. */
  abort(): Promise<void>;
};

/**
 * Real MP4 export (H.264 video + AAC/Opus audio) using WebCodecs through
 * mediabunny. Returns null when the browser cannot encode the requested
 * configuration, so callers can fall back to the MediaRecorder (WebM) path.
 * Never drops audio silently: if the audio track cannot be encoded, the whole
 * MP4 path declines and the fallback keeps the audio.
 *
 * Capability detection uses mediabunny's canEncodeVideo/canEncodeAudio, which
 * probe the actual WebCodecs encoders at runtime instead of guessing from the
 * browser name.
 */
export async function createMp4Sink(options: {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audioBitrate?: number;
  audioTrack?: MediaStreamTrack | null;
}): Promise<Mp4Sink | null> {
  const {
    canvas,
    width,
    height,
    fps,
    videoBitrate,
    audioBitrate = 128_000,
    audioTrack,
  } = options;
  try {
    const videoOk = await canEncodeVideo("avc", {
      width,
      height,
      bitrate: videoBitrate,
    });
    if (!videoOk) return null;

    let audioCodec: "aac" | "opus" | null = null;
    if (audioTrack) {
      const settings = audioTrack.getSettings?.() ?? {};
      const numberOfChannels = settings.channelCount ?? 2;
      const sampleRate = settings.sampleRate ?? 48000;
      for (const codec of ["aac", "opus"] as const) {
        const ok = await canEncodeAudio(codec, {
          numberOfChannels,
          sampleRate,
          bitrate: audioBitrate,
        });
        if (ok) {
          audioCodec = codec;
          break;
        }
      }
      if (!audioCodec) return null;
    }

    const output = new Output({
      format: new Mp4OutputFormat(),
      target: new BufferTarget(),
    });
    const videoSource = new CanvasSource(canvas, {
      codec: "avc",
      bitrate: videoBitrate,
    });
    output.addVideoTrack(videoSource, { frameRate: fps });
    let audioSource: MediaStreamAudioTrackSource | null = null;
    if (audioTrack && audioCodec) {
      audioSource = new MediaStreamAudioTrackSource(audioTrack, {
        codec: audioCodec,
        bitrate: audioBitrate,
      });
      // Track teardown surfaces here; the export result is checked elsewhere.
      audioSource.errorPromise.catch(() => undefined);
      output.addAudioTrack(audioSource);
    }

    try {
      await output.start();
    } catch {
      audioSource?.close();
      await output.cancel().catch(() => undefined);
      return null;
    }

    let settled = false;
    let frames = 0;
    const startedAt = performance.now();
    // Hold audio until playback actually starts: mediabunny's synced-zero
    // basis is the first captured audio chunk, so this makes the audio clock
    // start with the first video frame instead of before the media plays.
    audioSource?.pause();
    return {
      format: {
        container: "mp4",
        video: "H.264",
        audio: audioCodec === "aac" ? "AAC" : audioCodec === "opus" ? "Opus" : null,
        width,
        height,
        videoBitrate,
      },
      startedAt,
      pauseAudio() {
        if (!settled) audioSource?.pause();
      },
      resumeAudio() {
        if (!settled) audioSource?.resume();
      },
      addFrame(timestamp: number, duration = 0) {
        if (settled) return Promise.resolve();
        frames += 1;
        return videoSource.add(timestamp, duration);
      },
      async finish() {
        if (settled) throw new Error("MP4_CLOSED");
        settled = true;
        if (frames === 0) throw new Error("NO_VIDEO_FRAMES");
        // Stop live audio capture first so the file ends with the last frame
        // instead of trailing silence while finalize() flushes.
        audioSource?.close();
        await output.finalize();
        const buffer = (output.target as BufferTarget).buffer;
        if (!buffer || buffer.byteLength < 1000) throw new Error("EMPTY_EXPORT");
        return new Blob([buffer], { type: "video/mp4" });
      },
      abort() {
        if (settled) return Promise.resolve();
        settled = true;
        audioSource?.close();
        return output.cancel().catch(() => undefined);
      },
    };
  } catch {
    return null;
  }
}
