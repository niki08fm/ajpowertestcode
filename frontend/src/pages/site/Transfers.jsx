import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Card, Banner, Chips, Tiles, Field, Inp, Area, Empty } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { D, todayIso, num, days } from '../../lib/fmt';

const N = (v) => Number(v) || 0;
const OPEN = ['AWAITING', 'TO_SEND', 'PART_SENT', 'IN_TRANSIT'];
const qtyText = (t) => (t.items.length === 1 ? `${num(t.requestedQty)} ${t.items[0].uom}` : num(t.requestedQty));
const clean = (v) => v.replace(/[^0-9.]/g, '');

/** Where a request is, as the prototype says it (ERP.transferState). */
function trState(t) {
  const left = t.requestedQty - t.sentQty;
  const unit = t.items.length === 1 ? ` ${t.items[0].uom}` : '';
  if (t.state === 'AWAITING') return ['Waiting for your answer', 'attention'];
  if (t.state === 'REJECTED') return ['Rejected', 'neutral'];
  if (t.state === 'CANCELLED') return ['Cancelled', 'neutral'];
  if (t.state === 'TO_SEND' || t.state === 'PART_SENT') return [`${t.sentQty > 0.0005 ? 'Part sent · ' : 'Accepted · '}${num(left)}${unit} still to send`, 'info'];
  return t.state === 'COMPLETE' ? ['Received there', 'done'] : ['On the road', 'info'];
}

/**
 * Send to another site (design/prototype: SCR.Requests, RequestModal,
 * DispatchModal). Procurement asks this site to send material it holds
 * to another site's PRN. The site accepts or rejects; once accepted it
 * dispatches on a delivery challan from its own stock, and the other
 * site receives it like any challan. Quantities only.
 */
export function SendRequests({ bare } = {}) {
  const { siteId } = useApp();
  const [tab, setTab] = useState('open');
  const [open, setOpen] = useState(null);
  const [send, setSend] = useState(null);
  const r = useApi(siteId ? `/transfers?fromSiteId=${siteId}&show=ALL` : null, [siteId]);
  const nav = useNavigate();
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Send to another site" sub="Procurement asks your site to send material it holds to another site. Answer, then dispatch it on a challan."
    actions={<Btn icon="sent" onClick={() => nav('/site/sent')}>Sent to other sites</Btn>} />;
  // inside Site transfers the page head and body are the page's own
  const wrap = (body) => (bare ? body : <>{head}<div className="page-body">{body}</div></>);
  if (!siteId) return wrap(<Banner tone="info">Pick a site at the top to see what has been asked of it.</Banner>);
  if (r.error) return wrap(<ErrorNote error={r.error} onRetry={r.reload} />);
  if (!r.data) return wrap(<Loading what="the requests" />);
  const today = todayIso();
  const all = r.data.rows;
  const isOpen = (t) => OPEN.includes(t.state);
  const list = all.filter((t) => (tab === 'open' ? isOpen(t) : !isOpen(t)));
  const need = (t) => t.neededBy || t.indent.neededBy;
  const late = all.filter((t) => isOpen(t) && need(t) && String(need(t)).slice(0, 10) < today).length;
  const rows = list.map((t) => {
    const nb = need(t); const pastDue = isOpen(t) && nb && String(nb).slice(0, 10) < today;
    const canAnswer = t.state === 'AWAITING' && canWrite(`/transfers/${t.id}/decide`);
    const canSend = (t.state === 'TO_SEND' || t.state === 'PART_SENT') && canWrite('/challans');
    return {
      id: t.docNo, date: `asked ${D(t.requestDate)}`, to: t.to.name, prn: t.indent.docNo || '—', need: nb ? D(nb) : '—', needTone: pastDue ? 'bad' : '',
      item: t.items[0] ? t.items[0].name + (t.items.length > 1 ? ` + ${t.items.length - 1} more` : '') : '—',
      a: qtyText(t), _s_a: t.requestedQty, s: num(t.sentQty), _s_s: t.sentQty, st: trState(t), _key: t.id, onClick: () => setOpen(t.id),
      x: canAnswer ? <Btn kind="sm pri" onClick={(e) => { e.stopPropagation(); setOpen(t.id); }}>Answer</Btn>
        : canSend ? <Btn kind="sm pri" onClick={(e) => { e.stopPropagation(); setSend(t.id); }}>Dispatch</Btn> : null,
    };
  });
  return (
    <>
      {wrap(<>
        {late ? <Banner tone="warn"><b>{`${late}${late === 1 ? ' request is' : ' requests are'} past the needed-by date.`}</b> Answer or send it today.</Banner> : null}
        <Chips items={[{ label: 'Open', n: all.filter(isOpen).length, on: tab === 'open', go: () => setTab('open') }, { label: 'Done', n: all.filter((t) => !isOpen(t)).length, on: tab === 'all', go: () => setTab('all') }]} />
        <Card flush>
          <DataTable minw={1000} rows={rows} empty="Nothing has been asked of your site."
            cols={[{ k: 'id', label: 'Request', kind: 'code', sub: 'date', w: 140 }, { k: 'to', label: 'Send to' }, { k: 'prn', label: 'For PRN', kind: 'code' }, { k: 'need', label: 'Needed by' },
              { k: 'item', label: 'Item' }, { k: 'a', label: 'Asked for', al: 'r' }, { k: 's', label: 'Sent', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }, { k: 'x', label: '', render: (row) => row.x }]} />
        </Card>
      </>)}
      {open ? <RequestModal id={open} onClose={() => setOpen(null)} onChanged={r.reload} onDispatch={(id) => { setOpen(null); setSend(id); }} /> : null}
      {send ? <DispatchModal id={send} onClose={() => setSend(null)} onSent={() => { setSend(null); r.reload(); }} /> : null}
    </>
  );
}

function RequestModal({ id, onClose, onChanged, onDispatch }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const r = useApi(`/transfers/${id}`, [id]);
  if (!r.data) return <Modal wide title="Request" onClose={onClose}>{r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : <Loading what="the request" />}</Modal>;
  const t = r.data;
  const can = t.state === 'AWAITING' && canWrite(`/transfers/${id}/decide`);
  const short = t.lines.some((l) => l.shortBy > 0.0005) && ['AWAITING', 'TO_SEND', 'PART_SENT'].includes(t.state);
  const nb = t.neededBy || t.indent.neededBy;
  const run = async (accept) => {
    setBusy(true);
    try {
      await api.post(`/transfers/${id}/decide`, { action: accept ? 'ACCEPTED' : 'REJECTED', note: note.trim() || undefined });
      toast(accept ? `${t.docNo} accepted. Dispatch it on a challan.` : `${t.docNo} rejected. ${t.origin === 'SITE' ? `${t.to.name} is told.` : 'Procurement finds it another way.'}`, 'ok');
      onChanged();
      if (accept && canWrite('/challans')) onDispatch(id); else onClose();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const one = t.lines.length === 1 ? ` ${t.lines[0].uom}` : '';
  return (
    <Modal wide title={t.docNo} sub={`${t.from.name} → ${t.to.name} · ${t.indent.docNo ? `for ${t.indent.docNo}` : `asked by ${t.to.name}, approved by Procurement`}`} onClose={onClose}
      footer={can ? <>
        <Btn kind="bad" disabled={busy || !note.trim()} title="Your site will not send it; Procurement finds it another way" onClick={() => run(false)}>Reject</Btn>
        <span className="sp" />
        <Btn kind="pri" disabled={busy} title="Your site agrees to send it, then dispatches it on a delivery challan" onClick={() => run(true)}>Accept</Btn>
      </> : <><span className="sp" />
        {(t.state === 'TO_SEND' || t.state === 'PART_SENT') && canWrite('/challans') ? <Btn kind="pri" onClick={() => onDispatch(id)}>Dispatch</Btn> : null}
        <Btn onClick={onClose}>Close</Btn></>}>
      <Tiles items={[
        { label: 'Asked for', value: `${num(t.requestedQty)}${one}` }, { label: 'Sent', value: `${num(t.sentQty)}${one}` },
        { label: 'Received there', value: `${num(t.ackedQty)}${one}` },
        { label: 'Needed by', value: nb ? D(nb) : '—', tone: nb && String(nb).slice(0, 10) < todayIso() && t.ackedQty < t.requestedQty - 0.0005 ? 'stopped' : '' },
      ]} />
      {short ? <Banner tone="bad">{t.lines.length === 1 ? `Your site holds only ${num(t.lines[0].heldQty)} ${t.lines[0].uom} of what is asked.` : 'Your site holds less than is asked of some items — see In our stock.'}</Banner> : null}
      {t.note ? <Banner tone="info">{`${t.origin === 'SITE' ? t.to.name : 'Procurement'}: “${t.note}”`}</Banner> : null}
      <DataTable tools={false} rows={t.lines.map((l) => ({ c: l.itemCode, i: l.itemName, u: l.uom, a: num(l.requestedQty), s: num(l.sentQty), h: num(l.heldQty), hTone: l.heldQty < l.requestedQty - l.sentQty - 0.0005 ? 'bad' : '', _key: l.lineId }))}
        cols={[{ k: 'c', label: 'Item code', kind: 'code' }, { k: 'i', label: 'Item' }, { k: 'u', label: 'Unit' }, { k: 'a', label: 'Asked for', al: 'r' }, { k: 's', label: 'Sent', al: 'r' }, { k: 'h', label: 'In our stock', al: 'r' }]} />
      {can ? <Field label={`Reason · required if you reject it — ${t.origin === 'SITE' ? `${t.to.name} and Procurement see` : 'Procurement sees'} this`}><Area value={note} onChange={setNote} /></Field>
        : <Banner tone="info">{t.state === 'AWAITING' ? 'Waiting on the site head to answer.' : `${trState({ ...t, items: t.lines.map((l) => ({ uom: l.uom })) })[0]}.${t.decideNote ? ` “${t.decideNote}”` : ''}`}</Banner>}
    </Modal>
  );
}

function DispatchModal({ id, onClose, onSent }) {
  const r = useApi(`/transfers/${id}`, [id]);
  if (!r.data) return <Modal wide title="Dispatch" onClose={onClose}>{r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : <Loading what="the request" />}</Modal>;
  return <DispatchForm t={r.data} onClose={onClose} onSent={onSent} />;
}

function DispatchForm({ t, onClose, onSent }) {
  const toast = useToast();
  const [f, setF] = useState({ at: todayIso(), vehicle: '', driver: '' });
  const lines = t.lines.filter((l) => l.pendingQty > 0.0005);
  const [qty, setQty] = useState(() => Object.fromEntries(lines.map((l) => [l.lineId, String(Math.max(0, Math.min(l.pendingQty, l.heldQty)))])));
  const [busy, setBusy] = useState(false);
  const short = lines.filter((l) => l.heldQty < l.pendingQty - 0.0005);
  const going = lines.filter((l) => N(qty[l.lineId]) > 0);
  const over = lines.filter((l) => N(qty[l.lineId]) > Math.min(l.pendingQty, l.heldQty) + 0.0005);
  const go = async () => {
    if (!going.length) { toast('Type how much to send now', 'bad'); return; }
    if (over.length) { toast(`${over[0].itemName}: more than ${over[0].heldQty < over[0].pendingQty ? 'your site holds' : 'is still to send'}`, 'bad'); return; }
    setBusy(true);
    try {
      const res = await api.post('/challans', {
        fromSiteId: t.from.id, toSiteId: t.to.id, dcDate: f.at, vehicleNo: f.vehicle.trim() || undefined, driver: f.driver.trim() || undefined,
        dispatch: true, lines: going.map((l) => ({ itemId: l.itemId, qty: N(qty[l.lineId]), trId: t.id })),
      });
      toast(`${res.docNo} dispatched to ${t.to.name}.`, 'ok');
      onSent();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={`Dispatch for ${t.docNo}`} sub={`${t.from.name} → ${t.to.name}`} onClose={onClose}
      footer={<><span className="sp" /><Btn onClick={onClose}>Cancel</Btn><Btn kind="pri" disabled={busy} onClick={go}>Dispatch</Btn></>}>
      {short.length ? <Banner tone="bad">{short.length === 1 && lines.length === 1 ? `Your site holds only ${num(short[0].heldQty)} ${short[0].uom}. Send what you have; the rest stays on the request.` : 'Your site holds less than is still to send of some items. Send what you have; the rest stays on the request.'}</Banner> : null}
      <Banner tone="info">This writes a delivery challan from your site. {t.to.name} confirms receipt of it like any other challan.</Banner>
      <div className="form" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <Field label="Dispatch date"><Inp type="date" value={f.at} max={todayIso()} onChange={(v) => setF({ ...f, at: v })} /></Field>
        <Field label="Vehicle number · optional"><Inp value={f.vehicle} onChange={(v) => setF({ ...f, vehicle: v })} /></Field>
        <Field label="Driver’s name · optional"><Inp value={f.driver} onChange={(v) => setF({ ...f, driver: v })} /></Field>
      </div>
      <div className="tw"><table className="bq"><thead><tr><th style={{ width: '110px' }}>Item code</th><th>Item</th><th className="r" style={{ width: '100px' }}>Still to send</th><th className="r" style={{ width: '100px' }}>In our stock</th><th className="r" style={{ width: '120px' }}>Send now</th></tr></thead>
        <tbody>{lines.map((l) => (
          <tr key={l.lineId}><td><span className="code">{l.itemCode}</span></td><td>{l.itemName}</td><td className="r mono">{num(l.pendingQty)}</td><td className="r mono">{num(l.heldQty)}</td>
            <td><input className="inp num" inputMode="decimal" aria-label={`Quantity of ${l.itemName} to send`} value={qty[l.lineId] || ''} onChange={(e) => setQty({ ...qty, [l.lineId]: clean(e.target.value) })} /></td></tr>
        ))}</tbody></table></div>
    </Modal>
  );
}

/**
 * Sent to other sites (design/prototype: SCR.Sent, ReorderModal): every
 * challan this site wrote to another site, and the reorder of what it
 * sent away. The reorder is a real PRN that does not count against the
 * BOQ a second time.
 */
export function SentElsewhere() {
  const { siteId } = useApp();
  const nav = useNavigate();
  const [reorder, setReorder] = useState(false);
  const hist = useApi(siteId ? `/transfers/site/${siteId}/history` : null, [siteId]);
  const lent = useApi(siteId ? `/transfers/site/${siteId}/lent-out?show=ALL` : null, [siteId]);
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Sent to other sites" sub="What your site sent to another site, and reordering it from the store." />;
  if (!siteId) return <>{head}<div className="page-body"><Banner tone="info">Pick a site at the top.</Banner></div></>;
  const err = hist.error || lent.error;
  if (err) return <>{head}<div className="page-body"><ErrorNote error={err} onRetry={() => { hist.reload(); lent.reload(); }} /></div></>;
  if (!hist.data || !lent.data) return <>{head}<div className="page-body"><Loading what="what was sent" /></div></>;
  const tot = lent.data.totals;
  const today = todayIso();
  const rows = hist.data.docs.map((d) => {
    const left = Math.max(0, d.sentQty - d.ackedQty); const n = days(d.date, today);
    const st = d.state === 'ACKED' || left < 0.0005 ? ['Received in full', 'done']
      : d.ackedQty > 0.0005 ? [`Part received · ${num(left)} not yet`, 'stopped'] : [`On the road · ${n ? `${n} ${n === 1 ? 'day' : 'days'}` : 'today'}`, n > 3 ? 'attention' : 'info'];
    return { id: d.docNo, date: D(d.date), to: d.to.name, prn: d.prns || '—', n: d.lineCount, s: num(d.sentQty), r: num(d.ackedQty), w: left > 0.0005 ? num(left) : '—', st, _key: d.dcId, onClick: () => nav(`/challans/${d.dcId}`) };
  });
  return (
    <>
      {head}
      <div className="page-body">
        <div className="gap"><span style={{ flex: 1 }} />
          <Btn kind="pri" disabled={tot.toReorder <= 0.0005 || !canWrite(`/transfers/site/${siteId}/reorder`)} title={tot.toReorder <= 0.0005 ? 'Nothing sent out is waiting to be replaced' : null} onClick={() => setReorder(true)}>Reorder what was sent</Btn></div>
        <Tiles items={[{ label: 'Delivery challans sent', value: hist.data.docs.length }, { label: 'Units sent to other sites', value: num(tot.lent) }, { label: 'Units already reordered', value: num(tot.reordered) }, { label: 'Units still to reorder', value: num(tot.toReorder), tone: tot.toReorder > 0.0005 ? 'attention' : '' }]} />
        <Banner tone="info">What your site sent to another site leaves its stock. Reorder it from the store when you need it back — the replacement PRN does not count against the BOQ.</Banner>
        <Card title="Sent, challan by challan" flush>
          <DataTable minw={860} rows={rows} empty="This site has sent nothing to another site."
            cols={[{ k: 'id', label: 'Challan', kind: 'code', sub: 'date' }, { k: 'to', label: 'Sent to' }, { k: 'prn', label: 'For PRN', kind: 'code' }, { k: 'n', label: 'Items', al: 'r' }, { k: 's', label: 'Sent', al: 'r' }, { k: 'r', label: 'Received there', al: 'r' }, { k: 'w', label: 'On the road', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }]} />
        </Card>
      </div>
      {reorder ? <ReorderModal siteId={siteId} site={hist.data.site} rows={lent.data.rows.filter((x) => x.toReorderQty > 0.0005)} onClose={() => setReorder(false)} onSaved={() => { setReorder(false); lent.reload(); }} /> : null}
    </>
  );
}

function ReorderModal({ siteId, site, rows, onClose, onSaved }) {
  const toast = useToast();
  const nav = useNavigate();
  const [q, setQ] = useState({});
  const [need, setNeed] = useState('');
  const [busy, setBusy] = useState(false);
  const going = rows.filter((x) => N(q[x.itemId]) > 0);
  const save = async () => {
    const over = going.find((x) => N(q[x.itemId]) > x.toReorderQty + 0.0005);
    if (over) { toast(`${over.itemName}: only ${num(over.toReorderQty)} is left to reorder`, 'bad'); return; }
    setBusy(true);
    try {
      const r = await api.post(`/transfers/site/${siteId}/reorder`, { indentDate: todayIso(), neededBy: need || null, lines: going.map((x) => ({ itemId: x.itemId, qty: N(q[x.itemId]) })) });
      toast(`${r.docNo} raised and sent for approval. It does not count against the BOQ.`, 'ok');
      onSaved();
      if (r.id) nav(`/indents/${r.id}`);
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <Modal wide title="Reorder what was sent" sub={site?.name} onClose={onClose}
      footer={<><span className="sp" /><Btn onClick={onClose}>Cancel</Btn><Btn kind="pri" disabled={busy || !going.length} onClick={save}>Raise the PRN</Btn></>}>
      <Banner tone="info">This raises a real PRN to the store for what your site sent away. It replaces stock the site already had, so it does <b>not</b> count against the BOQ a second time. It is approved like any other PRN.</Banner>
      <div className="form"><Field label="Needed by · optional"><Inp type="date" value={need} min={todayIso()} onChange={setNeed} /></Field></div>
      <div className="tw"><table className="bq"><thead><tr><th style={{ width: '110px' }}>Item code</th><th>Item</th><th className="r">Sent out</th><th className="r">Already reordered</th><th className="r">Still to reorder</th><th className="r">In our stock</th><th className="r" style={{ width: '120px' }}>Reorder now</th></tr></thead>
        <tbody>{rows.length ? rows.map((x) => (
          <tr key={x.itemId}><td><span className="code">{x.itemCode}</span></td><td>{x.itemName}</td><td className="r mono">{num(x.lentQty)}</td><td className="r mono">{num(x.reorderedQty)}</td><td className="r mono"><b>{num(x.toReorderQty)}</b></td><td className="r mono">{num(x.onShelfQty)}</td>
            <td><input className="inp num" placeholder="0" inputMode="decimal" aria-label={`Quantity of ${x.itemName} to reorder`} value={q[x.itemId] || ''} onChange={(e) => setQ({ ...q, [x.itemId]: clean(e.target.value) })} /></td></tr>
        )) : <tr><td colSpan="7"><Empty title="Nothing left to reorder">Everything sent out has been reordered.</Empty></td></tr>}</tbody></table></div>
    </Modal>
  );
}
