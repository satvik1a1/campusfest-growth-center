import React, { useState } from "react";
import { LuSparkles, LuArrowDown, LuLightbulb } from "react-icons/lu";
import { rpc } from "../api.js";
import { useApp, useData } from "../state.jsx";
import { Card, PageHead, Loading, ErrorNote, Button } from "../ui.jsx";
import { BarChart } from "../charts.jsx";
import { num, pct, shortDate } from "../format.js";

const STAGE_COLORS = ["var(--c-violet)", "var(--c-indigo)", "var(--c-blue)", "var(--c-teal)", "var(--c-pink)", "var(--c-orange)"];
const DROP_LABEL = {
  never_started_form: ["Never started the form", "Top-of-funnel interest that never acted. Retarget with the line-up and FAQs."],
  form_abandoned: ["Started but abandoned the form", "High intent, one step away. Send a 24-hour form-resume nudge."],
  cancelled: ["Cancelled after registering", "Mostly 1–3 days after sign-up. Confirm value within 48 hours."],
  waitlisted: ["Stuck on the waitlist", "Capacity-bound. Release seats as cancellations land."],
  never_confirmed: ["Registered, never confirmed", "A small tail. One confirmation reminder."],
  confirmed_no_show: ["Confirmed but never arrived", "The largest recoverable pool: the reminder ladder targets this."],
};

function Waterfall({ data }) {
  const stages = data.stages.filter((s) => !s.optional);
  const top = stages[0]?.people || 1;
  return (
    <div className="waterfall">
      {stages.map((s, i) => {
        const prev = stages[i - 1];
        const step = prev ? s.people / (prev.people || 1) : null;
        return (
          <React.Fragment key={s.key}>
            {prev && (
              <div className="wf-step">
                <LuArrowDown aria-hidden /> <b>{pct(step)}</b> continue · <span className="bad-t">{num(prev.people - s.people)} drop</span>
              </div>
            )}
            <div className="wf-row">
              <div className="wf-label">{s.label}</div>
              <div className="wf-track">
                <div className="wf-bar" style={{ width: `${Math.max(2, (s.people / top) * 100)}%`, background: STAGE_COLORS[i % STAGE_COLORS.length] }}>
                  <span>{num(s.people)}</span>
                </div>
              </div>
              <div className="wf-cum">{pct(s.people / top, 0)}<small>of identified</small></div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}

function Signals({ signals }) {
  return (
    <div className="signals">
      {signals.map((s) => {
        const rw = s.with.registered / (s.with.people || 1), ro = s.without.registered / (s.without.people || 1);
        const sw = s.with.attended / (s.with.registered || 1), so = s.without.attended / (s.without.registered || 1);
        const lift = (sw - so) * 100;
        return (
          <div className="signal" key={s.key}>
            <div className="signal-head"><b>{s.label}</b><span className="muted">{num(s.with.people)} people</span></div>
            <div className="signal-grid">
              <span>Registered</span><b>{pct(rw)}</b><em>vs {pct(ro)} without</em>
              <span>Showed up (of registrants)</span><b>{pct(sw)}</b><em>vs {pct(so)} without</em>
            </div>
            <div className={`signal-lift ${lift >= 3 ? "up" : lift <= -3 ? "down" : ""}`}>{lift >= 0 ? "+" : ""}{lift.toFixed(1)} pts show-up</div>
          </div>
        );
      })}
    </div>
  );
}

export default function Funnel() {
  const { ref, ask } = useApp();
  const [camp, setCamp] = useState("");
  const q = useData((d) => rpc("funnel_deep_dive", { p_as_of: d, p_campaign_id: camp || null }), [camp]);
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Loading label="Tracing every person through the funnel" />;
  const d = q.data;
  const post = d.stages.find((s) => s.key === "attended")?.people > 0;
  const drops = Object.entries(d.drops || {}).sort((a, b) => b[1] - a[1]);
  const totalDrop = drops.reduce((a, [, v]) => a + v, 0) || 1;
  const rateBars = (rows, key) => (rows || []).map((r) => ({
    label: r[key], short: r[key].replace(" days", "d").replace("same day", "same day"), value: r.registrants ? r.attended / r.registrants : 0, title: `${r[key]} · ${num(r.registrants)} registrants`, seriesLabel: "Show-up",
    extra: [["Registrants", num(r.registrants)], ["Attended", num(r.attended)]],
  }));
  const br = d.signals?.find((s) => s.key === "brochure");
  const brLift = br ? (br.with.attended / (br.with.registered || 1) - br.without.attended / (br.without.registered || 1)) * 100 : 0;
  const lead = d.registration_lead_time || [];
  const early = lead.filter((r) => ["57+ days", "29–56 days"].includes(r.bucket)), late = lead.filter((r) => !["57+ days", "29–56 days"].includes(r.bucket));
  const sr = (rs) => rs.reduce((a, r) => a + r.attended, 0) / (rs.reduce((a, r) => a + r.registrants, 0) || 1);
  const cancels = d.cancel_lag_days || [];
  const c3 = cancels.filter((c) => c.days <= 3).reduce((a, c) => a + c.cancellations, 0) / (cancels.reduce((a, c) => a + c.cancellations, 0) || 1);

  return (
    <>
      <PageHead title="Funnel" sub="Every campaign-acquired person traced stage by stage: where they drop, what predicts showing up, and when to act.">
        <select value={camp} onChange={(e) => setCamp(e.target.value)} aria-label="Campaign" className="select-pill">
          <option value="">All campaigns</option>
          {ref.campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>)}
        </select>
        <Button onClick={() => ask(`Walk me through the funnel${camp ? ` for ${ref.campaigns.find((c) => c.campaign_id === camp)?.campaign_name}` : ""} stage by stage. Where is the biggest recoverable drop, and what would recovering 25% of it be worth in verified visitors?`)}><LuSparkles /> Explain this funnel</Button>
      </PageHead>

      {post && (
        <div className="insights">
          <div className="insight"><LuLightbulb aria-hidden /><div><b>Intent predicts attendance.</b> Brochure downloaders showed up {brLift.toFixed(1)} pts more often. Treat a download as a lead score and prioritise these people in reminders.</div></div>
          <div className="insight"><LuLightbulb aria-hidden /><div><b>Early registrants fade.</b> Show-up was {pct(sr(early))} for people who registered 4+ weeks out vs {pct(sr(late))} within 4 weeks. Early sign-ups need a mid-campaign re-engagement touch.</div></div>
          <div className="insight"><LuLightbulb aria-hidden /><div><b>Cancellations are fast.</b> {pct(c3, 0)} happen within 3 days of registering. A 48-hour "here's your pass" confirmation is the cheapest save.</div></div>
        </div>
      )}

      <div className="grid-2 wide-left">
        <Card title="Stage-by-stage waterfall" sub={d.scope}>
          <Waterfall data={d} />
          <p className="fine">Optional engagement step: {num(d.stages.find((s) => s.key === "engaged")?.people)} people downloaded the brochure or asked a question before deciding.</p>
        </Card>
        <Card title="Where people leave" sub="Every drop-off, largest first, with the play that recovers it.">
          <ul className="drops">
            {drops.map(([k, v]) => (
              <li key={k}>
                <div className="drop-top"><b>{DROP_LABEL[k]?.[0] ?? k}</b><span>{num(v)}</span></div>
                <div className="drop-bar"><div style={{ width: `${(v / totalDrop) * 100}%` }} /></div>
                <div className="cell-sub">{DROP_LABEL[k]?.[1]}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title="Intent signals" sub="Compare people who did something with people who didn't. These are correlations, not proof: nurture emails go to stalled leads, so their raw registration rate is lower by design.">
        <Signals signals={d.signals || []} />
      </Card>

      <div className="grid-3">
        <Card title="Speed to register" sub="Days from first touch to registration, and the show-up of each group.">
          <BarChart data={rateBars(d.speed_to_register, "bucket")} yFormat={(v) => pct(v, 0)} color="var(--c-violet)" height={200} valueLabels />
        </Card>
        <Card title="Registration lead time" sub="Days before the event that people registered, and their show-up.">
          <BarChart data={rateBars(lead, "bucket")} yFormat={(v) => pct(v, 0)} color="var(--c-pink)" height={200} valueLabels />
        </Card>
        <Card title="When cancellations happen" sub="Days between registering and cancelling (7 = a week or more).">
          <BarChart data={cancels.map((c) => ({ label: c.days >= 7 ? "7+" : String(c.days), value: c.cancellations, title: `${c.days >= 7 ? "7+" : c.days} days after registering`, seriesLabel: "Cancellations" }))} yFormat={num} color="var(--c-orange)" height={200} valueLabels />
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Arrival pattern" sub="First verified admission by day and by hour. Repeat visits are counted once.">
          {post ? (
            <>
              <div className="arrival-days">
                {(d.arrival.first_arrival_by_day || []).map((x) => <div key={x.day}><span>First arrived {shortDate(x.day)}</span><b>{num(x.visitors)}</b></div>)}
                <div><span>Came both days</span><b>{num(d.arrival.came_both_days)}</b></div>
              </div>
              <BarChart data={(d.arrival.by_hour || []).map((h) => ({ label: `${h.hour}:00`, value: h.visitors, title: `${h.hour}:00–${h.hour + 1}:00`, seriesLabel: "First arrivals" }))} yFormat={num} color="var(--c-teal)" height={170} />
            </>
          ) : <p className="muted">The event hasn't started on this date. Move the campaign clock to after 12 Apr.</p>}
        </Card>
        <Card title="Gate quality" sub="Scans that did not count as a verified visit.">
          <div className="gate">
            <div><b>{num(d.gate.denied_scans)}</b><span>denied scans</span></div>
            <div><b>{num(d.gate.pending_unverified_scans)}</b><span>pending or unverified scans</span></div>
            <div><b>{num(d.gate.people_with_failed_scan)}</b><span>people with a failed scan</span></div>
            <div><b>{num(d.gate.of_whom_later_admitted)}</b><span>of them later admitted (recovered at the gate)</span></div>
          </div>
          <p className="fine">Failed scans never count towards visitors. A manual-verification lane recovered a quarter of these people.</p>
        </Card>
      </div>
    </>
  );
}
