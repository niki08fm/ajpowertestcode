import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, Modal } from '../../components/ui';
import { Btn, Card, Chips, Tag, Empty, Field, Inp, Area, Avatar } from '../../components/proto';
import { Icon } from '../../components/icons';
import { D, num, todayIso } from '../../lib/fmt';
import { useStoreQs, plural, clean } from './common';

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
const needTag = (d) => { if (!d) return null; const late = d < todayIso(); return <Tag tone={late ? 'stopped' : 'neutral'}>{`${late ? 'late · ' : ''}needed ${D(d)}`}</Tag>; };

/**
 * Request material (design/prototype: SCR.StoreReqs). Ask Procurement for
 * stock the store needs, and see where each request stands.
 */
export default function StoreRequests() {
  const [params] = useSearchParams();
  const toast = useToast();
  const qs = useStoreQs();
  const r = useApi(`/storeops/requests?${qs}`, [qs]);
  const [tab, setTab] = useState('open');
  const [form, setForm] = useState(!!params.get('item'));
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Request material" sub="Ask Procurement for stock the store needs, and see where each request stands." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the requests" /></div></>;
  const gOf = (x) => { const k = srState(x).k; return k === 'closed' ? 'closed' : k === 'done' ? 'done' : 'open'; };
  const n = { open: 0, done: 0, closed: 0 }; r.data.rows.forEach((x) => { n[gOf(x)] += 1; });
  const list = r.data.rows.filter((x) => gOf(x) === tab);
  const chip = (k, l) => ({ label: l, n: n[k], on: tab === k, go: () => setTab(k) });
  const withdraw = async (x) => {
    try { await api.post(`/storeops/requests/${x.id}/withdraw`, {}); toast(`${x.docNo} withdrawn.`, 'ok'); r.reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  return (
    <>
      {head}
      <div className="page-body">
        <div className="st-tools"><Chips items={[chip('open', 'Open'), chip('done', 'Received'), chip('closed', 'Closed')]} /><span className="sp" style={{ flex: 1 }} /><Btn kind="pri" icon="plus" onClick={() => setForm(true)}>New request</Btn></div>
        <div className="fp-list">
          {list.map((x) => {
            const st = srState(x); const ordered = x.lines.some((l) => (l.ord || 0) > 0.0005);
            return (
              <article key={x.id} className="pc-card sr">
                <header className="pc-h"><span className="fp-id"><b>{x.docNo}</b><span>{`asked ${D(x.date)}`}</span></span><Tag tone={st.tone}>{st.label}</Tag>{st.k !== 'done' && st.k !== 'closed' ? needTag(x.need) : null}</header>
                <div className="pc-for"><span className="lbl">For</span><b>{x.forWhom}</b>{x.note ? <span className="muted">{`“${x.note}”`}</span> : null}</div>
                <div className="pc-t">
                  <div className="pc-r pc-hd" aria-hidden="true"><span>Item</span><span>Asked</span><span>Ordered</span><span>Received</span></div>
                  {x.lines.map((l) => (
                    <div key={l.itemId} className="pc-r"><span className="fp-i"><Avatar code={l.code} size={32} /><span><b>{l.name}</b><small>{`${l.code} · ${l.uom}`}</small></span></span>
                      <span data-l="Asked" className="fp-send">{num(l.qty)}</span><span data-l="Ordered">{(l.ord || 0) + (l.rcv || 0) > 0.0005 ? num((l.ord || 0) + (l.rcv || 0)) : (l.cart || 0) > 0.0005 ? 'in the cart' : '—'}</span>
                      <span data-l="Received" className={(l.rcv || 0) >= l.qty - 0.0005 ? 'good-t' : ''}>{z(l.rcv)}</span></div>
                  ))}
                </div>
                {st.k !== 'closed' && st.k !== 'done' && !ordered ? (
                  <footer className="pc-f"><span className="muted">Procurement decides; it is delivered to the store and received here (GRN).</span><span className="sp" /><Btn kind="sm" onClick={() => withdraw(x)}>Withdraw</Btn></footer>
                ) : null}
              </article>
            );
          })}
          {!list.length ? <Card><Empty title={tab === 'open' ? 'No open requests' : 'Nothing here'}>{tab === 'open' ? 'Ask Procurement for stock the store needs — from here, or from an item’s page under Stock.' : ''}</Empty></Card> : null}
        </div>
      </div>
      {form ? <RequestForm item={params.get('item')} storeId={r.data.store.id} onClose={(sent) => { setForm(false); if (sent) { setTab('open'); r.reload(); } }} /> : null}
    </>
  );
}

function RequestForm({ item, storeId, onClose }) {
  const toast = useToast();
  const qs = useStoreQs();
  const { storeId: sid } = useApp();
  const st = useApi(`/storeops/stock?${qs}`, [qs]);
  const [f, setF] = useState(() => ({ lines: item ? [{ itemId: Number(item), qty: '' }] : [], need: addDays(10), forWhom: '', note: '' }));
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const found = useApi(find.trim().length >= 2 ? `/items/search?q=${encodeURIComponent(find.trim())}` : null, [find]);
  const known = new Map();
  (found.data || []).forEach((x) => known.set(Number(x.id), { code: x.code, name: x.name, uom: x.uom || x.uom_code }));
  const [names, setNames] = useState({});
  const rowOf = (id) => (st.data?.rows || []).find((x) => x.itemId === id) || { on: 0, free: 0, order: 0 };
  const meta = (id) => names[id] || known.get(id) || (() => { const x = rowOf(id); return x.code ? { code: x.code, name: x.name, uom: x.uom } : { code: '', name: `Item ${id}`, uom: '' }; })();
  const have = f.lines.map((l) => l.itemId);
  const list = (found.data || []).filter((x) => !have.includes(Number(x.id))).slice(0, 6);
  const go = f.lines.filter((l) => Number(l.qty) > 0);
  const send = async () => {
    if (f.forWhom.trim().length < 2) { toast('Say who or what it is for', 'bad'); return; }
    if (!go.length) { toast('Add an item and how much', 'bad'); return; }
    setBusy(true);
    try {
      const r = await api.post('/storeops/requests', { storeId: sid || storeId, forWhom: f.forWhom.trim(), neededBy: f.need || null, note: f.note.trim() || undefined, lines: go.map((l) => ({ itemId: l.itemId, qty: Number(l.qty) })) });
      toast(`${r.docNo} sent to Procurement.`, 'ok'); onClose(true);
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <Modal wide title="Request material from Procurement" sub="For the central store’s own stock — say who or what it is for" onClose={() => onClose(false)}
      footer={<><span className="muted" style={{ fontSize: '13px' }}>{plural(go.length, 'item')}</span><span className="sp" /><Btn onClick={() => onClose(false)}>Cancel</Btn><Btn kind="pri" icon="send" disabled={busy} onClick={send}>Send to Procurement</Btn></>}>
      <div className="form">
        <Field label="For · who or what it is for"><Inp value={f.forWhom} placeholder="e.g. Buffer stock for the November jobs · asked by Meera Iyer" onChange={(v) => setF({ ...f, forWhom: v })} /></Field>
        <Field label="Needed by"><Inp type="date" value={f.need} onChange={(v) => setF({ ...f, need: v })} /></Field>
      </div>
      <div className="sr-pick"><label className="tb-s" style={{ maxWidth: 'none' }}><Icon name="search" /><input type="search" value={find} placeholder="Add an item — type its name or code" aria-label="Find an item to add" onChange={(e) => setFind(e.target.value)} /></label>
        {list.length ? <div className="sr-found">{list.map((x) => { const row = rowOf(Number(x.id)); return (
          <button key={x.id} type="button" onClick={() => { setNames({ ...names, [x.id]: { code: x.code, name: x.name, uom: x.uom || x.uom_code } }); setF({ ...f, lines: f.lines.concat([{ itemId: Number(x.id), qty: '' }]) }); setFind(''); }}>
            <Avatar code={x.code} size={28} /><span className="t"><b>{x.name}</b><small>{`${x.code} · ${num(row.on)} ${x.uom || x.uom_code || ''} in store · ${num(Math.max(0, row.free))} free`}</small></span><Icon name="plus" /></button>); })}</div> : null}
      </div>
      {f.lines.length ? (
        <div className="sr-lines">{f.lines.map((l, i) => { const m = meta(l.itemId); const row = rowOf(l.itemId); return (
          <div key={l.itemId} className="sr-line"><Avatar code={m.code} size={34} /><span className="t"><b>{m.name}</b><small>{`${m.code} · in store ${num(row.on)} · free ${num(Math.max(0, row.free))}${row.order ? ` · ${num(row.order)} on order` : ''}`}</small></span>
            <span className="ck-qty"><input className="inp num" inputMode="decimal" placeholder="0" value={l.qty} aria-label={`Quantity of ${m.name}`} onChange={(e) => { const ls = f.lines.slice(); ls[i] = { ...l, qty: clean(e.target.value) }; setF({ ...f, lines: ls }); }} /><small>{m.uom}</small></span>
            <button type="button" className="ck-x" aria-label={`Remove ${m.name}`} onClick={() => setF({ ...f, lines: f.lines.filter((_, j) => j !== i) })}>×</button></div>); })}</div>
      ) : <div className="empty" style={{ textAlign: 'left' }}>Add the items the store needs.</div>}
      <Field label="Note · optional"><Area value={f.note} onChange={(v) => setF({ ...f, note: v })} /></Field>
    </Modal>
  );
}
