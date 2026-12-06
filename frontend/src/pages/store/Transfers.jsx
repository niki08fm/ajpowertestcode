import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, Modal, Banner } from '../../components/ui';
import DataTable from '../../components/DataTable';
import { Btn, Card, Chips, Tag, Field, Inp, Area, Sel, Empty, Tiles } from '../../components/proto';
import { D, num, todayIso } from '../../lib/fmt';
import { plural, clean, r3, itemsText } from './common';

/**
 * Store transfers (6 Dec 2026): every branch has its own central store —
 * Hyderabad, Pune, Bengaluru — and stock moves between them only with
 * Procurement's approval.
 *
 *   the store that sends raises it (ST/…): what, how much, why
 *   Procurement approves it, or says why not
 *   the store that sends packs it on a challan; the other store signs for it
 *
 * From the moment it is raised the quantity is held at the sending store,
 * so it is not promised to a PRN as well.
 */
export const ST_STATE = {
  APPROVAL: ['With Procurement', 'attention'], TO_SEND: ['Approved · to send', 'info'], PART_SENT: ['Part sent', 'attention'],
  IN_TRANSIT: ['On the road', 'info'], COMPLETE: ['Received', 'done'], DECLINED: ['Rejected by Procurement', 'stopped'],
  REJECTED: ['Rejected', 'stopped'], CANCELLED: ['Cancelled', 'neutral'],
};
const stTag = (s) => ST_STATE[s] || [s, 'neutral'];
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export default function StoreTransfers() {
  const nav = useNavigate();
  const { storeId, allStores, access } = useApp();
  const me = allStores.find((x) => x.id === storeId);
  const isStore = access?.role === 'Store';
  // a store sees its own (sent and received); Procurement and Management, with no store chosen, see them all
  const mine = isStore && storeId;
  const r = useApi(`/transfers?origin=STORES&show=ALL${mine ? `&storeOf=${storeId}` : ''}`, [storeId, mine]);
  const [tab, setTab] = useState('open');
  const [raise, setRaise] = useState(false);
  const head = (
    <PageHead back={{ to: '/', label: 'Home' }} title="Store transfers"
      sub="Send stock to another central store — with Procurement's approval — and receive what other stores send you."
      actions={isStore && me ? <Btn kind="pri" icon="plus" onClick={() => setRaise(true)}>New transfer</Btn> : null} />
  );
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the transfers" /></div></>;
  const rows = r.data.rows;
  const done = (x) => ['COMPLETE', 'DECLINED', 'REJECTED', 'CANCELLED'].includes(x.state);
  const out = mine ? rows.filter((x) => x.from.id === storeId && !done(x)) : rows.filter((x) => !done(x));
  const inc = mine ? rows.filter((x) => x.to.id === storeId && !done(x)) : [];
  const list = tab === 'out' ? out : tab === 'in' ? inc : tab === 'done' ? rows.filter(done) : rows.filter((x) => !done(x));
  const toSend = out.filter((x) => ['TO_SEND', 'PART_SENT'].includes(x.state)).length;
  const toReceive = inc.filter((x) => x.state === 'IN_TRANSIT' || x.state === 'PART_SENT').length;
  return (
    <>
      {head}
      <div className="page-body">
        <Tiles items={[
          { label: 'With Procurement', value: out.filter((x) => x.state === 'APPROVAL').length, sub: mine ? 'raised by this store' : 'waiting for approval' },
          { label: 'Approved · to send', value: toSend, tone: toSend ? 'attention' : undefined },
          mine ? { label: 'Coming to this store', value: inc.filter((x) => x.state !== 'APPROVAL').length, sub: `${toReceive} on the road` }
            : { label: 'On the road', value: rows.filter((x) => x.state === 'IN_TRANSIT').length },
          { label: 'Done', value: rows.filter(done).length }]} />
        <Chips items={(mine ? [['open', 'Open', rows.filter((x) => !done(x)).length], ['out', `Sending from ${me?.name || 'this store'}`, out.length], ['in', 'Coming in', inc.length], ['done', 'Done', rows.filter(done).length]]
          : [['open', 'Open', rows.filter((x) => !done(x)).length], ['done', 'Done', rows.filter(done).length]])
          .map(([k, l, n]) => ({ label: l, n, on: tab === k, go: () => setTab(k) }))} />
        <Card flush>
          {list.length ? (
            <DataTable minw={880} empty="Nothing here."
              cols={[{ k: 'no', label: 'Transfer', kind: 'code', sub: 'raised' }, { k: 'route', label: 'From → to', sub: 'dir' }, { k: 'items', label: 'What' },
                { k: 'need', label: 'Needed by' }, { k: 'st', label: 'Where it stands', kind: 'tag' }, { k: 'go', label: '', render: (x) => x.go }]}
              rows={list.map((x) => {
                const sending = x.from.id === storeId;
                const act = !mine ? null : sending && ['TO_SEND', 'PART_SENT'].includes(x.state) ? 'Send' : !sending && x.state === 'IN_TRANSIT' ? 'Receive' : null;
                return {
                  no: x.docNo, raised: `${x.raisedBy || '—'} · ${D(x.requestDate)}`, route: `${x.from.name} → ${x.to.name}`,
                  dir: !mine ? `${x.from.name.replace(/central\s*store/i, '').replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '') || x.from.name} sends` : sending ? 'We send' : 'We receive', items: itemsText(x.items.map((i) => `${num(i.requestedQty)} ${i.uom} ${i.name}`)),
                  need: x.neededBy ? D(x.neededBy, true) : '—', st: stTag(x.state),
                  go: act ? <Btn kind="sm pri" onClick={(e) => { e.stopPropagation(); nav(`/store/transfers/${x.id}`); }}>{act}</Btn> : null,
                  _key: x.id, onClick: () => nav(`/store/transfers/${x.id}`),
                };
              })} />
          ) : <Empty title={tab === 'done' ? 'Nothing finished yet' : 'No open transfers'}>{isStore ? 'Raise one with New transfer: Procurement approves it before anything leaves.' : 'Transfers between the central stores show here.'}</Empty>}
        </Card>
      </div>
      {raise ? <RaiseTransfer from={me} stores={allStores.filter((x) => x.id !== storeId)} onClose={() => setRaise(false)} onDone={(id) => { setRaise(false); nav(`/store/transfers/${id}`); }} /> : null}
    </>
  );
}

/** Raise a store transfer: to which store, what (from the free stock), when, and why. */
function RaiseTransfer({ from, stores, onClose, onDone }) {
  const toast = useToast();
  const st = useApi(`/transfers/stores/${from.id}/free`, [from.id]);
  const [f, setF] = useState({ to: stores[0] ? String(stores[0].id) : '', need: addDays(3), why: '', find: '' });
  const [qty, setQty] = useState({});
  const [busy, setBusy] = useState(false);
  const items = st.data?.items || [];
  const shown = useMemo(() => {
    const w = f.find.trim().toLowerCase();
    return items.filter((x) => x.free > 0.0005 || Number(qty[x.itemId]) > 0).filter((x) => !w || `${x.code} ${x.name}`.toLowerCase().includes(w));
  }, [items, f.find, qty]);
  const picked = items.filter((x) => Number(qty[x.itemId]) > 0);
  const bad = picked.filter((x) => Number(qty[x.itemId]) > x.free + 0.0005);
  const ok = f.to && picked.length && !bad.length && f.why.trim().length >= 3;
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post('/transfers/stores', { fromStoreId: from.id, toStoreId: Number(f.to), requestDate: todayIso(), neededBy: f.need || null,
        note: f.why.trim(), lines: picked.map((x) => ({ itemId: x.itemId, qty: Number(qty[x.itemId]) })) });
      toast(r.message, 'ok'); onDone(r.id);
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  return (
    <Modal wide title="New store transfer" sub={`From ${from.name} · goes to Procurement for approval, then you send it`} onClose={onClose}
      footer={<><span className="muted" style={{ marginRight: 'auto', fontSize: 12.5 }}>{bad.length ? `${plural(bad.length, 'item')} past what is free` : picked.length ? `${plural(picked.length, 'item')} · held at ${from.name} from now` : 'Type a quantity against what to send'}</span>
        <Btn onClick={onClose}>Cancel</Btn><Btn kind="pri" disabled={!ok || busy} onClick={send}>Send to Procurement</Btn></>}>
      <div className="vstack">
        <div className="st-f">
          <Field label="To"><Sel value={f.to} onChange={(v) => setF({ ...f, to: v })} options={stores.map((x) => [String(x.id), x.name])} label="Store that receives" /></Field>
          <Field label="Needed by"><Inp type="date" value={f.need} onChange={(v) => setF({ ...f, need: v })} label="Needed by" /></Field>
          <Field label="Why · Procurement reads this"><Inp value={f.why} onChange={(v) => setF({ ...f, why: v })} placeholder="e.g. Hyderabad is short of 25 sq mm cable for Kokapet" label="Why" /></Field>
        </div>
        <div className="gap" style={{ justifyContent: 'space-between' }}>
          <b>{`What ${from.name} has free`}</b>
          <Inp value={f.find} onChange={(v) => setF({ ...f, find: v })} placeholder="Find an item…" label="Find an item" w="260px" />
        </div>
        {st.error ? <ErrorNote error={st.error} onRetry={st.reload} /> : !st.data ? <Loading what="the free stock" /> : (
          <div className="tw" style={{ maxHeight: '46vh' }}><table className="t erp">
            <thead><tr><th>Item</th><th className="r">On the shelf</th><th className="r">Held</th><th className="r">Free</th><th className="r" style={{ width: 130 }}>Send</th></tr></thead>
            <tbody>{shown.length ? shown.map((x) => {
              const v = qty[x.itemId] ?? ''; const over = Number(v) > x.free + 0.0005;
              return (
                <tr key={x.itemId}><td><b>{x.name}</b><small className="muted" style={{ display: 'block' }}>{`${x.code} · ${x.uom}`}</small></td>
                  <td className="r mono">{num(x.shelf)}</td><td className="r mono">{x.held > 0.0005 ? num(x.held) : '—'}</td><td className="r mono"><b>{num(x.free)}</b></td>
                  <td className="r"><input className={`inp num${over ? ' bad' : ''}`} inputMode="decimal" value={v} placeholder="0" aria-label={`Send ${x.name}`}
                    onChange={(e) => setQty({ ...qty, [x.itemId]: clean(e.target.value) })} />{over ? <small className="bad-t" style={{ display: 'block' }}>{`only ${num(x.free)} free`}</small> : null}</td></tr>
              );
            }) : <tr><td colSpan={5} className="muted">{items.length ? 'Nothing matches.' : 'Nothing free on the shelf.'}</td></tr>}</tbody>
          </table></div>
        )}
      </div>
    </Modal>
  );
}

/** One store transfer: what, where it stands; send it (the store that sends) or sign for it (the store that receives). */
export function StoreTransfer() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { storeId, access } = useApp();
  const r = useApi(`/transfers/${id}`, [id]);
  const [send, setSend] = useState(false);
  const [recv, setRecv] = useState(null);
  const [busy, setBusy] = useState(false);
  const head = (t) => <PageHead back={{ to: '/store/transfers', label: 'Store transfers' }} title={t || 'Store transfer'} sub={r.data ? `${r.data.from.name} → ${r.data.to.name}` : ''} />;
  if (r.error) return <>{head()}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head()}<div className="page-body"><Loading what="the transfer" /></div></>;
  const x = r.data;
  const isStore = access?.role === 'Store';
  const sending = isStore && x.from.id === storeId;
  const receiving = isStore && x.to.id === storeId;
  const canSend = sending && ['TO_SEND', 'PART_SENT'].includes(x.state);
  const cancel = async () => {
    setBusy(true);
    try { await api.post(`/transfers/${x.id}/cancel`, {}); toast(`${x.docNo} cancelled.`, 'ok'); r.reload(); } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  const [tl, tone] = stTag(x.state);
  return (
    <>
      {head(x.docNo)}
      <div className="page-body">
        <div className="gap"><Tag tone={tone}>{tl}</Tag>{x.daysLate ? <Tag tone="stopped">{`${x.daysLate} ${x.daysLate === 1 ? 'day' : 'days'} late`}</Tag> : null}<span className="sp" />
          {sending && x.state === 'APPROVAL' ? <Btn disabled={busy} onClick={cancel}>Cancel the transfer</Btn> : null}
          {canSend ? <Btn kind="pri" icon="truck" onClick={() => setSend(true)}>{`Send to ${x.to.name}`}</Btn> : null}</div>
        {x.state === 'APPROVAL' ? <Banner tone="info">{`With Procurement for approval. Nothing leaves ${x.from.name} until they approve it; the quantity is held there meanwhile.`}</Banner> : null}
        {x.state === 'DECLINED' ? <Banner tone="bad">{`Rejected by ${x.procBy || 'Procurement'}${x.procNote ? `: “${x.procNote}”` : ''}. The stock is free again at ${x.from.name}.`}</Banner> : null}
        {canSend ? <Banner tone="ok">{`Approved by ${x.procBy || 'Procurement'}${x.procNote ? ` — “${x.procNote}”` : ''}. Pack it and send it on a challan; ${x.to.name} signs for it when it arrives.`}</Banner> : null}
        <dl className="dp-facts st-facts">
          {[['From', x.from.name], ['To', x.to.name], ['Raised', `${x.raisedBy || '—'} · ${D(x.requestDate, true)}`], ['Needed by', x.neededBy ? D(x.neededBy, true) : '—'],
            ['Procurement', x.procAt ? `${x.procBy || '—'} · ${D(String(x.procAt).slice(0, 10), true)}` : 'Not yet']].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        {x.note ? <Card title="Why"><p style={{ margin: 0 }}>{x.note}</p></Card> : null}
        <Card title="What goes" flush>
          <div className="tw"><table className="t erp"><thead><tr><th>Item</th><th className="r">Asked</th><th className="r">Sent</th><th className="r">Received</th><th className="r">Still to send</th></tr></thead>
            <tbody>{x.lines.map((l) => (
              <tr key={l.lineId}><td><b>{l.itemName}</b><small className="muted" style={{ display: 'block' }}>{`${l.itemCode} · ${l.uom}${l.make ? ` · ${l.make}` : ''}`}</small></td>
                <td className="r mono">{num(l.requestedQty)}</td><td className="r mono">{l.sentQty ? num(l.sentQty) : '—'}</td>
                <td className="r mono">{l.ackedQty ? num(l.ackedQty) : '—'}</td><td className={`r mono${l.pendingQty > 0.0005 ? ' warn-t' : ''}`}>{l.pendingQty > 0.0005 ? num(l.pendingQty) : '—'}</td></tr>
            ))}</tbody></table></div>
        </Card>
        <Card title="Challans" sub={x.challans.length ? 'Each lorry that has gone against this transfer' : 'Nothing has gone yet'} flush>
          {x.challans.length ? (
            <div className="tw"><table className="t erp"><thead><tr><th>Challan</th><th>Date</th><th className="r">Sent</th><th className="r">Received</th><th className="r">On the road</th><th /></tr></thead>
              <tbody>{x.challans.map((c) => (
                <tr key={c.dc_id}><td><button type="button" className="iv-po-no" onClick={() => nav(`/challans/${c.dc_id}`)}>{c.doc_no}</button></td><td>{D(c.dc_date, true)}</td>
                  <td className="r mono">{num(c.sent_qty)}</td><td className="r mono">{Number(c.acked_qty) ? num(c.acked_qty) : '—'}</td>
                  <td className="r mono">{Number(c.in_transit_qty) > 0.0005 ? num(c.in_transit_qty) : '—'}</td>
                  <td className="r">{receiving && Number(c.in_transit_qty) > 0.0005 ? <Btn kind="sm pri" onClick={() => setRecv(c.dc_id)}>Receive</Btn> : null}</td></tr>
              ))}</tbody></table></div>
          ) : null}
        </Card>
      </div>
      {send ? <SendTransfer t={x} onClose={() => setSend(false)} onDone={() => { setSend(false); r.reload(); }} /> : null}
      {recv ? <ReceiveChallan dcId={recv} onClose={() => setRecv(null)} onDone={() => { setRecv(null); r.reload(); }} /> : null}
    </>
  );
}

/** The sending store packs an approved transfer on one challan. */
function SendTransfer({ t, onClose, onDone }) {
  const toast = useToast();
  const left = t.lines.filter((l) => l.pendingQty > 0.0005);
  const [qty, setQty] = useState(Object.fromEntries(left.map((l) => [l.lineId, String(r3(Math.min(l.pendingQty, l.heldQty)))])));
  const [f, setF] = useState({ vehicle: '', driver: '', phone: '' });
  const [busy, setBusy] = useState(false);
  const rows = left.map((l) => ({ l, q: Number(qty[l.lineId]) || 0 }));
  const bad = rows.filter(({ l, q }) => q > l.pendingQty + 0.0005 || q > l.heldQty + 0.0005);
  const go = rows.filter(({ q }) => q > 0.0005);
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post('/challans', { fromSiteId: t.from.id, toSiteId: t.to.id, dcDate: todayIso(), dispatch: true,
        vehicleNo: f.vehicle.trim() || undefined, driver: f.driver.trim() || undefined, driverPhone: f.phone.trim() || undefined,
        note: `Against ${t.docNo}`, lines: go.map(({ l, q }) => ({ trId: t.id, itemId: l.itemId, qty: q })) });
      toast(`${r.docNo} dispatched to ${t.to.name}.`, 'ok'); onDone();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  return (
    <Modal wide title={`Send ${t.docNo}`} sub={`${t.from.name} → ${t.to.name} · one challan, dispatched now`} onClose={onClose}
      footer={<><span className="muted" style={{ marginRight: 'auto', fontSize: 12.5 }}>{bad.length ? 'More than is left, or than is on the shelf' : `${plural(go.length, 'item')} on the challan`}</span>
        <Btn onClick={onClose}>Cancel</Btn><Btn kind="pri" icon="truck" disabled={!go.length || bad.length > 0 || busy} onClick={send}>Dispatch</Btn></>}>
      <div className="vstack">
        <div className="tw"><table className="t erp"><thead><tr><th>Item</th><th className="r">Still to send</th><th className="r">On the shelf</th><th className="r" style={{ width: 130 }}>Send now</th></tr></thead>
          <tbody>{rows.map(({ l, q }) => (
            <tr key={l.lineId}><td><b>{l.itemName}</b><small className="muted" style={{ display: 'block' }}>{`${l.itemCode} · ${l.uom}`}</small></td>
              <td className="r mono">{num(l.pendingQty)}</td><td className="r mono">{num(l.heldQty)}</td>
              <td className="r"><input className={`inp num${q > l.pendingQty + 0.0005 || q > l.heldQty + 0.0005 ? ' bad' : ''}`} inputMode="decimal" value={qty[l.lineId]} aria-label={`Send ${l.itemName}`}
                onChange={(e) => setQty({ ...qty, [l.lineId]: clean(e.target.value) })} /></td></tr>
          ))}</tbody></table></div>
        <div className="st-f">
          <Field label="Vehicle number"><Inp value={f.vehicle} onChange={(v) => setF({ ...f, vehicle: v })} placeholder="TS 09 AB 1234" label="Vehicle number" /></Field>
          <Field label="Driver"><Inp value={f.driver} onChange={(v) => setF({ ...f, driver: v })} label="Driver" /></Field>
          <Field label="Driver's phone"><Inp value={f.phone} onChange={(v) => setF({ ...f, phone: v })} label="Driver's phone" /></Field>
        </div>
      </div>
    </Modal>
  );
}

/** The receiving store signs for what arrived — all of it, or part, with a remark for what is short. */
function ReceiveChallan({ dcId, onClose, onDone }) {
  const toast = useToast();
  const r = useApi(`/challans/${dcId}`, [dcId]);
  const [qty, setQty] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const lines = (r.data?.lines || []).filter((l) => Number(l.in_transit_qty) > 0.0005);
  const q = qty || Object.fromEntries(lines.map((l) => [l.dc_line_id, String(r3(l.in_transit_qty))]));
  const go = lines.map((l) => ({ l, n: Number(q[l.dc_line_id]) || 0 }));
  const bad = go.filter(({ l, n }) => n > Number(l.in_transit_qty) + 0.0005);
  const short = go.filter(({ l, n }) => n < Number(l.in_transit_qty) - 0.0005);
  const sign = async () => {
    setBusy(true);
    try {
      await api.post(`/challans/${dcId}/acknowledge`, { ackDate: todayIso(), note: note.trim() || undefined,
        lines: go.filter(({ n }) => n > 0.0005).map(({ l, n }) => ({ dcLineId: l.dc_line_id, qty: n })) });
      toast(short.length ? `Received in part — Procurement and the sending store are told what is short.` : 'Received in full. It is on your shelf.', 'ok'); onDone();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  return (
    <Modal wide title={`Receive ${r.data?.doc_no || ''}`} sub={r.data ? `From ${r.data.from_name} · count what came off the lorry` : ''} onClose={onClose}
      footer={<><span className="muted" style={{ marginRight: 'auto', fontSize: 12.5 }}>{bad.length ? 'More than was sent' : short.length ? `${plural(short.length, 'item')} short — say why below` : 'Everything as sent'}</span>
        <Btn onClick={onClose}>Cancel</Btn><Btn kind="pri" disabled={!lines.length || bad.length > 0 || !go.some(({ n }) => n > 0.0005) || (short.length > 0 && note.trim().length < 3) || busy} onClick={sign}>Sign for it</Btn></>}>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the challan" /> : (
        <div className="vstack">
          <div className="tw"><table className="t erp"><thead><tr><th>Item</th><th className="r">Sent</th><th className="r" style={{ width: 130 }}>Received</th></tr></thead>
            <tbody>{go.map(({ l, n }) => (
              <tr key={l.dc_line_id}><td><b>{l.item_name}</b><small className="muted" style={{ display: 'block' }}>{`${l.item_code} · ${l.uom}`}</small></td>
                <td className="r mono">{num(l.in_transit_qty)}</td>
                <td className="r"><input className={`inp num${n > Number(l.in_transit_qty) + 0.0005 ? ' bad' : ''}`} inputMode="decimal" value={q[l.dc_line_id]} aria-label={`Received ${l.item_name}`}
                  onChange={(e) => setQty({ ...q, [l.dc_line_id]: clean(e.target.value) })} /></td></tr>
            ))}</tbody></table></div>
          <Field label={short.length ? 'What is short, and why · needed' : 'Note (optional)'}><Area value={note} onChange={setNote} /></Field>
        </div>
      )}
    </Modal>
  );
}
