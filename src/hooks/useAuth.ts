import React from "react";

export type AuthUser = {
  sub: string;
  email: string;
  name: string;
  picture: string;
  username?: string;
};

export function useAuth() {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [configured, setConfigured] = React.useState(true);
  const [localAuth, setLocalAuth] = React.useState(true);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        setUser(data?.user || null);
        setConfigured(data?.configured !== false);
        setLocalAuth(data?.localAuth !== false);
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

  const updateUsername = React.useCallback(async (username: string) => {
    const res = await fetch("/api/auth/username", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(data?.error || "username_failed");
    }
    setUser((current) =>
      current ? { ...current, username: data.username } : current
    );
    return String(data.username);
  }, []);

  return {
    user,
    configured,
    localAuth,
    loading,
    logout,
    updateUsername,
  };
}
