import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AuthProvider } from "./hooks/useAuth";
import "./styles/base.css";
import "./styles/landing.css";
import "./styles/sections.css";
import "./styles/studio.css";
import "./styles/modals.css";
import "./styles/tilted-hero.css";
import "./styles/auth.css";
import "./styles/titanium.css";
import "./styles/motion.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </React.StrictMode>
);
