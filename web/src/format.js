const nf = new Intl.NumberFormat("en-IN");
export const num = (v) => (v === null || v === undefined || Number.isNaN(+v) ? "–" : nf.format(Math.round(+v)));
export const inr = (v) => (v === null || v === undefined || Number.isNaN(+v) ? "–" : (+v < 0 ? "−₹" : "₹") + nf.format(Math.abs(Math.round(+v))));
export const inr1 = (v) => (v === null || v === undefined ? "–" : "₹" + (+v).toLocaleString("en-IN", { maximumFractionDigits: 0 }));
export const pct = (v, d = 1) => (v === null || v === undefined || Number.isNaN(+v) ? "–" : (+v * 100).toFixed(d) + "%");
export const compact = (v) => {
  if (v === null || v === undefined) return "–";
  const n = +v;
  if (Math.abs(n) >= 1e7) return (n / 1e7).toFixed(2) + " cr";
  if (Math.abs(n) >= 1e5) return (n / 1e5).toFixed(1) + " L";
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + "k";
  return nf.format(Math.round(n));
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dateLabel = (iso) => {
  if (!iso) return "–";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
export const shortDate = (iso) => {
  if (!iso) return "–";
  const [, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
};
export const istDate = (ts) => {
  // timestamptz -> YYYY-MM-DD in Asia/Kolkata
  const d = new Date(ts);
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
};
export const addDays = (iso, n) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a, b) => Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000);
