import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { rpc, select } from "./api.js";

const Ctx = createContext(null);

export function AppProvider({ children }) {
  const [asOf, setAsOf] = useState(null);       // campaign clock (YYYY-MM-DD)
  const [latest, setLatest] = useState(null);   // latest date in the data
  const [version, setVersion] = useState(0);    // bump => every view refetches
  const [toasts, setToasts] = useState([]);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotSeed, setCopilotSeed] = useState(null);
  const [ref, setRef] = useState({ campaigns: [], team: [] });

  useEffect(() => {
    rpc("default_as_of").then((d) => { setLatest(d); setAsOf((a) => a || d); }).catch(() => {});
  }, [version]);

  useEffect(() => {
    Promise.all([select("campaigns", { order: "campaign_id" }), select("team", { order: "owner_id" })])
      .then(([campaigns, team]) => setRef({ campaigns, team }))
      .catch(() => {});
  }, [version]);

  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const toast = useCallback((msg, kind = "ok") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  const ask = useCallback((q) => { setCopilotSeed({ q, at: Date.now() }); setCopilotOpen(true); }, []);

  return (
    <Ctx.Provider value={{ asOf, setAsOf, latest, version, bump, toast, toasts, copilotOpen, setCopilotOpen, copilotSeed, ask, ref }}>
      {children}
    </Ctx.Provider>
  );
}

export const useApp = () => useContext(Ctx);

/** Fetch helper bound to the campaign clock and data version. Keeps old data while reloading. */
export function useData(fn, deps = []) {
  const { asOf, version } = useApp();
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  useEffect(() => {
    if (!asOf) return;
    const my = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    Promise.resolve(fn(asOf))
      .then((data) => my === seq.current && setState({ data, error: null, loading: false }))
      .catch((error) => my === seq.current && setState((s) => ({ data: s.data, error, loading: false })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asOf, version, ...deps]);
  return state;
}

export const campaignName = (ref, id) => ref.campaigns.find((c) => c.campaign_id === id)?.campaign_name ?? (id ? id : "Portfolio");
export const ownerName = (ref, id) => ref.team.find((t) => t.owner_id === id)?.owner_name ?? (id || "Unassigned");
