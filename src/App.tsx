import React from "react";
import Nav from "./components/Nav";
import Landing from "./components/Landing";
import Footer from "./components/Footer";
import DashboardPreview from "./components/DashboardPreview";
import ErrorBoundary from "./components/ErrorBoundary";
import Login from "./components/Login";
import { useAuth } from "./hooks/useAuth";
import { useLanguage } from "./hooks/useLanguage";
import { usePointerGlow } from "./components/fx";
import { useAppPath } from "./lib/appRoute";

function AuthGate() {
  const { loading, user } = useAuth();
  const { t } = useLanguage();

  React.useEffect(() => {
    if (loading || user) return;
    const next = window.location.pathname + window.location.search;
    window.location.replace(`/login?next=${encodeURIComponent(next)}`);
  }, [loading, user]);

  return (
    <main className="auth-gate">
      <div className="auth-gate-card">
        <span className="auth-gate-mark" aria-hidden="true" />
        <span className="auth-gate-label mono">
          {loading ? t("auth.gateChecking") : t("auth.gateRedirect")}
        </span>
      </div>
    </main>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading || !user) return <AuthGate />;
  return <>{children}</>;
}

export default function App() {
  usePointerGlow();
  const path = useAppPath();
  const isDashboard = path === "/dashboard";
  const isLogin = path === "/login";

  return (
    <div
      className={`app ${isDashboard || isLogin ? "app-dashboard" : "app-landing"}`}
    >
      <Nav variant={isDashboard || isLogin ? "app" : "landing"} />
      {isLogin ? (
        <>
          <ErrorBoundary>
            <Login />
          </ErrorBoundary>
          <Footer compact />
        </>
      ) : isDashboard ? (
        <RequireAuth>
          <ErrorBoundary>
            <DashboardPreview />
          </ErrorBoundary>
          <Footer compact />
        </RequireAuth>
      ) : (
        <>
          <Landing />
          <Footer />
        </>
      )}
    </div>
  );
}
