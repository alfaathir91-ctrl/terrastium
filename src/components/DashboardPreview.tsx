import { useLanguage } from "../hooks/useLanguage";
import Transcribe from "./Transcribe";
import TextToSpeech from "./TextToSpeech";

export default function DashboardPreview() {
  const { t } = useLanguage();
  return (
    <main className="dashboard">
      <header className="dashboard-head">
        <h1>{t("dashboard.title")}</h1>
        <p className="muted">{t("dashboard.subtitle")}</p>
      </header>
      <Transcribe />
      <TextToSpeech />
    </main>
  );
}
