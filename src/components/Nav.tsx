import { useLanguage } from "../hooks/useLanguage";
import { useTheme } from "../hooks/useTheme";

export default function Nav() {
  const { t, lang, setLang } = useLanguage();
  const { toggle } = useTheme();
  return (
    <nav className="nav glass">
      <div>
        <button onClick={() => (window.location.href = "/")}>{t("nav.home")}</button>
        <button onClick={() => (window.location.href = "/dashboard")}>{t("nav.dashboard")}</button>
      </div>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <button onClick={() => setLang("en")}>EN</button>
        <button onClick={() => setLang("id")}>ID</button>
        <button onClick={toggle}>{t("nav.theme")}</button>
      </div>
    </nav>
  );
}
