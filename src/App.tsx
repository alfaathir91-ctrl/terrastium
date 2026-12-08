import Nav from "./components/Nav";
import Hero from "./components/Hero";
import Footer from "./components/Footer";
import DashboardPreview from "./components/DashboardPreview";

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const isDashboard = path === "/dashboard";
  return (
    <div className="app">
      <Nav />
      {isDashboard ? (
        <DashboardPreview />
      ) : (
        <>
          <Hero />
          <Footer />
        </>
      )}
    </div>
  );
}
