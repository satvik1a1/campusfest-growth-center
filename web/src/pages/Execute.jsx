import React, { useMemo, useState } from "react";
import { LuPlus, LuClock, LuTrash2, LuSparkles } from "react-icons/lu";
import { select, insert, update, remove } from "../api.js";
import { useApp, useData, campaignName, ownerName } from "../state.jsx";
import { Card, PageHead, Pill, Loading, ErrorNote, Button, Modal, Field, SourceTag } from "../ui.jsx";
import { inr, shortDate, addDays } from "../format.js";

const STATUSES = [
  { id: "todo", label: "To do" }, { id: "in_progress", label: "In progress" },
  { id: "blocked", label: "Blocked" }, { id: "done", label: "Done" },
];

export function TaskEditor({ initial = {}, onClose }) {
  const { ref, bump, toast, asOf } = useApp();
  const [t, setT] = useState({
    title: "", description: "", campaign_id: "", owner_id: "T01", due_date: asOf ? addDays(asOf, 7) : "", status: "todo", priority: "medium", kpi: "", ...initial,
  });
  const isNew = !t.id;
  const save = async () => {
    const row = { title: t.title.trim(), description: t.description || null, campaign_id: t.campaign_id || null, owner_id: t.owner_id || null,
      due_date: t.due_date || null, status: t.status, priority: t.priority, kpi: t.kpi || null };
    try {
      if (isNew) await insert("tasks", [{ ...row, source: t.source || "manual" }]); else await update("tasks", { id: t.id }, row);
      toast(isNew ? "Task added" : "Task saved"); bump(); onClose();
    } catch (e) { toast(e.message, "error"); }
  };
  const del = async () => {
    try { await remove("tasks", { id: t.id }); toast("Task deleted"); bump(); onClose(); } catch (e) { toast(e.message, "error"); }
  };
  return (
    <Modal title={isNew ? "New task" : "Edit task"} onClose={onClose}
      footer={<>{!isNew && <Button kind="danger" onClick={del}><LuTrash2 /> Delete</Button>}<span className="spacer" /><Button kind="ghost" onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!t.title.trim()} onClick={save}>{isNew ? "Add task" : "Save task"}</Button></>}>
      <Field label="Title"><input value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} autoFocus /></Field>
      <Field label="Details"><textarea rows="2" value={t.description ?? ""} onChange={(e) => setT({ ...t, description: e.target.value })} /></Field>
      <div className="field-row">
        <Field label="Campaign">
          <select value={t.campaign_id ?? ""} onChange={(e) => setT({ ...t, campaign_id: e.target.value })}>
            <option value="">Portfolio-wide</option>
            {ref.campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>)}
          </select>
        </Field>
        <Field label="Owner">
          <select value={t.owner_id ?? ""} onChange={(e) => setT({ ...t, owner_id: e.target.value })}>
            {ref.team.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
          </select>
        </Field>
      </div>
      <div className="field-row">
        <Field label="Due"><input type="date" value={t.due_date ?? ""} onChange={(e) => setT({ ...t, due_date: e.target.value })} /></Field>
        <Field label="Priority"><select value={t.priority} onChange={(e) => setT({ ...t, priority: e.target.value })}>{["high", "medium", "low"].map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Status"><select value={t.status} onChange={(e) => setT({ ...t, status: e.target.value })}>{STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></Field>
      </div>
      <Field label="Success KPI" hint="What number tells us this worked, e.g. 'Show-up ≥ 65%'."><input value={t.kpi ?? ""} onChange={(e) => setT({ ...t, kpi: e.target.value })} /></Field>
    </Modal>
  );
}

function CampaignPlan() {
  const { ref, bump, toast } = useApp();
  const [draft, setDraft] = useState({});
  const save = async (c) => {
    const d = draft[c.campaign_id];
    if (!d) return;
    try {
      await update("campaigns", { campaign_id: c.campaign_id }, { ...d, ...(d.planned_budget_inr !== undefined ? { planned_budget_inr: d.planned_budget_inr === "" ? null : +d.planned_budget_inr } : {}) });
      toast(`${c.campaign_name} saved`); setDraft((x) => ({ ...x, [c.campaign_id]: undefined })); bump();
    } catch (e) { toast(e.message, "error"); }
  };
  const set = (id, k, v) => setDraft((x) => ({ ...x, [id]: { ...(x[id] || {}), [k]: v } }));
  return (
    <div className="table-wrap">
      <table className="table compact">
        <thead><tr><th>Campaign</th><th>Status</th><th>Owner</th><th className="num">Planned budget</th><th>Notes</th><th /></tr></thead>
        <tbody>
          {ref.campaigns.map((c) => {
            const d = draft[c.campaign_id] || {};
            return (
              <tr key={c.campaign_id}>
                <td className="cell-title">{c.campaign_name}</td>
                <td><select value={d.status ?? c.status} onChange={(e) => set(c.campaign_id, "status", e.target.value)} aria-label="Status">
                  {["planned", "active", "scaling", "fixing", "paused", "stopped", "completed"].map((s) => <option key={s}>{s}</option>)}</select></td>
                <td><select value={d.owner_id ?? c.owner_id} onChange={(e) => set(c.campaign_id, "owner_id", e.target.value)} aria-label="Owner">
                  {ref.team.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}</select></td>
                <td className="num"><input className="num-input" type="number" step="1000" value={d.planned_budget_inr ?? c.planned_budget_inr ?? ""} onChange={(e) => set(c.campaign_id, "planned_budget_inr", e.target.value)} aria-label="Planned budget" /></td>
                <td><input value={d.notes ?? c.notes ?? ""} onChange={(e) => set(c.campaign_id, "notes", e.target.value)} aria-label="Notes" /></td>
                <td><Button kind={draft[c.campaign_id] ? "primary" : "ghost"} disabled={!draft[c.campaign_id]} onClick={() => save(c)}>Save</Button></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot><tr><td>Total planned</td><td /><td /><td className="num">{inr(ref.campaigns.reduce((a, c) => a + (+c.planned_budget_inr || 0), 0))}</td><td colSpan="2" /></tr></tfoot>
      </table>
    </div>
  );
}

export default function Execute() {
  const { ref, asOf, bump, toast, ask } = useApp();
  const tasks = useData(() => select("tasks", { order: "due_date" }));
  const [edit, setEdit] = useState(null);
  const [filter, setFilter] = useState({ campaign: "", owner: "" });

  const list = useMemo(() => (tasks.data || []).filter((t) =>
    (!filter.campaign || (filter.campaign === "_none" ? !t.campaign_id : t.campaign_id === filter.campaign)) && (!filter.owner || t.owner_id === filter.owner)), [tasks.data, filter]);

  const move = async (t, status) => {
    try { await update("tasks", { id: t.id }, { status }); bump(); toast(`Moved to ${STATUSES.find((s) => s.id === status).label}`); }
    catch (e) { toast(e.message, "error"); }
  };

  if (tasks.error) return <ErrorNote error={tasks.error} />;
  if (!tasks.data) return <Loading label="Loading tasks" />;
  const overdue = list.filter((t) => t.status !== "done" && t.due_date && t.due_date < asOf).length;

  return (
    <>
      <PageHead title="Execute" sub={`Campaign tasks and owners. Overdue is judged against the campaign clock (${shortDate(asOf)}).`}>
        <Button onClick={() => ask("Review the task board: what is overdue or blocked, which open tasks matter most for verified visitors, and what is missing?")}><LuSparkles /> Review the board</Button>
        <Button kind="primary" onClick={() => setEdit({})}><LuPlus /> New task</Button>
      </PageHead>

      <div className="filters">
        <select value={filter.campaign} onChange={(e) => setFilter({ ...filter, campaign: e.target.value })} aria-label="Filter by campaign">
          <option value="">All campaigns</option><option value="_none">Portfolio-wide</option>
          {ref.campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>)}
        </select>
        <select value={filter.owner} onChange={(e) => setFilter({ ...filter, owner: e.target.value })} aria-label="Filter by owner">
          <option value="">All owners</option>
          {ref.team.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}
        </select>
        <span className="muted">{list.length} tasks · {overdue} overdue</span>
      </div>

      <div className="board">
        {STATUSES.map((s) => {
          const col = list.filter((t) => t.status === s.id);
          return (
            <div className="board-col" key={s.id}>
              <div className="board-head"><span>{s.label}</span><b>{col.length}</b></div>
              {col.map((t) => {
                const late = t.status !== "done" && t.due_date && t.due_date < asOf;
                return (
                  <article key={t.id} className={`task ${late ? "late" : ""}`}>
                    <button className="task-title" onClick={() => setEdit(t)}>{t.title}</button>
                    <div className="task-meta">
                      <Pill value={t.priority} />
                      <span>{campaignName(ref, t.campaign_id)}</span>
                      <SourceTag source={t.source} />
                    </div>
                    {t.kpi && <div className="task-kpi">KPI: {t.kpi}</div>}
                    <div className="task-foot">
                      <span>{ownerName(ref, t.owner_id)}</span>
                      <span className={late ? "bad-t" : "muted"}>{late && <LuClock aria-hidden />} {t.due_date ? `due ${shortDate(t.due_date)}` : "no date"}</span>
                    </div>
                    <select className="task-move" value={t.status} onChange={(e) => move(t, e.target.value)} aria-label="Move task">
                      {STATUSES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                    </select>
                  </article>
                );
              })}
              {!col.length && <div className="board-empty">Nothing here</div>}
            </div>
          );
        })}
      </div>

      <Card title="Campaign plan" sub="Status, owner and planned budget per campaign. Planned budgets feed the spend-vs-plan bars on Campaigns.">
        <CampaignPlan />
      </Card>

      {edit && <TaskEditor initial={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
