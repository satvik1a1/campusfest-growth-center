import React, { useEffect, useState } from "react";
import { LuFilter, LuLayoutDashboard, LuMegaphone, LuStethoscope, LuScale, LuListTodo, LuTable2, LuSparkles, LuRefreshCw, LuGithub } from "react-icons/lu";
import { useApp } from "./state.jsx";
import { Toasts } from "./ui.jsx";
import Copilot from "./Copilot.jsx";
import Overview from "./pages/Overview.jsx";
import Funnel from "./pages/Funnel.jsx";
import Campaigns from "./pages/Campaigns.jsx";
import Diagnose from "./pages/Diagnose.jsx";
import Plan from "./pages/Plan.jsx";
import Execute from "./pages/Execute.jsx";
import DataPage from "./pages/DataPage.jsx";

const PAGES = [
  { id: "overview", label: "Overview", Icon: LuLayoutDashboard, C: Overview, job: "Measure" },
  { id: "funnel", label: "Funnel", Icon: LuFilter, C: Funnel, job: "Measure" },
  { id: "campaigns", label: "Campaigns", Icon: LuMegaphone, C: Campaigns, job: "Measure" },
  { id: "diagnose", label: "Diagnose", Icon: LuStethoscope, C: Diagnose, job: "Diagnose" },
  { id: "plan", label: "Plan", Icon: LuScale, C: Plan, job: "Decide" },
  { id: "execute", label: "Execute", Icon: LuListTodo, C: Execute, job: "Execute" },
  { id: "data", label: "Data", Icon: LuTable2, C: DataPage, job: "Source" },
];
const PRESETS = [
  { d: "2025-02-15", l: "Mid-Feb · 4 weeks in" },
  { d: "2025-03-15", l: "15 Mar · revised plan" },
  { d: "2025-04-01", l: "1 Apr · 11 days out" },
  { d: "2025-04-11", l: "11 Apr · event eve" },
];

const readHash = () => (location.hash.replace("#/", "") || "overview").split("?")[0];

export default function App() {
  const { asOf, setAsOf, latest, bump, copilotOpen, setCopilotOpen } = useApp();
  const [page, setPage] = useState(readHash());
  useEffect(() => { const h = () => setPage(readHash()); window.addEventListener("hashchange", h); return () => window.removeEventListener("hashchange", h); }, []);
  const go = (id) => { location.hash = "#/" + id; window.scrollTo(0, 0); };
  const P = PAGES.find((p) => p.id === page) || PAGES[0];
  const [spin, setSpin] = useState(false);

  return (
    <div className={`shell ${copilotOpen ? "with-copilot" : ""}`}>
      <nav className="side" aria-label="Main">
        <div className="brand">
          <div className="brand-mark" aria-hidden><span /></div>
          <div><div className="brand-name">Growth Center</div><div className="brand-sub">CampusFest · attendee track</div></div>
        </div>
        <ul>
          {PAGES.map((p) => (
            <li key={p.id}>
              <a href={"#/" + p.id} className={p.id === P.id ? "on" : ""} aria-current={p.id === P.id ? "page" : undefined}>
                <p.Icon aria-hidden /> <span>{p.label}</span><em>{p.job}</em>
              </a>
            </li>
          ))}
        </ul>
        <div className="side-foot">
          <a href="https://github.com/satvik1a1/campusfest-growth-center" target="_blank" rel="noreferrer"><LuGithub aria-hidden /> Source &amp; README</a>
          <p>Synthetic data from the RISA Labs Growth APM brief. Built by Satvik Pratap Singh, IIT Kanpur.</p>
        </div>
      </nav>

      <div className="main">
        <header className="top">
          <div className="clock">
            <label htmlFor="asof">Campaign clock</label>
            <input id="asof" type="date" min="2025-01-15" max={latest || "2025-04-20"} value={asOf || ""} onChange={(e) => e.target.value && setAsOf(e.target.value)} />
            <div className="presets" role="group" aria-label="Jump to a moment">
              {PRESETS.map((p) => <button key={p.d} className={asOf === p.d ? "on" : ""} onClick={() => setAsOf(p.d)}>{p.l}</button>)}
              <button className={asOf === latest ? "on" : ""} onClick={() => setAsOf(latest)}>Final</button>
            </div>
          </div>
          <div className="top-actions">
            <button className="icon-btn" title="Reload data" aria-label="Reload data" onClick={() => { setSpin(true); bump(); setTimeout(() => setSpin(false), 700); }}><LuRefreshCw className={spin ? "spin" : ""} /></button>
            <button className={`btn ${copilotOpen ? "secondary" : "primary"} ask`} onClick={() => setCopilotOpen(!copilotOpen)} aria-expanded={copilotOpen}>
              <LuSparkles aria-hidden /> {copilotOpen ? "Hide copilot" : "Ask copilot"}
            </button>
          </div>
        </header>
        <main className="content">{asOf ? <P.C go={go} /> : null}</main>
      </div>
      <Copilot />
      <Toasts />
    </div>
  );
}
