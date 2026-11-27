/**
 * The prototype's building blocks (design/prototype/ui.js) as React
 * components, with the same markup and class names, so a screen built
 * from them looks exactly as it does in the prototype under proto.css.
 */
import { cloneElement, createContext, useContext, useEffect, useState } from 'react';
import { Icon } from './icons';
import { toneOfChildren } from '../vocab';

/**
 * Read-only: a department's desk as Management and the GM see it
 * (design/prototype: SCR.Dept, ro). The same numbers; no button that
 * does the work, no tile or row that goes anywhere.
 */
export const RoCtx = createContext(false);
export const useRo = () => useContext(RoCtx);

export const Btn = ({ kind = '', icon, onClick, disabled, title, children, type = 'button' }) => {
  if (useContext(RoCtx)) return null;
  return (
    <button type={type} className={`btn ${kind}`} onClick={onClick} disabled={disabled} title={title}>
      {icon ? <Icon name={icon} size={15} /> : null}{children}
    </button>
  );
};

/**
 * fold: 'closed' | 'open' makes the card one line that opens on a click, so a
 * page shows what is needed first and keeps the rest one click away. `count`
 * is how many things are inside; `sub` is then its one-line summary.
 */
export const CardFold = ({ title, sub, count, open, flip }) => (
  <button type="button" className="cf-t" aria-expanded={open ? 'true' : 'false'} onClick={flip}>
    <span className="cf-c" aria-hidden="true"><Icon name="chevr" size={16} /></span>
    <span className="cf-x"><span className="cf-h"><h3>{title}</h3>{count != null ? <span className="cf-n">{count}</span> : null}</span>{sub ? <p>{sub}</p> : null}</span>
    <span className="cf-a">{open ? 'Hide' : 'Show'}</span>
  </button>
);
export function Card({ title, sub, act, flush, foot, id, children, fold, count }) {
  const [open, setOpen] = useState(fold !== 'closed');
  if (fold) {
    return (
      <section className={`card cf${open ? ' open' : ''}`} id={id}>
        <CardFold title={title} sub={sub} count={count} open={open} flip={() => setOpen(!open)} />
        {open ? <>{act ? <div className="cf-act">{act}</div> : null}{flush ? children : <div className="card-b">{children}</div>}{foot ? <div className="card-f">{foot}</div> : null}</> : null}
      </section>
    );
  }
  return (
    <section className="card" id={id}>
      {(title || act) && (
        <div className="card-h">
          <div>{title ? <h3>{title}</h3> : null}{sub ? <p>{sub}</p> : null}</div>
          <span className="sp" />{act || null}
        </div>
      )}
      {flush ? children : <div className="card-b">{children}</div>}
      {foot ? <div className="card-f">{foot}</div> : null}
    </section>
  );
}

export const Tiles = ({ items }) => {
  const ro = useContext(RoCtx);
  return (
  <div className="tiles">
    {items.filter(Boolean).map((t0, i) => {
      const t = ro ? { ...t0, go: null } : t0;
      const inner = [
        <span className="l" key="l">{t.label}</span>,
        <span className="v" key="v">{t.value}</span>,
        t.sub ? <span className="s" key="s">{t.sub}</span> : null,
      ];
      return t.go
        ? <button key={i} type="button" className={`tile ${t.tone || ''}`} onClick={t.go}>{inner}</button>
        : <div key={i} className={`tile ${t.tone || ''}`}>{inner}</div>;
    })}
  </div>
  );
};

/**
 * The figures that open a Home: each a count of something waiting, with the
 * thing's own icon, tinted by what it asks of the reader (stop, attention,
 * info, done, or nothing). A tile with a go() opens the list it counts.
 * items: [{ label, value, sub, icon, tone, go }]
 */
export const Stats = ({ items }) => (
  <div className="stats">
    {items.map((t) => {
      const body = (
        <>
          <span className="st-top"><span className="st-l">{t.label}</span>{t.icon ? <span className="st-i"><Icon name={t.icon} size={16} /></span> : null}</span>
          <span className="st-v">{t.value}</span>
          {t.sub ? <span className="st-s">{t.sub}</span> : null}
        </>
      );
      const cls = `stat ${t.value === 0 || t.value === '0' ? 'zero' : (t.tone || '')}`;
      return t.go
        ? <button key={t.label} type="button" className={cls} onClick={t.go}>{body}</button>
        : <div key={t.label} className={cls}>{body}</div>;
    })}
  </div>
);

export const Banner = ({ tone = 'info', act, children }) => (
  <div className={`banner ${tone}`}><div>{children}</div>{act || null}</div>
);

export const Empty = ({ title, children }) => <div className="empty"><b>{title}</b>{children}</div>;

export const Chips = ({ label, items }) => (
  <div className="chips">
    {label ? <span className="muted" style={{ fontSize: '12.5px' }}>{label}</span> : null}
    {items.map((c, i) => (
      <button key={i} type="button" className="btn toggle" aria-pressed={c.on ? 'true' : 'false'} onClick={c.go}>
        {c.label}{c.n != null ? <> <span className="n">{c.n}</span></> : null}
      </button>
    ))}
  </div>
);

export const KV = ({ items }) => (
  <div className="kv">
    {items.filter(Boolean).map((x, i) => (
      <div key={i}><span className="lbl">{x[0]}</span><b>{x[1]}</b>{x[2] ? <small className="muted">{x[2]}</small> : null}</div>
    ))}
  </div>
);

/**
 * A document's head: its facts in one ruled line, and the steps it goes
 * through. `items` are [label, value, sub]; `steps` are { label, sub, cls }
 * with cls done | now | bad.
 */
export const DocTop = ({ items, steps }) => (
  <section className="dtop">
    <div className="dtop-f">{items.filter(Boolean).map((x, i) => (
      <div key={i}><small>{x[0]}</small><b>{x[1]}</b>{x[2] ? <span className="muted">{` · ${x[2]}`}</span> : null}</div>
    ))}</div>
    {steps && steps.length ? (
      <ol className="dtop-s">{steps.map((s, i) => (
        <li key={s.label} className={s.cls || ''}><i aria-hidden="true">{s.cls === 'done' ? <Icon name="check" size={12} /> : s.cls === 'bad' ? '!' : i + 1}</i>
          <span><b>{s.label}</b>{s.sub && s.sub !== '—' ? <small>{s.sub}</small> : null}</span></li>
      ))}</ol>
    ) : null}
  </section>
);

/**
 * Everything about a document that is not its lines, in one box: one tab
 * at a time, each with its count. `tabs` are { k, label, n, body }; a
 * falsy tab is left out.
 */
export function MoreTabs({ tabs, title = 'Additional details', start }) {
  const list = tabs.filter(Boolean);
  const [on, setOn] = useState(start && list.some((t) => t.k === start) ? start : list[0]?.k);
  if (!list.length) return null;
  const cur = list.find((t) => t.k === on) || list[0];
  return (
    <section className="card mtabs">
      <div className="mtabs-h">{title}</div>
      <div className="mtabs-t" role="tablist">{list.map((t) => (
        <button key={t.k} type="button" role="tab" aria-selected={cur.k === t.k ? 'true' : 'false'} className={cur.k === t.k ? 'on' : ''} onClick={() => setOn(t.k)}>
          {t.label}{t.n != null ? <span className="n">{t.n}</span> : null}
        </button>
      ))}</div>
      <div className="mtabs-b" role="tabpanel">{cur.body}</div>
    </section>
  );
}

export const Legend = ({ items }) => (
  <div className="legend">{items.map((l, i) => <span key={i}><i className={l[0]} />{l[1]}</span>)}</div>
);

let fid = 0;
/** A labelled field: label.field > span + control + small hint. */
export function Field({ label, hint, id, children }) {
  const [own] = useState(() => `f${++fid}`);
  const fieldId = id || own;
  return (
    <label className="field" htmlFor={fieldId}>
      <span>{label}</span>
      {cloneElement(children, { id: fieldId })}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}
export const Inp = ({ id, value, onChange, placeholder, num, type = 'text', label, min, max, w }) => (
  <input id={id} className={`inp ${num ? 'num' : ''}`} type={type} value={value == null ? '' : value} placeholder={placeholder}
    inputMode={num ? 'decimal' : undefined} aria-label={label} min={min} max={max} onChange={(e) => onChange(e.target.value)}
    style={w ? { width: w } : undefined} />
);
export const Area = ({ id, value, onChange, label, placeholder }) => (
  <textarea id={id} className="inp" rows="3" value={value || ''} aria-label={label} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
);
export const Sel = ({ id, value, onChange, options, blank, label, disabled }) => (
  <select id={id} className="inp" value={value == null ? '' : value} aria-label={label} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
    {blank ? <option value="">{blank}</option> : null}
    {options.map((o) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}
  </select>
);

export const Tag = ({ tone, children }) => <span className={`tag ${toneOfChildren(children, tone)}`}>{children}</span>;

/** A short list on a desk card (design/prototype: SCR.MiniList). rows: { k, t, s, r, tone, go } */
export function MiniList({ title, sub, rows: all0, max = 5, total, all: seeAll0, empty }) {
  const ro = useContext(RoCtx);
  const all = ro ? all0.map((r) => ({ ...r, go: null })) : all0;
  const seeAll = ro ? null : seeAll0;
  const rows = all.slice(0, max);
  const n = total != null ? total : all.length;
  const act = seeAll ? <Btn kind="sm" onClick={seeAll}>{n > rows.length ? `See all ${n}` : 'See all'}</Btn> : null;
  return (
    <Card title={title} sub={sub} flush act={act}>
      {rows.length ? (
        <div className="mini">
          {rows.map((r, i) => {
            const inner = [
              <span key="m" className="m"><b>{r.t}</b>{r.s ? <small>{r.s}</small> : null}</span>,
              r.r != null ? <span key="r" className="r">{Array.isArray(r.r) ? <Tag tone={r.r[1]}>{r.r[0]}</Tag> : <span className={r.tone ? `${r.tone}-t` : 'muted'}>{r.r}</span>}</span> : null,
            ];
            return r.go
              ? <button key={r.k || i} type="button" className="mi" onClick={r.go}>{inner}</button>
              : <div key={r.k || i} className="mi">{inner}</div>;
          })}
        </div>
      ) : <Empty title={empty || 'Nothing here'} />}
    </Card>
  );
}

/* ------------------------------------------------------- charts (design/prototype: UI.Chart) */
const nice = (m) => { if (m <= 0) return 1; const e = 10 ** Math.floor(Math.log10(m)); const f = m / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; };
const fmtV = (v) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-IN') : (Math.round(v * 10) / 10).toLocaleString('en-IN'));
/** groups: [{ label, sub?, values: [] }], series: names. Horizontal bars can be picked to filter. */
export function Chart({ groups: g0 = [], series = [''], horizontal, max, unit, title, picked, onPick, cls = ['s1', 's2', 's3', 's4'] }) {
  const fills = cls.map((c) => `var(--c${c.slice(1)})`);
  const maxV = max || nice(Math.max(0, ...g0.map((g) => Math.max(...g.values))));
  if (!g0.length) return <Empty title="Nothing to chart yet" />;
  if (horizontal) {
    const groups = g0.slice().sort((a, b) => (b.values[0] || 0) - (a.values[0] || 0));
    return (
      <div className="hc" role={onPick ? undefined : 'img'} aria-label={onPick ? undefined : `${title}, ${groups.map((g) => `${g.label} ${fmtV(g.values[0])}`).join(', ')}`}>
        {groups.map((g, i) => {
          const v = g.values[0] || 0; const on = picked === g.label; const dim = picked && !on;
          const inner = [
            <span key="l" className="hc-l" title={g.label + (g.sub ? ` · ${g.sub}` : '')}>{g.label}{g.sub ? <small>{g.sub}</small> : null}</span>,
            <span key="t" className="hc-t"><i style={{ width: `${Math.max(1, (v / maxV) * 100)}%` }} /></span>,
            <span key="n" className="hc-n">{fmtV(v)}</span>,
          ];
          return onPick
            ? <button key={i} type="button" className={`hc-r ${on ? 'on ' : ''}${dim ? 'dim' : ''}`} aria-pressed={on ? 'true' : 'false'} title={on ? 'Click again to show all' : `Show only ${g.label}`} onClick={() => onPick(on ? null : g.label)}>{inner}</button>
            : <div key={i} className="hc-r">{inner}</div>;
        })}
        {unit ? <small className="muted">{unit}</small> : null}
      </div>
    );
  }
  const ns = series.length; const showV = ns <= 4 && g0.length <= 8;
  return (
    <div className="vc" role="img" aria-label={`${title}: ${g0.map((g) => `${g.label} ${g.values.map(fmtV).join(' / ')}`).join('; ')}`}>
      <div className="vc-plot">{g0.map((g, i) => (
        <div key={i} className="vc-g">
          <div className="vc-bars">{g.values.map((v, j) => (
            <span key={j} className="vc-b" style={{ height: `${Math.max(v > 0 ? 1.5 : 0, (v / maxV) * 100)}%`, background: fills[j] }} title={`${series[j]}: ${fmtV(v)}`}>{showV && v > 0 ? <em>{fmtV(v)}</em> : null}</span>
          ))}</div>
          <span className="vc-l">{g.label}</span>
        </div>
      ))}</div>
      <div className="vc-f">{ns > 1 ? <Legend items={series.map((s, i) => [cls[i], s])} /> : <span />}<small className="muted">{`${unit ? `${unit} · ` : ''}top of scale ${fmtV(maxV)}`}</small></div>
    </div>
  );
}

/**
 * A flow left to right (design/prototype: UI.Spine): each stage's bar is its
 * share of the first, and a drop between two stages is what sits still.
 * steps: [{ k, name, sub, v, go }]
 */
const usePhone = () => {
  const q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
  const [on, setOn] = useState(() => !!q?.matches);
  useEffect(() => {
    if (!q) return undefined;
    const f = () => setOn(q.matches);
    q.addEventListener?.('change', f);
    return () => q.removeEventListener?.('change', f);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return on;
};
export function Spine({ steps, fmt = (v) => String(Math.round(v)) }) {
  const ro = useContext(RoCtx);
  const phone = usePhone();
  const top = Math.max(1, steps[0] ? steps[0].v : 1);
  return (
    <div className="spine">{steps.map((s, i) => {
      const p = Math.round((s.v / top) * 100); const drop = i ? steps[i - 1].v - s.v : 0;
      const w = `${Math.max(2, Math.min(100, p))}%`; const fill = i === steps.length - 1 ? 'var(--c3)' : 'var(--c1)';
      // the bar is drawn inline as well as by .sp-bar, full width (an empty span in a button shrinks to nothing): upright on a wide screen, across on a phone
      const bar = phone
        ? { display: 'flex', width: '100%', alignSelf: 'stretch', height: '10px', background: 'var(--sunk)', borderRadius: '99px', overflow: 'hidden' }
        : { display: 'flex', width: '100%', alignSelf: 'stretch', alignItems: 'flex-end', height: '110px', background: 'var(--sunk)', borderRadius: '6px', overflow: 'hidden', marginBottom: '6px' };
      const fillStyle = phone
        ? { '--p': w, display: 'block', width: w, background: fill, borderRadius: '99px' }
        : { '--p': w, display: 'block', width: '100%', height: w, background: fill, borderRadius: '6px 6px 0 0' };
      const inner = [
        <span key="b" className="sp-bar" style={bar}><i style={fillStyle} /></span>,
        <b key="n" className="sp-n">{s.name}</b>, <small key="s" className="muted">{s.sub || ''}</small>,
        <span key="v" className="sp-v">{fmt(s.v)}</span>,
        <small key="p" className="sp-p">{i ? `${p}% of indented${drop > 0 ? ` · ${fmt(drop)} less than before` : ''}` : 'where it starts'}</small>,
      ];
      return s.go && !ro
        ? <button key={s.k || i} type="button" className="sp-s" onClick={s.go}>{inner}</button>
        : <div key={s.k || i} className="sp-s">{inner}</div>;
    })}</div>
  );
}

/* ------------------------------------------------------- report filters (design/prototype: DateRange, PersonPick) */
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
/**
 * The period of a report: everything (the default), a ready range, or your own
 * dates. The two date boxes appear only for "Custom range", so a report that
 * shows everything has one small control, not three.
 */
export function DateRange({ from = '', to = '', set }) {
  const now = new Date(); const t0 = isoDay(now);
  const m0 = `${t0.slice(0, 8)}01`;
  const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1); const lmEnd = new Date(now.getFullYear(), now.getMonth(), 0);
  const fy = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const back = (n) => isoDay(new Date(now.getFullYear(), now.getMonth() - n, now.getDate() + 1));   // n months ago, to today
  const quick = [['', '', 'All time'], [m0, t0, 'This month'], [isoDay(lm), isoDay(lmEnd), 'Last month'], [addDays(-29), t0, 'Last 30 days'],
    [back(3), t0, 'Last 3 months'], [back(6), t0, 'Last 6 months'], [`${fy}-04-01`, t0, 'This financial year'], [back(12), t0, 'Last 12 months']];
  const on = quick.find((q) => q[0] === from && q[1] === to);
  const [custom, setCustom] = useState(!on);
  const show = custom || !on;
  return (
    <span className="drange">
      <select className={`inp tb-f ${from || to ? 'set' : ''}`} aria-label="Period" value={show ? 'custom' : on[2]}
        onChange={(e) => { const q = quick.find((x) => x[2] === e.target.value); if (q) { setCustom(false); set(q[0], q[1]); } else setCustom(true); }}>
        {quick.map((q) => <option key={q[2]} value={q[2]}>{`Period: ${q[2].toLowerCase()}`}</option>)}
        <option value="custom">Period: custom range</option>
      </select>
      {show ? (
        <>
          <label className="dr-d"><span>From</span><input type="date" className="inp" aria-label="From" value={from} max={to || t0} onChange={(e) => set(e.target.value, to)} /></label>
          <label className="dr-d"><span>To</span><input type="date" className="inp" aria-label="To" value={to} min={from || undefined} max={t0} onChange={(e) => set(from, e.target.value)} /></label>
        </>
      ) : null}
    </span>
  );
}
/** Pick one person from those the store has issued to, or everyone. */
export function PersonPick({ value, list, set }) {
  const [t, setT] = useState(value || '');
  useEffect(() => { setT(value || ''); }, [value]);
  return (
    <span className="per-f">
      <input className={`inp tb-f ${value ? 'set' : ''}`} list="rep-people" aria-label="Person" placeholder="Person: everyone" value={t}
        onChange={(e) => { const v = e.target.value; setT(v); if (!v) set(''); else if (list.includes(v)) set(v); }} />
      <datalist id="rep-people">{list.map((w) => <option key={w} value={w} />)}</datalist>
      {value ? <button type="button" className="btn link" onClick={() => set('')}>Everyone</button> : null}
    </span>
  );
}

/* ------------------------------------------------------- folding cards (design/prototype: UI.useFold, UI.FoldHead) */
/** Which cards are open; a search opens them all until one is folded by hand. */
export function useFold(q) {
  const [st, setSt] = useState({});
  const searching = !!String(q || '').trim();
  useEffect(() => { setSt({}); }, [String(q || '').trim()]); // eslint-disable-line react-hooks/exhaustive-deps
  const is = (id) => (st[id] != null ? st[id] : searching);
  return {
    is,
    flip: (id) => setSt({ ...st, [id]: !is(id) }),
    btn: (ids) => {
      const open = ids.length && ids.every(is);
      return ids.length > 1 ? <Btn kind="sm" icon="list" onClick={() => setSt(Object.fromEntries(ids.map((id) => [id, !open])))}>{open ? 'Close all' : 'Open all'}</Btn> : null;
    },
  };
}
export const FoldHead = ({ open, ctl, id, site, count, onClick }) => (
  <button type="button" className="pc-tg" aria-expanded={open ? 'true' : 'false'} aria-controls={ctl} title={open ? 'Close' : 'Open to see every line'} onClick={onClick}>
    <span className="pc-chev" aria-hidden="true"><Icon name="chevr" size={16} /></span><b>{id}</b><span className="pc-site">{site}</span>{count ? <span className="pc-cnt">{count}</span> : null}
  </button>
);

/* ------------------------------------------------------- an item's avatar (design/prototype: SCR.avatar) */
const CAT_COL = ['#2a78d6', '#eb6834', '#1baf7a', '#c98500', '#8a5cf6'];
const catIx = (s) => { let h = 0; for (const ch of String(s || '')) h = (h * 31 + ch.charCodeAt(0)) % 997; return h; };
export const Avatar = ({ code, cat, size = 42 }) => {
  const col = CAT_COL[catIx(cat || code) % CAT_COL.length];
  return (
    <span className="iav" aria-hidden="true" style={{ background: `${col}1c`, color: col, width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.3)}px` }}>
      {String(code || '').split('-')[0].slice(0, 3)}
    </span>
  );
};

/** A drawer from the right (design/prototype: UI.Sheet). */
export function Sheet({ title, pre, sub, wide, onClose, foot, children }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sheet${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="sh-h"><div>{pre || null}<h2>{title}</h2>{sub ? <p>{sub}</p> : null}</div><button type="button" className="btn sm" onClick={onClose}>Close</button></header>
        <div className="sh-b">{children}</div>
        {foot ? <footer className="sh-f">{foot}</footer> : null}
      </div>
    </div>
  );
}

/** Where a piece of work is on its road (design/prototype: UI.Steps). */
export const Steps = ({ steps }) => (
  <div className="journey">{steps.map((s, i) => <div key={i} className={`jstep ${s.cls || ''}`}><b>{s.label}</b><small>{s.sub}</small></div>)}</div>
);

const clampW = (v) => Math.max(0, Math.min(100, v || 0));
const VCLS = { bad: 'bad-t', good: 'good-t', warn: 'warn-t' };
/** Rows of stacked bars (design/prototype: UI.Bars). rows: { label, sub, segs: [{ cls, w, tip }], value, vsub, vcls, go } */
export function Bars({ legend, rows }) {
  const ro = useContext(RoCtx);
  return (
    <div>
      {legend ? <div style={{ padding: '0 20px 10px' }}><Legend items={legend} /></div> : null}
      {rows.map((r, i) => {
        const inner = [<span key="a"><b>{r.label}</b>{r.sub ? <small>{r.sub}</small> : null}</span>,
          <span key="b" className="stack">{r.segs.map((s, j) => <i key={j} className={s.cls} style={{ width: `${clampW(s.w)}%` }} title={s.tip} />)}</span>,
          <span key="c" className="r"><span className={VCLS[r.vcls] || ''}>{r.value}</span>{r.vsub ? <small>{r.vsub}</small> : null}</span>];
        return r.go && !ro ? <button key={i} type="button" className="brow" onClick={r.go}>{inner}</button> : <div key={i} className="brow">{inner}</div>;
      })}
    </div>
  );
}

/** The signatures on a document, level by level (design/prototype: UI.ChainView). trail: lib/approvals trail() */
export function ChainView({ trail, steps: given, none }) {
  // a moment (with its time) is read in the browser's own day; a bare date as it is
  const D2 = (d) => (d ? (/T\d{2}:/.test(String(d)) || d instanceof Date ? new Date(d) : new Date(`${String(d).slice(0, 10)}T00:00:00`)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
  const waited = (d) => { if (!d) return ''; const n = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 864e5)); return n === 0 ? 'today' : n === 1 ? '1 day' : `${n} days`; };
  const steps = given || trail?.steps;
  if (!steps) return <p className="muted">{none || 'Not sent for approval yet.'}</p>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {steps.map((s) => {
        const state = s.state === 'APPROVED' ? `Signed${s.at ? ` ${D2(s.at)}` : ''}` : s.state === 'RETURNED' ? 'Sent back' : s.state === 'REJECTED' ? 'Rejected'
          : s.state === 'WAITING' ? `Waiting · ${waited(trail?.waitingSince)}` : trail?.status === 'APPROVED' ? 'Signed' : 'After that';
        return (
          <div key={s.level} className="chain"><span className="lvn">{s.level}</span>
            <span><b>{s.role}</b><small className="muted" style={{ display: 'block' }}>{s.by || (s.who || []).join(' or ') || 'Nobody active can sign'}</small></span>
            <Tag tone={s.state === 'APPROVED' ? 'done' : s.state === 'RETURNED' || s.state === 'REJECTED' ? 'stopped' : s.state === 'WAITING' ? 'info' : 'neutral'}>{state}</Tag></div>
        );
      })}
      {(trail?.events || []).length ? (
        <details><summary className="muted" style={{ cursor: 'pointer', fontSize: '13px' }}>{`History · ${trail.events.length} ${trail.events.length === 1 ? 'entry' : 'entries'}`}</summary>
          <div style={{ marginTop: '8px' }}>{trail.events.map((e, i) => <div key={i} style={{ fontSize: '13px', padding: '4px 0' }}>{`${D2(e.at)} · `}<b>{e.by}</b>{` · ${e.action === 'APPROVED' ? 'Approved' : e.action === 'RETURNED' ? 'Sent back' : 'Sent'}${e.note ? ` — “${e.note}”` : ''}`}</div>)}</div></details>
      ) : null}
    </div>
  );
}
