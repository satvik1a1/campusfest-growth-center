import React, { useMemo } from "react";
import { LuSparkles } from "react-icons/lu";
import { rpc } from "../api.js";
import { useApp, useData } from "../state.jsx";
import { Card, PageHead, Loading, ErrorNote, Button } from "../ui.jsx";
import { StackedRows } from "../charts.jsx";
import { num, pct, inr } from "../format.js";

const STAGES = [
  { k: "ctr", l: "Impression → click", n: "clicks", d: "impressions" },
  { k: "click_to_session", l: "Click → session", n: "landing_page_sessions", d: "clicks" },
  { k: "session_to_identified", l: "Session → identified", n: "identified_people", d: "landing_page_sessions" },
  { k: "identified_to_registrant", l: "Identified → registered", n: "registrants", d: "identified_people" },
  { k: "registrant_to_confirmed", l: "Registered → still confirmed", n: "confirmed", d: "registrants" },
  { k: "show_up_rate", l: "Registered → attended", n: "verified_visitors", d: "registrants" },
];

// diverging: red below portfolio, blue above, grey midpoint
function cellColor(idx) {
  if (idx == null) return "transparent";
  const t = Math.max(-1, Math.min(1, (idx - 1) / 0.45));
  if (Math.abs(t) < 0.08) return "var(--div-mid)";
  return t < 0 ? `color-mix(in oklab, var(--div-neg) ${Math.round(Math.abs(t) * 85)}%, var(--div-mid))`
               : `color-mix(in oklab, var(--div-pos) ${Math.round(t * 70)}%, var(--div-mid))`;
}

export default function Diagnose() {
  const { ask } = useApp();
  const metrics = useData((d) => rpc("campaign_metrics", { p_as_of: d }));
  const dq = useData((d) => rpc("data_quality", { p_as_of: d }));

  const heat = useMemo(() => {
    if (!metrics.data) return null;
    const m = metrics.data;
    const sum = (f) => m.reduce((a, r) => a + +r[f], 0);
    const port = Object.fromEntries(STAGES.map((s) => [s.k, sum(s.n) / (sum(s.d) || 1)]));
    const rows = m.map((r) => {
      const cells = STAGES.map((s) => ({ ...s, rate: r[s.k] == null ? null : +r[s.k], idx: r[s.k] == null ? null : +r[s.k] / port[s.k] }));
      const minIdx = Math.min(...cells.filter((c) => c.k !== "session_to_identified").map((c) => c.idx ?? 9));
      return { r, cells, leak: minIdx < 0.9 ? cells.find((c) => c.idx === minIdx && c.k !== "session_to_identified")?.k : null };
    });
    return { port, rows };
  }, [metrics.data]);

  if (metrics.error) return <ErrorNote error={metrics.error} />;
  if (!heat) return <Loading label="Diagnosing" />;
  const m = metrics.data;
  const outcomes = m.map((r) => ({
    label: r.campaign_name,
    visitors: +r.verified_visitors,
    noshow: Math.max(0, +r.confirmed - +r.verified_visitors),
    cancelled: +r.cancelled, waitlisted: +r.waitlisted, interested: +r.interested,
  })).sort((a, b) => b.visitors / (b.visitors + b.noshow + b.cancelled + b.waitlisted + b.interested) - a.visitors / (a.visitors + a.noshow + a.cancelled + a.waitlisted + a.interested));
  const q = dq.data;

  return (
    <>
      <PageHead title="Diagnose" sub="Where each campaign leaks, compared with the portfolio at every stage." >
        <Button onClick={() => ask("Which funnel stage is the biggest bottleneck for the portfolio, which campaigns drive it, and how many extra visitors would fixing it be worth?")}><LuSparkles /> Find the biggest leak</Button>
      </PageHead>

      <Card title="Stage conversion vs portfolio" sub="Each cell shows the campaign's conversion and its index vs the portfolio rate (1.00 = average). Red is worse than average, blue better; the outlined cell is the campaign's weakest stage.">
        <div className="table-wrap">
          <table className="table heat">
            <thead>
              <tr><th>Campaign</th>{STAGES.map((s) => <th key={s.k} className="num">{s.l}</th>)}</tr>
            </thead>
            <tbody>
              {heat.rows.map(({ r, cells, leak }) => (
                <tr key={r.campaign_id}>
                  <td className="cell-title">{r.campaign_name}</td>
                  {cells.map((c) => (
                    <td key={c.k} className={`num heat-cell ${leak === c.k ? "leak" : ""}`} style={{ background: cellColor(c.idx) }}
                      title={`${r.campaign_name} · ${c.l}: ${pct(c.rate)} vs portfolio ${pct(heat.port[c.k])}`}>
                      <b>{pct(c.rate)}</b><span>{c.idx == null ? "–" : c.idx.toFixed(2) + "×"}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>Portfolio</td>{STAGES.map((s) => <td key={s.k} className="num">{pct(heat.port[s.k])}</td>)}</tr>
            </tfoot>
          </table>
        </div>
        <p className="fine">Session → identified mixes anonymous sessions with identified people, so read it as a rough capture rate, not a true conversion.</p>
      </Card>

      <div className="grid-2">
        <Card title="What happened to each campaign's registrants" sub="Latest registration status, and whether a verified admission followed. Sorted by share who attended.">
          <StackedRows rows={outcomes} format={num} segments={[
            { key: "visitors", label: "Attended", color: "var(--s1)" },
            { key: "noshow", label: "Confirmed, no-show", color: "var(--s2)" },
            { key: "cancelled", label: "Cancelled", color: "var(--s4)" },
            { key: "waitlisted", label: "Waitlisted", color: "var(--s7)" },
            { key: "interested", label: "Never confirmed", color: "var(--ink-4)" },
          ]} />
        </Card>
        <Card title="Nurture email health" sub="Identified-person emails by campaign. Opt-outs are distinct people.">
          <div className="table-wrap">
            <table className="table compact">
              <thead><tr><th>Campaign</th><th className="num">Sent</th><th className="num">Open rate</th><th className="num">Click rate</th><th className="num">Opt-out rate</th></tr></thead>
              <tbody>
                {m.map((r) => (
                  <tr key={r.campaign_id}>
                    <td>{r.campaign_name}</td>
                    <td className="num">{num(r.emails_sent)}</td>
                    <td className="num">{pct(r.emails_opened / (r.emails_sent || 1))}</td>
                    <td className="num">{pct(r.emails_clicked / (r.emails_sent || 1))}</td>
                    <td className={`num ${r.opt_outs / (r.identified_people || 1) > 0.08 ? "bad-t" : ""}`}>{pct(r.opt_outs / (r.identified_people || 1))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card title="Data quality and caveats" sub="How the raw records were cleaned and what the numbers cannot tell you.">
        {q ? (
          <div className="dq-grid">
            <div><b>{num(Object.values(q.duplicates_removed || {}).reduce((a, b) => a + b, 0))}</b><span>duplicate import rows removed ({Object.entries(q.duplicates_removed || {}).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ")})</span></div>
            <div><b>{inr(q.ledger_credits?.inr)}</b><span>vendor credits across {q.ledger_credits?.rows} ledger rows, netted out of spend</span></div>
            <div><b>{num(q.non_external_admissions_excluded)}</b><span>internal, staff or test people admitted, excluded from visitors</span></div>
            <div><b>{num(q.denied_checkins + q.pending_unverified_checkins)}</b><span>denied or pending/unverified gate scans, not counted</span></div>
            <div><b>{num(q.visitors_with_multiple_admissions)}</b><span>visitors scanned more than once, counted once</span></div>
            <div><b>{num(q.manual_checkins)}</b><span>manual check-ins, counted when admitted and verified</span></div>
            <div><b>{num(q.walk_in_visitors_unattributed)}</b><span>walk-in visitors with no campaign attribution</span></div>
            <div><b>{num(q.confirmed_no_shows)}</b><span>confirmed registrants who never arrived: the largest recoverable pool</span></div>
            <div><b>{num(q.identified_people_without_registration)}</b><span>identified people who never registered</span></div>
          </div>
        ) : <Loading />}
        {q && <ul className="caveats">{q.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </Card>
    </>
  );
}
