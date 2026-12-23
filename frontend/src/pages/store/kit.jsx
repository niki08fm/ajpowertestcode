import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icons';
import '../../storeDash.css';
import '../../storeV2.css';

/*
 * The store's screens, classic: one row of tools (tabs, search, Filter),
 * one band of numbers, then a table or cards. Shared by every store list.
 */

const FunnelIcon = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V20l-4-2v-4.5z" /></svg>;

/**
 * Tabs, then the one Filter button (design: premium prototype, Dec 2026):
 * the search sits inside the Filter panel with the "show only" choices,
 * so a list has no row of chips and no second search box.
 *   tabs:    [{ k, label, n }]  with tab / setTab
 *   filters: [{ k, label }]     with flt (array of keys) / setFlt
 *   extra:   buttons that belong to the screen (Export, New transfer)
 */
export function Tools({ tabs, tab, setTab, find, setFind, ph, filters, flt = [], setFlt, extra, count, popExtra, popN = 0, onClear }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const inp = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    inp.current?.focus();
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', off);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', off); };
  }, [open]);
  const n = flt.length + (find && find.trim() ? 1 : 0) + popN;
  const clear = () => { setFlt?.([]); setFind?.(''); onClear?.(); };
  const can = !!(setFind || filters || popExtra);
  return (
    <div className="sv-tool">
      {tabs ? (
        <div className="sv-tabs" role="tablist">{tabs.map((t) => (
          <button key={t.k} type="button" role="tab" aria-selected={tab === t.k ? 'true' : 'false'} className={tab === t.k ? 'on' : ''} onClick={() => setTab(t.k)}>
            {t.label}{t.n != null ? <em>{t.n}</em> : null}</button>))}
        </div>
      ) : null}
      <span className="sv-sp" />
      {n ? <button type="button" className="sv-btn ghost" onClick={clear}>Clear</button> : null}
      {can ? (
        <span className="sv-fwrap" ref={ref}>
          <button type="button" className={`sv-btn${n ? ' on' : ''}`} aria-expanded={open ? 'true' : 'false'} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
            <FunnelIcon />Filter{n ? ` · ${n}` : ''}</button>
          {open ? (
            <div className="sv-pop" role="dialog" aria-label="Filter">
              {setFind ? (
                <div><label htmlFor="sv-find">Search</label>
                  <span className="sv-in-ic"><Icon name="search" size={16} /><input id="sv-find" ref={inp} className="sv-in" value={find} onChange={(e) => setFind(e.target.value)} placeholder={ph} /></span></div>
              ) : null}
              {filters ? (
                <div><label>Show only</label>
                  <div className="sv-ck">{filters.map((f) => {
                    const on = flt.includes(f.k);
                    return <button key={f.k} type="button" className={on ? 'on' : ''} aria-pressed={on ? 'true' : 'false'} onClick={() => setFlt(on ? flt.filter((x) => x !== f.k) : [...flt, f.k])}>{f.label}</button>;
                  })}</div></div>
              ) : null}
              {popExtra || null}
              <button type="button" className="sv-btn pri" onClick={() => setOpen(false)}>{count != null ? `Show ${count}` : 'Done'}</button>
            </div>
          ) : null}
        </span>
      ) : null}
      {extra ? <span className="sv-extra">{extra}</span> : null}
    </div>
  );
}

/** Number cards: [{ k, label, v, unit, color, sub, go, on, tone }] */
export function Band({ items }) {
  return <Kpis items={items} />;
}

/** The number cards of the premium design: label, the number, one line under it; each may filter or open. */
export function Kpis({ items }) {
  return (
    <div className="sv-kpis">
      {items.map((x) => {
        const Tag = x.go ? 'button' : 'div';
        return (
          <Tag key={x.k || x.label} {...(x.go ? { type: 'button', onClick: x.go, 'aria-pressed': x.on ? 'true' : 'false' } : {})} className={`sv-kpi${x.on ? ' on' : ''}`}>
            <span className="l"><span>{x.color ? <i style={{ background: x.color }} /> : null}{x.label}</span>{x.d ? <span className={`sv-d ${x.dc || ''}`}>{x.d}</span> : null}</span>
            <span className="kr"><span><span className={`v${x.tone ? ` ${x.tone}` : ''}`}>{x.v}{x.unit ? <small>{x.unit}</small> : null}</span>
              {x.sub ? <span className="s">{x.sub}</span> : null}</span>{x.spark || null}</span>
          </Tag>
        );
      })}
    </div>
  );
}

/** Dots along a document's way: steps, and how many are done. */
export function Track({ steps, at, warn }) {
  return (
    <span className="sk-track" aria-label={steps[Math.min(at, steps.length - 1)]}>
      {steps.map((s, i) => (
        <span key={s} style={{ display: 'contents' }}>
          <i className={i < at ? 'd' : i === at ? (warn ? 'w' : 'n') : ''} title={s} />
          {i < steps.length - 1 ? <s className={i < at ? 'd' : ''} /> : null}
        </span>
      ))}
      <em>{steps[Math.min(at, steps.length - 1)]}</em>
    </span>
  );
}

/** A small coloured label. tone: ok | warn | bad | info | n */
export const Pill = ({ tone = 'n', children }) => <span className={`sv-pill ${tone === 't' ? 'teal' : tone}`}>{children}</span>;

/** The day at a glance, as number cards; each may filter the list below. */
export function Summary({ items }) {
  return <Kpis items={items} />;
}

/** A panel holding a table: title on the left, its tools under it, pages at the foot. */
export function TableCard({ title, sub, tools, children, foot }) {
  return (
    <section className="sv-panel sk-card">
      <header><span><h3>{title}</h3>{sub ? <small>{sub}</small> : null}</span></header>
      {tools}
      <div className="sv-tw">{children}</div>
      {foot ? <footer className="sv-tfoot">{foot}</footer> : null}
    </section>
  );
}

/** "1–10 of 37" and the pages, ‹ 1 2 3 ›, under a long list. */
export function Pager({ total, page, setPage, per }) {
  const pages = Math.max(1, Math.ceil(total / per));
  const at = Math.min(page, pages);
  const nums = [];
  for (let i = 1; i <= pages; i += 1) if (i === 1 || i === pages || Math.abs(i - at) <= 1) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…');
  return (
    <>
      <span>{total ? `${(at - 1) * per + 1}–${Math.min(total, at * per)} of ${total}` : 'Nothing to show'}</span>
      {pages > 1 ? (
        <span className="sv-pager">
          <button type="button" disabled={at <= 1} onClick={() => setPage(at - 1)} aria-label="Previous page">‹</button>
          {nums.map((n, i) => (n === '…' ? <span key={`d${i}`} className="dots">…</span>
            : <button key={n} type="button" className={n === at ? 'on' : ''} aria-current={n === at ? 'page' : undefined} onClick={() => setPage(n)}>{n}</button>))}
          <button type="button" disabled={at >= pages} onClick={() => setPage(at + 1)} aria-label="Next page">›</button>
        </span>
      ) : null}
    </>
  );
}
