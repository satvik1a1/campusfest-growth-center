// One-time loader: pulls the cleaned CSVs from the public GitHub repo and
// upserts them (idempotent). Deployed only for the initial import.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const BASE = "https://raw.githubusercontent.com/satvik1a1/campusfest-growth-center/main/data/";
const TABLES: [string, string][] = [
  ["daily_marketing", "activity_id"], ["people", "person_id"], ["interactions", "interaction_id"],
  ["registrations", "registration_id"], ["registration_history", "history_id"], ["checkins", "event_id"],
];
const INT_COLS = new Set(["impressions", "clicks", "reported_reach", "landing_page_sessions", "registration_starts", "marketing_spend_inr"]);

function parseCSV(text: string): Record<string, string | number | null>[] {
  const rows: string[][] = []; let row: string[] = []; let f = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; }
    else if (c !== "\r") f += c;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) =>
    Object.fromEntries(head.map((h, i) => [h, r[i] === "" ? null : INT_COLS.has(h) ? Number(r[i]) : r[i]])));
}

Deno.serve(async (req) => {
  const only = new URL(req.url).searchParams.get("table");
  const report: Record<string, unknown> = {};
  for (const [t, key] of TABLES) {
    if (only && only !== t) continue;
    const res = await fetch(BASE + t + ".csv");
    if (!res.ok) { report[t] = `fetch ${res.status}`; continue; }
    const rows = parseCSV(await res.text());
    let n = 0;
    for (let i = 0; i < rows.length; i += 1000) {
      const { error } = await db.from(t).upsert(rows.slice(i, i + 1000), { onConflict: key });
      if (error) { report[t] = `error after ${n}: ${error.message}`; break; }
      n += Math.min(1000, rows.length - i);
    }
    report[t] ??= n;
  }
  return new Response(JSON.stringify(report), { headers: { "Content-Type": "application/json" } });
});
