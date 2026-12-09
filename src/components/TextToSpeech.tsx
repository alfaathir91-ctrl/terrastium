import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import { TTS_SPEAKERS, DEFAULT_TTS_SPEAKER, synthesizeSpeech } from "../lib/tts";

export default function TextToSpeech() {
  const { t } = useLanguage();
  const [text, setText] = React.useState("");
  const [speaker, setSpeaker] = React.useState(DEFAULT_TTS_SPEAKER);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [audioUrl, setAudioUrl] = React.useState("");

  async function generate() {
    if (!text.trim()) {
      setError(t("tts.error"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const blob = await synthesizeSpeech(text.trim(), speaker);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(URL.createObjectURL(blob));
    } catch (e: any) {
      setError(String(e?.message || e) || t("tts.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ marginTop: 28 }}>
      <h2>{t("tts.title")}</h2>
      <p className="muted">{t("tts.subtitle")}</p>
      <label className="muted tiny">
        {t("tts.label")}
        <textarea
          className="trim-input"
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("tts.placeholder")}
          style={{ width: "100%", marginTop: 4, resize: "vertical" }}
        />
      </label>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
        <span className="muted tiny">{t("tts.speaker")}</span>
        <select
          className="trim-input"
          value={speaker}
          onChange={(e) => setSpeaker(e.target.value)}
          style={{ flex: 1, minWidth: 160 }}
        >
          {TTS_SPEAKERS.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <button type="button" className="btn primary" onClick={generate} disabled={busy || !text.trim()}>
          {busy ? t("tts.busy") : t("tts.generate")}
        </button>
      </div>
      {error && <p className="status error">{error}</p>}
      {audioUrl && (
        <div style={{ marginTop: 10 }}>
          <p className="muted tiny">{t("tts.audio")}</p>
          <audio controls src={audioUrl} style={{ width: "100%" }} />
          <a className="btn ghost" href={audioUrl} download="terrastium-tts.mp3">{t("tts.download")}</a>
        </div>
      )}
    </section>
  );
}
