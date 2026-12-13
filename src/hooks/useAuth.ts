import React from "react";

export type AuthUser = {
  sub: string;
  email: string;
  name: string;
  picture: string;
};

export function useAuth() {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [configured, setConfigured] = React.useState(true);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setUser(data?.user || null);
        setConfigured(data?.configured !== false);
      })
      .catch(() => {
        // Auth state is optional; the app works signed out.
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const logout = React.useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore network errors; local state still clears
    }
    setUser(null);
  }, []);

  return { user, configured, loading, logout };
}
