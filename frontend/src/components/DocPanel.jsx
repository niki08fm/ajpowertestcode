import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi, Loading, ErrorNote } from './ui';
import { Sheet, Btn, Tag } from './proto';
import { D, inr, num } from '../lib/fmt';

/**
 * A document read in a side panel, on the screen you are on (28 Nov 2026).
 *
 * A PRN, purchase order, challan or goods receipt opened from a report or a
 * list opens here instead of taking you away: its facts, its lines, and the
 * documents linked to it stacked underneath (a PRN: challans, goods
 * receipts, orders). A linked one opens in the same panel, with Back to the
 * one before. "Open full page" goes to the document's own page.
 *
 *   openDoc('/indents/12')   from anywhere; returns false for a path that is
 *                            not one of these documents, so the caller can
 *                            navigate instead
 *   <DocHost />              rendered once, in the shell
 */
const KINDS = [[/^\/indents\/(\d+)$/, 'prn'], [/^\/purchase-orders\/(\d+)$/, 'po'], [/^\/challans\/(\d+)$/, 'dc'], [/^\/grns\/(\d+)$/, 'grn']];
export const docOf = (path) => {
  for (const [re, type] of KINDS) { const m = re.exec(String(path || '')); if (m) return { type, id: Number(m[1]) }; }
  return null;
};
export function openDoc(path) {
  if (!docOf(path)) return false;
  window.dispatchEvent(new CustomEvent('ajp:doc', { detail: path }));
  return true;
}

export function DocHost() {
  const [stack, setStack] = useState([]);
  useEffect(() => {
    const on = (e) => setStack([e.detail]);
    window.addEventListener('ajp:doc', on);
    return () => window.removeEventListener('ajp:doc', on);
  }, []);
  if (!stack.length) return null;
  const path = stack[stack.length - 1];
  return <DocSheet key={path} path={path} back={stack.length > 1 ? () => setStack(stack.slice(0, -1)) : null}
    go={(p) => setStack([...stack, p])} onClose={() => setStack([])} />;
}

const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? D(v, true) : v);
const cell = (c, v) => (v == null ? '—' : c.money ? inr(v) : typeof v === 'number' ? (Math.abs(v) < 0.0005 ? '—' : num(v)) : v);

function DocSheet({ path, back, go, onClose }) {
  const nav = useNavigate();
  const d = docOf(path);
  const r = useApi(`/docs/${d.type}/${d.id}`, [path]);
  const x = r.data;
  return (
    <Sheet wide onClose={onClose}
      pre={<span className="dp-pre">{back ? <button type="button" className="dp-back" onClick={back}>← Back</button> : null}<span className="tag">{x?.head.kind || 'Document'}</span></span>}
      title={x?.head.docNo || '…'} sub={x ? D(x.head.date, true) : ''}
      foot={x ? <><span className="sp" /><Btn onClick={() => { onClose(); nav(x.full); }}>Open full page</Btn></> : null}>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !x ? <Loading what="the document" /> : (
        <div className="dp">
          <div className="gap"><Tag tone={x.head.status[1]}>{x.head.status[0]}</Tag></div>
          <dl className="dp-facts">{x.facts.map(([k, v, s]) => (
            <div key={k}><dt>{k}</dt><dd>{s === 'money' ? inr(v) : day(v)}{s && s !== 'money' ? <small className={s === 'late' ? 'bad-t' : 'muted'}>{` · ${day(s)}`}</small> : null}</dd></div>
          ))}</dl>
          <div className="tw"><table className="t erp dp-lines"><thead><tr>{x.cols.map((c) => <th key={c.k} className={c.al === 'r' ? 'r' : ''}>{c.label}</th>)}</tr></thead>
            <tbody>{x.rows.map((row, i) => (
              <tr key={i}>{x.cols.map((c) => (c.k === 'item'
                ? <td key={c.k}><b>{row.item}</b><small className="muted" style={{ display: 'block' }}>{row.sub}</small></td>
                : <td key={c.k} className={`r mono${c.k === 'pend' && row.pend > 0 ? ' warn-t' : c.k === 'left' && row.left > 0 ? ' warn-t' : ''}`}>{cell(c, row[c.k])}</td>))}</tr>
            ))}</tbody></table></div>
          {x.linked.map((g) => (
            <section key={g.label} className="dp-link">
              <h3>{g.label}<span className="n">{g.rows.length}</span></h3>
              {g.rows.length ? (
                <ul>{g.rows.map((l) => (
                  <li key={l.id}><button type="button" onClick={() => go(l.path)}>
                    <span className="dp-l-no">{l.docNo}<small>{D(l.date, true)}</small></span>
                    <span className="dp-l-sub">{l.sub}</span>
                    {l.qty != null ? <span className="dp-l-q mono">{num(l.qty)}</span> : <span />}
                    <Tag tone={l.status[1]}>{l.status[0]}</Tag><span className="dp-l-go" aria-hidden="true">›</span>
                  </button></li>
                ))}</ul>
              ) : <p className="muted dp-none">{`No ${g.label.toLowerCase()} yet.`}</p>}
            </section>
          ))}
        </div>
      )}
    </Sheet>
  );
}
