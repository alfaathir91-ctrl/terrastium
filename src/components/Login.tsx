import React from "react";
import { useLanguage } from "../hooks/useLanguage";
import { useAuth } from "../hooks/useAuth";
import Icon from "./Icon";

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

const ERROR_KEYS: Record<string, string> = {
  not_configured: "auth.errorNotConfigured",
  invalid_state: "auth.errorInvalidState",
  access_denied: "auth.errorAccessDenied",
  token_exchange_failed: "auth.errorTokenExchange",
  invalid_id_token: "auth.errorInvalidToken",
};

export default function Login() {
  const { t } = useLanguage();
  const { user, configured, loading, logout } = useAuth();
  const [errorCode] = React.useState(
    () => new URLSearchParams(window.location.search).get("error") || ""
  );
  const errorKey = ERROR_KEYS[errorCode] || "auth.errorGeneric";

  return (
    <main className="login-wrap">
      <div className="login-card glass">
        <h1>{t("auth.title")}</h1>
        <p className="muted">{t("auth.subtitle")}</p>

        {errorCode && <p className="status error auth-error">{t(errorKey)}</p>}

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
          </div>
        ) : configured ? (
          <a className="google-btn" href="/api/auth/google">
            <GoogleG />
            <span>{t("auth.continueGoogle")}</span>
          </a>
        ) : (
          <p className="muted tiny">{t("auth.notConfigured")}</p>
        )}

        <p className="muted tiny auth-note">{t("auth.note")}</p>
      </div>
    </main>
  );
}
