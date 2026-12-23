import React from "react";

export type AuthUser = {
  sub: string;
  email: string;
  name: string;
  picture: string;
  username?: string;
  plan?: string;
  role?: string;
};

type AuthContextValue = {
  user: AuthUser | null;
  configured: boolean;
  localAuth: boolean;
  /** False while new accounts are closed; existing ones can still sign in. */
  signups: boolean;
  loading: boolean;
  logout: () => Promise<void>;
  updateUsername: (username: string) => Promise<string>;
  refresh: () => Promise<void>;
};

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [configured, setConfigured] = React.useState(true);
  const [localAuth, setLocalAuth] = React.useState(true);
  const [signups, setSignups] = React.useState(true);
  const [loading, setLoading] = React.useState(true);

  const refresh = React.useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me");
      const data = await res.json();
      setUser(data?.user || null);
      setConfigured(data?.configured !== false);
      setLocalAuth(data?.localAuth !== false);
      setSignups(data?.signups !== false);
    } catch {
      // The landing page still works signed out; gated routes handle this.
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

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

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      configured,
      localAuth,
      signups,
      loading,
      logout,
      updateUsername,
      refresh,
    }),
    [user, configured, localAuth, signups, loading, logout, updateUsername, refresh]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = React.useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
}
