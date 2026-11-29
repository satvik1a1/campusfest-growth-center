import React, { useMemo, useState } from "react";
import { LuSparkles, LuPlus, LuArrowUpDown } from "react-icons/lu";
import { rpc, select, update } from "../api.js";
import { useApp, useData } from "../state.jsx";
import { Card, PageHead, RecBadge, recColor, Pill, Meter, Loading, ErrorNote, Button, Modal, Field } from "../ui.jsx";
import { Scatter, LineChart } from "../charts.jsx";
import { num, inr, pct, compact, shortDate } from "../format.js";
import { TaskEditor } from "./Execute.jsx";

const COLS = [
  { k: "campaign_name", l: "Campaign", f: (v) => v },
  { k: "spend_inr", l: "Spend vs plan", f: inr, num: true },
  { k: "identified_people", l: "Identified", f: num, num: true },
  { k: "registrants", l: "Registrants", f: num, num: true },
  { k: "verified_visitors", l: "Visitors", f: num, num: true },
  { k: "show_up_rate", l: "Show-up", f: (v) => pct(v), num: true },
  { k: "cost_per_registrant", l: "₹ / registrant", f: inr, num: true },
  { k: "cost_per_visitor", l: "₹ / visitor", f: inr, num: true },
  { k: "recommendation", l: "Rule says", f: (v) => v },
];

export function CampaignDetail({ c, d, onClose }) {
  const { ref, ask, bump, toast, asOf } = useApp();
  const trend = useData((as) => rpc("daily_trend", { p_as_of: as, p_campaign_id: c.campaign_id }), [c.campaign_id]);
  const tasks = useData(() => select("tasks", { match: { campaign_id: c.campaign_id }, order: "due_date" }), [c.campaign_id]);
  const [edit, setEdit] = useState({ status: c.status, planned_budget_inr: c.planned_budget_inr ?? "", owner_id: c.owner_id, notes: c.notes ?? "" });
  const [newTask, setNewTask] = useState(false);
  const save = async () => {
    try {
      await update("campaigns", { campaign_id: c.campaign_id }, { ...edit, planned_budget_inr: edit.planned_budget_inr === "" ? null : +edit.planned_budget_inr });
      toast(`${c.campaign_name} updated`); bump();
    } catch (e) { toast(e.message, "error"); }
  };
  const stages = [
    ["Impressions → clicks", c.ctr], ["Clicks → sessions", c.click_to_session], ["Identified → registered", c.identified_to_registrant],
    ["Registered → still confirmed", c.registrant_to_confirmed], ["Registered → attended", c.show_up_rate],
  ];
  const series = trend.data && [
    { key: "r", label: "Registrants", color: "var(--s2)", points: trend.data.map((r) => ({ x: r.day, y: +r.cum_registrants })) },
    { key: "v", label: "Verified visitors", color: "var(--s1)", points: trend.data.map((r) => ({ x: r.day, y: +r.cum_visitors })) },
  ];
  return (
    <Modal wide title={c.campaign_name} onClose={onClose}
      footer={<><Button kind="ghost" onClick={() => ask(`Deep-dive ${c.campaign_name} (${c.campaign_id}): where does it leak, how does it compare to the portfolio, and what would you change?`)}><LuSparkles /> Ask copilot</Button><Button kind="primary" onClick={save}>Save campaign</Button></>}>
      <div className="detail-grid">
        <div>
          <div className="mini-kpis">
            <div><span>Spend</span><b>{inr(c.spend_inr)}</b></div>
            <div><span>Registrants</span><b>{num(c.registrants)}</b></div>
            <div><span>Visitors</span><b>{num(c.verified_visitors)}</b></div>
            <div><span>₹ / visitor</span><b>{inr(c.cost_per_visitor)}</b></div>
          </div>
          {d && <div className="detail-rule"><RecBadge rec={d.recommendation} /> {d.reason} <span className="muted">Weakest stage vs portfolio: {d.bottleneck_stage}.</span></div>}
          <h4>Stage conversion</h4>
          <div className="stage-list">
            {stages.map(([l, v]) => (
              <div key={l} className="stage-item"><span>{l}</span><Meter value={v || 0} max={1} /><b>{pct(v)}</b></div>
            ))}
          </div>
          <h4>Cumulative trend</h4>
          {series ? <LineChart series={series} height={190} yFormat={compact} /> : <Loading />}
        </div>
        <div>
          <h4>Plan</h4>
          <Field label="Status">
            <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
              {["planned", "active", "scaling", "fixing", "paused", "stopped", "completed"].map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Owner">
            <select value={edit.owner_id} onChange={(e) => setEdit({ ...edit, owner_id: e.target.value })}>
              {ref.team.map((t) => <option key={t.owner_id} value={t.owner_id}>{t.owner_name}</option>)}
            </select>
          </Field>
          <Field label="Planned budget (₹)" hint={`Spent so far: ${inr(c.spend_inr)}`}>
            <input type="number" min="0" step="500" value={edit.planned_budget_inr} onChange={(e) => setEdit({ ...edit, planned_budget_inr: e.target.value })} />
          </Field>
          <Field label="Notes"><textarea rows="3" value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
          <div className="row-between"><h4>Tasks</h4><Button kind="ghost" onClick={() => setNewTask(true)}><LuPlus /> Add task</Button></div>
          <ul className="task-mini">
            {(tasks.data || []).map((t) => (
              <li key={t.id}><Pill value={t.status} /> <span>{t.title}</span> <span className={`muted ${t.status !== "done" && t.due_date < asOf ? "bad-t" : ""}`}>{shortDate(t.due_date)}</span></li>
            ))}
            {tasks.data && !tasks.data.length && <li className="muted">No tasks yet.</li>}
          </ul>
        </div>
      </div>
      {newTask && <TaskEditor initial={{ campaign_id: c.campaign_id, owner_id: c.owner_id }} onClose={() => setNewTask(false)} />}
    </Modal>
  );
}

export default function Campaigns() {
  const metrics = useData((d) => rpc("campaign_metrics", { p_as_of: d }));
  const diag = useData((d) => rpc("campaign_diagnostics", { p_as_of: d }));
  const [sort, setSort] = useState({ k: "cost_per_visitor", dir: 1 });
  const [open, setOpen] = useState(null);

  const rows = useMemo(() => {
    if (!metrics.data) return [];
    const dm = Object.fromEntries((diag.data || []).map((d) => [d.campaign_id, d]));
    const r = metrics.data.map((m) => ({ ...m, recommendation: dm[m.campaign_id]?.recommendation, diag: dm[m.campaign_id] }));
    return r.sort((a, b) => {
      const va = a[sort.k], vb = b[sort.k];
      if (va == null) return 1; if (vb == null) return -1;
      return (typeof va === "string" ? va.localeCompare(vb) : +va - +vb) * sort.dir;
    });
  }, [metrics.data, diag.data, sort]);

  if (metrics.error) return <ErrorNote error={metrics.error} />;
  if (!metrics.data) return <Loading label="Loading campaigns" />;

  const tot = rows.reduce((a, r) => ({ spend: a.spend + +r.spend_inr, vis: a.vis + +r.verified_visitors, regs: a.regs + +r.registrants }), { spend: 0, vis: 0, regs: 0 });
  const avgCpv = tot.spend / (tot.vis || 1), avgShow = tot.vis / (tot.regs || 1);
  const post = tot.vis > 0; // before the event, nobody has attended: map registrant economics instead
  const confAll = rows.reduce((a, r) => a + +r.confirmed, 0);
  const points = rows.filter((r) => (post ? r.verified_visitors > 0 : r.registrants > 0)).map((r) => ({
    label: r.campaign_name, x: +(post ? r.cost_per_visitor : r.cost_per_registrant), y: +(post ? r.show_up_rate : r.registrant_to_confirmed),
    size: +r.registrants, color: recColor(r.recommendation),
    rows: [["Cost per visitor", inr(r.cost_per_visitor)], ["Cost per registrant", inr(r.cost_per_registrant)], ["Show-up", pct(r.show_up_rate)], ["Still confirmed", pct(r.registrant_to_confirmed)], ["Registrants", num(r.registrants)], ["Spend", inr(r.spend_inr)]],
  }));

  return (
    <>
      <PageHead title="Campaigns" sub="Funnel and efficiency per acquisition campaign. Visitors are attributed through their registration's campaign; walk-ins are excluded." />
      <Card pad={false}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {COLS.map((c) => (
                  <th key={c.k} className={c.num ? "num" : ""}>
                    <button className="th-btn" onClick={() => setSort((s) => ({ k: c.k, dir: s.k === c.k ? -s.dir : c.num ? -1 : 1 }))}>
                      {c.l} {sort.k === c.k && <LuArrowUpDown aria-hidden />}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.campaign_id} className="clickable" onClick={() => setOpen(r)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setOpen(r)}>
                  <td><div className="cell-title">{r.campaign_name}</div><div className="cell-sub">{r.owner_name} · <Pill value={r.status} /></div></td>
                  <td className="num"><div>{inr(r.spend_inr)}</div>{r.planned_budget_inr ? <div className="cell-meter"><Meter value={+r.spend_inr} max={Math.max(+r.planned_budget_inr, +r.spend_inr)} target={+r.planned_budget_inr} /><span>of {inr(r.planned_budget_inr)}</span></div> : null}</td>
                  <td className="num">{num(r.identified_people)}</td>
                  <td className="num">{num(r.registrants)}</td>
                  <td className="num strong">{num(r.verified_visitors)}</td>
                  <td className={`num ${r.show_up_rate < 0.6 ? "bad-t" : ""}`}>{pct(r.show_up_rate)}</td>
                  <td className="num">{inr(r.cost_per_registrant)}</td>
                  <td className={`num strong ${r.diag?.cpv_index >= 1.5 ? "bad-t" : r.diag?.cpv_index <= 0.8 ? "good-t" : ""}`}>{inr(r.cost_per_visitor)}</td>
                  <td>{r.recommendation && <RecBadge rec={r.recommendation} />}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Attributed total</td><td className="num">{inr(tot.spend)}</td>
                <td className="num">{num(rows.reduce((a, r) => a + +r.identified_people, 0))}</td><td className="num">{num(tot.regs)}</td>
                <td className="num">{num(tot.vis)}</td><td className="num">{pct(avgShow)}</td>
                <td className="num">{inr(tot.spend / (tot.regs || 1))}</td><td className="num">{inr(avgCpv)}</td><td />
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <Card title="Efficiency map" sub={post
        ? "Bottom-right is expensive and leaky; top-left is where extra budget buys the most attendance. Bubble size = registrants; colour = rule recommendation."
        : "Before the event nobody has attended yet, so this maps cost per registrant against the share still confirmed. Bubble size = registrants."}>
        {points.length ? (
          <Scatter points={points} xLabel={post ? "Cost per verified visitor (₹)" : "Cost per registrant (₹)"} yLabel={post ? "Show-up rate" : "Still confirmed"}
            xFormat={(v) => "₹" + v} yFormat={(v) => pct(v, 0)} xRef={post ? avgCpv : tot.spend / (tot.regs || 1)} yRef={post ? avgShow : confAll / (tot.regs || 1)} />
        ) : <p className="muted">No registrants yet on this date.</p>}
      </Card>

      {open && <CampaignDetail c={open} d={open.diag} onClose={() => setOpen(null)} />}
    </>
  );
}
