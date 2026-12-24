import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import { deriveClientKey } from "../lib/clientAuth";
import Icon from "./Icon";
import HeroTimeline from "./HeroTimeline";
import { BorderBeam, useSlidingIndicator } from "./fx";

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"
      />
    </svg>
  );
}

function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//")
    ? next
    : "/dashboard";
}

const ERROR_KEYS: Record<string, string> = {
  not_configured: "auth.errorNotConfigured",
  invalid_state: "auth.errorInvalidState",
  access_denied: "auth.errorAccessDenied",
  token_exchange_failed: "auth.errorTokenExchange",
  invalid_id_token: "auth.errorInvalidToken",
  invalid_credentials: "auth.errorInvalidCredentials",
  invalid_email: "auth.errorInvalidEmail",
  invalid_username: "auth.errorInvalidUsername",
  invalid_password: "auth.errorShortPassword",
  email_taken: "auth.errorEmailTaken",
  account_exists: "auth.errorEmailTaken",
  username_taken: "auth.errorUsernameTaken",
  db_unavailable: "auth.errorDbUnavailable",
  unauthorized: "auth.errorInvalidState",
  rate_limited: "auth.errorRateLimited",
  signup_closed: "auth.errorSignupClosed",
};

export default function Login() {
  const { t } = useLanguage();
  const {
    user,
    configured,
    localAuth,
    signups,
    loading,
    logout,
    updateUsername,
  } = useAuth();
  const [chosenMode, setMode] = React.useState<"signin" | "signup">(() =>
    new URLSearchParams(window.location.search).get("mode") === "signup"
      ? "signup"
      : "signin"
  );
  const mode = signups ? chosenMode : "signin";
  const [errorCode, setErrorCode] = React.useState(
    () => new URLSearchParams(window.location.search).get("error") || ""
  );
  const [busy, setBusy] = React.useState(false);
  const [email, setEmail] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [usernameDraft, setUsernameDraft] = React.useState("");
  const [usernameMsg, setUsernameMsg] = React.useState("");
  const [savingName, setSavingName] = React.useState(false);

  React.useEffect(() => {
    if (user?.username) setUsernameDraft(user.username);
  }, [user?.username]);

  const tabsRef = useSlidingIndicator<HTMLDivElement>(
    "button.active",
    `${mode}:${loading}:${Boolean(user)}`
  );
  const errorKey = ERROR_KEYS[errorCode] || "auth.errorGeneric";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setErrorCode("");
    if (!localAuth) {
      setErrorCode("not_configured");
      return;
    }
    if (password.length < 8) {
      setErrorCode("invalid_password");
      return;
    }
    setBusy(true);
    try {
      const key = await deriveClientKey(email, password);
      const res = await fetch(
        mode === "signup" ? "/api/auth/register" : "/api/auth/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            mode === "signup" ? { email, username, key } : { email, key }
          ),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorCode(data?.error || "generic");
        return;
      }
      window.location.href = nextPath();
    } catch {
      setErrorCode("generic");
    } finally {
      setBusy(false);
    }
  }

  async function saveUsername(event: React.FormEvent) {
    event.preventDefault();
    setUsernameMsg("");
    setSavingName(true);
    try {
      const saved = await updateUsername(usernameDraft);
      setUsernameMsg(t("auth.usernameSaved", { username: saved }));
    } catch (err: any) {
      setUsernameMsg(
        t(ERROR_KEYS[String(err?.message)] || "auth.errorGeneric")
      );
    } finally {
      setSavingName(false);
    }
  }

  return (
    <main className="login-wrap">
      <div className="login-bg" aria-hidden="true">
        <span className="login-sheen" />
      </div>
      <div className="login-shell">
      <div className="login-card glass">
        <BorderBeam />
        <h1>{user ? t("auth.accountTitle") : t("auth.title")}</h1>
        <p className="muted">
          {user ? t("auth.accountSubtitle") : t("auth.subtitle")}
        </p>

        {errorCode && !user && (
          <p className="status error auth-error">{t(errorKey)}</p>
        )}

        {loading ? (
          <p className="muted tiny">{t("auth.checking")}</p>
        ) : user ? (
          <div className="auth-signed">
            {user.picture && (
              <img
                className="auth-avatar"
                src={user.picture}
                alt=""
                referrerPolicy="no-referrer"
              />
            )}
            <p className="auth-email">
              {t("auth.signedInAs", { email: user.email || user.name })}
            </p>
            <form className="auth-form auth-username-form" onSubmit={saveUsername}>
              <label className="auth-field">
                <span>{t("auth.username")}</span>
                <input
                  value={usernameDraft}
                  onChange={(event) =>
                    setUsernameDraft(event.target.value.toLowerCase())
                  }
                  maxLength={24}
                  autoComplete="username"
                  spellCheck={false}
                />
                <small className="muted tiny">{t("auth.usernameHint")}</small>
              </label>
              <button
                type="submit"
                className="btn ghost"
                disabled={savingName || !usernameDraft}
              >
                {savingName ? t("auth.working") : t("auth.saveUsername")}
              </button>
              {usernameMsg && <p className="muted tiny">{usernameMsg}</p>}
            </form>
            <div className="tool-actions modal-actions">
              <a className="btn primary" href="/dashboard">
                {t("auth.goDashboard")}
                <Icon name="arrow" size={16} />
              </a>
              <button
                type="button"
                className="btn ghost"
                onClick={() => void logout()}
              >
                {t("auth.signOut")}
              </button>
            </div>
            {configured && (
              <a className="google-btn auth-google-switch" href="/api/auth/google">
                <GoogleG />
                <span>{t("auth.continueGoogle")}</span>
              </a>
            )}
          </div>
        ) : (
          <>
            {configured && (
              <>
                <a className="google-btn" href="/api/auth/google">
                  <GoogleG />
                  <span>{t("auth.continueGoogle")}</span>
                </a>
                <div className="auth-divider">
                  <span>{t("auth.or")}</span>
                </div>
              </>
            )}

            {!signups && (
              <p className="muted tiny auth-closed">{t("auth.signupClosed")}</p>
            )}

            {signups && (
            <div className="auth-tabs" role="tablist" ref={tabsRef}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "signin"}
                className={mode === "signin" ? "active" : ""}
                onClick={() => {
                  setMode("signin");
                  setErrorCode("");
                }}
              >
                {t("auth.signIn")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "signup"}
                className={mode === "signup" ? "active" : ""}
                onClick={() => {
                  setMode("signup");
                  setErrorCode("");
                }}
              >
                {t("auth.signUp")}
              </button>
            </div>
            )}

            <form className="auth-form" onSubmit={submit}>
              {mode === "signup" && (
                <label className="auth-field auth-field-enter">
                  <span>{t("auth.username")}</span>
                  <input
                    value={username}
                    onChange={(event) =>
                      setUsername(event.target.value.toLowerCase())
                    }
                    maxLength={24}
                    autoComplete="username"
                    spellCheck={false}
                    required
                  />
                  <small className="muted tiny">{t("auth.usernameHint")}</small>
                </label>
              )}
              <label className="auth-field">
                <span>{t("auth.email")}</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  required
                />
              </label>
              <label className="auth-field">
                <span>{t("auth.password")}</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete={
                    mode === "signup" ? "new-password" : "current-password"
                  }
                  minLength={8}
                  required
                />
                {mode === "signup" && (
                  <small className="muted tiny">{t("auth.passwordHint")}</small>
                )}
              </label>
              <button type="submit" className="btn primary auth-submit" disabled={busy}>
                {busy
                  ? t("auth.working")
                  : mode === "signup"
                    ? t("auth.createAccount")
                    : t("auth.signIn")}
              </button>
            </form>

            {!localAuth && (
              <p className="muted tiny">{t("auth.notConfigured")}</p>
            )}
            <p className="muted tiny auth-note">{t("auth.note")}</p>
          </>
        )}
      </div>
      <div className="login-scene">
        <HeroTimeline />
        <p>{t("landing.hero.subtitle")}</p>
      </div>
      </div>
    </main>
  );
}
