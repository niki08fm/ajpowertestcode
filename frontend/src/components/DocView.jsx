import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import { num } from '../lib/fmt';
import '../docView.css';

/*
 * One way to read a document that may run to hundreds of items (24 Dec 2026).
 *
 *   <Workbench list={<DocList …/>} open={…}> <Doc …/> </Workbench>
 *
 * The documents are on the left; the one you pick opens beside them. Its head
 * and its tabs stay where they are, and only the list under them scrolls, in
 * its own area, with the column names held on top. Nothing is drawn in a box
 * of its own: one surface, lines between things. An item opens under itself.
 * On a phone the list is one screen and the document the next.
 */
export function Workbench({ list, open, children }) {
  return <div className={`dv${list ? '' : ' solo'}${open ? ' open' : ''}`}>{list}{children}</div>;
}

/** Too narrow for the list and the document side by side. */
export function useNarrow() {
  const q = '(max-width: 860px)';
  const [m, setM] = useState(() => !!window.matchMedia?.(q).matches);
  useEffect(() => { const mq = window.matchMedia?.(q); if (!mq) return undefined; const on = () => setM(mq.matches); mq.addEventListener('change', on); return () => mq.removeEventListener('change', on); }, []);
  return m;
}

/** Papers and downloads behind one symbol. items [[label, onClick]] */
export function IconMenu({ items, label, icon = 'download' }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <span className="dv-fw" ref={box}>
      <button type="button" className="dv-ib" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen(!open)}><Icon name={icon} size={18} /></button>
      {open ? <div className="dv-pop dv-menu" role="menu">{items.map((it) => <button key={it[0]} type="button" role="menuitem" onClick={() => { setOpen(false); it[1](); }}>{it[0]}</button>)}</div> : null}
    </span>
  );
}

const wordsOf = (s) => String(s || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

/* ------------------------------------------------------------ search and the one filter */
/**
 * The filter symbol. `sets` are single-choice lists:
 *   [{ k, label, value, options: [[value, label, count]], set }]   the first option means "all"
 */
export function FilterButton({ sets, label = 'Filter' }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  const live = sets.filter((s) => s.options.length > 1);
  if (!live.length) return null;
  const on = live.filter((s) => s.value !== s.options[0][0]).length;
  return (
    <span className="dv-fw" ref={box}>
      <button type="button" className={`dv-ib${on ? ' on' : ''}`} aria-label={on ? `${label}, ${on} on` : label} title={label} aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen(!open)}><Icon name="filter" size={17} /></button>
      {open ? (
        <div className="dv-pop">
          {live.map((s) => (
            <fieldset key={s.k}><legend>{s.label}</legend>
              <div className="opts">{s.options.map(([v, l, n]) => (
                <label key={v} className={s.value === v ? 'on' : ''}>
                  <input type="radio" name={`dvf-${s.k}`} checked={s.value === v} onChange={() => s.set(v)} /><span>{l}</span>{n != null ? <em>{num(n)}</em> : null}
                </label>))}</div>
            </fieldset>))}
          {on ? <button type="button" className="dv-clear" onClick={() => { live.forEach((s) => s.set(s.options[0][0])); setOpen(false); }}>Clear the filter</button> : null}
        </div>
      ) : null}
    </span>
  );
}

export const Search = ({ value, set, ph }) => (
  <label className="dv-s"><Icon name="search" size={16} />
    <input type="search" value={value} placeholder={ph} aria-label={ph} onChange={(e) => set(e.target.value)} /></label>
);

/* ------------------------------------------------------------ the documents, on the left */
const FEW = 20;
/**
 * groups: [{ k, label, rows: [{ id, title, sub, right, note, tone, pct }] }]
 * A row: who it is with, its number, and the one thing worth knowing now.
 */
export function DocList({ groups, sel, onPick, find, setFind, ph, filters, tools, empty }) {
  const [all, setAll] = useState({});
  const cur = useRef(null);
  useEffect(() => { cur.current?.scrollIntoView?.({ block: 'nearest' }); }, [sel]);
  const live = groups.filter((g) => g.rows.length);
  return (
    <aside className="dv-list" aria-label="Documents">
      <div className="dv-lh"><Search value={find} set={setFind} ph={ph} />{filters}{tools}</div>
      <div className="dv-ls">
        {live.map((g) => {
          const at = g.rows.findIndex((x) => x.id === sel);
          const n = all[g.k] || find ? g.rows.length : Math.max(FEW, at + 1);
          return (
            <section key={g.k}>
              <h2>{g.label}<em>{num(g.rows.length)}</em></h2>
              {g.rows.slice(0, n).map((x) => (
                <button key={x.id} type="button" ref={x.id === sel ? cur : null} className={`dv-li${x.id === sel ? ' on' : ''}`} aria-current={x.id === sel ? 'true' : undefined} onClick={() => onPick(x.id)}>
                  <span className="a"><b>{x.title}</b>{x.right ? <span>{x.right}</span> : null}</span>
                  <span className="b"><span>{x.sub}</span>{x.note ? <em className={x.tone || ''}>{x.note}</em> : null}</span>
                  {x.pct > 0 && x.pct < 100 ? <i className="bar" aria-hidden="true"><i style={{ width: `${x.pct}%` }} /></i> : null}
                </button>))}
              {g.rows.length > n ? <button type="button" className="dv-older" onClick={() => setAll({ ...all, [g.k]: true })}>{`Show ${num(g.rows.length - n)} more`}</button> : null}
            </section>
          );
        })}
        {!live.length ? <div className="dv-none">{empty}</div> : null}
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------ the document */
/**
 * status [label, tone] · facts [[label, value, extra, tone]] · progress { done, of, pct, word }
 * tabs [{ k, label, n, body }]   a body fills the space under the tabs and scrolls by itself
 */
export function Doc({ title, no, status, actions, facts = [], progress, alert, tabs, tab, setTab, onBack, wide }) {
  const list = tabs.filter(Boolean);
  const cur = list.find((t) => t.k === tab) || list[0];
  const [more, setMore] = useState(false);
  return (
    <section className={`dv-doc${wide ? ' wide' : ''}`} aria-label={no}>
      <header className="dv-h">
        <div className="dv-t">
          {onBack ? <button type="button" className="dv-ib dv-back" aria-label="Back" onClick={onBack}><Icon name="arrowLeft" size={18} /></button> : null}
          <div className="who"><h1>{title}</h1><span className="no">{no}</span><span className={`dv-st ${status[1]}`}>{status[0]}</span></div>
          <div className="acts">{actions}</div>
        </div>
        <button type="button" className="dv-more" aria-expanded={more ? 'true' : 'false'} onClick={() => setMore(!more)}>{more ? 'Hide details' : 'Details'}<Icon name="chevronDown" size={14} /></button>
        <dl className={`dv-f${more ? ' show' : ''}`}>{facts.filter(Boolean).map(([k, v, x, tone]) => (
          <div key={k}><dt>{k}</dt><dd>{v}{x ? <small className={tone || ''}>{x}</small> : null}</dd></div>))}</dl>
        {alert ? <p className={`dv-al ${alert[1] || ''}`}>{alert[0]}</p> : null}
        {progress ? (
          <div className="dv-pr"><span className="bar" role="img" aria-label={`${progress.pct}%`}><i className={progress.pct >= 100 ? 'ok' : progress.tone || ''} style={{ width: `${progress.pct}%` }} /></span>
            <span><b>{num(progress.done)}</b>{` of ${num(progress.of)} ${progress.word}`}</span></div>
        ) : null}
      </header>
      {list.length > 1 || cur.tools ? (
        <div className="dv-tabs">
          <div role="tablist">{list.map((t) => (
            <button key={t.k} type="button" role="tab" aria-selected={cur.k === t.k ? 'true' : 'false'} onClick={() => setTab(t.k)}>{t.label}{t.n != null ? <em>{num(t.n)}</em> : null}</button>))}</div>
          {cur.tools ? <div className="tl">{cur.tools}</div> : null}
        </div>
      ) : null}
      <div className="dv-b" role="tabpanel" key={cur.k}>{cur.body}</div>
    </section>
  );
}

/* ------------------------------------------------------------ the items */
/**
 * The items of a document: find, filter, and which one is open.
 * rows [{ key, name, code, make, cat, place, uom, full, got, amount }]
 */
export function useLines(rows, words) {
  const [find, setFind] = useState('');
  const [show, setShow] = useState('all');
  const [cat, setCat] = useState('');
  const [place, setPlace] = useState('');
  const state = (x) => (x.got >= x.full - 0.0005 ? 'done' : x.got > 0.0005 ? 'part' : 'none');
  const F = { all: () => true, left: (x) => state(x) !== 'done', part: (x) => state(x) === 'part', done: (x) => state(x) === 'done' };
  const w = wordsOf(find);
  const shown = useMemo(() => rows.filter((x) => F[show](x) && (!cat || x.cat === cat) && (!place || x.place === place)
    && w.every((t) => `${x.name} ${x.code} ${x.make || ''}`.toLowerCase().includes(t))), [rows, find, show, cat, place]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = (k) => { const m = new Map(); rows.forEach((x) => x[k] && m.set(x[k], (m.get(x[k]) || 0) + 1)); return [...m].sort((a, b) => a[0].localeCompare(b[0])); };
  const sets = [
    { k: 'show', label: 'Show', value: show, set: setShow, options: words ? [['all', 'All items', rows.length], ['left', words.left, rows.filter(F.left).length], ['part', words.part, rows.filter(F.part).length], ['done', words.done, rows.filter(F.done).length]] : [] },
    { k: 'place', label: 'Delivers to', value: place, set: setPlace, options: ((c) => (c.length > 1 ? [['', 'Every location', rows.length], ...c.map(([v, n]) => [v, v, n])] : []))(count('place')) },
    { k: 'cat', label: 'Category', value: cat, set: setCat, options: ((c) => (c.length > 1 ? [['', 'Every category', rows.length], ...c.map(([v, n]) => [v, v, n])] : []))(count('cat')) },
  ];
  const tools = <><Search value={find} set={setFind} ph={rows.length > 1 ? `Find in ${num(rows.length)} items` : 'Find an item'} /><FilterButton sets={sets} label="Filter items" /></>;
  return { shown, total: rows.length, tools, setPlace, clear: () => { setFind(''); setShow('all'); setCat(''); setPlace(''); }, narrowed: shown.length !== rows.length };
}

const Row = memo(function Row({ x, n, open, flip, detail, plain }) {
  const left = Math.max(0, x.full - x.got); const done = left <= 0.0005; const pc = x.full ? Math.min(100, (x.got / x.full) * 100) : 0;
  return (
    <div className={`ln${open ? ' open' : ''}`} data-n={n}>
      <button type="button" className="ln-r" aria-expanded={open ? 'true' : 'false'} onClick={() => flip(x.key)}>
        <span className="it"><b>{x.name}</b><small>{x.code}{x.make && x.make !== 'GENERAL' ? <span className="m">{` · ${x.make}`}</span> : null}{x.sub ? ` · ${x.sub}` : ''}</small></span>
        <span className="mk">{x.make ? <span>{x.make}</span> : null}</span>
        <span className="q">{num(x.full)}<small>{x.uom}</small></span>
        {plain ? null : (<>
          <span className={`g${x.got > 0.0005 ? '' : ' zero'}`}>{num(x.got)}{!done && x.got > 0.0005 ? <i className="bar" aria-hidden="true"><i style={{ width: `${pc}%` }} /></i> : null}</span>
          <span className={`l${done ? ' ok' : ''}`}>{done ? <><Icon name="check" size={15} /><span className="vh">Complete</span></> : num(left)}</span></>)}
        <Icon name="chevronDown" size={15} />
      </button>
      {open ? <div className="ln-d">{detail(x)}</div> : null}
    </div>
  );
});

/** heads: [ordered, received, left] — only the rows scroll; the column names and the category you are in stay on top. */
export function Lines({ ctl, heads, detail, foot, plain }) {
  const box = useRef(null);
  const [open, setOpen] = useState(null);
  const [seen, setSeen] = useState([0, 0]);
  const flip = useCallback((k) => setOpen((o) => (o === k ? null : k)), []);
  const det = useRef(detail); det.current = detail;
  const drawDetail = useCallback((x) => det.current(x), []);
  const { shown } = ctl;
  const groups = useMemo(() => {
    const m = new Map(); shown.forEach((x) => { const c = x.cat || 'Other'; if (!m.has(c)) m.set(c, []); m.get(c).push(x); });
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [shown]);
  const tell = useCallback(() => {
    const el = box.current; if (!el) return;
    const rows = el.querySelectorAll('[data-n]'); if (!rows.length) { setSeen([0, 0]); return; }
    const r = el.getBoundingClientRect(); const top = r.top + 76; const end = r.bottom;
    const first = (test) => { let a = 0; let b = rows.length; while (a < b) { const m = (a + b) >> 1; if (test(rows[m].getBoundingClientRect())) b = m; else a = m + 1; } return a; };
    const a = first((q) => q.bottom > top); const z = first((q) => q.top >= end - 12);
    setSeen((s) => (s[0] === a + 1 && s[1] === z ? s : [a + 1, z]));
  }, []);
  useLayoutEffect(() => { if (box.current) box.current.scrollTop = 0; tell(); }, [shown, tell]);
  useEffect(() => { window.addEventListener('resize', tell); return () => window.removeEventListener('resize', tell); }, [tell]);
  const wait = useRef(0);
  const onScroll = () => { if (!wait.current) wait.current = requestAnimationFrame(() => { wait.current = 0; tell(); }); };
  let n = -1;
  return (
    <>
      <div className={`lns${plain ? ' plain' : ''}`} ref={box} onScroll={onScroll} tabIndex={0} role="region" aria-label="Items">
        <div className="ln-h" aria-hidden="true"><span>Item</span><span className="mk">Make</span><span>{heads[0]}</span>{plain ? null : <><span>{heads[1]}</span><span>{heads[2]}</span></>}<span /></div>
        {groups.map(([c, xs]) => (
          <section key={c}>
            {groups.length > 1 ? <h3>{c}<em>{num(xs.length)}</em></h3> : null}
            {xs.map((x) => { n += 1; return <Row key={x.key} x={x} n={n} open={open === x.key} flip={flip} detail={drawDetail} plain={plain} />; })}
          </section>))}
        {!shown.length ? <div className="dv-none">No item matches.<button type="button" onClick={ctl.clear}>Show all items</button></div> : null}
      </div>
      <footer className="dv-ft"><span>{shown.length ? `${num(seen[0])}–${num(seen[1])} of ${num(shown.length)}${ctl.narrowed ? ` · ${num(ctl.total)} in all` : ''}` : ''}</span><span>{foot}</span></footer>
    </>
  );
}

/** What is known about one item, under it: small facts, then where it came from. rows [[when, no, who, qty, go]] */
export function LineDetail({ facts = [], title, rows, none }) {
  return (
    <>
      {facts.length ? <dl>{facts.filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
      <div className="src">{rows.length ? <><h4>{title}</h4>{rows.map((r) => (
        <button key={r[1] + r[0]} type="button" disabled={!r[4]} onClick={r[4]}><span>{r[0]}</span><b>{r[1]}</b><span className="w">{r[2]}</span><span className="n">{r[3]}</span></button>))}</> : <p>{none}</p>}</div>
    </>
  );
}

/** A plain list of linked documents. rows [{ id, a, b, c, right, note, pct, go }] */
export function Linked({ rows }) {
  return (
    <div className="dv-lk">{rows.map((r) => (
      <button key={r.id} type="button" disabled={!r.go} onClick={r.go}>
        <span className="t"><b>{r.a}</b><small>{r.b}</small></span>
        {r.pct != null ? <span className="p"><i className="bar"><i className={r.pct >= 100 ? 'ok' : ''} style={{ width: `${r.pct}%` }} /></i></span> : <span className="p" />}
        <span className="e">{r.right}<small>{r.note}</small></span>{r.go ? <Icon name="chevronRight" size={16} /> : <span />}
      </button>))}</div>
  );
}

/** What happened, newest on top. rows [{ at, title, sub, by, note, tone, go }] */
export function Story({ rows }) {
  return (
    <ol className="dv-hs">{rows.map((r, i) => (
      <li key={i} className={r.tone || ''}><i aria-hidden="true" />
        <div><b>{r.title}</b>{r.sub ? <span>{r.go ? <button type="button" onClick={r.go}>{r.sub}</button> : r.sub}</span> : null}{r.note ? <q>{r.note}</q> : null}</div>
        <small>{[r.at, r.by].filter(Boolean).join(' · ')}</small></li>))}</ol>
  );
}
