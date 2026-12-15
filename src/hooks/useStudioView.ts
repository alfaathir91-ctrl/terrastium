import React from "react";
import { isStudioView, type StudioView } from "../lib/studioTypes";

function readView(): StudioView {
  if (typeof window === "undefined") return "overview";
  const raw = window.location.hash.replace(/^#\/?/, "");
  const [section, view] = raw.split("/");
  if (section === "studio" && view && isStudioView(view)) return view;
  return "overview";
}

export function useStudioView() {
  const [view, setView] = React.useState<StudioView>(readView);

  React.useEffect(() => {
    const sync = () => setView(readView());
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    };
  }, []);

  const navigate = React.useCallback((next: StudioView) => {
    setView(next);
    const target = `#/studio/${next}`;
    if (window.location.hash !== target) {
      window.history.pushState(null, "", target);
    }
  }, []);

  return { view, navigate };
}
