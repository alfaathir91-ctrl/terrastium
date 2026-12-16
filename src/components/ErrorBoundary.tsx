import React from "react";

type Props = { children: React.ReactNode };
type State = { error: Error | null };

const COPY = {
  en: {
    title: "Something went wrong in the studio",
    body: "Your last project was saved in this browser. Reloading will restore it without re-running transcription.",
    reload: "Reload studio",
  },
  id: {
    title: "Terjadi kesalahan di studio",
    body: "Proyek terakhir Anda tersimpan di browser ini. Memuat ulang akan memulihkannya tanpa menjalankan transkripsi ulang.",
    reload: "Muat ulang studio",
  },
} as const;

/** Last-resort boundary so a render crash never strands the studio. */
export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    let lang: "en" | "id" = "en";
    try {
      if (localStorage.getItem("terrastium-lang") === "id") lang = "id";
    } catch {
      // fall back to English copy
    }
    const copy = COPY[lang];
    return (
      <div
        className="studio-panel studio-empty"
        style={{ margin: "2rem auto", maxWidth: 560 }}
        role="alert"
      >
        <strong>{copy.title}</strong>
        <p className="muted tiny">{copy.body}</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => window.location.reload()}
        >
          {copy.reload}
        </button>
      </div>
    );
  }
}
