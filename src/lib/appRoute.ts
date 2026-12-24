import React from "react";

const CHANGE = "terrastium-route";

function currentPath() {
  return window.location.pathname.replace(/\/+$/, "") || "/";
}

/** Path of the open page; follows in-app moves and the back button. */
export function useAppPath() {
  const [path, setPath] = React.useState(currentPath);
  React.useEffect(() => {
    const sync = () => setPath(currentPath());
    window.addEventListener("popstate", sync);
    window.addEventListener(CHANGE, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener(CHANGE, sync);
    };
  }, []);
  return path;
}

/**
 * Opens a page without reloading the document, so a file picked on the landing
 * page is still in memory when the studio opens.
 */
export function openPage(path: string) {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new Event(CHANGE));
  window.scrollTo({ top: 0, behavior: "instant" });
}
