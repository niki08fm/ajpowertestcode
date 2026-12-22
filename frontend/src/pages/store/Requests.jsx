import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, Modal } from '../../components/ui';
import DataTable from '../../components/DataTable';
import { Btn, Chips, Tag, Field, Inp, Area, Avatar } from '../../components/proto';
import Success from '../../components/Success';
import { Icon } from '../../components/icons';
import { D, num, todayIso } from '../../lib/fmt';
import { useStoreQs, plural, clean } from './common';
import { statusTone } from '../../vocab';

const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const z = (v) => (v > 0.0005 ? num(v) : '—');
const srState = (r) => {
  if (r.st) return r.st;
  if (r.status === 'CLOSED') return { k: 'closed', label: `Closed${r.closeNote ? ` · ${r.closeNote}` : ''}`, tone: 'neutral' };
  const t = (k) => r.lines.reduce((a, l) => a + (l[k] || 0), 0);
  if (t('rcv') > 0.0005 && t('rcv') >= t('qty') - 0.0005) return { k: 'done', label: 'Received in full', tone: 'done' };
  if (t('rcv') > 0.0005) return { k: 'part', label: 'Part received', tone: 'attention' };
  if (t('ord') > 0.0005) return { k: 'ordered', label: 'Ordered', tone: 'info' };
  return { k: 'open', label: 'With Procurement', tone: 'attention' };
};

/**
 * Request material (design/prototype: SCR.StoreReqs). The store team builds
 * a cart of what the store needs, a shared draft saved as they go, and
 * sends it to Procurement as one indent (IND/...); then sees where each
 * indent stands.
 */
export default function StoreRequests() {
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const qs = useStoreQs();
  const { access } = useApp();
  // only the store places indents; Management and the others follow them here
  const mine = access?.role === 'Store';
  const r = useApi(`/storeops/requests?${qs}`, [qs]);
  const c = useApi(mine ? `/storeops/request-cart?${qs}` : null, [qs, mine]);
  const [tab, setTab] = useState(mine ? 'cart' : 'open');
  const [sent, setSent] = useState(null);
  const [cartCount, setCartCount] = useState(null);
  const [open, setOpen] = useState(null);
  const head = mine ? <PageHead back={{ to: '/', label: 'Home' }} title="Request material" sub="Put what the store needs in the cart, then send it to Procurement as one indent." />
    : <PageHead back={{ to: '/', label: 'Home' }} title="Store indents" sub="What the central store asked Procurement for, and where each indent stands. A store indent needs no approval." />;
  const err = r.error || c.error;
  if (err) return <>{head}<div className="page-body"><ErrorNote error={err} onRetry={() => { r.reload(); c.reload(); }} /></div></>;
  if (!r.data || (mine && !c.data)) return <>{head}<div className="page-body"><Loading what="the indents" /></div></>;
  const gOf = (x) => { const k = srState(x).k; return k === 'closed' ? 'closed' : k === 'done' ? 'done' : 'open'; };
  const n = { open: 0, done: 0, closed: 0 }; r.data.rows.forEach((x) => { n[gOf(x)] += 1; });
  const list = r.data.rows.filter((x) => gOf(x) === tab);
  const withdraw = async (x) => {
    try { await api.post(`/storeops/requests/${x.id}/withdraw`, {}); toast(`${x.docNo} withdrawn.`, 'ok'); r.reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  const cartN = mine ? cartCount ?? c.data.lines.length : 0;
  return (
    <>
      {head}
      <div className="page-body">
        <div className="tabbar rq-tabs" role="tablist">
          {[...(mine ? [['cart', 'New indent', cartN]] : []), ['open', 'Open', n.open], ['done', 'Received', n.done], ['closed', 'Closed', n.closed]].map(([k, l, cnt]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k ? 'true' : 'false'} onClick={() => { setTab(k); if (k !== 'cart') setSent(null); }}>
              {k === 'cart' ? <Icon name="cart" size={15} /> : null}{l}{cnt ? <span className="n">{cnt}</span> : null}</button>))}
        </div>
        {tab === 'cart' ? (
          sent ? (
            <Success title={`${sent.docNo} sent to Procurement`}
              lead="The cart went as one indent and is empty again. Procurement decides what to buy; it comes to the store and is received here as a GRN."
              facts={[['Indent', sent.docNo], ['Items', plural(sent.lines, 'item')], ['For', sent.forWhom], ['Needed by', sent.need ? D(sent.need) : 'No date given']]}
              steps={['Cart', 'With Procurement', 'Ordered', 'Received at the store']} at={1}
              actions={<><Btn kind="pri" onClick={() => { setSent(null); setTab('open'); }}>See the indent</Btn><Btn icon="plus" onClick={() => setSent(null)}>Start a new indent</Btn></>} />
          ) : (
            <RequestCart data={c.data} onCount={setCartCount} addItem={params.get('item')} onAdded={() => setParams({}, { replace: true })}
              onChange={c.reload} onSent={(x) => { setSent(x); setCartCount(0); c.reload(); r.reload(); }} />
          )
        ) : (
          list.length ? (
            <div className="wcards ind" aria-label="Indents">{list.map((x, i) => <IndentCard key={x.id} x={x} i={i} onItems={() => setOpen(x)} onWithdraw={mine ? () => withdraw(x) : null} />)}</div>
          ) : <div className="empty"><b>{tab === 'open' ? 'No open indents' : 'Nothing here'}</b>{tab === 'open' ? 'Put what the store needs in the cart and place it as an indent.' : ''}</div>
        )}
      </div>
      {open ? <IndentItems x={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** How much to put in when an item is added: what the sites still need beyond free stock and orders, else 1. */
const suggest = (row) => { const short = (row?.need || 0) - Math.max(0, row?.free || 0) - (row?.order || 0); return short > 0.0005 ? Math.ceil(short) : 1; };
const shortOf = (row) => (row?.need || 0) - Math.max(0, row?.free || 0) - (row?.order || 0);

/**
 * The store's cart, laid out like ordering online: the items on the left
 * as cards (what is running short first, or what you search for), each
 * with Add, and the cart on the right with − and + on every line and
 * Place indent at the bottom. The cart is one shared draft per store,
 * saved on the server as it changes, so anyone in the store team can
 * pick it up.
 */
function RequestCart({ data, addItem, onAdded, onChange, onSent, onCount }) {
  const toast = useToast();
  const qs = useStoreQs();
  const storeId = data.store.id;
  const st = useApi(`/storeops/stock?${qs}`, [qs]);
  const [lines, setLines] = useState(data.lines);
  const [saving, setSaving] = useState(0);
  const [fresh, setFresh] = useState(null);
  const [find, setFind] = useState('');
  const [shelf, setShelf] = useState('short');
  const [cat, setCat] = useState('All');
  const [sort, setSort] = useState('short');
  const [more, setMore] = useState(false);
  const [f, setF] = useState({ forWhom: '', need: addDays(10), note: '' });
  const [noteOn, setNoteOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);
  const cartRef = useRef(null);
  const looking = find.trim().length >= 2;
  const found = useApi(looking ? `/items/search?q=${encodeURIComponent(find.trim())}` : null, [find]);
  useEffect(() => { setLines(data.lines); }, [data]);
  useEffect(() => { onCount(lines.length); }, [lines.length, onCount]);
  const rows = st.data?.rows || [];
  const rowOf = (id) => rows.find((x) => x.itemId === Number(id));
  // an item can be in the cart in more than one make: its lines, by item
  const inCart = new Map();
  for (const l of lines) inCart.set(l.itemId, [...(inCart.get(l.itemId) || []), l]);
  const keyOf = (l) => `${l.itemId}:${l.makeId || 0}`;
  const noMake = lines.filter((l) => !l.makeId);

  const call = async (fn) => {
    setSaving((k) => k + 1);
    try { const out = await fn(); if (out?.lines) setLines(out.lines); return out; } catch (e) { toast(e.message, 'bad'); onChange(); return null; } finally { setSaving((k) => k - 1); }
  };
  const put = (itemId, qty, makeId, was) => call(() => api.put(`/storeops/request-cart/${itemId}`, { storeId, qty, makeId: makeId || undefined, ...(was != null ? { was } : {}) }));
  /** Add an item: its only make goes in at once; with more than one, the store is asked which. */
  const add = async (itemId, x) => {
    const id = Number(itemId);
    setSaving((k) => k + 1);
    try {
      const out = await api.put(`/storeops/request-cart/${id}`, { storeId, qty: suggest(rowOf(id)) });
      setLines(out.lines);
      const l = out.lines.find((y) => y.itemId === id);
      if (l) setFresh(keyOf(l));
    } catch (e) {
      if (e.detail?.makes) setAsk({ itemId: id, name: x?.name || rowOf(id)?.name || '', code: x?.code || rowOf(id)?.code || '', uom: x?.uom || rowOf(id)?.uom || '',
        makes: e.detail.makes, qty: suggest(rowOf(id)), taken: (inCart.get(id) || []).map((y) => y.makeId) });
      else toast(e.message, 'bad');
    } finally { setSaving((k) => k - 1); }
  };
  const addMake = async (a, makeId, qty) => {
    const out = await put(a.itemId, qty, makeId);
    if (out) { setAsk(null); setFresh(`${a.itemId}:${makeId}`); }
  };
  const remove = (l) => call(() => api.del(`/storeops/request-cart/${l.itemId}?storeId=${storeId}&makeId=${l.makeId || 0}`));
  const another = (itemId) => { const ls = inCart.get(itemId) || []; const l = ls[0];
    if (l?.makes) setAsk({ itemId, name: l.name, code: l.code, uom: l.uom, makes: l.makes, qty: suggest(rowOf(itemId)), taken: ls.map((y) => y.makeId) }); };

  // an item sent here from Stock or Home (?item=) goes straight into the cart
  const took = useRef(false);
  useEffect(() => {
    if (!addItem || took.current || !st.data) return;
    took.current = true;
    add(Number(addItem)).then(onAdded);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addItem, st.data]);

  const send = async () => {
    if (!lines.length) return;
    if (f.forWhom.trim().length < 2) { toast('Say who or what it is for', 'bad'); return; }
    setBusy(true);
    try {
      const out = await api.post('/storeops/request-cart/send', { storeId, forWhom: f.forWhom.trim(), neededBy: f.need || null, note: f.note.trim() || undefined });
      onSent({ ...out, forWhom: f.forWhom.trim(), need: f.need });
    } catch (e) { toast(e.message, 'bad'); if (!e.detail?.itemIds) onChange(); } finally { setBusy(false); }
  };

  // the shelf of items to pick from: a filter, a category, words, and an order
  const SHELVES = [
    ['short', 'Short', (x) => shortOf(x) > 0.0005, 'Sites need more than is free and on order'],
    ['low', 'Running low', (x) => x.need > Math.max(0, x.free) + 0.0005, 'Free stock does not cover what the sites need'],
    ['out', 'Out of stock', (x) => x.free <= 0.0005, 'Nothing free in the store'],
    ['order', 'On order', (x) => x.order > 0.0005, 'Already ordered, still to come'],
    ['store', 'In the store', (x) => x.on > 0.0005, 'On the shelf now'],
    ['all', 'All', () => true, 'Every item the store holds, needs or has on order'],
  ];
  const test = Object.fromEntries(SHELVES.map(([k, , t]) => [k, t]));
  const cats = [...new Set(rows.map((x) => x.cat).filter(Boolean))].sort();
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const pre = rows.filter((x) => (cat === 'All' || x.cat === cat) && words.every((w) => `${x.name} ${x.code} ${x.make || ''} ${x.cat || ''}`.toLowerCase().includes(w)));
  const SORTS = { short: (a, b2) => shortOf(b2) - shortOf(a) || a.name.localeCompare(b2.name), free: (a, b2) => a.free - b2.free || a.name.localeCompare(b2.name), need: (a, b2) => b2.need - a.need || a.name.localeCompare(b2.name), name: (a, b2) => a.name.localeCompare(b2.name) };
  const items = pre.filter(test[shelf]).sort(SORTS[sort]);
  // words that match nothing the store holds: look in the whole item master too
  const held = new Set(rows.map((x) => x.itemId));
  const master = looking ? (found.data || []).filter((x) => !held.has(Number(x.id))).map((x) => ({ itemId: Number(x.id), code: x.code, name: x.name, uom: x.uom || x.uom_code || '', free: 0, need: 0, order: 0, on: 0 })).slice(0, 12) : [];
  const shown = more ? items : items.slice(0, 12);
  const total = lines.reduce((a, l) => a + l.qty, 0);
  const last = lines.reduce((a, l) => (!a || String(l.at) > String(a.at) ? l : a), null);

  return (
    <div className="shop">
      <section className="shop-main" aria-label="Items">
        <div className="shop-tools">
          <label className="tb-s shop-find"><Icon name="search" /><input type="search" value={find} placeholder="Search by item, code or make" aria-label="Find an item to add" onChange={(e) => { setFind(e.target.value); setMore(false); }} /></label>
          <select className={`inp tb-f ${cat !== 'All' ? 'set' : ''}`} aria-label="Category" value={cat} onChange={(e) => { setCat(e.target.value); setMore(false); }}><option value="All">Category: all</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <select className="inp tb-f" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="short">Sort: most short first</option><option value="free">Sort: least free first</option><option value="need">Sort: most needed by sites</option><option value="name">Sort: name A–Z</option></select>
        </div>
        <Chips items={SHELVES.map(([k, l]) => ({ label: l, n: st.data ? pre.filter(test[k]).length : null, on: shelf === k, go: () => { setShelf(k); setMore(false); } }))} />
        <div className="shop-h">{SHELVES.find(([k]) => k === shelf)[3]}{` · ${plural(items.length, 'item')}`}{cat !== 'All' ? ` in ${cat}` : ''}{words.length ? ` matching “${find.trim()}”` : ''}</div>
        {!st.data ? <Loading what="the items" /> : shown.length ? (
          <div className="shop-grid">
            {shown.map((x) => <ItemCard key={x.itemId} x={x} lines={inCart.get(x.itemId)} onAdd={() => add(x.itemId, x)} onAnother={() => another(x.itemId)} onQty={(l, q) => put(l.itemId, q, l.makeId)} onRemove={remove} />)}
          </div>
        ) : <div className="empty"><b>{shelf === 'short' && !words.length ? 'Nothing is short' : 'No item here'}</b>{words.length || cat !== 'All' ? 'Try another filter, or clear the search and category.' : 'Pick another filter, or search for any item.'}</div>}
        {items.length > shown.length ? <div style={{ textAlign: 'center' }}><Btn onClick={() => setMore(true)}>{`Show all ${items.length}`}</Btn></div> : null}
        {master.length ? (<>
          <div className="shop-h shop-sep">{`From the item master · not held by the store · ${plural(master.length, 'item')}`}</div>
          <div className="shop-grid">{master.map((x) => <ItemCard key={x.itemId} x={x} lines={inCart.get(x.itemId)} onAdd={() => add(x.itemId, x)} onAnother={() => another(x.itemId)} onQty={(l, q) => put(l.itemId, q, l.makeId)} onRemove={remove} />)}</div>
        </>) : null}
      </section>

      <aside className="shop-cart" ref={cartRef} aria-label="The cart">
        <div className="sc-h"><span className="sc-ic"><Icon name="cart" size={18} />{lines.length ? <i key={lines.length}>{lines.length}</i> : null}</span>
          <div><b>Your indent</b><small className={saving ? 'on' : ''}>{saving ? 'Saving…' : last ? `Saved · last change by ${last.by || 'the store'}` : 'Shared by the store team'}</small></div></div>
        {lines.length ? (
          <div className="sc-lines">{lines.map((l) => (
            <div key={keyOf(l)} className={`sc-line ${fresh === keyOf(l) ? 'hl' : ''} ${l.makeId ? '' : 'nomake'}`}>
              <Avatar code={l.code} size={34} />
              <span className="t"><b title={l.name}>{l.name}</b>
                <MakePick l={l} taken={(inCart.get(l.itemId) || []).map((y) => y.makeId)} onPick={(m) => put(l.itemId, l.qty, m, l.makeId || 0)} />
                <small>{`${l.code} · ${num(Math.max(0, l.free))} free`}</small></span>
              <Qty qty={l.qty} uom={l.uom} name={l.name} disabled={!l.makeId} onQty={(q) => put(l.itemId, q, l.makeId)} onRemove={() => remove(l)} />
            </div>))}
          </div>
        ) : <div className="sc-empty"><Icon name="cart" size={30} /><b>Your cart is empty</b><span>Add items from the left. What is running short is shown first.</span></div>}
        {lines.length ? (
          <div className="sc-foot">
            <div className="sc-sum"><span>Items</span><b>{lines.length}</b></div>
            <div className="sc-sum"><span>Total quantity</span><b>{num(total)}</b></div>
            <Field label="For · who or what it is for"><Inp value={f.forWhom} placeholder="e.g. Buffer stock for the November jobs" onChange={(v) => setF({ ...f, forWhom: v })} /></Field>
            <Field label="Needed by"><Inp type="date" value={f.need} onChange={(v) => setF({ ...f, need: v })} /></Field>
            {noteOn ? <Field label="Note · optional"><Area value={f.note} onChange={(v) => setF({ ...f, note: v })} /></Field>
              : <button type="button" className="sc-link" onClick={() => setNoteOn(true)}>+ Add a note for Procurement</button>}
            {noMake.length ? <div className="sc-warn"><Icon name="alert" size={15} />{`Pick a make for ${plural(noMake.length, 'line')} to place the indent`}</div> : null}
            <button type="button" className="sc-go" disabled={busy || saving > 0 || noMake.length > 0} onClick={send}><Icon name="send" size={17} />{busy ? 'Placing…' : `Place indent · ${plural(lines.length, 'item')}`}</button>
            <small className="sc-fine">Goes to Procurement as one indent. The cart empties when it is placed.</small>
          </div>
        ) : null}
      </aside>

      {ask ? <WhichMake a={ask} onClose={() => setAsk(null)} onPick={(m, q) => addMake(ask, m, q)} /> : null}
      {lines.length ? (
        <button type="button" className="shop-float" onClick={() => cartRef.current?.scrollIntoView({ behavior: 'smooth' })}>
          <span className="sc-ic"><Icon name="cart" size={18} /><i>{lines.length}</i></span><span>{`${plural(lines.length, 'item')} · ${num(total)} in all`}</span><b>View cart →</b>
        </button>
      ) : null}
    </div>
  );
}

/**
 * One item on the shelf, as a card: what it is, the stock beside it, and
 * Add (or − qty + once it is in the cart). In the cart in more than one
 * make, the card says how much of each; the cart changes them.
 */
function ItemCard({ x, lines, onAdd, onAnother, onQty, onRemove }) {
  const short = shortOf(x);
  const tone = short > 0.0005 ? 'stopped' : x.need > 0.0005 ? 'done' : 'neutral';
  const label = short > 0.0005 ? `Short by ${num(short)}` : x.need > 0.0005 ? 'Enough' : x.on > 0.0005 ? 'In stock' : 'None in store';
  const ls = lines || [];
  const many = (ls[0]?.makes || []).length > 1;
  return (
    <article className={`icard ${ls.length ? 'in' : ''}`}>
      <div className="icard-top"><Avatar code={x.code} cat={x.cat} size={40} /><Tag tone={tone}>{label}</Tag></div>
      <b className="icard-n" title={x.name}>{x.name}</b>
      <small className="icard-c">{x.code}</small>
      <dl className="icard-f">
        <div><dt>Free</dt><dd>{num(Math.max(0, x.free || 0))}</dd></div>
        <div><dt>Sites need</dt><dd>{num(x.need || 0)}</dd></div>
        <div><dt>On order</dt><dd>{num(x.order || 0)}</dd></div>
      </dl>
      <div className="icard-a">{ls.length === 1 ? (<>
          <Qty qty={ls[0].qty} uom={x.uom} name={x.name} disabled={!ls[0].makeId} onQty={(q) => onQty(ls[0], q)} onRemove={() => onRemove(ls[0])} wide />
          <div className="icard-mk"><span>{ls[0].make || 'Pick a make in the cart'}</span>{many && ls[0].makeId ? <button type="button" onClick={onAnother}>+ Another make</button> : null}</div>
        </>) : ls.length > 1 ? (
          <div className="icard-mk many"><span>{ls.map((l) => `${num(l.qty)} ${l.make || 'no make'}`).join(' · ')}</span>{many ? <button type="button" onClick={onAnother}>+ Another make</button> : null}</div>
        ) : <button type="button" className="icard-add" onClick={onAdd}><Icon name="plus" size={15} />{`Add${short > 0.0005 ? ` ${num(Math.ceil(short))}` : ''}`}<small>{x.uom}</small></button>}</div>
    </article>
  );
}

/** The make of a cart line: written out when the item has one make, a choice when it has more, and asked for when none is picked yet. */
function MakePick({ l, taken, onPick }) {
  const ms = l.makes || [];
  if (ms.length <= 1 && l.makeId) return <span className="sc-mk">{l.make}</span>;
  return (
    <select className={`sc-mk sel ${l.makeId ? '' : 'need'}`} aria-label={`Make of ${l.name}`} value={l.makeId || ''}
      onChange={(e) => e.target.value && onPick(Number(e.target.value))}>
      {l.makeId ? null : <option value="">Pick a make</option>}
      {ms.map((m) => <option key={m.id} value={m.id} disabled={m.id !== l.makeId && taken.includes(m.id)}>{m.name}</option>)}
    </select>
  );
}

/** Which make? — asked when an item added to the indent comes in more than one. */
function WhichMake({ a, onClose, onPick }) {
  const free = a.makes.filter((m) => !a.taken.includes(m.id));
  const [m, setM] = useState(free.length === 1 ? free[0].id : null);
  const [q, setQ] = useState(String(a.qty || 1));
  const ok = m && Number(q) > 0;
  return (
    <Modal title="Which make?" sub={`${a.code} · ${a.name}`} onClose={onClose}
      footer={<><span className="sp" /><Btn onClick={onClose}>Cancel</Btn><Btn kind="pri" disabled={!ok} onClick={() => onPick(m, Number(q))}>Add to indent</Btn></>}>
      <div className="wm">
        <div className="wm-list" role="radiogroup" aria-label="Make">
          {a.makes.map((x) => { const t = a.taken.includes(x.id);
            return (
              <button key={x.id} type="button" role="radio" aria-checked={m === x.id ? 'true' : 'false'} disabled={t}
                className={`wm-opt ${m === x.id ? 'on' : ''}`} onClick={() => setM(x.id)}>
                <i />{x.name}{t ? <small>in the cart</small> : null}
              </button>); })}
        </div>
        <Field label={`Quantity${a.uom ? ` · ${a.uom}` : ''}`}><Inp num value={q} onChange={(v) => setQ(clean(v))} /></Field>
      </div>
    </Modal>
  );
}

/** − qty + for a cart line. Saves a moment after the last change; − at the last one takes it out. */
function Qty({ qty, uom, name, onQty, onRemove, wide, disabled }) {
  const [q, setQ] = useState(String(qty));
  const timer = useRef(null);
  useEffect(() => { setQ(String(qty)); }, [qty]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const save = (v, wait) => {
    clearTimeout(timer.current);
    const n = Number(v);
    if (!(n > 0) || Math.abs(n - qty) < 0.0005) return;
    timer.current = setTimeout(() => onQty(n), wait);
  };
  const step = (d) => {
    const n = Math.round((Number(q) + d) * 1000) / 1000;
    if (n <= 0) { clearTimeout(timer.current); onRemove(); return; }
    setQ(String(n)); save(n, 450);
  };
  return (
    <span className={`qty ${wide ? 'wide' : ''}`}>
      <span className="stepper sm">
        <button type="button" aria-label={Number(q) <= 1 ? `Take ${name} out` : `One less ${name}`} onClick={() => (disabled && Number(q) > 1 ? null : step(-1))}>{Number(q) <= 1 ? <Icon name="trash" size={14} /> : '−'}</button>
        <input inputMode="decimal" value={q} disabled={disabled} aria-label={`Quantity of ${name}`} onChange={(e) => { const v = clean(e.target.value); setQ(v); save(v, 900); }}
          onBlur={() => { if (!(Number(q) > 0)) setQ(String(qty)); else save(q, 0); }} />
        <button type="button" aria-label={`One more ${name}`} disabled={disabled} onClick={() => step(1)}>+</button>
      </span>{uom ? <small>{uom}</small> : null}
    </span>
  );
}

/**
 * One indent in the list, as a card: where it stands and how far it has
 * got, never its items (an indent can hold hundreds). Items open in a
 * window of their own.
 */
const IND_STEPS = ['Placed', 'With Procurement', 'Ordered', 'Received'];
function IndentCard({ x, i, onItems, onWithdraw }) {
  const st = srState(x);
  const n = x.lines.length;
  const ordered = x.lines.filter((l) => (l.ord || 0) + (l.rcv || 0) > 0.0005).length;
  const got = x.lines.filter((l) => (l.rcv || 0) >= l.qty - 0.0005).length;
  const at = st.k === 'done' ? 4 : st.k === 'part' || st.k === 'ordered' ? 3 : st.k === 'closed' ? -1 : 1;
  const late = x.need && x.need < todayIso() && at >= 0 && at < 4;
  const tone = st.k === 'done' ? 'green' : st.k === 'closed' ? '' : late ? 'red' : 'blue';
  const tag = { done: 'done', part: 'warn', ordered: 'info', cart: 'info', open: 'warn', closed: '' }[st.k];
  const pct = (v) => `${n ? Math.min(100, (v / n) * 100) : 0}%`;
  return (
    <article className="wcard" style={{ '--i': Math.min(i, 10) }}>
      <div className="wcard-h">
        <div className={`sq ${tone}`}><Icon name="clipboard" size={20} /></div>
        <div className="who"><b>{x.forWhom}</b><small><span className="code">{x.docNo}</span>{`, placed ${D(x.date)}`}</small></div>
        <span className={`tag ${statusTone(st.label, tag)}`}>{st.label}</span>
      </div>
      {at >= 0 ? (
        <div className={`wsteps ${st.k === 'part' ? 'part' : ''}`}>
          {IND_STEPS.map((l, k) => <div key={l} className={`s ${k < at ? 'done' : k === at ? 'now' : ''}`}><span className="d" />{k === 3 && st.k === 'part' ? 'Part received' : l}</div>)}
        </div>
      ) : null}
      <div className="wmeta">
        <div><div className="lbl2">Ordered <b>{`${ordered} of ${plural(n, 'item')}`}</b></div><span className="bar"><i style={{ width: pct(ordered) }} /></span></div>
        <div><div className="lbl2">Received <b>{`${got} of ${n}`}</b></div><span className="bar"><i style={{ width: pct(got) }} /></span></div>
      </div>
      {x.note ? <div className="wnote">{`“${x.note}”`}</div> : null}
      <div className="wcard-f">
        <span className="sum">Needed by<b className={late ? 'bad-t' : ''}>{x.need ? `${D(x.need)}${late ? ' · late' : ''}` : '—'}</b></span>
        {onWithdraw && (st.k === 'open' || st.k === 'cart') ? <Btn kind="sm" onClick={onWithdraw}>Withdraw</Btn> : null}
        <Btn kind="sm pri" icon="list" onClick={onItems}>{`View ${plural(n, 'item')}`}</Btn>
      </div>
    </article>
  );
}

/** The items of one indent, in a window: search, filter and sort however many there are. */
function IndentItems({ x, onClose }) {
  const st = srState(x);
  const lineSt = (l) => {
    if ((l.rcv || 0) >= l.qty - 0.0005) return ['Received', 'done'];
    if ((l.rcv || 0) > 0.0005) return ['Part received', 'warn'];
    if ((l.ord || 0) > 0.0005) return ['Ordered', 'info'];
    if ((l.cart || 0) > 0.0005) return ['In Procurement’s cart', 'info'];
    return [st.k === 'closed' ? 'Closed' : 'With Procurement', st.k === 'closed' ? 'kind' : 'warn'];
  };
  return (
    <Modal wide title={`${x.docNo} · ${plural(x.lines.length, 'item')}`} sub={`${st.label} · for ${x.forWhom} · placed ${D(x.date)}${x.need ? ` · needed by ${D(x.need)}` : ''}`} onClose={onClose}>
      <DataTable minw={640} tools={x.lines.length > 5} filters={['st']} empty="No item matches."
        rows={x.lines.map((l, n) => ({ i: l.name, code: `${l.code} · ${l.uom}`, mk: l.make || 'Make not given', qty: num(l.qty), _s_qty: l.qty,
          ord: (l.ord || 0) + (l.rcv || 0) > 0.0005 ? num((l.ord || 0) + (l.rcv || 0)) : '—', rcv: z(l.rcv), rcvTone: (l.rcv || 0) >= l.qty - 0.0005 ? 'good' : '',
          st: lineSt(l), _key: `${l.itemId}:${l.makeId || 0}:${n}` }))}
        cols={[{ k: 'i', label: 'Item', sub: 'code' }, { k: 'mk', label: 'Make' }, { k: 'qty', label: 'Asked', al: 'r' }, { k: 'ord', label: 'Ordered', al: 'r' }, { k: 'rcv', label: 'Received', al: 'r' }, { k: 'st', label: 'Where it stands', kind: 'tag' }]} />
    </Modal>
  );
}
