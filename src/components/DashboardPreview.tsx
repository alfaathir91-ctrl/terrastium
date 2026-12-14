import { useLanguage } from "../hooks/useLanguage";
import Transcribe from "./Transcribe";

export default function DashboardPreview() {
  const { t } = useLanguage();

  return (
    <main className="studio">
      <div className="studio-bg" aria-hidden="true">
        <span className="studio-orb studio-orb-one" />
        <span className="studio-orb studio-orb-two" />
        <span className="studio-grid" />
      </div>

      <div className="shell">
        <header className="studio-hero">
          <div className="studio-hero-copy">
            <span className="eyebrow">
              <span className="eyebrow-dot" />
              {t("dashboard.kicker")}
            </span>
            <h1>{t("dashboard.title")}</h1>
            <p>{t("dashboard.subtitle")}</p>
          </div>
        </header>

        <Transcribe />
      </div>
    </main>
  );
}
