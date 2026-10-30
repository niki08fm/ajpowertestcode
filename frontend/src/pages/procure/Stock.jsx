import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Chips, Empty, Tag, Tiles, Avatar } from '../../components/proto';
import { Icon } from '../../components/icons';
import { num } from '../../lib/fmt';
import { plural, q, r3, wordsOf, match, SearchBox, KIND, pctTxt, names, Donut, ShareCard, whereItem } from './common';

const heat = (p) => (p <= 0.0005 ? 0 : p < 10 ? 1 : p < 25 ? 2 : p < 50 ? 3 : p < 75 ? 4 : 5);
const HEAT = ['', 'under 10%', '10–25%', '25–50%', '50–75%', '75% or more'];
const VKEY = 'ajp.stockview.proc2';

/**
 * Stock everywhere (design/prototype: SCR.StockEverywhere). What every
 * store and site holds right now, and where each item lies. Quantities
 * only; click an item for how much is where.
 */
export default function StockEverywhere() {
  const nav = useNavigate();
  const { branchId } = useApp();
  const [params] = useSearchParams();
  const r = useApi(`/procure/stock${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const [find, setFind] = useState('');
  const [cat, setCat] = useState('All');
  const [flt, setFlt] = useState(params.get('flt') || 'all');
  const [pick0, setPick] = useState(null);
  const [limit, setLimit] = useState(150);
  const [view, setView0] = useState(() => { try { return localStorage.getItem(VKEY) || (window.innerWidth < 760 ? 'cards' : 'grid'); } catch { return 'grid'; } });
  const setView = (v) => { setView0(v); try { localStorage.setItem(VKEY, v); } catch { /* only a convenience */ } };
  const head = <PageHead title="Stock everywhere" sub="What every store and site holds right now, and where each item lies. Click an item for how much is where." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the stock" /></div></>;
  const d = r.data;
  const kindOf = new Map(d.places.map((p) => [p.id, p.kind]));
  const items = d.items.map((it) => {
    const qAt = new Map(it.at.map((a) => [a.placeId, a.q]));
    const store = it.at.filter((a) => kindOf.get(a.placeId) === 'store').reduce((a, x) => a + x.q, 0);
    const site = it.at.filter((a) => kindOf.get(a.placeId) === 'site').reduce((a, x) => a + x.q, 0);
    return { ...it, qAt, store: r3(store), site: r3(site), total: r3(store + site + it.road) };
  });
  const N = items.length; const nIn = items.filter((w) => w.total > 0.0005).length;
  const placeCols = d.places.map((p) => ({ key: `p${p.id}`, id: p.id, kind: p.kind, name: p.name, short: p.name, sub: p.location || (p.kind === 'store' ? 'Store' : 'Site'), n: items.filter((w) => (w.qAt.get(p.id) || 0) > 0.0005).length }));
  const held = placeCols.filter((c) => c.n > 0); const empty = placeCols.filter((c) => !c.n);
  const roadN = items.filter((w) => w.road > 0.0005).length;
  const cols = held.concat(roadN ? [{ key: 'ROAD', kind: 'road', name: 'On the road', short: plural(d.road.length, 'challan'), sub: d.road.map((x) => x.docNo).join(' · '), n: roadN }] : []);
  const qAt = (w, key) => (key === 'ROAD' ? w.road : w.qAt.get(Number(key.slice(1))) || 0);
  const pick = pick0 && cols.some((c) => c.key === pick0) ? pick0 : null; const pickCol = pick ? cols.find((c) => c.key === pick) : null;
  const words = wordsOf(find);
  const test = { all: () => true, store: (w) => w.store > 0.0005, sites: (w) => w.store < 0.0005 && w.site > 0.0005, road: (w) => w.road > 0.0005, none: (w) => w.total < 0.0005, short: (w) => w.st.k === 'short' };
  const f = test[flt] ? flt : 'all';
  const atPick = (w) => !pick || qAt(w, pick) > 0.0005;
  const list = items.filter((w) => (cat === 'All' || w.cat === cat) && test[f](w) && atPick(w) && match(words, `${w.code} ${w.name} ${w.make || ''}`))
    .sort((a, b) => (b.total > 0.0005) - (a.total > 0.0005) || (b.st.k === 'short') - (a.st.k === 'short') || String(a.name).localeCompare(String(b.name)));
  const cnt = (k) => items.filter((w) => test[k](w) && atPick(w)).length;
  const chip = (k, l) => ({ label: l, n: cnt(k), on: f === k, go: () => setFlt(k) });
  const kindsOf = (w) => { const T = w.total || 1; return [{ key: 'store', kind: 'store', name: 'In the stores', val: q(w.store, w.uom), pct: (w.store / T) * 100 }, { key: 'site', kind: 'site', name: 'At sites', val: q(w.site, w.uom), pct: (w.site / T) * 100 }, { key: 'road', kind: 'road', name: 'On the road', val: q(w.road, w.uom), pct: (w.road / T) * 100 }]; };
  const go = (w) => nav(`/procure/stock/${w.itemId}`);
  const placeCard = (c) => {
    const on = pick === c.key;
    return (
      <button key={c.key} type="button" className={`pl-card${on ? ' on' : ''}`} aria-pressed={on ? 'true' : 'false'} onClick={() => setPick(on ? null : c.key)}>
        <span className="pl-top"><span className={`pl-ic ${KIND[c.kind].cls}`} aria-hidden="true"><Icon name={KIND[c.kind].icon} size={15} /></span><span className="pl-kind">{KIND[c.kind].one}</span></span>
        <b className="pl-n">{c.name}</b><small className="pl-s" title={c.sub}>{c.sub}</small>
        <span className="pl-q"><b>{c.n}</b>{c.n === 1 ? ' item' : ' items'}<small>{`of ${N}`}</small></span>
        <span className="pl-meter" aria-hidden="true"><i className={KIND[c.kind].cls} style={{ width: `${(c.n / (N || 1)) * 100}%` }} /></span>
      </button>
    );
  };
  const grid = () => (
    <div className="hm-card"><div className="hm-wrap"><table className="hm">
      <thead><tr><th scope="col" className="hm-i">Item</th>{cols.map((c) => <th key={c.key} scope="col" className={`hm-h${pick === c.key ? ' on' : ''}`}><span className="hm-k"><i className={KIND[c.kind].cls} />{KIND[c.kind].one}</span><b>{c.short}</b></th>)}<th scope="col" className="hm-t">Everywhere</th></tr></thead>
      <tbody>{list.slice(0, limit).map((w) => (
        <tr key={w.itemId} tabIndex="0" onClick={() => go(w)} onKeyDown={(e) => { if (e.key === 'Enter') go(w); }} aria-label={`${w.name}, ${w.total > 0.0005 ? `${q(w.total, w.uom)} everywhere` : 'nothing anywhere'}. Open where it lies.`}>
          <th scope="row" className="hm-i"><b>{w.name}</b><small>{`${w.code} · ${w.uom}`}{w.st.k === 'short' ? <> · <span className="bad-t">short for open PRNs</span></> : null}</small></th>
          {cols.map((c) => { const v = qAt(w, c.key); const pc = w.total > 0.0005 ? (v / w.total) * 100 : 0; return (
            <td key={c.key} className={`hm-c h${heat(pc)}${pick === c.key ? ' on' : ''}`} title={v > 0.0005 ? `${c.name}: ${q(v, w.uom)} · ${pctTxt(pc)} of it` : `${c.name}: none`}>{v > 0.0005 ? <><b>{num(v)}</b><small>{pctTxt(pc)}</small></> : <span className="hm-0">—</span>}</td>); })}
          <td className="hm-t">{w.total > 0.0005 ? <><b>{num(w.total)}</b><small>{w.uom}</small></> : <span className="muted">nothing</span>}</td>
        </tr>
      ))}</tbody>
    </table></div>
    <div className="hm-leg"><span>Share of each item’s stock at that place</span>{[1, 2, 3, 4, 5].map((h) => <span key={h}><i className={`hm-sw h${h}`} />{HEAT[h]}</span>)}<span className="sp" /><span className="muted">Click a row for where it lies</span></div></div>
  );
  const card = (w) => {
    const short = w.st.k === 'short'; const ord = { store: 0, site: 1, road: 2 };
    const hs = d.places.filter((p) => (w.qAt.get(p.id) || 0) > 0.0005).map((p) => ({ key: `p${p.id}`, kind: p.kind, short: p.name, name: p.name, q: w.qAt.get(p.id), pct: (w.qAt.get(p.id) / w.total) * 100 }));
    if (w.road > 0.0005) hs.push({ key: 'ROAD', kind: 'road', short: 'On the road', name: 'On the road', q: w.road, pct: (w.road / w.total) * 100 });
    hs.sort((a, b) => (b.key === pick) - (a.key === pick) || ord[a.kind] - ord[b.kind] || b.q - a.q);
    const shown = hs.slice(0, 4); const more = hs.length - shown.length;
    return (
      <button key={w.itemId} type="button" className={`icard sw-card${short ? ' short' : ''}`} onClick={() => go(w)}>
        <span className="ic-top"><Avatar code={w.code} cat={w.cat} />{short ? <Tag tone="stopped">Short for open PRNs</Tag> : null}</span>
        <b className="ic-n">{w.name}</b><small className="muted">{`${w.code}${w.make ? ` · ${w.make}` : ''}`}</small>
        {w.total > 0.0005 ? (
          <>
            <span className="sw-cq"><span className="ic-q"><b>{num(w.total)}</b><small>{`${w.uom} everywhere`}</small></span><Donut small size={54} thick={8} segs={kindsOf(w)} label={`Split: ${kindsOf(w).filter((k) => k.pct > 0.0005).map((k) => `${k.name} ${pctTxt(k.pct)}`).join(', ')}`} /></span>
            <span className="sw-mini">{shown.map((h) => <span key={h.key} className={pick === h.key ? 'on' : ''} title={h.name}><i className={KIND[h.kind].cls} /><span className="nm">{h.short}</span><b>{num(h.q)}</b><small>{pctTxt(h.pct)}</small></span>)}{more > 0 ? <span className="more">{`+ ${plural(more, 'more place')}`}</span> : null}</span>
          </>
        ) : <span className="sw-nil">Nothing in any store or site</span>}
      </button>
    );
  };
  return (
    <>
      {head}
      <div className="page-body">
        <section className="pl-sec" aria-label="Places">
          <div className="pl-head"><h3>Where the stock is</h3><span className="muted">{`${nIn} of ${N} items are in stock somewhere${pick ? '' : ' · click a place to see only what it holds'}`}</span>{pick ? <button type="button" className="btn link" onClick={() => setPick(null)}>Show every place</button> : null}</div>
          <div className="pl-cards">{cols.map(placeCard)}</div>
          {empty.length ? <p className="pl-empty">{`Nothing at ${names(empty.map((p) => p.name))}.`}</p> : null}
        </section>
        <div className="st-tools">
          <SearchBox value={find} set={setFind} ph="Find an item, code or make" />
          <select className={`inp tb-f ${cat !== 'All' ? 'set' : ''}`} aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="All">Category: all</option>{d.cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <span className="sp" style={{ flex: 1 }} />
          <span className="seg" role="group" aria-label="View"><button type="button" className={view === 'grid' ? 'on' : ''} aria-pressed={view === 'grid' ? 'true' : 'false'} onClick={() => setView('grid')}>Grid</button><button type="button" className={view === 'cards' ? 'on' : ''} aria-pressed={view === 'cards' ? 'true' : 'false'} onClick={() => setView('cards')}>Cards</button></span>
        </div>
        <Chips items={[chip('all', 'All'), chip('store', 'In a store'), chip('sites', 'Only at sites'), chip('road', 'On the road'), chip('short', 'Short for open PRNs'), chip('none', 'Nothing anywhere')]} />
        {pickCol ? <div className="sw-pick"><span>{`Only what ${pickCol.kind === 'road' ? 'is on the road' : `${pickCol.name} holds`}`}</span><button type="button" className="btn link" onClick={() => setPick(null)}>Show every place</button></div> : null}
        {!list.length ? <Card><Empty title="No item matches" /></Card> : view === 'grid' ? grid() : <div className="sw-cards">{list.slice(0, limit).map(card)}</div>}
        {list.length > limit ? <div className="gap" style={{ justifyContent: 'center' }}><span className="muted">{`Showing ${limit} of ${list.length} items`}</span><button type="button" className="btn" onClick={() => setLimit(limit + 150)}>Show 150 more</button></div> : null}
      </div>
    </>
  );
}

/** One item, everywhere (design/prototype: SCR.ProcStockItem): each store, each site, what is on the road, and the total. */
export function ProcStockItem() {
  const { itemId } = useParams();
  const { branchId } = useApp();
  const r = useApi(`/procure/stock/${itemId}${branchId ? `?branchId=${branchId}` : ''}`, [itemId, branchId]);
  const head = (it) => <PageHead back={{ to: '/procure/stock', label: 'Stock everywhere' }} title={it ? it.name : 'Item'} sub={it ? `${it.code} · in ${it.uom} · where it lies right now` : ''} />;
  if (r.error) return <>{head()}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head()}<div className="page-body"><Loading what="the item" /></div></>;
  const it = r.data.item; const d = whereItem(r.data); const u = d.u;
  return (
    <>
      {head(it)}
      <div className="page-body">
        <div className="si-head"><Avatar code={it.code} cat={it.cat} size={48} /><span className="t"><small className="muted">Category</small><b style={{ fontSize: '15px' }}>{`${it.cat || '—'}${it.make ? ` · ${it.make}` : ''}`}</b></span><Tag tone={d.tag[1]}>{d.tag[0]}</Tag></div>
        <Tiles items={[
          { label: 'Everywhere', value: d.T > 0.0005 ? u(d.T) : '—', sub: d.T > 0.0005 ? `at ${plural(d.places, 'place')}${d.road > 0.0005 ? ' and on the road' : ''}` : 'nothing in any store or site' },
          { label: 'In the stores', value: u(d.store), sub: `${pctTxt(d.share(d.store))} of it · ${num(Math.max(0, r.data.row.free))} free to send` },
          { label: 'At sites', value: u(d.site), sub: `${pctTxt(d.share(d.site))} of it · on ${plural(d.held.length, 'site')}` },
          { label: 'On the road', value: d.road > 0.0005 ? u(d.road) : '—', sub: d.road > 0.0005 ? `${pctTxt(d.share(d.road))} · on ${plural(r.data.road.length, 'challan')}` : 'nothing in transit' }]} />
        <ShareCard share={d.card} />
      </div>
    </>
  );
}
