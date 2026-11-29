// CampusFest Growth Copilot — Supabase Edge Function
// Gemini (function calling) + live Postgres analytics.
// The model never sees raw tables up-front: it must call tools, so every
// number in an answer comes from the current database state.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { evaluate, format as mfmt } from "npm:mathjs@13.2.0";
import { SYSTEM_PROMPT } from "./prompt.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const MODELS = (Deno.env.get("GEMINI_MODELS") ??
  "gemini-3-flash-preview,gemini-3.5-flash,gemini-2.5-flash,gemini-2.5-flash-lite").split(",").map((s) => s.trim()).filter(Boolean);

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------------------------------------------------------------- tools
const S = (type: string, description?: string, extra: Record<string, unknown> = {}) => ({ type, description, ...extra });
const DATE = S("STRING", "ISO date YYYY-MM-DD (end of that day, IST). Omit to use the dashboard's as-of date.");

const TOOL_DECLS = [
  { name: "get_kpi_summary", description: "Headline KPIs as of a date: funnel totals, registration statuses, verified visitors, spend vs budget, active target version and goals, attainment, pacing and projection (with its assumptions).", parameters: S("OBJECT", undefined, { properties: { as_of: DATE } }) },
  { name: "get_campaign_metrics", description: "Per-campaign funnel and efficiency as of a date: impressions, clicks, sessions, form starts, spend, identified people, registrants, confirmed/cancelled/waitlisted, verified visitors, opt-outs, email stats, stage conversion rates, cost per registrant/visitor, shares.", parameters: S("OBJECT", undefined, { properties: { as_of: DATE, campaign_ids: S("ARRAY", "Optional campaign_id filter e.g. ['C02']", { items: S("STRING") }) } }) },
  { name: "get_campaign_diagnostics", description: "Rule-based diagnosis per campaign: cost-per-visitor index vs portfolio, stage indices vs portfolio, bottleneck stage, scale/change/stop/keep/test recommendation and reason, plus the thresholds used.", parameters: S("OBJECT", undefined, { properties: { as_of: DATE } }) },
  { name: "get_trend", description: "Time series of spend, identified people, registrants, cancellations and verified visitors (daily or weekly), optionally for one campaign, between two dates.", parameters: S("OBJECT", undefined, { properties: { campaign_id: S("STRING"), start_date: S("STRING"), end_date: S("STRING"), granularity: S("STRING", "day or week", { enum: ["day", "week"] }), as_of: DATE } }) },
  { name: "get_funnel_deep_dive", description: "Person-level funnel traced stage by stage (identified -> started form -> registered -> still confirmed -> verified visitor) with drop-off counts by reason, intent signals (brochure, question, email click, opt-out) vs registration and show-up, speed-to-register and registration lead-time vs show-up, cancellation lag, arrival by day/hour, gate quality. Optional campaign filter (first-campaign attribution).", parameters: S("OBJECT", undefined, { properties: { as_of: DATE, campaign_id: S("STRING") } }) },
  { name: "get_data_quality", description: "Data caveats: duplicates removed at import, ledger credits, excluded non-external admissions, denied/pending check-ins, manual check-ins, multi-admission visitors, walk-ins, confirmed no-shows, people without registration.", parameters: S("OBJECT", undefined, { properties: { as_of: DATE } }) },
  { name: "list_tasks", description: "Execution tasks with owner, campaign, due date, status, priority, KPI. Overdue is judged against the as-of date.", parameters: S("OBJECT", undefined, { properties: { campaign_id: S("STRING"), status: S("STRING", "todo | in_progress | blocked | done"), owner_id: S("STRING") } }) },
  { name: "get_plan_context", description: "All target versions, campaign plan (status, owner, planned budget, notes), team, decision log and the tunable assumptions/thresholds in settings.", parameters: S("OBJECT", undefined, { properties: {} }) },
  { name: "get_recent_changes", description: "Edits made to the data through the app since the original import (audit log): what changed, old vs new values.", parameters: S("OBJECT", undefined, { properties: { limit: S("INTEGER") } }) },
  { name: "run_sql", description: "Run ONE read-only SELECT/WITH query against the live database for questions the other tools cannot answer. Max 300 rows returned. Prefer the analytics functions (campaign_metrics(date), kpi_summary(date), registration_status_as_of(date), visitors_as_of(date), daily_trend(date, campaign_id)). The original untouched dataset is in schema src.", parameters: S("OBJECT", undefined, { properties: { query: S("STRING"), purpose: S("STRING", "One line: what this query answers") }, required: ["query", "purpose"] }) },
  { name: "calculate", description: "Exact arithmetic (mathjs syntax), e.g. '(93000-59000)/340'. Use for every derived number you report that is not returned directly by a tool.", parameters: S("OBJECT", undefined, { properties: { expression: S("STRING") }, required: ["expression"] }) },
  { name: "propose_task", description: "Draft a task in the execution tool. It is NOT created until the user clicks Confirm in the UI.", parameters: S("OBJECT", undefined, { properties: { title: S("STRING"), description: S("STRING"), campaign_id: S("STRING"), owner_id: S("STRING"), due_date: S("STRING"), priority: S("STRING", "high | medium | low"), kpi: S("STRING", "Success metric + threshold"), rationale: S("STRING", "Evidence that motivates it") }, required: ["title", "priority", "rationale"] }) },
  { name: "propose_decision", description: "Draft a scale/change/stop/keep/test decision for the decision log, optionally with a budget change. NOT saved until the user confirms.", parameters: S("OBJECT", undefined, { properties: { campaign_id: S("STRING"), decision: S("STRING", "scale | change | stop | keep | test"), rationale: S("STRING"), budget_delta_inr: S("INTEGER") }, required: ["campaign_id", "decision", "rationale"] }) },
  { name: "propose_campaign_update", description: "Draft a change to a campaign's status (planned, active, scaling, fixing, paused, stopped, completed), planned budget, owner or notes. NOT applied until the user confirms.", parameters: S("OBJECT", undefined, { properties: { campaign_id: S("STRING"), status: S("STRING"), planned_budget_inr: S("INTEGER"), owner_id: S("STRING"), notes: S("STRING"), rationale: S("STRING") }, required: ["campaign_id", "rationale"] }) },
];

type Ctx = { asOf: string | null; proposals: any[]; trace: any[] };

function weekKey(d: string) {
  const dt = new Date(d + "T00:00:00Z");
  const day = (dt.getUTCDay() + 6) % 7; // Monday=0
  dt.setUTCDate(dt.getUTCDate() - day);
  return dt.toISOString().slice(0, 10);
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(fn, args, { get: true });
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

async function runTool(name: string, args: any, ctx: Ctx): Promise<unknown> {
  const asOf = args?.as_of || ctx.asOf || null;
  switch (name) {
    case "get_kpi_summary":
      return await rpc("kpi_summary", { p_as_of: asOf });
    case "get_campaign_metrics": {
      let rows = await rpc("campaign_metrics", { p_as_of: asOf }) as any[];
      if (args?.campaign_ids?.length) rows = rows.filter((r) => args.campaign_ids.includes(r.campaign_id));
      return { as_of: asOf ?? "latest", attribution: "registration's recorded acquisition campaign", rows };
    }
    case "get_campaign_diagnostics": {
      const rows = await rpc("campaign_diagnostics", { p_as_of: asOf });
      const { data: th } = await db.from("settings").select("key,value,label").eq("kind", "threshold");
      return { as_of: asOf ?? "latest", thresholds: th, rows };
    }
    case "get_trend": {
      let rows = await rpc("daily_trend", { p_as_of: args?.end_date || asOf, p_campaign_id: args?.campaign_id || null }) as any[];
      if (args?.start_date) rows = rows.filter((r) => r.day >= args.start_date);
      if (args?.end_date) rows = rows.filter((r) => r.day <= args.end_date);
      const gran = args?.granularity ?? (rows.length > 45 ? "week" : "day");
      if (gran === "week") {
        const m = new Map<string, any>();
        for (const r of rows) {
          const k = weekKey(r.day);
          const a = m.get(k) ?? { week_start: k, spend_inr: 0, new_people: 0, new_registrants: 0, new_cancellations: 0, new_visitors: 0, clicks: 0, impressions: 0 };
          for (const f of ["spend_inr", "new_people", "new_registrants", "new_cancellations", "new_visitors", "clicks", "impressions"]) a[f] += Number(r[f]);
          a.cum_registrants = r.cum_registrants; a.cum_visitors = r.cum_visitors; a.cum_spend_inr = r.cum_spend_inr;
          m.set(k, a);
        }
        rows = [...m.values()];
      }
      return { granularity: gran, campaign_id: args?.campaign_id ?? "all", rows };
    }
    case "get_funnel_deep_dive":
      return await rpc("funnel_deep_dive", { p_as_of: asOf, p_campaign_id: args?.campaign_id || null });
    case "get_data_quality":
      return await rpc("data_quality", { p_as_of: asOf });
    case "list_tasks": {
      let q = db.from("tasks").select("id,title,description,campaign_id,owner_id,due_date,status,priority,source,kpi,created_at,campaigns(campaign_name),team(owner_name)").order("due_date");
      if (args?.campaign_id) q = q.eq("campaign_id", args.campaign_id);
      if (args?.status) q = q.eq("status", args.status);
      if (args?.owner_id) q = q.eq("owner_id", args.owner_id);
      const { data, error } = await q;
      if (error) throw error;
      const today = asOf ?? (await rpc("default_as_of", {}));
      return { judged_as_of: today, tasks: (data ?? []).map((t: any) => ({ ...t, overdue: t.status !== "done" && t.due_date && t.due_date < today })) };
    }
    case "get_plan_context": {
      const [t, c, tm, d, s] = await Promise.all([
        db.from("targets").select("*").order("effective_at"),
        db.from("campaigns").select("campaign_id,campaign_name,channel,owner_id,status,planned_budget_inr,notes,planned_start_at,planned_end_at,objective"),
        db.from("team").select("*"),
        db.from("decisions").select("*").order("created_at", { ascending: false }).limit(30),
        db.from("settings").select("*"),
      ]);
      return { targets: t.data, campaigns: c.data, team: tm.data, decisions: d.data, settings: s.data };
    }
    case "get_recent_changes": {
      const { data } = await db.from("change_log").select("table_name,op,row_key,old_row,new_row,changed_at").order("changed_at", { ascending: false }).limit(Math.min(args?.limit ?? 20, 50));
      return { note: data?.length ? "Edits since the original import" : "No edits since the original import - data equals the source dataset.", changes: data };
    }
    case "run_sql": {
      const rows = await rpc("copilot_sql", { q: String(args.query) }) as any[];
      return { row_count: rows.length, truncated: rows.length >= 300, rows };
    }
    case "calculate": {
      const v = evaluate(String(args.expression));
      return { expression: args.expression, result: typeof v === "number" ? Number(v.toPrecision(12)) : mfmt(v, { precision: 12 }) };
    }
    case "propose_task":
    case "propose_decision":
    case "propose_campaign_update": {
      const id = crypto.randomUUID().slice(0, 8);
      const type = name.replace("propose_", "");
      ctx.proposals.push({ id, type, ...args });
      return { status: "pending_user_confirmation", proposal_id: id, note: "Shown to the user as a card with Confirm / Dismiss. Do not say it has been created." };
    }
  }
  throw new Error(`Unknown tool ${name}`);
}

function summarize(name: string, args: any, out: any): string {
  try {
    if (name === "run_sql") return `${args.purpose ?? "SQL"} → ${out.row_count} rows`;
    if (name === "calculate") return `${args.expression} = ${out.result}`;
    if (Array.isArray(out?.rows)) return `${out.rows.length} rows`;
    if (out?.tasks) return `${out.tasks.length} tasks`;
    if (out?.status === "pending_user_confirmation") return "draft awaiting confirmation";
    return "ok";
  } catch { return "ok"; }
}

// ---------------------------------------------------------------- gemini
async function callGemini(model: string, body: unknown) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
    body: JSON.stringify(body),
  });
  const txt = await r.text();
  if (!r.ok) { const e: any = new Error(`Gemini ${model} ${r.status}: ${txt.slice(0, 300)}`); e.status = r.status; throw e; }
  return JSON.parse(txt);
}

async function generate(contents: any[], system: string, state: { model?: string }) {
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    tools: [{ functionDeclarations: TOOL_DECLS }],
    toolConfig: { functionCallingConfig: { mode: "AUTO" } },
    generationConfig: { temperature: 0.2, maxOutputTokens: 4096 },
  };
  const order = state.model ? [state.model, ...MODELS.filter((m) => m !== state.model)] : MODELS;
  let last: any;
  for (const m of order) {
    try { const out = await callGemini(m, body); state.model = m; return out; }
    catch (e: any) { last = e; if (![404, 400, 429, 500, 503].includes(e.status)) throw e; }
  }
  throw last;
}

// ---------------------------------------------------------------- handler
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!GEMINI_KEY) return json({ error: "GEMINI_API_KEY secret is not set on the Supabase project." }, 500);

  let payload: any;
  try { payload = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const history: { role: string; content: string }[] = (payload.messages ?? []).slice(-14);
  if (!history.length || history[history.length - 1].role !== "user") return json({ error: "Last message must be from the user" }, 400);
  const asOf: string | null = payload.as_of ?? null;
  const sessionId: string = String(payload.session_id ?? "anon").slice(0, 64);

  const ctx: Ctx = { asOf, proposals: [], trace: [] };
  const defaultAsOf = await rpc("default_as_of", {});
  const system = SYSTEM_PROMPT
    .replace("{{AS_OF}}", asOf ?? `${defaultAsOf} (latest data)`)
    .replaceAll("{{AS_OF_DATE}}", asOf ?? String(defaultAsOf))
    .replace("{{TODAY}}", new Date().toISOString().slice(0, 10));

  const contents: any[] = history.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
  const state: { model?: string } = {};
  let answer = "";

  try {
    for (let step = 0; step < 10; step++) {
      const res = await generate(contents, system, state);
      const cand = res.candidates?.[0];
      const parts: any[] = cand?.content?.parts ?? [];
      const calls = parts.filter((p) => p.functionCall);
      if (!calls.length) {
        answer = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
        if (!answer) answer = cand?.finishReason === "SAFETY" ? "I can't answer that one." : "I couldn't produce an answer - please rephrase the question.";
        break;
      }
      contents.push({ role: "model", parts }); // keep thought signatures intact
      const responses = [];
      for (const p of calls) {
        const { name, args } = p.functionCall;
        const t0 = Date.now();
        let out: any;
        try { out = await runTool(name, args ?? {}, ctx); }
        catch (e: any) { out = { error: String(e?.message ?? e) }; }
        ctx.trace.push({ tool: name, args, ok: !out?.error, summary: out?.error ? out.error : summarize(name, args ?? {}, out), ms: Date.now() - t0 });
        responses.push({ functionResponse: { name, response: { result: out } } });
      }
      contents.push({ role: "user", parts: responses });
      if (step === 9) answer = "I ran out of analysis steps before finishing. Try narrowing the question.";
    }
  } catch (e: any) {
    return json({ error: String(e?.message ?? e), trace: ctx.trace }, 502);
  }

  // persist the exchange (best effort)
  const userMsg = history[history.length - 1].content;
  db.from("chat_messages").insert([
    { session_id: sessionId, role: "user", content: userMsg, meta: { as_of: asOf } },
    { session_id: sessionId, role: "assistant", content: answer, meta: { as_of: asOf, model: state.model, trace: ctx.trace, proposals: ctx.proposals } },
  ]).then(() => {}, () => {});

  return json({ answer, proposals: ctx.proposals, trace: ctx.trace, model: state.model, as_of: asOf ?? defaultAsOf });
});
