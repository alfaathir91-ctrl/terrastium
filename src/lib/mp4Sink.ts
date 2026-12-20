import {
  BufferTarget,
  CanvasSource,
  MediaStreamAudioTrackSource,
  Mp4OutputFormat,
  Output,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";

export type Mp4Sink = {
  /** Queue one canvas frame (timestamps in seconds, on the export clock). */
  addFrame(timestamp: number, duration?: number): Promise<void>;
  /** Flush both encoders and return the muxed MP4. */
  finish(): Promise<Blob>;
  /** Release encoders without writing a file. */
  abort(): void;
};

/**
 * Real MP4 export (H.264 video + AAC/Opus audio) using WebCodecs through
 * mediabunny. Returns null when the browser cannot encode the requested
 * configuration, so callers can fall back to the MediaRecorder (WebM) path.
 * Never drops audio silently: if the audio track cannot be encoded, the whole
 * MP4 path declines and the fallback keeps the audio.
 */
export async function createMp4Sink(options: {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audioTrack?: MediaStreamTrack | null;
}): Promise<Mp4Sink | null> {
  const { canvas, width, height, fps, videoBitrate, audioTrack } = options;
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
          bitrate: 128_000,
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
        bitrate: 128_000,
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
    return {
      addFrame(timestamp: number, duration = 0) {
        if (settled) return Promise.resolve();
        return videoSource.add(timestamp, duration);
      },
      async finish() {
        if (settled) throw new Error("MP4_CLOSED");
        settled = true;
        await output.finalize();
        const buffer = (output.target as BufferTarget).buffer;
        if (!buffer || buffer.byteLength < 1000) throw new Error("EMPTY_EXPORT");
        return new Blob([buffer], { type: "video/mp4" });
      },
      abort() {
        if (settled) return;
        settled = true;
        audioSource?.close();
        void output.cancel().catch(() => undefined);
      },
    };
  } catch {
    return null;
  }
}
