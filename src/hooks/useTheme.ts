import React from "react";

export function useTheme() {
  const [theme, setTheme] = React.useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("terrastium-theme");
    if (saved === "light" || saved === "dark") return saved;
    // The titanium dark finish is the default look.
    return "dark";
  });
  React.useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("terrastium-theme", theme);
  }, [theme]);
  return { theme, toggle: () => setTheme((t) => (t === "light" ? "dark" : "light")) };
}
