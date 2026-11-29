import React, { useEffect, useMemo, useState } from "react";
import { LuWandSparkles, LuRotateCcw, LuSave, LuSparkles } from "react-icons/lu";
import { rpc, select, update, insert } from "../api.js";
import { useApp, useData, campaignName } from "../state.jsx";
import { Card, PageHead, RecBadge, Loading, ErrorNote, Button, Note, Modal, Field, SourceTag } from "../ui.jsx";
import { num, inr, pct, dateLabel } from "../format.js";

const STEP = 1000;

function project(c, budget, e) {
  if (!c.spend || c.spend <= 0) return c.visitors;
  if (budget <= 0) return 0;
  return c.visitors * Math.pow(budget / c.spend, e);
}

function autoAllocate(rows, pool, e) {
  // floors from the rules, then greedy marginal allocation (equalises marginal cost per visitor)
  const b = {};
  let left = pool;
  for (const r of rows) {
    const floor = r.rec === "stop" ? Math.round(r.spend * 0.5 / STEP) * STEP : r.rec === "change" ? r.spend : Math.round(r.spend * 0.6 / STEP) * STEP;
    b[r.id] = Math.max(0, floor); left -= b[r.id];
  }
  const cap = (r) => (r.rec === "stop" || r.rec === "change" ? b[r.id] : r.spend * 2.5);
  let guard = 2000;
  while (left >= STEP && guard-- > 0) {
    let best = null, gain = 0;
    for (const r of rows) {
      if (b[r.id] + STEP > cap(r)) continue;
      const g = project(r, b[r.id] + STEP, e) - project(r, b[r.id], e);
      if (g > gain) { gain = g; best = r; }
    }
    if (!best) break;
    b[best.id] += STEP; left -= STEP;
  }
  return b;
}

export default function Plan() {
  const { ref, bump, toast, ask } = useApp();
  const metrics = useData((d) => rpc("campaign_metrics", { p_as_of: d }));
  const diag = useData((d) => rpc("campaign_diagnostics", { p_as_of: d }));
  const kpi = useData((d) => rpc("kpi_summary", { p_as_of: d }));
  const settings = useData(() => select("settings", { order: "kind,key" }));
  const decisions = useData(() => select("decisions", { order: "created_at.desc", limit: 50 }));
  const [budgets, setBudgets] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [edits, setEdits] = useState({});
  const [newDecision, setNewDecision] = useState(null);

  const e = +(settings.data?.find((s) => s.key === "response_exponent")?.value ?? 0.7);
  const rows = useMemo(() => {
    if (!metrics.data) return null;
    const dm = Object.fromEntries((diag.data || []).map((d) => [d.campaign_id, d]));
    return metrics.data.map((m) => ({ id: m.campaign_id, name: m.campaign_name, spend: +m.spend_inr, visitors: +m.verified_visitors, cpv: +m.cost_per_visitor, rec: dm[m.campaign_id]?.recommendation, planned: m.planned_budget_inr }));
  }, [metrics.data, diag.data]);
  useEffect(() => { if (rows && !budgets) setBudgets(Object.fromEntries(rows.map((r) => [r.id, r.spend]))); }, [rows]);

  if (metrics.error) return <ErrorNote error={metrics.error} />;
  if (!rows || !budgets || !kpi.data) return <Loading label="Loading the plan" />;

  const pool = kpi.data.target.budget_inr;
  const walkins = kpi.data.actual.walk_in_visitors;
  const goal = kpi.data.target.visitors_goal;
  const cap = +(settings.data?.find((s) => s.key === "venue_capacity_unique")?.value ?? 2600);
  const curVis = rows.reduce((a, r) => a + r.visitors, 0);
  const projRows = rows.map((r) => ({ ...r, b: budgets[r.id] ?? 0, pv: project(r, budgets[r.id] ?? 0, e) }));
  const used = projRows.reduce((a, r) => a + r.b, 0);
  const projAttr = projRows.reduce((a, r) => a + r.pv, 0);
  const projTotal = Math.min(cap, projAttr + walkins);

  const saveSetting = async (s) => {
    const v = edits[s.key];
    if (v === undefined || v === "" || isNaN(+v)) return;
    try { await update("settings", { key: s.key }, { value: +v }); toast(`${s.label} set to ${v}`); setEdits((x) => { const y = { ...x }; delete y[s.key]; return y; }); bump(); }
    catch (err) { toast(err.message, "error"); }
  };

  const applyPlan = async () => {
    try {
      const changed = projRows.filter((r) => Math.round(r.b) !== Math.round(r.planned ?? r.spend));
      for (const r of changed) {
        await update("campaigns", { campaign_id: r.id }, { planned_budget_inr: Math.round(r.b), status: r.b === 0 ? "stopped" : r.b > r.spend * 1.05 ? "scaling" : r.rec === "change" ? "fixing" : "active" });
      }
      if (changed.length) {
        await insert("decisions", changed.map((r) => ({
          campaign_id: r.id, decision: r.b > r.spend * 1.05 ? "scale" : r.b < r.spend * 0.95 ? (r.b === 0 ? "stop" : "change") : "keep",
          rationale: `Budget plan: ${inr(r.spend)} → ${inr(r.b)} (${r.rec ?? "no rule"}). Modelled visitors ${num(r.visitors)} → ${num(r.pv)} at response exponent ${e}.`,
          budget_delta_inr: Math.round(r.b - (r.planned ?? r.spend)), source: "manual",
          evidence: { cost_per_visitor: r.cpv, visitors: r.visitors, spend: r.spend },
        })));
      }
      toast(`Plan saved: ${changed.length} campaign budgets updated`); setConfirm(false); bump();
    } catch (err) { toast(err.message, "error"); }
  };

  return (
    <>
      <PageHead title="Plan" sub="Decide where the next rupee goes. The simulator re-uses each campaign's observed cost per visitor with diminishing returns.">
        <Button onClick={() => ask("If we had the full approved budget again, how should we split it across campaigns to maximise verified visitors? Show the expected gain and the assumptions.")}><LuSparkles /> Ask for a plan</Button>
      </PageHead>

      <Card title="Budget reallocation simulator"
        sub={<>Pool = approved budget of the active target ({inr(pool)}). Projected visitors = observed visitors × (new budget ÷ spend)<sup>{e}</sup>. This is a planning assumption, not a forecast of incremental lift.</>}
        actions={<>
          <Button kind="ghost" onClick={() => setBudgets(Object.fromEntries(rows.map((r) => [r.id, r.spend])))}><LuRotateCcw /> Reset to actual</Button>
          <Button onClick={() => setBudgets(autoAllocate(rows, pool, e))}><LuWandSparkles /> Auto-allocate by rules</Button>
          <Button kind="primary" onClick={() => setConfirm(true)}><LuSave /> Save as plan</Button>
        </>}>
        <div className="sim-summary">
          <div><span>Budget allocated</span><b className={used > pool ? "bad-t" : ""}>{inr(used)}</b><em>of {inr(pool)}</em></div>
          <div><span>Projected verified visitors</span><b>{num(projTotal)}</b><em>{projTotal >= cap ? "capped at venue capacity" : `incl. ${num(walkins)} walk-ins`}</em></div>
          <div><span>Change vs last cycle</span><b className={projAttr - curVis >= 0 ? "good-t" : "bad-t"}>{projAttr - curVis >= 0 ? "+" : ""}{num(projAttr - curVis)}</b><em>attributed visitors</em></div>
          <div><span>Against visitor goal</span><b className={projTotal >= goal ? "good-t" : ""}>{pct(projTotal / goal, 0)}</b><em>goal {num(goal)}</em></div>
          <div><span>Blended ₹ / visitor</span><b>{inr(used / (projAttr || 1))}</b><em>last cycle {inr(rows.reduce((a, r) => a + r.spend, 0) / (curVis || 1))}</em></div>
        </div>
        <div className="table-wrap">
          <table className="table sim">
            <thead><tr><th>Campaign</th><th>Rule</th><th className="num">Spent</th><th className="num">₹ / visitor</th><th>New budget</th><th className="num">Visitors now</th><th className="num">Projected</th></tr></thead>
            <tbody>
              {projRows.map((r) => (
                <tr key={r.id}>
                  <td className="cell-title">{r.name}</td>
                  <td>{r.rec && <RecBadge rec={r.rec} />}</td>
                  <td className="num">{inr(r.spend)}</td>
                  <td className="num">{inr(r.cpv)}</td>
                  <td className="slider-cell">
                    <input type="range" min="0" max={Math.max(r.spend * 3, 10000)} step={STEP} value={r.b} aria-label={`${r.name} budget`}
                      onChange={(ev) => setBudgets({ ...budgets, [r.id]: +ev.target.value })} />
                    <input type="number" min="0" step={STEP} value={Math.round(r.b)} aria-label={`${r.name} budget in rupees`}
                      onChange={(ev) => setBudgets({ ...budgets, [r.id]: Math.max(0, +ev.target.value) })} />
                  </td>
                  <td className="num">{num(r.visitors)}</td>
                  <td className={`num strong ${r.pv > r.visitors ? "good-t" : r.pv < r.visitors ? "bad-t" : ""}`}>{num(r.pv)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {used > pool && <Note kind="warn">The plan is {inr(used - pool)} over the approved budget.</Note>}
      </Card>

      <div className="grid-2">
        <Card title="Decision rules and assumptions" sub="Shared by the dashboard, the simulator and the copilot. Change a value and every view recalculates.">
          <table className="table compact settings">
            <tbody>
              {(settings.data || []).map((s) => (
                <tr key={s.key}>
                  <td><div className="cell-title">{s.label}</div><div className="cell-sub">{s.kind === "threshold" ? "Rule" : "Assumption"} · {s.description}</div></td>
                  <td className="setting-input">
                    <input type="number" step="any" value={edits[s.key] ?? s.value} aria-label={s.label}
                      onChange={(ev) => setEdits({ ...edits, [s.key]: ev.target.value })} onBlur={() => saveSetting(s)} onKeyDown={(ev) => ev.key === "Enter" && saveSetting(s)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Decision log" sub="Every scale / change / stop call, with its evidence." actions={<Button kind="ghost" onClick={() => setNewDecision({ campaign_id: rows[0].id, decision: "change", rationale: "", budget_delta_inr: 0 })}>Log a decision</Button>}>
          <ul className="decision-log">
            {(decisions.data || []).map((d) => (
              <li key={d.id}>
                <RecBadge rec={d.decision === "change" ? "change" : d.decision} />
                <div>
                  <div><b>{campaignName(ref, d.campaign_id)}</b>{d.budget_delta_inr ? <span className={d.budget_delta_inr > 0 ? "good-t" : "bad-t"}> {d.budget_delta_inr > 0 ? "+" : ""}{inr(d.budget_delta_inr)}</span> : null} <SourceTag source={d.source} /></div>
                  <div className="cell-sub">{d.rationale}</div>
                  <div className="fine">{dateLabel(d.created_at)}</div>
                </div>
              </li>
            ))}
            {decisions.data && !decisions.data.length && <li className="muted">No decisions logged yet.</li>}
          </ul>
        </Card>
      </div>

      {confirm && (
        <Modal title="Save budget plan" onClose={() => setConfirm(false)}
          footer={<><Button kind="ghost" onClick={() => setConfirm(false)}>Cancel</Button><Button kind="primary" onClick={applyPlan}>Save plan</Button></>}>
          <p>This updates each campaign's planned budget and status, and writes one decision-log entry per changed campaign.</p>
          <ul className="plain">{projRows.filter((r) => Math.round(r.b) !== Math.round(r.planned ?? r.spend)).map((r) => <li key={r.id}>{r.name}: {inr(r.planned ?? r.spend)} → <b>{inr(r.b)}</b></li>)}</ul>
        </Modal>
      )}
      {newDecision && (
        <Modal title="Log a decision" onClose={() => setNewDecision(null)}
          footer={<><Button kind="ghost" onClick={() => setNewDecision(null)}>Cancel</Button><Button kind="primary" onClick={async () => {
            try { await insert("decisions", [{ ...newDecision, budget_delta_inr: +newDecision.budget_delta_inr || 0, source: "manual" }]); toast("Decision logged"); setNewDecision(null); bump(); }
            catch (err) { toast(err.message, "error"); }
          }} disabled={!newDecision.rationale.trim()}>Log decision</Button></>}>
          <Field label="Campaign"><select value={newDecision.campaign_id} onChange={(ev) => setNewDecision({ ...newDecision, campaign_id: ev.target.value })}>{rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          <Field label="Decision"><select value={newDecision.decision} onChange={(ev) => setNewDecision({ ...newDecision, decision: ev.target.value })}>{["scale", "keep", "change", "stop", "test"].map((d) => <option key={d}>{d}</option>)}</select></Field>
          <Field label="Budget change (₹)"><input type="number" step="1000" value={newDecision.budget_delta_inr} onChange={(ev) => setNewDecision({ ...newDecision, budget_delta_inr: ev.target.value })} /></Field>
          <Field label="Rationale and evidence"><textarea rows="3" value={newDecision.rationale} onChange={(ev) => setNewDecision({ ...newDecision, rationale: ev.target.value })} /></Field>
        </Modal>
      )}
    </>
  );
}
