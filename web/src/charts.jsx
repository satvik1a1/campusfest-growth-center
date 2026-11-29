import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { scaleLinear, scaleTime, scaleBand, scaleSqrt } from "d3-scale";
import { line as d3line, area as d3area, curveMonotoneX } from "d3-shape";
import { shortDate } from "./format.js";

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
const toDate = (s) => new Date(s + "T00:00:00Z");

function Legend({ items }) {
  return (
    <div className="legend">
      {items.map((s) => (
        <span key={s.key || s.label} className="legend-item">
          <svg width="18" height="10" aria-hidden>
            {s.kind === "bar" ? <rect x="3" y="0" width="12" height="10" rx="2" fill={s.color} /> :
              <line x1="1" x2="17" y1="5" y2="5" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash ? "4 3" : undefined} />}
          </svg>
          {s.label}
        </span>
      ))}
    </div>
  );
}

/** Multi-series time line chart with crosshair tooltip. */
export function LineChart({ series, height = 260, yFormat = (v) => v, markers = [], ariaLabel }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const m = { t: 12, r: 16, b: 26, l: 52 };
  const xs = series[0]?.points.map((p) => p.x) ?? [];
  const all = series.flatMap((s) => s.points.map((p) => p.y)).filter((v) => v !== null && v !== undefined);
  const x = useMemo(() => scaleTime().domain([toDate(xs[0] ?? "2025-01-15"), toDate(xs[xs.length - 1] ?? "2025-04-20")]).range([m.l, width - m.r]), [xs[0], xs[xs.length - 1], width]);
  const y = useMemo(() => scaleLinear().domain([0, Math.max(1, ...all) * 1.08]).nice().range([height - m.b, m.t]), [all.length, Math.max(1, ...all), height]);
  const path = (pts) => d3line().defined((p) => p.y !== null && p.y !== undefined).x((p) => x(toDate(p.x))).y((p) => y(p.y)).curve(curveMonotoneX)(pts);
  const areaPath = (pts) => d3area().defined((p) => p.y !== null && p.y !== undefined).x((p) => x(toDate(p.x))).y0(y(0)).y1((p) => y(p.y)).curve(curveMonotoneX)(pts);
  const uid = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  const ticks = x.ticks(Math.max(2, Math.floor(width / 110)));

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const d = x.invert(px);
    let best = 0, bd = Infinity;
    xs.forEach((s, i) => { const dd = Math.abs(toDate(s) - d); if (dd < bd) { bd = dd; best = i; } });
    setHover(best);
  };

  return (
    <div className="chart" ref={ref}>
      <Legend items={series} />
      <div style={{ position: "relative" }}>
        <svg width={width} height={height} role="img" aria-label={ariaLabel} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
          {y.ticks(5).map((t) => (
            <g key={t}>
              <line x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} className="grid" />
              <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="axis">{yFormat(t)}</text>
            </g>
          ))}
          {ticks.map((t) => (
            <text key={+t} x={x(t)} y={height - 6} textAnchor="middle" className="axis">{shortDate(t.toISOString())}</text>
          ))}
          {markers.map((mk) => (
            <g key={mk.x + mk.label}>
              <line x1={x(toDate(mk.x))} x2={x(toDate(mk.x))} y1={m.t} y2={height - m.b} className="marker" />
              <text x={x(toDate(mk.x)) + 4} y={m.t + 10} className="axis marker-label">{mk.label}</text>
            </g>
          ))}
          <defs>
            {series.filter((s) => !s.dash).map((s) => (
              <linearGradient key={s.key} id={`g-${uid}-${s.key}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.22" /><stop offset="100%" stopColor={s.color} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>
          {series.filter((s) => !s.dash).map((s) => (
            <path key={"a" + s.key} d={areaPath(s.points)} fill={`url(#g-${uid}-${s.key})`} />
          ))}
          {series.map((s) => (
            <path key={s.key} d={path(s.points)} fill="none" stroke={s.color} strokeWidth={s.dash ? 1.5 : 2.5} strokeDasharray={s.dash ? "5 4" : undefined} strokeLinecap="round" />
          ))}
          {hover !== null && (
            <g>
              <line x1={x(toDate(xs[hover]))} x2={x(toDate(xs[hover]))} y1={m.t} y2={height - m.b} className="crosshair" />
              {series.map((s) => s.points[hover]?.y != null && (
                <circle key={s.key} cx={x(toDate(xs[hover]))} cy={y(s.points[hover].y)} r="4" fill={s.color} stroke="var(--surface)" strokeWidth="2" />
              ))}
            </g>
          )}
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: Math.min(width - 190, Math.max(0, x(toDate(xs[hover])) + 12)), top: 8 }}>
            <div className="tt-title">{shortDate(xs[hover])}</div>
            {series.map((s) => s.points[hover]?.y != null && (
              <div key={s.key} className="tt-row"><i style={{ background: s.color }} />{s.label}<b>{yFormat(s.points[hover].y)}</b></div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Vertical bar chart with per-bar tooltip. */
export function BarChart({ data, height = 220, yFormat = (v) => v, color = "var(--s1)", legend, refLine, valueLabels }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const m = { t: 12, r: 12, b: 26, l: 52 };
  const x = scaleBand().domain(data.map((d) => d.label)).range([m.l, width - m.r]).padding(0.28);
  const vals = data.map((d) => d.value);
  const max = Math.max(1, ...vals, refLine?.value ?? 0);
  const min = Math.min(0, ...vals);
  const y = scaleLinear().domain([min, max * 1.08]).nice().range([height - m.b, m.t]);
  const every = Math.ceil(data.length / Math.max(1, Math.floor(width / 64)));
  return (
    <div className="chart" ref={ref}>
      {legend && <Legend items={legend} />}
      <div style={{ position: "relative" }}>
        <svg width={width} height={height} role="img">
          {y.ticks(4).map((t) => (
            <g key={t}>
              <line x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} className="grid" />
              <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="axis">{yFormat(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const v = d.value, h = Math.abs(y(v) - y(0));
            const top = v >= 0 ? y(v) : y(0);
            const r = Math.min(4, x.bandwidth() / 2, h);
            const bx = x(d.label), bw = x.bandwidth();
            const pathD = v >= 0
              ? `M${bx},${y(0)} V${top + r} Q${bx},${top} ${bx + r},${top} H${bx + bw - r} Q${bx + bw},${top} ${bx + bw},${top + r} V${y(0)} Z`
              : `M${bx},${y(0)} H${bx + bw} V${top + h} H${bx} Z`;
            return (
              <g key={d.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={bx - x.step() * 0.14} y={m.t} width={x.step()} height={height - m.b - m.t} fill="transparent" />
                <path d={pathD} fill={d.color || color} opacity={hover === null || hover === i ? 1 : 0.55} />
                {(valueLabels || i % every === 0) && <text x={bx + bw / 2} y={height - 6} textAnchor="middle" className="axis">{d.short ?? d.label}</text>}
                {valueLabels && <text x={bx + bw / 2} y={top - 6} textAnchor="middle" className="bar-label">{yFormat(v)}</text>}
              </g>
            );
          })}
          {refLine && (
            <g>
              <line x1={m.l} x2={width - m.r} y1={y(refLine.value)} y2={y(refLine.value)} className="refline" />
              <text x={width - m.r} y={y(refLine.value) - 5} textAnchor="end" className="axis">{refLine.label}</text>
            </g>
          )}
          <line x1={m.l} x2={width - m.r} y1={y(0)} y2={y(0)} className="baseline" />
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: Math.min(width - 190, x(data[hover].label) + x.bandwidth() + 6), top: 8 }}>
            <div className="tt-title">{data[hover].title ?? data[hover].label}</div>
            <div className="tt-row"><i style={{ background: data[hover].color || color }} />{data[hover].seriesLabel ?? "Value"}<b>{yFormat(data[hover].value)}</b></div>
            {data[hover].extra?.map((e) => <div key={e[0]} className="tt-row muted">{e[0]}<b>{e[1]}</b></div>)}
          </div>
        )}
      </div>
    </div>
  );
}

/** Labeled scatter (efficiency map). */
export function Scatter({ points, height = 320, xLabel, yLabel, xFormat, yFormat, xRef, yRef }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const m = { t: 16, r: 24, b: 40, l: 56 };
  const x = scaleLinear().domain([0, Math.max(...points.map((p) => p.x), xRef ?? 0) * 1.12]).nice().range([m.l, width - m.r]);
  const y = scaleLinear().domain([Math.min(0.3, ...points.map((p) => p.y)) - 0.05, Math.min(1, Math.max(...points.map((p) => p.y)) + 0.06)]).range([height - m.b, m.t]);
  const r = scaleSqrt().domain([0, Math.max(...points.map((p) => p.size))]).range([4, 18]);
  // greedy label placement: start right of the bubble, nudge vertically until no overlap
  const labels = [];
  [...points].sort((a, b) => y(a.y) - y(b.y)).forEach((p) => {
    const w = p.label.length * 6.6 + 4, h = 15;
    const ax = x(p.x) + r(p.size), ay = y(p.y);
    let lx = ax + 5, ly = ay;
    const hit = (cx, cy) => labels.some((o) => cx < o.x + o.w && cx + w > o.x && Math.abs(cy - o.y) < h);
    let step = 0;
    while (hit(lx, ly) && step < 12) { step++; ly = ay + (step % 2 ? 1 : -1) * Math.ceil(step / 2) * h; }
    labels.push({ label: p.label, x: lx, y: ly, w, ax, ay, moved: ly !== ay });
  });
  return (
    <div className="chart" ref={ref}>
      <div style={{ position: "relative" }}>
        <svg width={width} height={height} role="img" aria-label="Cost per visitor versus show-up rate by campaign">
          {y.ticks(5).map((t) => (
            <g key={t}><line x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} className="grid" />
              <text x={m.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="axis">{yFormat(t)}</text></g>
          ))}
          {x.ticks(6).map((t) => <text key={t} x={x(t)} y={height - m.b + 16} textAnchor="middle" className="axis">{xFormat(t)}</text>)}
          <text x={(m.l + width - m.r) / 2} y={height - 4} textAnchor="middle" className="axis axis-title">{xLabel}</text>
          <text transform={`translate(12 ${(height - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" className="axis axis-title">{yLabel}</text>
          {xRef != null && <line x1={x(xRef)} x2={x(xRef)} y1={m.t} y2={height - m.b} className="refline" />}
          {yRef != null && <line x1={m.l} x2={width - m.r} y1={y(yRef)} y2={y(yRef)} className="refline" />}
          {xRef != null && <text x={x(xRef) + 4} y={m.t + 8} className="axis">portfolio avg</text>}
          {points.map((p, i) => (
            <g key={p.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <circle cx={x(p.x)} cy={y(p.y)} r={r(p.size) + 6} fill="transparent" />
              <circle cx={x(p.x)} cy={y(p.y)} r={r(p.size)} fill={p.color} fillOpacity="0.85" stroke="var(--surface)" strokeWidth="2" />
            </g>
          ))}
          {labels.map((l) => (
            <g key={l.label} pointerEvents="none">
              {l.moved && <line x1={l.ax} y1={l.ay} x2={l.x - 2} y2={l.y} stroke="var(--ink-4)" />}
              <text x={l.x} y={l.y} dy="0.32em" className="point-label">{l.label}</text>
            </g>
          ))}
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: Math.min(width - 210, x(points[hover].x) + 14), top: Math.max(0, y(points[hover].y) - 30) }}>
            <div className="tt-title">{points[hover].label}</div>
            {points[hover].rows.map((rw) => <div key={rw[0]} className="tt-row">{rw[0]}<b>{rw[1]}</b></div>)}
          </div>
        )}
      </div>
    </div>
  );
}

/** Horizontal 100% stacked bars, one per row. */
export function StackedRows({ rows, segments, format = (v) => v }) {
  const [hover, setHover] = useState(null);
  return (
    <div className="chart">
      <Legend items={segments.map((s) => ({ ...s, kind: "bar" }))} />
      <div className="stack-rows">
        {rows.map((r) => {
          const total = segments.reduce((a, s) => a + (r[s.key] || 0), 0) || 1;
          return (
            <div className="stack-row" key={r.label}>
              <div className="stack-label">{r.label}</div>
              <div className="stack-bar">
                {segments.map((s) => {
                  const v = r[s.key] || 0;
                  if (!v) return null;
                  const id = r.label + s.key;
                  return (
                    <div key={s.key} className="stack-seg" style={{ width: `${(v / total) * 100}%`, background: s.color, opacity: hover && hover !== id ? 0.55 : 1 }}
                      onMouseEnter={() => setHover(id)} onMouseLeave={() => setHover(null)} title={`${r.label} · ${s.label}: ${format(v)} (${((v / total) * 100).toFixed(1)}%)`}>
                      {v / total > 0.09 && <span>{((v / total) * 100).toFixed(0)}%</span>}
                    </div>
                  );
                })}
              </div>
              <div className="stack-total">{format(total)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
