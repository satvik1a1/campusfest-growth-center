import React, { useEffect } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import {
  LuTrendingUp, LuWrench, LuOctagonX, LuCircleCheck, LuFlaskConical, LuX, LuTriangleAlert, LuInfo, LuSparkles,
} from "react-icons/lu";
import { useApp } from "./state.jsx";

export function Card({ title, sub, actions, children, className = "", pad = true }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {sub && <p className="card-sub">{sub}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      <div className={pad ? "card-body" : ""}>{children}</div>
    </section>
  );
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      <div className="page-head-actions">{children}</div>
    </div>
  );
}

const REC = {
  scale: { label: "Scale", cls: "good", Icon: LuTrendingUp },
  keep: { label: "Keep", cls: "neutral", Icon: LuCircleCheck },
  change: { label: "Fix", cls: "warn", Icon: LuWrench },
  stop: { label: "Cut", cls: "bad", Icon: LuOctagonX },
  test: { label: "Test", cls: "info", Icon: LuFlaskConical },
};
export const recColor = (r) => ({ scale: "var(--good)", keep: "var(--ink-3)", change: "var(--warn)", stop: "var(--bad)", test: "var(--info)" }[r] || "var(--ink-3)");
export function RecBadge({ rec }) {
  const r = REC[rec] || REC.keep;
  return <span className={`badge ${r.cls}`}><r.Icon aria-hidden />{r.label}</span>;
}

const STATUS_CLS = { active: "neutral", scaling: "good", fixing: "warn", paused: "muted", stopped: "bad", completed: "muted", planned: "info",
  todo: "neutral", in_progress: "info", blocked: "bad", done: "good", high: "bad", medium: "warn", low: "muted" };
export function Pill({ value, label }) {
  return <span className={`pill ${STATUS_CLS[value] || "neutral"}`}>{label ?? String(value).replace("_", " ")}</span>;
}

export function SourceTag({ source }) {
  if (source !== "copilot") return null;
  return <span className="source-tag"><LuSparkles aria-hidden /> Copilot</span>;
}

export function Button({ kind = "secondary", children, ...p }) {
  return <button className={`btn ${kind}`} {...p}>{children}</button>;
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><LuX /></button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.kind === "error" ? <LuTriangleAlert /> : <LuCircleCheck />}
          {t.msg}
        </div>
      ))}
    </div>
  );
}

export function Loading({ label = "Loading" }) {
  return <div className="loading"><span className="spinner" />{label}…</div>;
}
export function ErrorNote({ error }) {
  if (!error) return null;
  return <div className="note bad"><LuTriangleAlert /> {String(error.message || error)}</div>;
}
export function Note({ children, kind = "info" }) {
  return <div className={`note ${kind}`}>{kind === "warn" ? <LuTriangleAlert /> : <LuInfo />}<div>{children}</div></div>;
}

export function Meter({ value, max = 1, color = "var(--s1)", target }) {
  const w = Math.max(0, Math.min(1, value / (max || 1))) * 100;
  return (
    <div className="meter">
      <div className="meter-fill" style={{ width: `${w}%`, background: color }} />
      {target != null && <div className="meter-target" style={{ left: `${Math.min(100, (target / (max || 1)) * 100)}%` }} />}
    </div>
  );
}

marked.setOptions({ gfm: true, breaks: false });
export function Markdown({ text }) {
  const html = DOMPurify.sanitize(marked.parse(text || ""));
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={value === t.id ? "on" : ""} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
