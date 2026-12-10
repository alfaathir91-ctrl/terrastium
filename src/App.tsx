import Nav from "./components/Nav";
import Landing from "./components/Landing";
import Footer from "./components/Footer";
import DashboardPreview from "./components/DashboardPreview";

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const isDashboard = path === "/dashboard";

  return (
    <div className={`app ${isDashboard ? "app-dashboard" : "app-landing"}`}>
      <Nav variant={isDashboard ? "app" : "landing"} />
      {isDashboard ? (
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
