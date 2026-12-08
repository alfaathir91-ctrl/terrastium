// M0 auto-deploy smoke test
import Nav from "./components/Nav";
import Hero from "./components/Hero";
import Footer from "./components/Footer";
import DashboardPreview from "./components/DashboardPreview";

export default function App() {
  const path = window.location.pathname;
  return (
    <div className="app">
      <Nav />
      {path === "/dashboard" ? (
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
