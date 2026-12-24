import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import Icon from "./Icon";
import { BorderBeam } from "./fx";
import { CAPTION_STYLES, type CaptionStyle } from "../lib/exportVideo";
import { ASPECTS, CLIP_COUNTS, type GenSettings } from "../lib/genSettings";

const ACCEPT =
  "audio/*,video/mp4,video/quicktime,video/webm,video/x-matroska";

type Props = {
  settings: GenSettings;
  onSettings: (next: GenSettings) => void;
  onFile: (file: File) => void;
  onLink: (url: string) => void;
  link: string;
  onLinkChange: (value: string) => void;
  linkBusy?: boolean;
  /** Set when a file cannot be taken yet, for example before signing in. */
  onBlocked?: () => void;
  hint: string;
};

/**
 * The one place a project starts, on the landing page and in the studio:
 * choose the clips you want, then drop a file or paste a link.
 */
export default function ImportConsole({
  settings,
  onSettings,
  onFile,
  onLink,
  link,
  onLinkChange,
  linkBusy = false,
  onBlocked,
  hint,
}: Props) {
  const { t } = useLanguage();
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [over, setOver] = React.useState(false);

  const patch = (next: Partial<GenSettings>) =>
    onSettings({ ...settings, ...next });

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    setOver(false);
    if (onBlocked) {
      onBlocked();
      return;
    }
    const file = event.dataTransfer.files?.[0];
    if (file) onFile(file);
  }

  return (
    <div
      className="console"
      data-over={over}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOver(false);
        }
      }}
      onDrop={onDrop}
    >
      <BorderBeam />
      <button
        type="button"
        className="console-drop"
        onClick={() => (onBlocked ? onBlocked() : inputRef.current?.click())}
      >
        <span className="console-frames" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <strong>{over ? t("console.release") : t("console.drop")}</strong>
        <span className="console-hint">{hint}</span>
        <span className="btn btn-primary console-pick">
          <Icon name="upload" size={16} />
          {onBlocked ? t("console.signIn") : t("console.pick")}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />

      <form
        className="console-link"
        onSubmit={(event) => {
          event.preventDefault();
          if (link.trim()) onLink(link.trim());
        }}
      >
        <Icon name="youtube" size={18} />
        <input
          value={link}
          onChange={(event) => onLinkChange(event.target.value)}
          placeholder={t("console.linkPlaceholder")}
          aria-label={t("nav.videoLink")}
          autoComplete="off"
          inputMode="url"
          spellCheck={false}
        />
        <button
          type="submit"
          className="btn btn-glass"
          disabled={linkBusy || !link.trim()}
        >
          {linkBusy ? t("transcribe.urlLoading") : t("console.linkCta")}
        </button>
      </form>

      <div className="console-options">
        <label>
          <span>{t("genSettings.clipCount")}</span>
          <select
            value={settings.clipCount}
            onChange={(event) =>
              patch({ clipCount: Number(event.target.value) })
            }
          >
            {CLIP_COUNTS.map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t("genSettings.aspect")}</span>
          <select
            value={settings.aspect}
            onChange={(event) =>
              patch({ aspect: event.target.value as GenSettings["aspect"] })
            }
          >
            {ASPECTS.map((aspect) => (
              <option key={aspect} value={aspect}>
                {t(`console.aspect.${aspect.replace(":", "x")}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t("genSettings.captionStyle")}</span>
          <select
            value={settings.style}
            onChange={(event) =>
              patch({ style: event.target.value as CaptionStyle })
            }
          >
            {CAPTION_STYLES.map((style) => (
              <option key={style} value={style}>
                {t(`export.${style}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="console-focus">
          <span>{t("console.focus")}</span>
          <input
            type="text"
            value={settings.focus}
            maxLength={120}
            onChange={(event) => patch({ focus: event.target.value })}
            placeholder={t("console.focusPlaceholder")}
          />
        </label>
      </div>
    </div>
  );
}
