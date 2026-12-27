import { useState } from 'react';

/* Charts agreed on the Planning prototype (25 Dec 2026): a soft area chart, rings with
   round-ended segments, and concentric progress rings. Colours come from the theme. */
export const CH = ['var(--brand)', 'oklch(0.65 0.15 155)', 'oklch(0.75 0.12 205)', 'oklch(0.82 0.16 100)', 'oklch(0.62 0.08 220)'];
export const CH_MUTED = 'oklch(0.94 0.01 240)';

const smooth = (pts, floor = Infinity) => {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1] || pts[i]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, Math.min(floor, p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, Math.min(floor, p2[1] - (p3[1] - p1[1]) / 6)];
    d += `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
};

/** series: [{ name, color, v: [numbers] }], labels: [text] (one per point). pct: values are 0 to 100, shown with %. */
export function AreaChart({ labels, series, h = 280, pct = false }) {
  const [at, setAt] = useState(null);
  const W = 960; const H = h; const L = pct ? 46 : 8; const B = 26; const T = 14; const R = 8;
  const n = labels.length;
  const mx = pct ? 100 : Math.max(2, ...series.flatMap((s) => s.v)) * 1.2;
  const x = (i) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const y = (v) => T + (H - T - B) * (1 - v / mx);
  const every = Math.max(1, Math.ceil(n / 8));
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setAt(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1)))));
  };
  const tipX = at == null ? 0 : Math.min(W - R - 190, Math.max(L, x(at) + 12));
  return (
    <svg className="ch-area" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map((s) => s.name).join(' and ')} onMouseMove={move} onMouseLeave={() => setAt(null)}>
      <defs>{series.map((s, k) => <linearGradient key={k} id={`ch-a${k}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={s.color} stopOpacity=".32" /><stop offset="1" stopColor={s.color} stopOpacity=".03" /></linearGradient>)}</defs>
      {[1, 2, 3].map((g) => <line key={g} className="gl" x1={L} x2={W - R} y1={T + ((H - T - B) * g) / 4} y2={T + ((H - T - B) * g) / 4} />)}
      {pct ? [0, 25, 50, 75, 100].map((v) => <text key={v} className="ax" x={L - 8} y={y(v) + 4} textAnchor="end">{`${v}%`}</text>) : null}
      {series.map((s, k) => {
        const line = smooth(s.v.map((v, i) => [x(i), y(v)]), y(0));
        return <g key={k}><path d={`${line} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={`url(#ch-a${k})`} /><path d={line} fill="none" stroke={s.color} strokeWidth="2" /></g>;
      })}
      {labels.map((l, i) => ((n - 1 - i) % every === 0 ? <text key={i} className="ax" x={x(i)} y={H - 6} textAnchor={i === n - 1 ? 'end' : i === 0 ? 'start' : 'middle'}>{l}</text> : null))}
      {at != null ? (
        <g>
          <line x1={x(at)} x2={x(at)} y1={T} y2={y(0)} stroke="var(--faint)" strokeDasharray="3 3" />
          {series.map((s, k) => <circle key={k} cx={x(at)} cy={y(s.v[at])} r="4.5" fill="var(--card)" stroke={s.color} strokeWidth="2.2" />)}
          <g transform={`translate(${tipX},${T + 6})`}>
            <rect width="190" height={28 + series.length * 17} rx="8" fill="var(--ink)" />
            <text x="12" y="20" className="tip b">{labels[at]}</text>
            {series.map((s, j) => <g key={j} transform={`translate(12,${38 + j * 17})`}><rect y="-8" width="8" height="8" rx="2" fill={s.color} /><text x="14" y="0" className="tip">{s.name}</text><text x="166" y="0" textAnchor="end" className="tip">{pct ? `${s.v[at]}%` : s.v[at]}</text></g>)}
          </g>
        </g>
      ) : null}
    </svg>
  );
}

const arc = (c, r, a0, a1) => {
  const P = (a) => [c + r * Math.cos(a), c + r * Math.sin(a)];
  const [x1, y1] = P(a0); const [x2, y2] = P(a1);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
};

/** A ring of parts with round ends and a small gap, the big figure in the middle. parts: [{ name, v, color }] */
export function Ring({ parts, big, small, size = 150, w = 16 }) {
  const c = size / 2; const r = c - w / 2 - 2;
  const tot = parts.reduce((a, p) => a + Math.max(0, p.v), 0) || 1;
  const live = parts.filter((p) => p.v > 0);
  const gap = live.length > 1 ? 0.06 : 0;
  let a0 = -Math.PI / 2;
  return (
    <svg className="ch-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${big} ${small}`}>
      <circle cx={c} cy={c} r={r} fill="none" stroke={CH_MUTED} strokeWidth={w} />
      {parts.map((p, i) => {
        if (!(p.v > 0)) return null;
        const sw = (p.v / tot) * Math.PI * 2; const s = a0 + gap / 2; const e = Math.max(s + 0.001, a0 + sw - gap / 2); a0 += sw;
        return sw >= Math.PI * 2 - 0.001
          ? <circle key={i} cx={c} cy={c} r={r} fill="none" stroke={p.color} strokeWidth={w} />
          : <path key={i} d={arc(c, r, s, e)} fill="none" stroke={p.color} strokeWidth={w} strokeLinecap="round"><title>{p.name}</title></path>;
      })}
      <text x={c} y={c + 2} textAnchor="middle" className="rb">{big}</text>
      <text x={c} y={c + 22} textAnchor="middle" className="rs">{small}</text>
    </svg>
  );
}

/** Concentric progress rings, one per row. list: [{ name, p (0-100), color }] */
export function Rings({ list, big, small, size = 240 }) {
  const c = size / 2; const w = 12; const gap = 4;
  return (
    <svg className="ch-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${big} ${small}`}>
      {list.map((d, i) => {
        const r = c - w / 2 - 2 - i * (w + gap);
        if (r < w) return null;
        const p = Math.max(0, Math.min(100, d.p)) / 100;
        return (
          <g key={d.name}>
            <circle cx={c} cy={c} r={r} fill="none" stroke={CH_MUTED} strokeWidth={w} />
            {p >= 0.999 ? <circle cx={c} cy={c} r={r} fill="none" stroke={d.color} strokeWidth={w} />
              : p > 0 ? <path d={arc(c, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2)} fill="none" stroke={d.color} strokeWidth={w} strokeLinecap="round"><title>{`${d.name} ${d.p}%`}</title></path> : null}
          </g>
        );
      })}
      <text x={c} y={c + 4} textAnchor="middle" className="rb">{big}</text>
      <text x={c} y={c + 24} textAnchor="middle" className="rs">{small}</text>
    </svg>
  );
}

/** A legend beside a ring. rows: [{ color, name, value }] */
export const Legend = ({ rows }) => (
  <ul className="ch-leg">{rows.map((r) => <li key={r.name}><i style={{ background: r.color }} /><span title={typeof r.name === "string" ? r.name : undefined}>{r.name}</span><b>{r.value}</b></li>)}</ul>
);
