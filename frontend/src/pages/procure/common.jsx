import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi, Modal, Loading, ErrorNote } from '../../components/ui';
import { Btn, Card, Tag } from '../../components/proto';
import { Icon } from '../../components/icons';
import { D, num, todayIso } from '../../lib/fmt';

/** Shared by Procurement's screens (design/prototype: screens-proc.js). */
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
export const clean = (v) => String(v).replace(/[^0-9.]/g, '');
export const q = (n, uom) => `${num(n)}${uom ? ` ${uom}` : ''}`;
export const z = (v, uom) => (v > 0.0005 ? q(v, uom) : '—');
export const match = (words, hay) => { const h = String(hay || '').toLowerCase(); return words.every((w) => h.includes(w)); };
export const wordsOf = (s) => String(s || '').trim().toLowerCase().split(/\s+/).filter(Boolean);

export const NeedTag = ({ need }) => {
  if (!need) return null;
  const late = need < todayIso();
  return <Tag tone={late ? 'stopped' : 'neutral'}>{`${late ? 'late · ' : ''}needed ${D(need)}`}</Tag>;
};

export const SearchBox = ({ value, set, ph }) => (
  <label className="tb-s" style={{ flex: '1 1 240px', maxWidth: '420px' }}><Icon name="search" />
    <input type="search" value={value} placeholder={ph} aria-label={ph} onChange={(e) => set(e.target.value)} /></label>
);

export const Tip = ({ n, title, children }) => (
  <div className="dp-tip"><span className="n">{n}</span><span><b>{title}</b>{children ? <span>{children}</span> : null}</span></div>
);

/* ------------------------------------------------------------ the PRN fill (SCR.FillBar) */
const FILL = [['dStock', 'f-st', 'From store · at site'], ['pStock', 'f-st2', 'From store · on its way'], ['dBought', 'f-by', 'Bought · at site'], ['pBought', 'f-by2', 'Bought · on its way'],
  ['dXfer', 'f-xf', 'From a site · at site'], ['pXfer', 'f-xf2', 'From a site · on its way'], ['cart', 'f-ct', 'In the cart'], ['toDecide', 'f-td', 'Not decided']];
export function FillBar({ fill }) {
  const t = fill.pct;
  const v = { dStock: t.dStock, pStock: t.stock - t.dStock, dBought: t.dBought, pBought: t.bought - t.dBought, dXfer: t.dXfer, pXfer: t.xfer - t.dXfer, cart: t.cart, toDecide: t.toDecide };
  return (
    <div className="fill">
      <div className="fill-bar" role="img" aria-label={`${Math.round(t.got)}% at site`}>
        {FILL.map((f) => { const w = Math.max(0, v[f[0]]); return w > 0.2 ? <i key={f[0]} className={f[1]} style={{ width: `${w}%` }} title={`${f[2]} · ${Math.round(w)}%`} /> : null; })}
      </div>
      <div className="fill-leg">
        <span><i className="f-st" /><b>{`From store ${Math.round(t.stock)}%`}</b>{t.stock > 0.5 ? ` · ${Math.round(t.stock ? (t.dStock / t.stock) * 100 : 0)}% of it at site` : ''}</span>
        <span><i className="f-by" /><b>{`Bought ${Math.round(t.bought)}%`}</b>{t.bought > 0.5 ? ` · ${Math.round(t.bought ? (t.dBought / t.bought) * 100 : 0)}% of it at site` : ''}</span>
        {t.xfer > 0.5 ? <span><i className="f-xf" /><b>{`From a site ${Math.round(t.xfer)}%`}</b></span> : null}
        {t.cart > 0.5 ? <span><i className="f-ct" /><b>{`In the cart ${Math.round(t.cart)}%`}</b></span> : null}
        {t.toDecide > 0.5 ? <span><i className="f-td" /><b>{`Not decided ${Math.round(t.toDecide)}%`}</b></span> : null}
      </div>
    </div>
  );
}

export const SugChips = ({ x }) => (
  <span className="pc-sug">{x.store > 0.0005 ? <span className="sg sg-st">{`${num(x.store)} from store`}</span> : null}{x.buy > 0.0005 ? <span className="sg sg-by">{`${num(x.buy)} to buy`}</span> : null}</span>
);

/* ------------------------------------------------------------ where it lies (SCR.Donut, KindLegend, WhereRows, ShareCard) */
export const KIND = {
  store: { cls: 'k-store', title: 'Stores', one: 'Store', icon: 'store' },
  site: { cls: 'k-site', title: 'Sites', one: 'Site', icon: 'building' },
  road: { cls: 'k-road', title: 'On the road', one: 'On the road', icon: 'truck' },
};
export const pctTxt = (p) => (p <= 0.0005 ? '0%' : p < 1 ? '<1%' : `${Math.round(p)}%`);
export const names = (xs) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export function Donut({ size = 168, thick = 18, segs, center, label, small }) {
  const c = size / 2; const r = (size - thick) / 2; const C = 2 * Math.PI * r;
  const [tip, setTip] = useState(null);
  let at = 0;
  const parts = segs.filter((s) => s.pct > 0.0005).map((s) => { const len = (s.pct / 100) * C; const o = { s, off: at, len }; at += len; return o; });
  const gap = parts.length > 1 ? 2 : 0; const live = !small;
  const show = (x, e) => {
    const box = e.currentTarget.ownerSVGElement.getBoundingClientRect();
    let px; let py;
    if (e.type === 'focus' || e.clientX == null) { const mid = ((x.off + x.len / 2) / C) * 2 * Math.PI - Math.PI / 2; px = c + r * Math.cos(mid); py = c + r * Math.sin(mid); } else { px = e.clientX - box.left; py = e.clientY - box.top; }
    setTip({ s: x.s, x: px, y: py });
  };
  return (
    <div className={`dn${small ? ' sm' : ''}`} style={{ width: `${size}px`, height: `${size}px` }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role={live ? 'group' : 'img'} aria-label={label}>
        <circle cx={c} cy={c} r={r} fill="none" className="dn-track" strokeWidth={thick} />
        <g transform={`rotate(-90 ${c} ${c})`}>{parts.map((x) => (
          <circle key={x.s.key} cx={c} cy={c} r={r} fill="none" className={`dn-seg ${KIND[x.s.kind].cls}${tip && tip.s.key === x.s.key ? ' on' : ''}`} strokeWidth={thick}
            strokeDasharray={`${Math.max(0.8, x.len - gap)} ${C}`} strokeDashoffset={-x.off} tabIndex={live ? 0 : undefined} aria-label={live ? `${x.s.name}: ${x.s.val}, ${pctTxt(x.s.pct)}` : undefined}
            onPointerMove={live ? (e) => show(x, e) : undefined} onPointerLeave={live ? () => setTip(null) : undefined} onFocus={live ? (e) => show(x, e) : undefined} onBlur={live ? () => setTip(null) : undefined} />
        ))}</g>
      </svg>
      {center ? <div className="dn-c" aria-hidden="true"><b style={{ fontSize: `${Math.max(13, Math.min(24, ((size - 2 * thick) / Math.max(5, String(center[0]).length)) * 1.55))}px` }}>{center[0]}</b><small>{center[1]}</small></div> : null}
      {tip ? <div className="sw-tip dn-tip" role="tooltip" style={{ left: `${tip.x}px`, top: `${tip.y}px` }}><i className={KIND[tip.s.kind].cls} /><b>{tip.s.val}</b><span>{`${tip.s.name} · ${pctTxt(tip.s.pct)}`}</span></div> : null}
    </div>
  );
}

export const KindLegend = ({ items }) => (
  <div className="dn-leg">{items.filter((x) => x.show !== false).map((x) => (
    <div key={x.kind} className={x.pct > 0.0005 ? '' : 'zero'}><i className={KIND[x.kind].cls} /><span>{x.title || KIND[x.kind].title}</span><b>{x.pct > 0.0005 ? x.val : '—'}</b><small>{x.pct > 0.0005 ? pctTxt(x.pct) : ''}</small></div>
  ))}</div>
);

export function WhereRows({ groups, total, picked, onPick }) {
  return (
    <div className="sw-rows">{groups.map((g) => (
      <section key={g.kind} className="sw-grp">
        <header className="sw-gh"><span className={`sw-gi ${KIND[g.kind].cls}`} aria-hidden="true"><Icon name={KIND[g.kind].icon} size={13} /></span><b>{g.title || KIND[g.kind].title}</b><span className="sp" /><span className="sw-gv"><b>{g.val}</b><small>{pctTxt(g.pct)}</small></span></header>
        {g.rows.map((r) => {
          const has = r.q > 0.0005; const on = picked === r.key;
          const inner = [<span key="n" className="sw-n"><b>{r.name}</b>{r.sub ? <small>{r.sub}</small> : null}</span>,
            <span key="t" className="sw-track" aria-hidden="true">{has ? <i className={KIND[g.kind].cls} style={{ width: `${Math.max(1, r.pct)}%` }} /> : null}</span>,
            <span key="v" className="sw-v">{has ? <b>{r.val}</b> : <span className="muted">nothing here</span>}{has ? <small>{pctTxt(r.pct)}</small> : null}</span>];
          return onPick && has
            ? <button key={r.key} type="button" className={`sw-row${on ? ' on' : ''}${picked && !on ? ' dim' : ''}`} aria-pressed={on ? 'true' : 'false'} onClick={() => onPick(on ? null : r.key)}>{inner}</button>
            : <div key={r.key} className={`sw-row${has ? '' : ' zero'}`}>{inner}</div>;
        })}
        {g.none ? <p className="sw-none">{g.none}</p> : null}
      </section>
    ))}{total ? <div className="sw-row tot"><span className="sw-n"><b>{total.label}</b>{total.sub ? <small>{total.sub}</small> : null}</span><span className="sw-v"><b>{total.val}</b><small>100%</small></span></div> : null}</div>
  );
}

export const ShareCard = ({ share: s, picked, onPick }) => (
  <Card title={s.title} sub={s.sub} flush foot={s.foot}>
    {s.hasAny ? (
      <div className="wl-top"><Donut size={176} thick={20} segs={s.kinds.filter((k) => k.pct > 0.0005).map((k) => ({ key: k.kind, kind: k.kind, name: k.title || KIND[k.kind].title, val: k.val, pct: k.pct }))} center={s.center} label={s.label} />
        <div className="wl-side"><span className="wl-h">{s.legendTitle || 'How it splits'}</span><KindLegend items={s.kinds} />{s.note ? <p className="wl-note">{s.note}</p> : null}</div></div>
    ) : null}
    <WhereRows groups={s.groups} total={s.total} picked={picked} onPick={onPick} />
  </Card>
);

const PRN_ST = { short: 'Short for open PRNs', enough: 'Enough for open PRNs', coming: 'Open PRNs covered by orders', idle: 'No open PRN needs it' };
const WHERE_FOOT = 'Store: on the shelf, including what is set aside for PRNs. Site: what reached it less what was issued to the people working. On the road: dispatched on a challan, not received yet.';

/** One item, everywhere, from /procure/stock/:itemId (design/prototype: whereItem). */
export function whereItem(d) {
  const it = d.item; const u = (n) => q(n, it.uom); const r = d.row;
  const stores = d.places.filter((x) => x.kind === 'store'); const sites = d.places.filter((x) => x.kind === 'site');
  const store = stores.reduce((a, x) => a + x.q, 0); const site = sites.reduce((a, x) => a + x.q, 0); const road = d.road.reduce((a, x) => a + x.q, 0);
  const T = r3(store + site + road); const share = (n) => (T > 0 ? (n / T) * 100 : 0);
  const held = sites.filter((x) => x.q > 0.0005).sort((a, b) => b.q - a.q); const none = sites.filter((x) => x.q <= 0.0005);
  const storeSub = (x) => (x.id !== r.storeId || x.q < 0.0005 ? x.location || ''
    : [x.location, `${num(Math.max(0, r.free))} free to send`, r.aside > 0.0005 ? `${num(r.aside)} set aside for PRNs` : '', r.rev > 0.0005 ? `${num(r.rev)} under review` : ''].filter(Boolean).join(' · '));
  const groups = [
    { kind: 'store', val: u(store), pct: share(store), rows: stores.map((x) => ({ key: `s${x.id}`, name: x.name, sub: storeSub(x), q: x.q, pct: share(x.q), val: u(x.q) })) },
    { kind: 'site', val: u(site), pct: share(site), rows: held.map((x) => ({ key: `s${x.id}`, name: x.name, sub: x.location || '', q: x.q, pct: share(x.q), val: u(x.q) })),
      none: !held.length ? 'Nothing at any site.' : none.length ? `Nothing at ${names(none.map((x) => x.name))}.` : '' },
  ].concat(road > 0.0005 ? [{ kind: 'road', val: u(road), pct: share(road), rows: d.road.map((x) => ({ key: `d${x.id}`, name: `${x.docNo} · to ${x.to}`,
    sub: `from ${x.from} · dispatched ${D(x.date)}${x.status === 'PART_ACK' ? ' · part received, the rest not yet' : ''}`, q: x.q, pct: share(x.q), val: u(x.q) })) }] : []);
  const places = stores.filter((x) => x.q > 0.0005).length + held.length;
  const card = { title: 'Where it lies', sub: `Every store and site, in ${it.uom}${T > 0.0005 ? ' · point at the ring for its numbers' : ''}`, foot: WHERE_FOOT, hasAny: T > 0.0005,
    kinds: [{ kind: 'store', title: 'In the stores', val: u(store), pct: share(store) }, { kind: 'site', title: 'At sites', val: u(site), pct: share(site) }, { kind: 'road', title: 'On the road', val: u(road), pct: share(road), show: road > 0.0005 }],
    center: [num(T), `${it.uom} everywhere`], label: `How ${it.name} splits: in the stores ${pctTxt(share(store))}, at sites ${pctTxt(share(site))}${road > 0.0005 ? `, on the road ${pctTxt(share(road))}` : ''}`,
    note: T > 0.0005 ? `${num(Math.max(0, r.free))} ${it.uom} is free to send from the store now${held.length ? `; the most at a site is ${num(held[0].q)} at ${held[0].name}` : ''}.` : '',
    groups, total: { label: 'Total everywhere', sub: T > 0.0005 ? `${plural(places, 'place')} ${places === 1 ? 'holds' : 'hold'} it${road > 0.0005 ? `, and ${plural(d.road.length, 'challan')} on the road` : ''}` : 'Nothing in stock anywhere', val: u(T) } };
  return { T, store, site, road, held, places, share, card, u, tag: [PRN_ST[r.st.k] || r.st.label, r.st.tone] };
}

/** The same, without leaving the page: from a PRN line being decided, or an item in the cart (SCR.WhereSheet). */
export function WhereSheet({ itemId, onClose }) {
  const nav = useNavigate();
  const r = useApi(`/procure/stock/${itemId}`, [itemId]);
  if (r.error) return <Modal title="Where it lies" onClose={onClose}><ErrorNote error={r.error} onRetry={r.reload} /></Modal>;
  if (!r.data) return <Modal title="Where it lies" onClose={onClose}><Loading what="where it lies" /></Modal>;
  const d = whereItem(r.data); const it = r.data.item;
  const sub = d.T > 0.0005 ? `${q(d.T, it.uom)} everywhere · ${q(Math.max(0, r.data.row.free), it.uom)} free to send from the store${d.site > 0.0005 ? ` · ${q(d.site, it.uom)} at ${plural(d.held.length, 'site')}` : ''}` : 'Nothing in any store or site';
  return (
    <Modal wide title={it.name} sub={`${it.code} · where it lies right now · ${sub}`} onClose={onClose}
      footer={<><span className="sp" /><Btn onClick={() => { onClose(); nav(`/procure/stock/${it.id}`); }}>Open the item</Btn><Btn kind="pri" onClick={onClose}>Done</Btn></>}>
      <div className="sw-in"><ShareCard share={{ ...d.card, title: null, sub: null }} /></div>
    </Modal>
  );
}
