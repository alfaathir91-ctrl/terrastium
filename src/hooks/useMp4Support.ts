import React from "react";

/** null while checking; false when exports will be WebM in this browser. */
export function useMp4Support(width: number, height: number): boolean | null {
  const [ready, setReady] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    import("../lib/mp4Sink")
      .then((sink) => sink.canExportMp4(width, height))
      .then((ok) => {
        if (!cancelled) setReady(ok);
      })
      .catch(() => {
        // Unknown is not a reason to warn.
      });
    return () => {
      cancelled = true;
    };
  }, [width, height]);
  return ready;
}
