import Nav from "./components/Nav";
import Landing from "./components/Landing";
import Footer from "./components/Footer";
import DashboardPreview from "./components/DashboardPreview";
import Login from "./components/Login";

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const isDashboard = path === "/dashboard";
  const isLogin = path === "/login";

  return (
    <div
      className={`app ${isDashboard || isLogin ? "app-dashboard" : "app-landing"}`}
    >
      <Nav variant={isDashboard || isLogin ? "app" : "landing"} />
      {isLogin ? (
        <>
          <Login />
          <Footer compact />
        </>
      ) : isDashboard ? (
        <>
          <DashboardPreview />
          <Footer compact />
        </>
      ) : (
        <>
          <Landing />
          <Footer />
        </>
      )}
    </div>
  );
}
