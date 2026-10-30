/** The prototype's formatters (design/prototype/logic.js), so figures read the same. */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** ₹2.40 Cr, ₹91.9 L, ₹84,500 */
export const M = (n) => {
  if (n == null || Number.isNaN(Number(n))) return '—';
  const a = Math.abs(Number(n)); const s = Number(n) < 0 ? '−₹' : '₹';
  if (a >= 1e7) return `${s}${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}${(a / 1e5).toFixed(1)} L`;
  return s + Math.round(a).toLocaleString('en-IN');
};
/** 12 Mar, or 12 Mar 2027 with the year */
export const D = (d, year) => {
  if (!d) return '—';
  const p = String(d instanceof Date ? d.toISOString() : d).slice(0, 10).split('-');
  return `${Number(p[2])} ${MON[Number(p[1]) - 1]}${year ? ` ${p[0]}` : ''}`;
};
export const iso = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : null);
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const days = (a, b) => Math.round((new Date(`${iso(b)}T00:00:00Z`) - new Date(`${iso(a)}T00:00:00Z`)) / 864e5);
export const pct = (a, b) => (Number(b) ? Math.round((Number(a) / Number(b)) * 100) : 0);
export const num = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('en-IN');
/** ₹84,500 — the whole rupee figure (design/prototype: ERP.inr) */
export const inr = (n) => `${Number(n) < 0 ? '−₹' : '₹'}${Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-IN')}`;
