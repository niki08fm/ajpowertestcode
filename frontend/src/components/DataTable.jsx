import { useEffect, useMemo, useState } from 'react';
import { useRo } from './proto';
import { Icon } from './icons';
import { money } from '../api';
import { statusTone } from '../vocab';
import { Clamp } from './ui';

/**
 * The smart table of the redesign (a Fiori-style list report): search and
 * filter fields above the rows, a toolbar with the count, Sort, Group (with
 * totals), Columns and Copy, sortable headings, a chevron on rows that open,
 * the first 20 rows with "Show all", and an empty state that says what to do.
 *
 * cols: [{ k, label, kind?: 'code'|'tag'|'bar', sub?, al?: 'r', render?, filter? }]
 *   tag  value is [label, tone]  (tone: ok | warn | bad | info | kind)
 *   bar  value is [percent, label]
 *   sub  key of a second line under the value
 *   row[k + 'Tone']  colours the value (bad | good | warn)
 *   row['_s_' + k]   sorts by this instead of the shown value
 * rows: objects with the keys above, plus _key and optionally onClick.
 */
const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const label = (c, v) => {
  if (Array.isArray(v)) return c.kind === 'bar' ? String(v[1] ?? '') : String(v[0] ?? '');
  return v == null ? '' : String(v);
};
export const sortKey = (c, v) => {
  if (Array.isArray(v)) { if (c.kind === 'bar') return Number(v[0]) || 0; [v] = v; }
  if (v == null) return null;
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  if (!s || s === '—' || s === '-') return null;
  if (/^today\b/i.test(s)) return 0;
  const d = s.match(/^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?: (\d{4}))?/);
  if (d) return Date.UTC(Number(d[3] || new Date().getFullYear()), MON[d[2]], Number(d[1])) / 864e5;
  const m = s.match(/^([+−-])?\s?₹?\s?(\d[\d,]*(?:\.\d+)?)\s?(Cr|L|K)?(?![\w/])/);
  if (m) {
    const n = parseFloat(m[2].replace(/,/g, '')) * (m[3] === 'Cr' ? 1e7 : m[3] === 'L' ? 1e5 : m[3] === 'K' ? 1e3 : 1);
    return m[1] === '−' || m[1] === '-' ? -n : n;
  }
  return s.toLowerCase();
};
const cmp = (a, b) => {
  if (a === b) return 0; if (a == null) return 1; if (b == null) return -1;
  if (typeof a === typeof b) return a < b ? -1 : 1;
  return typeof a === 'number' ? -1 : 1;
};
const isNumish = (s) => /^([+−-])?\s?₹?\s?\d/.test(s) || /^\d{1,2} [A-Z][a-z]{2}/.test(s) || s === '—';
const TONE = { bad: 'bad-t', good: 'good-t', warn: 'warn-t' };

export function Cell({ c, r }) {
  if (c.render) return c.render(r);
  const v = r[c.k];
  const sub = c.sub && r[c.sub] ? <small>{r[c.sub]}</small> : null;
  if (c.kind === 'tag' && Array.isArray(v)) {
    const tg = <span className={`tag ${statusTone(v[0], v[1])}`}>{v[0]}</span>;
    return sub ? <span className="cell2">{tg}{sub}</span> : tg;
  }
  if (c.kind === 'bar' && Array.isArray(v)) {
    const p = Math.max(0, Math.min(100, Number(v[0]) || 0));
    return <span className="cbar"><span className={`bar ${p >= 100 ? 'ok' : ''}`}><i style={{ width: `${p}%` }} /></span><small>{v[1]}</small></span>;
  }
  const t = r[`${c.k}Tone`];
  // a long description: one line, a click opens it in full
  if (c.clamp) {
    const cl = <Clamp text={v} bold={c.clamp === 'b'} className={TONE[t] || ''} />;
    return sub ? <span className="cell2">{cl}{sub}</span> : cl;
  }
  const main = c.kind === 'code' ? <span className="code">{v}</span> : t ? <span className={TONE[t] || ''}>{v}</span> : v;
  return sub ? <span className="cell2">{main}{sub}</span> : main;
}

function Menu({ icon, label: text, on, open, toggle, children }) {
  return (
    <span className="tmenu">
      <button type="button" className={`btn sm ${on ? 'on' : ''}`} onClick={toggle}>{icon && <Icon name={icon} size={14} />}{text}</button>
      {open && (<><div className="tmenu-scrim" onClick={toggle} /><div className="menu tmenu-pop">{children}</div></>)}
    </span>
  );
}

export default function DataTable({ cols, rows: all0 = [], tools, filters, empty, minw, init = {}, visual, onState, pick, groupBy, totalsOnly, totals, dense, skipFilters = [] }) {
  const ro = useRo();
  const all = useMemo(() => (ro ? all0.map((r) => ({ ...r, onClick: undefined })) : all0), [ro, all0]);
  const [q, setQ] = useState(init.q || '');
  const [flt, setFlt] = useState(init.flt || {});
  const [sort, setSort] = useState(init.sort || null);
  const [hidden, setHidden] = useState(init.hidden || []);
  const [group0, setGroup] = useState(init.group || '');
  // a page may set the grouping itself (a report's Consolidated view); otherwise it is the table's own Group menu
  const group = groupBy !== undefined ? groupBy : group0;
  const [menu, setMenu] = useState('');
  const [more, setMore] = useState(false);
  const [copied, setCopied] = useState('');
  const showTools = tools ?? all.length > 5;
  const shown = cols.filter((c) => !hidden.includes(c.k));
  const dataCols = cols.filter((c) => !c.render && c.label);
  const distinct = (c) => new Set(all.map((r) => label(c, r[c.k])).filter(Boolean)).size;

  const fcols = useMemo(() => (!showTools ? [] : filters
    ? filters.map((k) => cols.find((c) => c.k === k)).filter((c) => c && distinct(c) >= 2)
    : dataCols.filter((c) => {
      if (c.kind === 'bar' || c.kind === 'code' || c.filter === false || skipFilters.includes(c.k)) return false;
      const vals = [...new Set(all.map((r) => label(c, r[c.k])).filter(Boolean))];
      if (vals.length < 2 || vals.length > 8 || vals.length >= all.length) return false;
      return c.kind === 'tag' || vals.every((v) => !isNumish(v) && v.length < 36);
    }).slice(0, 3)), [all, cols, showTools]); // eslint-disable-line react-hooks/exhaustive-deps

  const hay = (r) => dataCols.map((c) => `${label(c, r[c.k])} ${c.sub && r[c.sub] ? r[c.sub] : ''}`).join(' ').toLowerCase();
  const pass = (r, skip) => {
    if (pick && !hay(r).includes(String(pick).toLowerCase())) return false;
    if (q && !hay(r).includes(q.toLowerCase())) return false;
    return Object.entries(flt).every(([k, v]) => k === skip || !v || label(cols.find((c) => c.k === k) || {}, r[k]) === v);
  };
  useEffect(() => { if (onState) onState({ q, flt, sort, hidden, group }); }, // eslint-disable-line react-hooks/exhaustive-deps
    [q, JSON.stringify(flt), JSON.stringify(sort), hidden.join('|'), group]);
  let rows = all.filter((r) => pass(r));
  if (sort) {
    const sc = cols.find((c) => c.k === sort.k);
    if (sc) {
      rows = rows.slice().sort((a, b) => cmp(a[`_s_${sc.k}`] ?? sortKey(sc, a[sc.k]), b[`_s_${sc.k}`] ?? sortKey(sc, b[sc.k]))
        * (sort.dir === 'desc' ? -1 : 1));
    }
  }
  const nf = Object.values(flt).filter(Boolean).length + (q ? 1 : 0);
  const GROW = 20;
  const cut = showTools && !group && !more && rows.length > GROW + 5;
  const visible = cut ? rows.slice(0, GROW) : rows;
  const canSort = all.length > 1;
  const sortBy = (k) => setSort(sort && sort.k === k ? (sort.dir === 'asc' ? { k, dir: 'desc' } : null) : { k, dir: 'asc' });
  const clear = () => { setQ(''); setFlt({}); };
  const anyGo = rows.some((r) => r.onClick);
  const gcols = !showTools ? [] : dataCols.filter((c) => c.kind !== 'bar' && c.al !== 'r' && distinct(c) >= 2 && distinct(c) < all.length);
  const total = (c, rs) => {
    if (c.al !== 'r' || c.render || c.nosum || /rate|paid|price|share|%/i.test(c.label)) return '';
    const vs = rs.map((r) => label(c, r[c.k])).filter((v) => v && v !== '—');
    if (!vs.length) return '';
    if (vs.every((v) => /^[−-]?₹/.test(v))) return money(vs.reduce((a, v) => a + (Number(sortKey(c, v)) || 0), 0));
    const units = new Set();
    const ok = vs.every((v) => { const m = v.match(/^[+−-]?\s?(\d[\d,]*(?:\.\d+)?)\s?([a-z]*)$/i); if (!m) return false; units.add(m[2]); return true; });
    if (!ok || units.size !== 1 || /^(day|days|%)$/.test([...units][0])) return '';
    const n = vs.reduce((a, v) => a + (Number(sortKey(c, v)) || 0), 0);
    return `${(Math.round(n * 1000) / 1000).toLocaleString('en-IN')}${[...units][0] ? ` ${[...units][0]}` : ''}`;
  };
  const csv = () => {
    const cell = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const cs = shown.filter((c) => !c.render && c.label);
    return [cs.map((c) => cell(c.label)).join(',')]
      .concat(rows.map((r) => cs.map((c) => cell(label(c, r[c.k]))).join(','))).join('\n');
  };
  const copy = async () => {
    setMenu('');
    try { await navigator.clipboard.writeText(csv()); setCopied(`Copied ${rows.length} rows — paste into a spreadsheet`); setTimeout(() => setCopied(''), 3500); }
    catch { setCopied('blocked'); }
  };
  const toggle = (m) => () => setMenu(menu === m ? '' : m);
  const tr = (r, i, k = '') => (
    <tr key={`${r._key ?? i}${k}`} className={r.onClick ? 'go' : ''} onClick={r.onClick} tabIndex={r.onClick ? 0 : undefined}
      onKeyDown={r.onClick ? (e) => { if (e.key === 'Enter') r.onClick(); } : undefined}>
      {shown.map((c, j) => <td key={j} className={`${c.al === 'r' ? 'r' : ''}${c.clamp ? ' clamp-td' : ''}`.trim() || undefined} data-l={c.label}><Cell c={c} r={r} /></td>)}
      {anyGo && <td className="chev">{r.onClick ? '›' : ''}</td>}
    </tr>
  );
  const body = () => {
    if (!rows.length) {
      return (
        <tr><td colSpan={shown.length + (anyGo ? 1 : 0)} className="t-empty">
          {all.length && nf ? <span>No rows match. <button type="button" className="btn link" onClick={clear}>Clear the search and filters</button></span> : empty || 'Nothing here.'}
        </td></tr>
      );
    }
    if (!group) {
      const lines = visible.map((r, i) => tr(r, i));
      // a report ends on its totals, the way a ledger does: every column that can be added up, over all the rows found
      if (totals && rows.length > 1 && shown.some((c) => total(c, rows))) {
        lines.push(
          <tr key="g:total" className="grp tot">
            {shown.map((c, j) => <td key={j} className={c.al === 'r' ? 'r' : ''}>{j === 0 ? <b>{`Total · ${rows.length} rows`}</b> : total(c, rows)}</td>)}
            {anyGo && <td className="chev" />}
          </tr>,
        );
      }
      return lines;
    }
    const gc = cols.find((c) => c.k === group);
    const order = []; const by = {};
    rows.forEach((r) => { const k = label(gc, r[group]) || '—'; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(r); });
    if (!sort) order.sort();
    const out = [];
    order.forEach((k) => {
      out.push(
        <tr key={`g:${k}`} className="grp">
          {shown.map((c, j) => <td key={j} className={c.al === 'r' ? 'r' : ''}>{j === 0 ? <span className="cell2"><b>{k}</b><small>{by[k].length} {by[k].length === 1 ? 'row' : 'rows'}</small></span> : total(c, by[k])}</td>)}
          {anyGo && <td className="chev" />}
        </tr>,
      );
      if (!totalsOnly) by[k].forEach((r, i) => out.push(tr(r, i, `:${k}`)));
    });
    out.push(
      <tr key="g:total" className="grp tot">
        {shown.map((c, j) => <td key={j} className={c.al === 'r' ? 'r' : ''}>{j === 0 ? <b>Total</b> : total(c, rows)}</td>)}
        {anyGo && <td className="chev" />}
      </tr>,
    );
    return out;
  };

  // visual filters: one small bar chart per filter field, bars set the filter
  const vcols = visual && showTools ? fcols.slice(0, 3) : [];
  const vf = vcols.length ? (
    <div className="vf">
      {vcols.map((c) => {
        const counts = {};
        all.filter((r) => pass(r, c.k)).forEach((r) => { const v = label(c, r[c.k]) || '—'; counts[v] = (counts[v] || 0) + 1; });
        const ks = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).slice(0, 6);
        const max = Math.max(1, ...ks.map((k) => counts[k]));
        return (
          <div key={c.k} className="vf-c"><span className="lbl">{`By ${c.label.toLowerCase()}`}</span>
            {ks.map((k) => {
              const on = flt[c.k] === k; const dim = flt[c.k] && !on;
              return (
                <button key={k} type="button" className={`vf-b ${on ? 'on ' : ''}${dim ? 'dim' : ''}`} aria-pressed={on ? 'true' : 'false'}
                  title={on ? 'Click again to show all' : `Show only ${k}`} onClick={() => setFlt({ ...flt, [c.k]: on ? '' : k })}>
                  <span className="vf-l">{k}</span><span className="vf-t"><i style={{ width: `${(counts[k] / max) * 100}%` }} /></span><span className="vf-n">{counts[k]}</span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  ) : null;

  return (
    <div className="st">
      {vf}
      {showTools && (
        <div className="tb">
          <label className="tb-s"><Icon name="search" size={15} />
            <input type="search" value={q} placeholder={`Search ${all.length} rows`} aria-label="Search this table" onChange={(e) => setQ(e.target.value)} />
          </label>
          {fcols.map((c) => {
            const vals = [...new Set(all.map((r) => label(c, r[c.k])).filter(Boolean))].sort();
            return (
              <select key={c.k} className={`inp tb-f ${flt[c.k] ? 'set' : ''}`} aria-label={`Filter by ${c.label}`}
                value={flt[c.k] || ''} onChange={(e) => setFlt({ ...flt, [c.k]: e.target.value })}>
                <option value="">{c.label}: all</option>
                {vals.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            );
          })}
          {nf > 0 && <button type="button" className="btn link" onClick={clear}>Clear {nf === 1 ? 'filter' : `${nf} filters`}</button>}
          <span className="sp" />
          <span className="tb-n">{rows.length === all.length ? `${all.length} ${all.length === 1 ? 'row' : 'rows'}` : `${rows.length} of ${all.length}`}</span>
          {canSort && (
            <Menu icon="sort" label={sort ? `${cols.find((c) => c.k === sort.k)?.label}${sort.dir === 'asc' ? ' ↑' : ' ↓'}` : 'Sort'}
              on={!!sort} open={menu === 'sort'} toggle={toggle('sort')}>
              <div className="who"><b>Sort by</b>Or click a column heading</div>
              {dataCols.map((c) => (
                <div key={c.k} className="tmenu-row">
                  <span>{c.label}</span>
                  <button type="button" className={`btn sm ${sort?.k === c.k && sort.dir === 'asc' ? 'on' : ''}`} onClick={() => { setSort({ k: c.k, dir: 'asc' }); setMenu(''); }}>↑ {c.al === 'r' ? 'Low' : 'A'}</button>
                  <button type="button" className={`btn sm ${sort?.k === c.k && sort.dir === 'desc' ? 'on' : ''}`} onClick={() => { setSort({ k: c.k, dir: 'desc' }); setMenu(''); }}>↓ {c.al === 'r' ? 'High' : 'Z'}</button>
                </div>
              ))}
              {sort && <button type="button" onClick={() => { setSort(null); setMenu(''); }}>Back to the standard order</button>}
            </Menu>
          )}
          {gcols.length > 0 && groupBy === undefined && (
            <Menu icon="list" label={group ? `By ${cols.find((c) => c.k === group)?.label}` : 'Group'} on={!!group} open={menu === 'grp'} toggle={toggle('grp')}>
              <div className="who"><b>Group rows by</b>Each group shows its count and totals</div>
              {gcols.map((c) => <button key={c.k} type="button" className={group === c.k ? 'on' : ''} onClick={() => { setGroup(c.k); setMenu(''); }}>{c.label}</button>)}
              {group && <button type="button" onClick={() => { setGroup(''); setMenu(''); }}>No grouping</button>}
            </Menu>
          )}
          <Menu icon="cols" label="Columns" on={hidden.length > 0} open={menu === 'cols'} toggle={toggle('cols')}>
            <div className="who"><b>Show columns</b>{hidden.length ? `${hidden.length} hidden` : 'All shown'}</div>
            {cols.filter((c) => c.label).map((c) => {
              const on = !hidden.includes(c.k);
              return (
                <label key={c.k} className="tmenu-check">
                  <input type="checkbox" checked={on} disabled={on && shown.length <= 1}
                    onChange={() => setHidden(on ? [...hidden, c.k] : hidden.filter((x) => x !== c.k))} />
                  <span>{c.label}</span>
                </label>
              );
            })}
          </Menu>
          <button type="button" className="btn sm" onClick={copy} title="Copy the rows you see, as CSV"><Icon name="copy" size={14} />Copy</button>
        </div>
      )}
      {copied && copied !== 'blocked' && <div className="tb-ok">{copied}</div>}
      {copied === 'blocked' && <textarea className="inp tb-csv" readOnly rows={5} value={csv()} onFocus={(e) => e.target.select()} />}
      <div className="tw">
        <table className={`t${dense ? ' erp' : ''}`} style={minw ? { minWidth: minw } : undefined}>
          <thead>
            <tr>
              {shown.map((c, i) => {
                const sortable = canSort && !c.render && c.label;
                const on = sort && sort.k === c.k;
                return (
                  <th key={i} className={c.al === 'r' ? 'r' : ''} style={c.w || /^Item( name)?$/.test(c.label || '') ? { minWidth: c.w || 200 } : undefined} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {sortable ? <button type="button" className={`th-b ${on ? 'on' : ''}`} onClick={() => sortBy(c.k)} title="Sort">{c.label}<span className="th-i">{on ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}</span></button> : c.label}
                  </th>
                );
              })}
              {anyGo && <th className="chev-h" aria-label="Opens" />}
            </tr>
          </thead>
          <tbody>{body()}</tbody>
        </table>
        {cut && (
          <div className="grow"><button type="button" className="btn sm" onClick={() => setMore(true)}>Show all {rows.length} rows</button><span className="muted">Showing the first {GROW}</span></div>
        )}
      </div>
    </div>
  );
}
