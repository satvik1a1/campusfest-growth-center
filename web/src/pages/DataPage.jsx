import React, { useState } from "react";
import { LuSearch, LuPlus, LuRotateCcw, LuUserPlus, LuTicket } from "react-icons/lu";
import { select, insert, update, rpcPost } from "../api.js";
import { useApp, useData, campaignName } from "../state.jsx";
import { Card, PageHead, Tabs, Loading, ErrorNote, Button, Modal, Field, Pill, Note } from "../ui.jsx";
import { num, inr, shortDate, dateLabel, istDate } from "../format.js";

const uid = (p) => `${p}-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const ist = (date, time = "12:00") => `${date}T${time}:00+05:30`;

function Ledger() {
  const { ref, bump, toast, asOf } = useApp();
  const [camp, setCamp] = useState("C02");
  const rows = useData(() => select("daily_marketing", { match: { campaign_id: camp }, order: "activity_date.desc", limit: 40 }), [camp]);
  const [draft, setDraft] = useState({});
  const [adding, setAdding] = useState(null);
  const F = ["impressions", "clicks", "landing_page_sessions", "registration_starts", "marketing_spend_inr"];
  const save = async (r) => {
    const d = draft[r.activity_id]; if (!d) return;
    try {
      await update("daily_marketing", { activity_id: r.activity_id }, Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Math.round(+v || 0)])));
      toast(`Saved ${r.activity_id}`); setDraft((x) => ({ ...x, [r.activity_id]: undefined })); bump();
    } catch (e) { toast(e.message, "error"); }
  };
  return (
    <Card title="Daily marketing ledger" sub="Edit any campaign-day; spend, funnel and cost metrics recalculate everywhere. Negative spend = vendor credit."
      actions={<>
        <select value={camp} onChange={(e) => setCamp(e.target.value)} aria-label="Campaign">{ref.campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>)}</select>
        <Button onClick={() => setAdding({ campaign_id: camp, activity_date: asOf > "2025-04-11" ? "2025-04-11" : asOf, impressions: 0, clicks: 0, landing_page_sessions: 0, registration_starts: 0, marketing_spend_inr: 0, platform: "manual entry" })}><LuPlus /> Add day</Button>
      </>}>
      {rows.error && <ErrorNote error={rows.error} />}
      {!rows.data ? <Loading /> : (
        <div className="table-wrap">
          <table className="table compact edit">
            <thead><tr><th>Date</th><th>Record</th>{F.map((f) => <th key={f} className="num">{f.replace(/_/g, " ").replace(" inr", " (₹)")}</th>)}<th /></tr></thead>
            <tbody>
              {rows.data.map((r) => (
                <tr key={r.activity_id}>
                  <td>{shortDate(r.activity_date)}</td>
                  <td className="cell-sub">{r.activity_id}</td>
                  {F.map((f) => (
                    <td key={f} className="num"><input className="num-input" type="number" value={draft[r.activity_id]?.[f] ?? r[f]}
                      onChange={(e) => setDraft((x) => ({ ...x, [r.activity_id]: { ...(x[r.activity_id] || {}), [f]: e.target.value } }))} aria-label={`${f} on ${r.activity_date}`} /></td>
                  ))}
                  <td><Button kind={draft[r.activity_id] ? "primary" : "ghost"} disabled={!draft[r.activity_id]} onClick={() => save(r)}>Save</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="fine">Showing the latest 40 days for {campaignName(ref, camp)}.</p>
        </div>
      )}
      {adding && (
        <Modal title="Add a campaign-day" onClose={() => setAdding(null)} footer={<><Button kind="ghost" onClick={() => setAdding(null)}>Cancel</Button><Button kind="primary" onClick={async () => {
          try {
            await insert("daily_marketing", [{ ...adding, activity_id: uid(`MAN-${adding.campaign_id}`), ...Object.fromEntries(F.map((f) => [f, Math.round(+adding[f] || 0)])) }]);
            toast("Campaign-day added"); setAdding(null); bump();
          } catch (e) { toast(e.message, "error"); }
        }}>Add day</Button></>}>
          <div className="field-row">
            <Field label="Campaign"><select value={adding.campaign_id} onChange={(e) => setAdding({ ...adding, campaign_id: e.target.value })}>{ref.campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>)}</select></Field>
            <Field label="Date"><input type="date" value={adding.activity_date} onChange={(e) => setAdding({ ...adding, activity_date: e.target.value })} /></Field>
          </div>
          <div className="field-row">{F.map((f) => <Field key={f} label={f.replace(/_/g, " ")}><input type="number" value={adding[f]} onChange={(e) => setAdding({ ...adding, [f]: e.target.value })} /></Field>)}</div>
        </Modal>
      )}
    </Card>
  );
}

function People() {
  const { ref, bump, toast, asOf, version } = useApp();
  const [q, setQ] = useState("");
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [statusFor, setStatusFor] = useState(null);
  const [newReg, setNewReg] = useState(null);

  const search = async () => {
    if (!q.trim()) return;
    setBusy(true);
    try {
      const term = q.trim().replace(/[(),]/g, "");
      const people = await select("people", { extra: { or: `(person_name.ilike.*${term}*,person_id.ilike.*${term}*)` }, order: "person_id", limit: 15 });
      const ids = people.map((p) => p.person_id);
      const regs = ids.length ? await select("registrations", { extra: { person_id: `in.(${ids.join(",")})` } }) : [];
      const rids = regs.map((r) => r.registration_id);
      const hist = rids.length ? await select("registration_history", { extra: { registration_id: `in.(${rids.join(",")})` }, order: "effective_at" }) : [];
      const chk = ids.length ? await select("checkins", { extra: { person_id: `in.(${ids.join(",")})` }, order: "occurred_at" }) : [];
      setRes(people.map((p) => ({ ...p, regs: regs.filter((r) => r.person_id === p.person_id).map((r) => ({ ...r, hist: hist.filter((h) => h.registration_id === r.registration_id) })), chk: chk.filter((c) => c.person_id === p.person_id) })));
    } catch (e) { toast(e.message, "error"); }
    setBusy(false);
  };
  React.useEffect(() => { if (res) search(); }, [version]); // refresh after edits

  const addCheckin = async (p, r) => {
    try {
      await insert("checkins", [{ event_id: uid("MAN-CHK"), person_id: p.person_id, registration_id: r?.registration_id ?? null, campaign_id: r?.campaign_id ?? null,
        occurred_at: ist(asOf < "2025-04-12" ? "2025-04-12" : asOf > "2025-04-13" ? "2025-04-13" : asOf, "13:00"), result: "admitted", verification: "verified", source: "manual" }]);
      toast(`Verified admission recorded for ${p.person_name}`); bump();
    } catch (e) { toast(e.message, "error"); }
  };

  return (
    <Card title="People, registrations and check-ins" sub="Find a person, change a registration status (adds a new history version) or record a verified admission."
      actions={<Button onClick={() => setNewReg({ person_name: "", campaign_id: "C05", registered_on: asOf > "2025-04-11" ? "2025-04-10" : asOf, status: "confirmed" })}><LuUserPlus /> New registrant</Button>}>
      <form className="search" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <LuSearch aria-hidden /><input placeholder="Name or person ID, e.g. Leena or E0001" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
        <Button kind="primary" type="submit" disabled={busy}>Search</Button>
      </form>
      {res && !res.length && <p className="muted">No one matches “{q}”.</p>}
      {res && res.map((p) => (
        <div key={p.person_id} className="person">
          <div className="person-head">
            <div><b>{p.person_name}</b> <span className="cell-sub">{p.person_id} · {p.person_type} · first seen {dateLabel(p.first_seen_at)} via {p.first_touch_source.replace("_", " ")}{p.first_campaign_id ? ` (${campaignName(ref, p.first_campaign_id)})` : ""}</span></div>
            {!p.regs.length && <Button kind="ghost" onClick={() => addCheckin(p, null)}><LuTicket /> Record walk-in admission</Button>}
          </div>
          {p.regs.map((r) => {
            const visible = r.hist.filter((h) => istDate(h.effective_at) <= asOf);
            const cur = visible[visible.length - 1]?.status ?? "interested";
            return (
              <div key={r.registration_id} className="reg">
                <div>Registration {r.registration_id} · {campaignName(ref, r.campaign_id)} · {dateLabel(r.registered_at)} · status as of {shortDate(asOf)}: <Pill value={cur === "confirmed" ? "done" : cur === "cancelled" ? "blocked" : "todo"} label={cur} /></div>
                <div className="reg-hist">{r.hist.map((h) => <span key={h.history_id}>{shortDate(h.effective_at)} {h.status}</span>)}</div>
                <div className="reg-actions">
                  <Button kind="ghost" onClick={() => setStatusFor({ p, r, status: cur === "confirmed" ? "cancelled" : "confirmed", date: asOf })}>Change status</Button>
                  <Button kind="ghost" onClick={() => addCheckin(p, r)}><LuTicket /> Record verified admission</Button>
                </div>
              </div>
            );
          })}
          {!!p.chk.length && <div className="reg-hist">Check-ins: {p.chk.map((c) => <span key={c.event_id}>{dateLabel(c.occurred_at)} {c.result}/{c.verification} ({c.source})</span>)}</div>}
        </div>
      ))}

      {statusFor && (
        <Modal title={`Change status for ${statusFor.p.person_name}`} onClose={() => setStatusFor(null)}
          footer={<><Button kind="ghost" onClick={() => setStatusFor(null)}>Cancel</Button><Button kind="primary" onClick={async () => {
            try {
              await insert("registration_history", [{ history_id: uid("MAN-RH"), registration_id: statusFor.r.registration_id, effective_at: ist(statusFor.date, "18:00"), status: statusFor.status }]);
              toast(`Status set to ${statusFor.status}`); setStatusFor(null); bump();
            } catch (e) { toast(e.message, "error"); }
          }}>Save status</Button></>}>
          <Field label="New status"><select value={statusFor.status} onChange={(e) => setStatusFor({ ...statusFor, status: e.target.value })}>{["interested", "confirmed", "cancelled", "waitlisted"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Effective date" hint="Earlier snapshots keep the old status; only dates on or after this see the change."><input type="date" value={statusFor.date} onChange={(e) => setStatusFor({ ...statusFor, date: e.target.value })} /></Field>
        </Modal>
      )}
      {newReg && (
        <Modal title="New registrant" onClose={() => setNewReg(null)}
          footer={<><Button kind="ghost" onClick={() => setNewReg(null)}>Cancel</Button><Button kind="primary" disabled={!newReg.person_name.trim()} onClick={async () => {
            try {
              const pid = uid("EM"), rid = uid("RM");
              await insert("people", [{ person_id: pid, person_name: newReg.person_name.trim(), person_type: "external", first_seen_at: ist(newReg.registered_on, "09:00"), first_touch_source: "campaign", first_campaign_id: newReg.campaign_id, owner_id: ref.campaigns.find((c) => c.campaign_id === newReg.campaign_id)?.owner_id }]);
              await insert("registrations", [{ registration_id: rid, person_id: pid, campaign_id: newReg.campaign_id, registered_at: ist(newReg.registered_on, "10:00") }]);
              await insert("registration_history", [{ history_id: uid("MAN-RH"), registration_id: rid, effective_at: ist(newReg.registered_on, "10:00"), status: newReg.status }]);
              toast(`${newReg.person_name} registered via ${campaignName(ref, newReg.campaign_id)}`); setNewReg(null); bump();
            } catch (e) { toast(e.message, "error"); }
          }}>Add registrant</Button></>}>
          <Field label="Name"><input value={newReg.person_name} onChange={(e) => setNewReg({ ...newReg, person_name: e.target.value })} autoFocus /></Field>
          <div className="field-row">
            <Field label="Campaign"><select value={newReg.campaign_id} onChange={(e) => setNewReg({ ...newReg, campaign_id: e.target.value })}>{ref.campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>)}</select></Field>
            <Field label="Registered on"><input type="date" value={newReg.registered_on} onChange={(e) => setNewReg({ ...newReg, registered_on: e.target.value })} /></Field>
            <Field label="Status"><select value={newReg.status} onChange={(e) => setNewReg({ ...newReg, status: e.target.value })}>{["confirmed", "interested", "waitlisted"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}

function Targets() {
  const { bump, toast } = useApp();
  const t = useData(() => select("targets", { order: "effective_at" }));
  const [d, setD] = useState({});
  const F = [["identified_external_people_goal", "Identified people goal"], ["registration_goal", "Registration goal"], ["unique_external_visitors_goal", "Verified visitor goal"], ["marketing_budget_inr", "Budget (₹)"]];
  if (!t.data) return <Loading />;
  return (
    <Card title="Targets and budget" sub="Each version applies from its effective date. Change a goal or budget and attainment, pacing and the simulator pool update.">
      <div className="table-wrap">
        <table className="table compact">
          <thead><tr><th>Version</th><th>Effective</th>{F.map(([, l]) => <th key={l} className="num">{l}</th>)}<th /></tr></thead>
          <tbody>
            {t.data.map((r) => (
              <tr key={r.target_version}>
                <td className="cell-title">{r.target_version}</td><td>{dateLabel(r.effective_at)}</td>
                {F.map(([k]) => <td key={k} className="num"><input className="num-input" type="number" value={d[r.target_version]?.[k] ?? r[k]} onChange={(e) => setD((x) => ({ ...x, [r.target_version]: { ...(x[r.target_version] || {}), [k]: e.target.value } }))} aria-label={k} /></td>)}
                <td><Button kind={d[r.target_version] ? "primary" : "ghost"} disabled={!d[r.target_version]} onClick={async () => {
                  try { await update("targets", { target_version: r.target_version }, Object.fromEntries(Object.entries(d[r.target_version]).map(([k, v]) => [k, Math.round(+v)]))); toast("Targets saved"); setD({}); bump(); }
                  catch (e) { toast(e.message, "error"); }
                }}>Save</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function ChangeLog() {
  const log = useData(() => select("change_log", { order: "changed_at.desc", limit: 60 }));
  if (!log.data) return <Loading />;
  const diff = (o, n) => {
    if (!o) return "created";
    if (!n) return "deleted";
    return Object.keys(n).filter((k) => JSON.stringify(o[k]) !== JSON.stringify(n[k]) && k !== "updated_at").map((k) => `${k}: ${o[k]} → ${n[k]}`).join("; ") || "no field change";
  };
  return (
    <Card title="Change log" sub="Every edit made through the app or the copilot since the original import. The copilot reads this to explain what changed.">
      {!log.data.length ? <p className="muted">No edits yet. The data equals the original source dataset.</p> : (
        <div className="table-wrap"><table className="table compact">
          <thead><tr><th>When</th><th>Table</th><th>Change</th><th>Record</th><th>Detail</th></tr></thead>
          <tbody>{log.data.map((c) => <tr key={c.id}><td>{new Date(c.changed_at).toLocaleString("en-IN")}</td><td>{c.table_name}</td><td>{c.op.toLowerCase()}</td><td className="cell-sub">{c.row_key}</td><td className="cell-sub">{diff(c.old_row, c.new_row)}</td></tr>)}</tbody>
        </table></div>
      )}
    </Card>
  );
}

export default function DataPage() {
  const { bump, toast } = useApp();
  const [tab, setTab] = useState("ledger");
  const [reset, setReset] = useState(false);
  return (
    <>
      <PageHead title="Data" sub="The source records behind every metric. Edits are saved to the database, logged, and reflected in the dashboard and copilot immediately.">
        <Button kind="danger" onClick={() => setReset(true)}><LuRotateCcw /> Restore original data</Button>
      </PageHead>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "ledger", label: "Marketing ledger" }, { id: "people", label: "People & registrations" }, { id: "targets", label: "Targets & budget" }, { id: "log", label: "Change log" }]} />
      {tab === "ledger" && <Ledger />}
      {tab === "people" && <People />}
      {tab === "targets" && <Targets />}
      {tab === "log" && <ChangeLog />}
      {reset && (
        <Modal title="Restore original data?" onClose={() => setReset(false)}
          footer={<><Button kind="ghost" onClick={() => setReset(false)}>Cancel</Button><Button kind="danger" onClick={async () => {
            try { await rpcPost("reset_demo"); toast("Original dataset, plan and tasks restored"); setReset(false); bump(); } catch (e) { toast(e.message, "error"); }
          }}>Restore original data</Button></>}>
          <Note kind="warn">This discards every edit (ledger, registrations, check-ins, targets, settings, tasks and decisions) and reloads the untouched source dataset. Chat history is kept.</Note>
        </Modal>
      )}
    </>
  );
}
