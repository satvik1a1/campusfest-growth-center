"""Local PostgREST-compatible shim (testing only).
Implements the small subset of the Supabase REST API the web app uses, backed by
a local Postgres via psql, plus a mock /functions/v1/copilot endpoint."""
import json, subprocess, sys, re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qsl
import os

PSQL = ["psql", "-h", "/tmp/pg", "-p", "5433", "-U", "postgres", "-d", "fest", "-At", "-v", "ON_ERROR_STOP=1"]
SCALAR = {"kpi_summary", "data_quality", "funnel_deep_dive", "default_as_of", "reset_demo", "cutoff_ts", "setting"}
STATIC = sys.argv[1] if len(sys.argv) > 1 else None

def lit(v):
    if v is None or v == "null": return "null"
    return "'" + str(v).replace("'", "''") + "'"

def ident(s):
    if not re.fullmatch(r"[a-z_][a-z0-9_]*", s): raise ValueError("bad identifier " + s)
    return s

def run(sql):
    p = subprocess.run(PSQL, input=sql, capture_output=True, text=True)
    if p.returncode != 0: raise RuntimeError(p.stderr.strip())
    out = p.stdout.strip().splitlines()
    return out[-1] if out else ""

def where(params):
    conds = []
    for k, v in params:
        if k in ("select", "order", "limit"): continue
        if k == "or":
            ors = []
            for part in v.strip("()").split(","):
                c, op2, val2 = part.split(".", 2)
                if op2 == "ilike": ors.append(f"{ident(c)}::text ilike {lit(val2.replace('*', '%'))}")
                elif op2 == "eq": ors.append(f"{ident(c)}::text = {lit(val2)}")
            conds.append("(" + " or ".join(ors) + ")"); continue
        op, _, val = v.partition(".")
        col = ident(k)
        if op == "eq": conds.append(f"{col}::text = {lit(val)}")
        elif op == "neq": conds.append(f"{col}::text <> {lit(val)}")
        elif op == "is" and val == "null": conds.append(f"{col} is null")
        elif op == "in": conds.append(f"{col}::text in ({','.join(lit(x) for x in val.strip('()').split(','))})")
        elif op in ("gte", "lte", "gt", "lt"):
            sym = {"gte": ">=", "lte": "<=", "gt": ">", "lt": "<"}[op]; conds.append(f"{col} {sym} {lit(val)}")
        elif op == "ilike": conds.append(f"{col}::text ilike {lit(val.replace('*', '%'))}")
    return (" where " + " and ".join(conds)) if conds else ""

def order(params):
    for k, v in params:
        if k == "order":
            parts = []
            for o in v.split(","):
                c, _, d = o.partition(".")
                parts.append(f"{ident(c)} {'desc' if d.startswith('desc') else 'asc'} nulls last")
            return " order by " + ", ".join(parts)
    return ""

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body, ctype="application/json"):
        b = body if isinstance(body, bytes) else body.encode()
        self.send_response(code); self.send_header("Content-Type", ctype)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*"); self.send_header("Access-Control-Allow-Methods", "*")
        self.end_headers(); self.wfile.write(b)
    def do_OPTIONS(self): self.send(204, b"")
    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"null") if n else None
    def handle_any(self, method):
        u = urlparse(self.path); params = parse_qsl(u.query, keep_blank_values=True)
        try:
            if u.path.startswith("/functions/v1/copilot"):
                b = self.body(); q = b["messages"][-1]["content"]
                return self.send(200, json.dumps({"answer": f"**Mock copilot** (local test). You asked: _{q}_\n\n| Campaign | Visitors |\n|---|---|\n| Paid Social | 340 |\n\n**Confidence: Low** - mock.", "proposals": [{"id": "abc", "type": "task", "title": "Mock task from copilot", "campaign_id": "C02", "owner_id": "T04", "due_date": "2025-04-05", "priority": "high", "kpi": "Show-up >= 65%", "rationale": "Mock"}], "trace": [{"tool": "get_kpi_summary", "args": {}, "ok": True, "summary": "ok", "ms": 12}], "model": "mock", "as_of": b.get("as_of")}))
            if u.path.startswith("/rest/v1/rpc/"):
                fn = ident(u.path.rsplit("/", 1)[1])
                args = dict(params) if method == "GET" else (self.body() or {})
                arglist = ", ".join(f"{ident(k)} => {lit(v)}" for k, v in args.items())
                if fn in SCALAR: sql = f"select to_jsonb(public.{fn}({arglist}));"
                else: sql = f"select coalesce(jsonb_agg(t), '[]'::jsonb) from public.{fn}({arglist}) t;"
                return self.send(200, run(sql) or "null")
            if u.path.startswith("/rest/v1/"):
                t = ident(u.path.rsplit("/", 1)[1])
                if method == "GET":
                    lim = next((v for k, v in params if k == "limit"), None)
                    sql = f"select coalesce(jsonb_agg(x), '[]'::jsonb) from (select * from public.{t}{where(params)}{order(params)}{' limit ' + str(int(lim)) if lim else ''}) x;"
                    return self.send(200, run(sql))
                if method == "POST":
                    rows = self.body(); rows = rows if isinstance(rows, list) else [rows]
                    cols = list(rows[0].keys())
                    cl = ", ".join(ident(c) for c in cols)
                    sql = (f"with ins as (insert into public.{t} ({cl}) select {cl} from jsonb_populate_recordset(null::public.{t}, {lit(json.dumps(rows))}::jsonb) returning *) "
                           f"select coalesce(jsonb_agg(ins), '[]'::jsonb) from ins;")
                    return self.send(201, run(sql))
                if method == "PATCH":
                    patch = self.body(); sets = ", ".join(f"{ident(k)} = (jsonb_populate_record(null::public.{t}, {lit(json.dumps(patch))}::jsonb)).{ident(k)}" for k in patch)
                    sql = f"with up as (update public.{t} set {sets}{where(params)} returning *) select coalesce(jsonb_agg(up), '[]'::jsonb) from up;"
                    return self.send(200, run(sql))
                if method == "DELETE":
                    sql = f"with d as (delete from public.{t}{where(params)} returning *) select coalesce(jsonb_agg(d), '[]'::jsonb) from d;"
                    return self.send(200, run(sql))
            if STATIC and method == "GET":
                path = u.path if u.path != "/" else "/index.html"
                fp = os.path.join(STATIC, path.lstrip("/"))
                if not os.path.isfile(fp): fp = os.path.join(STATIC, "index.html")
                ctype = {"js": "application/javascript", "css": "text/css", "html": "text/html", "svg": "image/svg+xml"}.get(fp.rsplit(".", 1)[-1], "application/octet-stream")
                return self.send(200, open(fp, "rb").read(), ctype)
            self.send(404, '{"message":"not found"}')
        except Exception as e:
            self.send(400, json.dumps({"message": str(e)}))
    def do_GET(self): self.handle_any("GET")
    def do_POST(self): self.handle_any("POST")
    def do_PATCH(self): self.handle_any("PATCH")
    def do_DELETE(self): self.handle_any("DELETE")

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8787), H).serve_forever()
