// Thin client for the Supabase REST API (PostgREST) + the copilot edge function.
// Uses only the public anon key; row-level security defines what it can do.
const CFG = window.__CFG__ || {
  url: "https://malehtviklozqehlwuqx.supabase.co",
  key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1hbGVodHZpa2xvenFlaGx3dXF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4OTA1MjQsImV4cCI6MjExMTQ2NjUyNH0.sGqT-uyB8QBbCObP30kcf7fVqhosTpEMCwJAuXULzRc",
};

const headers = (extra = {}) => ({
  apikey: CFG.key,
  Authorization: `Bearer ${CFG.key}`,
  "Content-Type": "application/json",
  ...extra,
});

async function req(path, { method = "GET", body, prefer } = {}) {
  const res = await fetch(CFG.url + path, {
    method,
    headers: headers(prefer ? { Prefer: prefer } : {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error((data && (data.message || data.error)) || `Request failed (${res.status})`);
  return data;
}

const qs = (obj) =>
  Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

/** Call a read-only SQL function (GET => runs in a read-only transaction). */
export const rpc = (fn, args = {}) => {
  const q = qs(args);
  return req(`/rest/v1/rpc/${fn}${q ? "?" + q : ""}`);
};
export const rpcPost = (fn, args = {}) => req(`/rest/v1/rpc/${fn}`, { method: "POST", body: args });

const filterQs = (match = {}) =>
  Object.fromEntries(Object.entries(match).map(([k, v]) => [k, v === null ? "is.null" : `eq.${v}`]));

export const select = (table, { match, order, limit, extra } = {}) =>
  req(`/rest/v1/${table}?${qs({ select: "*", ...filterQs(match), order, limit, ...(extra || {}) })}`);

export const insert = (table, rows) =>
  req(`/rest/v1/${table}`, { method: "POST", body: rows, prefer: "return=representation" });

export const update = (table, match, patch) =>
  req(`/rest/v1/${table}?${qs(filterQs(match))}`, { method: "PATCH", body: patch, prefer: "return=representation" });

export const remove = (table, match) =>
  req(`/rest/v1/${table}?${qs(filterQs(match))}`, { method: "DELETE", prefer: "return=representation" });

export async function askCopilot(payload) {
  const res = await fetch(`${CFG.url}/functions/v1/copilot`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Copilot request failed (${res.status})`);
  return data;
}
