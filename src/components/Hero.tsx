import { useLanguage } from "../hooks/useLanguage";

export default function Hero() {
  const { t } = useLanguage();
  return (
    <section className="hero">
      <h1>{t("hero.title")}</h1>
      <p>{t("hero.subtitle")}</p>
      <a className="cta" href="/dashboard">
        {t("cta.dashboard")}
      </a>
    </section>
  );
}
