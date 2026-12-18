import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icons';
import '../../storeDash.css';

/*
 * The store's screens, classic: one row of tools (tabs, search, Filter),
 * one band of numbers, then a table or cards. Shared by every store list.
 */

const FunnelIcon = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V20l-4-2v-4.5z" /></svg>;

/**
 * Tabs, search and Filter for a store list.
 *   tabs:    [{ k, label, n }]  with tab / setTab
 *   filters: [{ k, label }]     with flt (array of keys) / setFlt
 *   extra:   a button that belongs to the screen (New transfer, Report damage)
 */
export function Tools({ tabs, tab, setTab, find, setFind, ph, filters, flt = [], setFlt, extra }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', off);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', off); };
  }, [open]);
  return (
    <div className="pk-tools sk-tools">
      {tabs ? (
        <div className="sk-tabs" role="tablist">{tabs.map((t) => (
          <button key={t.k} type="button" role="tab" aria-selected={tab === t.k ? 'true' : 'false'} className={tab === t.k ? 'on' : ''} onClick={() => setTab(t.k)}>
            {t.label}{t.n != null ? <b>{t.n}</b> : null}</button>))}
        </div>
      ) : null}
      {setFind ? <label className="pk-search"><Icon name="search" size={16} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder={ph} aria-label={ph} /></label> : null}
      {filters ? (
        <span style={{ position: 'relative' }} ref={ref}>
          <button type="button" className={`pk-fbtn${flt.length ? ' on' : ''}`} aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen(!open)}><FunnelIcon />Filter{flt.length ? <span className="n">{flt.length}</span> : null}</button>
          {open ? (
            <div className="pk-fpanel" role="dialog" aria-label="Filter">
              <h4>Show only<button type="button" className="lnk" onClick={() => setFlt([])}>Clear all</button></h4>
              <div className="pk-chips">{filters.map((f) => {
                const on = flt.includes(f.k);
                return <button key={f.k} type="button" className={`pk-chip${on ? ' on' : ''}`} aria-pressed={on ? 'true' : 'false'} onClick={() => setFlt(on ? flt.filter((x) => x !== f.k) : [...flt, f.k])}>{f.label}</button>;
              })}</div>
              <button type="button" className="pk-go" style={{ justifyContent: 'center', height: 38 }} onClick={() => setOpen(false)}>Done</button>
            </div>
          ) : null}
        </span>
      ) : null}
      {extra}
    </div>
  );
}

/** The band of numbers: [{ k, label, v, unit, color, sub, go }] */
export function Band({ items }) {
  return (
    <div className="sd-band" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((x) => (
        <button key={x.k || x.label} type="button" className="sd-k" onClick={x.go} disabled={!x.go} aria-pressed={x.on ? 'true' : undefined} data-on={x.on ? '1' : undefined}>
          <span className="l"><i style={{ background: x.color }} />{x.label}</span>
          <span className="v">{x.v}<small>{x.unit}</small></span>
          <span className="sub">{x.sub}</span>
        </button>
      ))}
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
export const Pill = ({ tone = 'n', children }) => <span className={`sk-pill ${tone}`}>{children}</span>;
