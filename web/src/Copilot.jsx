import React, { useEffect, useRef, useState } from "react";
import { LuSparkles, LuSend, LuX, LuEraser, LuChevronDown, LuCircleCheck, LuDatabase, LuCalculator, LuListChecks, LuTriangleAlert } from "react-icons/lu";
import { askCopilot, insert, update } from "./api.js";
import { useApp, campaignName, ownerName } from "./state.jsx";
import { Markdown, Button, Pill } from "./ui.jsx";
import { dateLabel, inr, shortDate } from "./format.js";

const SUGGESTIONS = [
  "Where is the biggest funnel leak right now, and what is it costing us in visitors?",
  "Which campaign should we cut, and where should that money go instead?",
  "Compare Paid Social and Student Referrals on cost per verified visitor.",
  "Walk me through the funnel stage by stage: where do we lose the most people?",
  "How did registrations pace against the revised plan in March?",
  "Create a task to fix Creator Partners no-shows before the event.",
  "What was the average age of people who attended?",
];
const TOOL_ICON = { run_sql: LuDatabase, calculate: LuCalculator, list_tasks: LuListChecks };
const sessionId = (() => {
  try { let s = localStorage.getItem("gc_session"); if (!s) { s = crypto.randomUUID(); localStorage.setItem("gc_session", s); } return s; }
  catch { return "anon-" + Math.random().toString(36).slice(2); }
})();

function Proposal({ p, onResolve }) {
  const { ref, bump, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    try {
      let summary = "";
      if (p.type === "task") {
        await insert("tasks", [{ title: p.title, description: [p.description, p.rationale && `Why: ${p.rationale}`].filter(Boolean).join("\n"), campaign_id: p.campaign_id || null,
          owner_id: p.owner_id || null, due_date: p.due_date || null, priority: ["high", "medium", "low"].includes(p.priority) ? p.priority : "medium", kpi: p.kpi || null, source: "copilot" }]);
        summary = `created task "${p.title}"`;
      } else if (p.type === "decision") {
        await insert("decisions", [{ campaign_id: p.campaign_id, decision: p.decision, rationale: p.rationale, budget_delta_inr: p.budget_delta_inr || 0, source: "copilot" }]);
        summary = `logged decision "${p.decision}" for ${p.campaign_id}`;
      } else if (p.type === "campaign_update") {
        const patch = Object.fromEntries(["status", "planned_budget_inr", "owner_id", "notes"].filter((k) => p[k] !== undefined && p[k] !== null && p[k] !== "").map((k) => [k, p[k]]));
        await update("campaigns", { campaign_id: p.campaign_id }, patch);
        summary = `updated ${p.campaign_id}: ${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(", ")}`;
      }
      toast(`Confirmed: ${summary}`); bump(); onResolve("confirmed", summary);
    } catch (e) { toast(e.message, "error"); }
    setBusy(false);
  };
  const title = { task: "Draft task", decision: "Draft decision", campaign_update: "Draft campaign change" }[p.type];
  return (
    <div className={`proposal ${p.state || ""}`}>
      <div className="proposal-head"><LuListChecks aria-hidden /> {title}{p.state && <span className="proposal-state">{p.state === "confirmed" ? "Added" : "Dismissed"}</span>}</div>
      {p.type === "task" && <>
        <div className="proposal-title">{p.title}</div>
        <dl>
          <dt>Campaign</dt><dd>{campaignName(ref, p.campaign_id)}</dd>
          <dt>Owner</dt><dd>{ownerName(ref, p.owner_id)}</dd>
          <dt>Due</dt><dd>{p.due_date ? shortDate(p.due_date) : "–"}</dd>
          <dt>Priority</dt><dd><Pill value={p.priority || "medium"} /></dd>
          {p.kpi && <><dt>KPI</dt><dd>{p.kpi}</dd></>}
        </dl>
      </>}
      {p.type === "decision" && <>
        <div className="proposal-title">{p.decision} · {campaignName(ref, p.campaign_id)}{p.budget_delta_inr ? ` · ${p.budget_delta_inr > 0 ? "+" : ""}${inr(p.budget_delta_inr)}` : ""}</div>
      </>}
      {p.type === "campaign_update" && <>
        <div className="proposal-title">{campaignName(ref, p.campaign_id)}</div>
        <dl>{["status", "planned_budget_inr", "owner_id", "notes"].filter((k) => p[k] != null && p[k] !== "").map((k) => <React.Fragment key={k}><dt>{k.replace(/_/g, " ")}</dt><dd>{k === "planned_budget_inr" ? inr(p[k]) : k === "owner_id" ? ownerName(ref, p[k]) : String(p[k])}</dd></React.Fragment>)}</dl>
      </>}
      {p.rationale && <p className="proposal-why">{p.rationale}</p>}
      {!p.state && (
        <div className="proposal-actions">
          <Button kind="ghost" onClick={() => onResolve("dismissed")} disabled={busy}>Dismiss</Button>
          <Button kind="primary" onClick={confirm} disabled={busy}><LuCircleCheck /> {p.type === "task" ? "Add task" : p.type === "decision" ? "Log decision" : "Apply change"}</Button>
        </div>
      )}
    </div>
  );
}

function Trace({ trace, model }) {
  const [open, setOpen] = useState(false);
  if (!trace?.length) return null;
  return (
    <div className="trace">
      <button className="trace-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <LuChevronDown className={open ? "rot" : ""} /> How I got this · {trace.length} data {trace.length === 1 ? "call" : "calls"}{model ? ` · ${model}` : ""}
      </button>
      {open && (
        <ol className="trace-list">
          {trace.map((t, i) => {
            const I = TOOL_ICON[t.tool] || LuDatabase;
            return (
              <li key={i} className={t.ok ? "" : "bad-t"}>
                <I aria-hidden /> <code>{t.tool}</code> <span>{t.summary}</span>
                {t.tool === "run_sql" && t.args?.query && <pre>{t.args.query}</pre>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export default function Copilot() {
  const { asOf, copilotOpen, setCopilotOpen, copilotSeed } = useApp();
  const [msgs, setMsgs] = useState(() => { try { return JSON.parse(localStorage.getItem("gc_chat") || "[]"); } catch { return []; } });
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const endRef = useRef(null);
  const lastSeed = useRef(null);

  useEffect(() => { try { localStorage.setItem("gc_chat", JSON.stringify(msgs.slice(-40))); } catch { /* storage unavailable */ } }, [msgs]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy, copilotOpen]);

  const send = async (text) => {
    const q = (text ?? input).trim();
    if (!q || busy) return;
    setInput(""); setErr(null);
    const next = [...msgs, { role: "user", content: q, as_of: asOf }];
    setMsgs(next); setBusy(true);
    try {
      const history = next.map((m) => ({ role: m.role, content: m.role === "assistant" ? m.content + (m.notes?.length ? `\n\n[${m.notes.join("; ")}]` : "") : m.content }));
      const res = await askCopilot({ messages: history, as_of: asOf, session_id: sessionId });
      setMsgs((m) => [...m, { role: "assistant", content: res.answer, trace: res.trace, proposals: res.proposals || [], model: res.model, as_of: res.as_of }]);
    } catch (e) {
      setErr({ message: e.message, q });
      setMsgs((m) => m.slice(0, -1));
    }
    setBusy(false);
  };

  useEffect(() => {
    if (copilotSeed && copilotSeed.at !== lastSeed.current) { lastSeed.current = copilotSeed.at; send(copilotSeed.q); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copilotSeed]);

  const resolve = (mi, pi, state, summary) => setMsgs((m) => m.map((x, i) => i !== mi ? x : {
    ...x,
    proposals: x.proposals.map((p, j) => (j === pi ? { ...p, state } : p)),
    notes: [...(x.notes || []), state === "confirmed" ? `User confirmed and ${summary}` : `User dismissed the draft ${x.proposals[pi].type}`],
  }));

  return (
    <aside className={`copilot ${copilotOpen ? "open" : ""}`} aria-label="Growth copilot" aria-hidden={!copilotOpen}>
      <header className="copilot-head">
        <div className="copilot-title"><LuSparkles aria-hidden /> Growth Copilot</div>
        <div className="copilot-tools">
          {msgs.length > 0 && <button className="icon-btn" onClick={() => { setMsgs([]); setErr(null); }} title="Clear conversation" aria-label="Clear conversation"><LuEraser /></button>}
          <button className="icon-btn" onClick={() => setCopilotOpen(false)} aria-label="Close copilot"><LuX /></button>
        </div>
      </header>
      <div className="copilot-context">Answers use live data as of <b>{dateLabel(asOf)}</b>. Drafted tasks need your confirmation.</div>
      <div className="copilot-msgs">
        {!msgs.length && (
          <div className="copilot-empty">
            <p>Ask about performance, causes, budget moves or next actions. I query the live database for every number and show my work.</p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === "user" ? <div className="bubble">{m.content}</div> : (
              <div className="answer">
                <Markdown text={m.content} />
                {m.proposals?.map((p, j) => <Proposal key={p.id || j} p={p} onResolve={(state, summary) => resolve(i, j, state, summary)} />)}
                <Trace trace={m.trace} model={m.model} />
              </div>
            )}
          </div>
        ))}
        {busy && <div className="msg assistant"><div className="thinking"><span /><span /><span /> Querying the data…</div></div>}
        {err && (
          <div className="note bad"><LuTriangleAlert /><div>{err.message}<div><Button kind="ghost" onClick={() => send(err.q)}>Try again</Button></div></div></div>
        )}
        <div ref={endRef} />
      </div>
      <form className="copilot-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea rows="2" placeholder="Ask a question or tell me what to plan…" value={input} onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} aria-label="Message the copilot" />
        <button className="send" type="submit" disabled={busy || !input.trim()} aria-label="Send"><LuSend /></button>
      </form>
    </aside>
  );
}
