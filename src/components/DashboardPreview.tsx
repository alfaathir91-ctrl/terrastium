import Transcribe from "./Transcribe";

export default function DashboardPreview() {
  return (
    <main className="studio">
      <div className="studio-bg" aria-hidden="true">
        <span className="studio-orb studio-orb-one" />
        <span className="studio-orb studio-orb-two" />
        <span className="studio-grid" />
      </div>
      <Transcribe />
    </main>
  );
}
