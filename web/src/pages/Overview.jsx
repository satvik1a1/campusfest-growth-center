import React, { useMemo } from "react";
import { LuArrowRight, LuSparkles, LuClock, LuTriangleAlert } from "react-icons/lu";
import { rpc, select } from "../api.js";
import { useApp, useData, campaignName, ownerName } from "../state.jsx";
import { Card, PageHead, RecBadge, Meter, Loading, ErrorNote, Note, Button } from "../ui.jsx";
import { LineChart } from "../charts.jsx";
import { num, inr, pct, compact, dateLabel, shortDate, istDate } from "../format.js";

function goalAt(targets, day, field) {
  const end = new Date(day + "T23:59:59+05:30");
  const active = targets.filter((t) => new Date(t.effective_at) <= end).sort((a, b) => new Date(b.effective_at) - new Date(a.effective_at))[0]
    || [...targets].sort((a, b) => new Date(a.effective_at) - new Date(b.effective_at))[0];
  return active ? active[field] : null;
}

function GoalTile({ label, actual, goal, fmt = num, note, star, projected, phase }) {
  const att = goal ? actual / goal : null;
  const hit = att !== null && att >= 1;
  return (
    <div className={`goal ${star ? "star" : ""}`}>
      <div className="goal-label">{label}</div>
      <div className="goal-value">{fmt(actual)}</div>
      <div className="goal-of">of {fmt(goal)} goal · <b className={hit ? "good-t" : ""}>{att === null ? "–" : pct(att, 0)}</b></div>
      <Meter value={actual} max={Math.max(goal || 1, actual)} target={goal} color={star ? "var(--brand)" : "var(--s1)"} />
      <div className="goal-note">
        {phase === "pre_event" && projected != null
          ? <>Projected by event day: <b>{fmt(projected)}</b></>
          : note}
      </div>
    </div>
  );
}

function Funnel({ k }) {
  const a = k.actual;
  const anon = [
    { label: "Impressions", v: a.impressions },
    { label: "Clicks", v: a.clicks, conv: a.clicks / a.impressions, convLabel: "CTR" },
    { label: "Landing sessions", v: a.landing_page_sessions, conv: a.landing_page_sessions / a.clicks, convLabel: "per click" },
  ];
  const people = [
    { label: "Identified people", v: a.identified_people, sub: "external, de-duplicated", color: "var(--c-indigo)" },
    { label: "Registrants", v: a.registrants, conv: a.registrants / a.identified_people, convLabel: "registered", color: "var(--c-blue)" },
    { label: "Confirmed now", v: a.confirmed, conv: a.confirmed / a.registrants, convLabel: "still confirmed", color: "var(--c-pink)", sub: `${num(a.cancelled)} cancelled · ${num(a.waitlisted)} waitlisted` },
  ];
  return (
    <div className="funnel" aria-label="Attendee funnel">
      <div className="funnel-group">
        <div className="funnel-caption">Anonymous platform events</div>
        <div className="funnel-row">
          {anon.map((s) => (
            <React.Fragment key={s.label}>
              {s.conv != null && <div className="funnel-conv"><b>{pct(s.conv)}</b><span>{s.convLabel}</span></div>}
              <div className="funnel-stage anon"><div className="fs-v">{compact(s.v)}</div><div className="fs-l">{s.label}</div></div>
            </React.Fragment>
          ))}
        </div>
      </div>
      <div className="funnel-divider" title="Anonymous counts cannot be joined to people; the identified funnel starts here." />
      <div className="funnel-group grow">
        <div className="funnel-caption">Identified people</div>
        <div className="funnel-row">
          {people.map((s) => (
            <React.Fragment key={s.label}>
              {s.conv != null && <div className="funnel-conv"><b>{pct(s.conv)}</b><span>{s.convLabel}</span></div>}
              <div className="funnel-stage" style={{ "--st": s.color }}><div className="fs-v">{num(s.v)}</div><div className="fs-l">{s.label}</div>{s.sub && <div className="fs-s">{s.sub}</div>}</div>
            </React.Fragment>
          ))}
          <div className="funnel-conv"><b>{pct(k.rates.registrant_show_up)}</b><span>of registrants came</span></div>
          <div className="ticket">
            <div className="ticket-v">{num(a.verified_visitors)}</div>
            <div className="ticket-l">Verified visitors</div>
            <div className="ticket-s">{num(a.registered_visitors)} registered + {num(a.walk_in_visitors)} walk-ins</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Overview({ go }) {
  const { ref, ask, asOf } = useApp();
  const kpi = useData((d) => rpc("kpi_summary", { p_as_of: d }));
  const trend = useData((d) => rpc("daily_trend", { p_as_of: d }));
  const targets = useData(() => select("targets", { order: "effective_at" }));
  const diag = useData((d) => rpc("campaign_diagnostics", { p_as_of: d }));
  const tasks = useData(() => select("tasks", { order: "due_date" }));

  const chart = useMemo(() => {
    if (!trend.data || !targets.data) return null;
    const rows = trend.data;
    const mk = (key, label, color, f, dash) => ({ key, label, color, dash, points: rows.map((r) => ({ x: r.day, y: f(r) })) });
    return {
      people: [
        mk("reg", "Registrants (cumulative)", "var(--s2)", (r) => +r.cum_registrants),
        mk("vis", "Verified visitors (cumulative)", "var(--s1)", (r) => +r.cum_visitors),
        mk("rg", "Registration goal", "var(--s2-soft)", (r) => goalAt(targets.data, r.day, "registration_goal"), true),
        mk("vg", "Visitor goal", "var(--s1-soft)", (r) => goalAt(targets.data, r.day, "unique_external_visitors_goal"), true),
      ],
      spend: [
        mk("sp", "Spend (cumulative, net)", "var(--c-teal)", (r) => +r.cum_spend_inr),
        mk("bg", "Approved budget", "var(--ink-3)", (r) => goalAt(targets.data, r.day, "marketing_budget_inr"), true),
      ],
    };
  }, [trend.data, targets.data]);

  if (kpi.error) return <ErrorNote error={kpi.error} />;
  if (!kpi.data) return <Loading label="Loading the funnel" />;
  const k = kpi.data;
  const phaseLabel = { pre_event: `${k.days_to_event} days to event`, live: "Event live", post_event: "Post-event (final)" }[k.phase];
  const flagged = (diag.data || []).filter((d) => d.recommendation === "stop" || d.recommendation === "change");
  const overdue = (tasks.data || []).filter((t) => t.status !== "done" && t.due_date && t.due_date < asOf);
  const markers = [{ x: "2025-03-15", label: "Revised plan" }, { x: "2025-04-12", label: "Event" }].filter((m) => m.x <= asOf);

  return (
    <>
      <PageHead title="Attendee growth" sub={<>{k.event.name} · as of {dateLabel(k.as_of)} · {phaseLabel} · targets: <b>{k.target.version}</b></>}>
        <Button onClick={() => ask("Give me a 30-second status: are we on track for the visitor goal, what is the biggest leak, and what should we do this week?")}>
          <LuSparkles /> Brief me
        </Button>
      </PageHead>

      <div className="goals">
        <GoalTile star label="Verified visitors" actual={k.actual.verified_visitors} goal={k.target.visitors_goal} projected={k.projection.visitors} phase={k.phase}
          note={`${pct(k.rates.registrant_show_up)} of registrants showed up`} />
        <GoalTile label="Registrants" actual={k.actual.registrants} goal={k.target.registration_goal} projected={k.projection.registrants} phase={k.phase}
          note={`${num(k.actual.cancelled)} cancelled since registering`} />
        <GoalTile label="Identified people" actual={k.actual.identified_people} goal={k.target.identified_people_goal}
          note={`${pct(k.rates.identified_to_registrant)} went on to register`} />
        <GoalTile label="Marketing spend" actual={k.actual.spend_inr} goal={k.target.budget_inr} fmt={inr} projected={k.projection.spend_inr} phase={k.phase}
          note={`${inr(k.rates.cost_per_visitor)} per verified visitor`} />
      </div>
      {k.phase === "pre_event" && (
        <Note>Projection = registrants + 14-day run-rate × {k.days_to_event} days, then confirmed × {pct(k.projection.assumptions.show_up_rate_confirmed, 0)} assumed show-up + {num(k.projection.assumptions.expected_walk_ins)} walk-ins (capped at {num(k.projection.assumptions.venue_capacity_unique)}). Edit these assumptions in Plan.</Note>
      )}

      <Card title="Funnel" sub="Platform counts are anonymous events; everything below the dashed line is distinct external people.">
        <Funnel k={k} />
      </Card>

      <div className="grid-2">
        <Card title="Registrants and visitors against goal" sub="Goals step up when the revised plan takes effect on 15 Mar.">
          {chart ? <LineChart series={chart.people} yFormat={compact} markers={markers} ariaLabel="Cumulative registrants and visitors vs goals" /> : <Loading />}
        </Card>
        <Card title="Spend against approved budget" sub="Net posted ledger; vendor credits reduce spend.">
          {chart ? <LineChart series={chart.spend} yFormat={(v) => "₹" + compact(v)} markers={markers} ariaLabel="Cumulative spend vs budget" /> : <Loading />}
        </Card>
      </div>

      <Card title="Needs attention" sub="From the decision rules and the task board, as of the campaign clock.">
        <ul className="attention">
          {flagged.map((d) => (
            <li key={d.campaign_id}>
              <RecBadge rec={d.recommendation} />
              <div className="att-body"><b>{d.campaign_name}</b> · {d.reason}</div>
              <div className="att-actions">
                <Button kind="ghost" onClick={() => ask(`Why is ${d.campaign_name} flagged "${d.recommendation}", and what exactly should we do about it?`)}><LuSparkles /> Ask why</Button>
                <Button kind="ghost" onClick={() => go("plan")}>Plan budget <LuArrowRight /></Button>
              </div>
            </li>
          ))}
          {overdue.slice(0, 4).map((t) => (
            <li key={"t" + t.id}>
              <span className="badge bad"><LuClock aria-hidden />Overdue</span>
              <div className="att-body"><b>{t.title}</b> · {campaignName(ref, t.campaign_id)} · {ownerName(ref, t.owner_id)} · due {shortDate(t.due_date)}</div>
              <div className="att-actions"><Button kind="ghost" onClick={() => go("execute")}>Open board <LuArrowRight /></Button></div>
            </li>
          ))}
          {overdue.length > 4 && (
            <li className="muted"><span className="badge neutral">+{overdue.length - 4}</span><div className="att-body">more overdue tasks on the board.</div>
              <div className="att-actions"><Button kind="ghost" onClick={() => go("execute")}>Open board <LuArrowRight /></Button></div></li>
          )}
          {k.actual.walk_in_visitors > 0 && (
            <li>
              <span className="badge info"><LuTriangleAlert aria-hidden />Data</span>
              <div className="att-body">{num(k.actual.walk_in_visitors)} verified visitors are walk-ins with no campaign, so channel totals under-count attendance.</div>
            </li>
          )}
          {!flagged.length && !overdue.length && <li className="muted">Nothing flagged. Every campaign is within the rule thresholds.</li>}
        </ul>
      </Card>
    </>
  );
}
