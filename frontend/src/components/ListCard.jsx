import { useEffect, useMemo, useState } from 'react';
import Icon from './icons';

/**
 * One way to filter every list (agreed on the Planning prototype): a Filter
 * button opens "Filter and sort" with groups of options, each showing how
 * many match, the sort choices and Reset filters. Chosen filters show as
 * chips beside the button. No rows of tab chips above a list.
 *
 * groups: [{ id, label, get: (row) => value | [values], opts?: [values], fmt?: (v) => text }]
 * sorts:  [[id, label, compare]]
 */
export function useListFilter(rows, groups, sorts, search, start) {
  const [f, setF] = useState(() => Object.fromEntries(Object.entries(start || {}).map(([k, v]) => [k, new Set(v)])));
  const [sort, setSort] = useState(null);
  const [open, setOpen] = useState(false);
  const base = useMemo(() => rows || [], [rows]);
  const vals = (g, x) => [].concat(g.get(x)).filter((v) => v !== null && v !== undefined && v !== '').map(String);
  const list = useMemo(() => {
    let out = base.filter((x) => groups.every((g) => !f[g.id]?.size || vals(g, x).some((v) => f[g.id].has(v))));
    if (search) out = out.filter(search);
    const so = sorts.find((s) => s[0] === sort) || sorts[0];
    return so ? [...out].sort(so[2]) : out;
  }, [base, f, sort, search]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (g, v) => setF((o) => { const s = new Set(o[g] || []); s.has(v) ? s.delete(v) : s.add(v); return { ...o, [g]: s }; });
  const reset = () => { setF({}); setSort(null); };
  const so = sorts.find((s) => s[0] === sort) || sorts[0];
  const chosen = groups.flatMap((g) => [...(f[g.id] || [])].map((v) => [g, v]));
  const options = (g) => {
    const all = g.opts ? g.opts.map(String) : [...new Set(base.flatMap((x) => vals(g, x)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return all.map((v) => ({ v, n: base.filter((x) => vals(g, x).includes(v)).length })).filter((o) => o.n || g.opts);
  };
  const bar = (
    <div className="fb">
      <button type="button" className="btn sm sec" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="filter" size={15} />Filter{chosen.length ? <em className="fb-ct">{chosen.length}</em> : null}
      </button>
      {chosen.map(([g, v]) => (
        <span key={g.id + v} className="fb-chip">{`${g.label}: ${g.fmt ? g.fmt(v) : v}`}
          <button type="button" aria-label={`Remove ${g.label} ${v}`} onClick={() => toggle(g.id, v)}><Icon name="x" size={12} /></button>
        </span>))}
      {chosen.length || (sort && sort !== sorts[0]?.[0]) ? <button type="button" className="fb-link" onClick={reset}>Reset filters</button> : null}
      <span className="sp" />
      <span className="fb-note">{`${list.length} of ${base.length}${so ? ` · Sorted by ${so[1].toLowerCase()}` : ''}`}</span>
      {open ? (
        <div className="fb-pop" role="dialog" aria-label="Filter and sort">
          <div className="fb-ph">Filter and sort<button type="button" className="btn sm" onClick={() => setOpen(false)} aria-label="Close"><Icon name="x" size={15} /></button></div>
          <div className="fb-pb">
            {groups.map((g) => (
              <div key={g.id} className="fb-g"><b>{g.label}</b>
                <div className="fb-ch">{options(g).map((o) => {
                  const on = f[g.id]?.has(o.v);
                  return <button key={o.v} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => toggle(g.id, o.v)}>
                    {on ? <Icon name="check" size={12} /> : null}{g.fmt ? g.fmt(o.v) : o.v}<em>{o.n}</em></button>;
                })}</div>
              </div>))}
            {sorts.length > 1 ? (
              <div className="fb-g"><b>Sort by</b>
                <div className="fb-ch">{sorts.map((s) => {
                  const on = so && so[0] === s[0];
                  return <button key={s[0]} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => setSort(s[0])}>{on ? <Icon name="check" size={12} /> : null}{s[1]}</button>;
                })}</div>
              </div>) : null}
          </div>
          <div className="fb-pf"><button type="button" className="fb-link" onClick={reset}>Reset filters</button><span className="sp" />
            <button type="button" className="btn pri" onClick={() => setOpen(false)}>{`Show ${list.length}`}</button></div>
        </div>) : null}
    </div>
  );
  return { list, bar };
}

/** The search box that sits in a page head. */
export function HeadSearch({ value, onChange, placeholder }) {
  return (
    <label className="hsrch"><Icon name="search" size={16} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label="Search" />
    </label>
  );
}

/** A list in one white card: the filter bar, a table with a fixed head that scrolls inside, and a pager. */
export function ListCard({ bar, head, list, row, cls = '', per = 25, empty = 'Nothing matches. Reset the filters or clear the search.' }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(list.length / per));
  useEffect(() => { if (page > pages) setPage(1); }, [pages]); // eslint-disable-line react-hooks/exhaustive-deps
  const from = (Math.min(page, pages) - 1) * per;
  const shown = list.slice(from, from + per);
  return (
    <div className="lc">
      {bar}
      <div className="lc-sc">
        <table className={`lt${head.some((h) => h.w) ? ' fixed' : ''}${cls ? ` ${cls}` : ''}`}>
          {head.some((h) => h.w) ? <colgroup>{head.map((h, i) => <col key={i} style={h.w ? { width: h.w } : undefined} />)}</colgroup> : null}
          <thead><tr>{head.map((h, i) => <th key={i} className={h.r ? 'r' : ''}>{h.label}</th>)}</tr></thead>
          <tbody>{shown.length ? shown.map(row) : <tr><td colSpan={head.length} className="empty">{empty}</td></tr>}</tbody>
        </table>
      </div>
      <div className="lc-foot">
        <span>{list.length ? `${from + 1}–${from + shown.length} of ${list.length}` : 'Nothing to show'}</span>
        <span className="sp" />
        {pages > 1 ? (
          <div className="lc-pg">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page">‹</button>
            {Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1).map((n) => (
              <button key={n} type="button" className={n === page ? 'on' : ''} onClick={() => setPage(n)}>{n}</button>))}
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page">›</button>
          </div>) : null}
      </div>
    </div>
  );
}

/**
 * A person's name for a list. Some logins were made with the e-mail as
 * the name; a list shows the part before the @, and the whole on hover.
 */
export function personName(u) {
  const n = (u && (u.name || u)) || '';
  if (typeof n !== 'string' || !n.includes('@')) return n;
  const local = n.split('@')[0].replace(/[._-]+/g, ' ').trim();
  return local.replace(/\b\w/g, (c) => c.toUpperCase());
}
