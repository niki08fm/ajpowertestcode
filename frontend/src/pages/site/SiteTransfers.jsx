import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Card, Banner, Chips, Field, Inp, Area, Empty, Tag, DocTop, MoreTabs } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { SendRequests } from './Transfers';
import { D, todayIso, num } from '../../lib/fmt';

/**
 * Site transfers. A site asks any other site of its branch for material
 * that site holds — a TI, with no PRN behind it. Procurement approves it
 * first; then the site asked accepts and packs and sends it on a challan,
 * or rejects it. The asking site receives it under Receive deliveries.
 * The other tab is what other sites (or Procurement) ask of this site.
 * Quantities only, no money.
 */
const N = (v) => Number(v) || 0;
const OPEN = ['APPROVAL', 'AWAITING', 'TO_SEND', 'PART_SENT', 'IN_TRANSIT'];
const clean = (v) => v.replace(/[^0-9.]/g, '');
// a timestamp is stored in UTC; the day it happened is the local one
const day = (ts) => { if (!ts) return ''; const d = new Date(ts); return Number.isNaN(d.getTime()) ? '' : D(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); };

/** Where a request this site made stands, in its words. */
export function askState(t) {
  const from = t.from.name;
  switch (t.state) {
    case 'APPROVAL': return ['With Procurement for approval', 'info'];
    case 'DECLINED': return ['Rejected by Procurement', 'stopped'];
    case 'AWAITING': return [`Approved · waiting for ${from}`, 'info'];
    case 'REJECTED': return [`Rejected by ${from}`, 'stopped'];
    case 'TO_SEND': return [`Accepted · ${from} is packing`, 'info'];
    case 'PART_SENT': return ['Part sent', 'info'];
    case 'IN_TRANSIT': return ['On the road · receive it', 'attention'];
    case 'COMPLETE': return ['Received', 'done'];
    case 'CANCELLED': return ['Cancelled', 'neutral'];
    default: return [t.state, 'neutral'];
  }
}

export default function SiteTransfers() {
  const { siteId } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'send' ? 'send' : 'ask';
  const asked = useApi(siteId ? `/transfers?toSiteId=${siteId}&origin=SITE&show=ALL` : null, [siteId]);
  const ofUs = useApi(siteId ? `/transfers?fromSiteId=${siteId}` : null, [siteId]);
  const canAsk = canWrite('/transfers/ask');
  const head = (
    <PageHead title="Site transfers" sub="Ask another site for material it holds, and answer what is asked of your site."
      actions={<>
        <Btn icon="flow" onClick={() => nav('/site/sent')}>Sent to other sites</Btn>
        {canAsk && siteId ? <Btn kind="pri" icon="plus" onClick={() => nav('/site/transfers/new')}>Ask another site</Btn> : null}
      </>} />
  );
  const waiting = (ofUs.data?.rows || []).filter((t) => t.state === 'AWAITING').length;
  const mineOpen = (asked.data?.rows || []).filter((t) => OPEN.includes(t.state)).length;
  return (
    <>
      {head}
      <div className="page-body">
        <div className="tabbar" role="tablist" aria-label="Site transfers">
          <button type="button" role="tab" aria-selected={tab === 'ask' ? 'true' : 'false'} onClick={() => setSp({}, { replace: true })}>
            Asked by us{mineOpen ? <span className="n">{mineOpen}</span> : null}</button>
          <button type="button" role="tab" aria-selected={tab === 'send' ? 'true' : 'false'} onClick={() => setSp({ tab: 'send' }, { replace: true })}>
            Asked of us{waiting ? <span className="n">{waiting}</span> : null}</button>
        </div>
        {tab === 'send' ? <SendRequests bare /> : <AskedByUs r={asked} />}
      </div>
    </>
  );
}

function AskedByUs({ r }) {
  const { siteId } = useApp();
  const nav = useNavigate();
  const [show, setShow] = useState('open');
  if (!siteId) return <Banner tone="info">Pick a site at the top.</Banner>;
  if (r.error) return <ErrorNote error={r.error} onRetry={r.reload} />;
  if (!r.data) return <Loading what="your requests" />;
  const all = r.data.rows;
  const isOpen = (t) => OPEN.includes(t.state);
  const list = all.filter((t) => (show === 'open' ? isOpen(t) : !isOpen(t)));
  const today = todayIso();
  const rows = list.map((t) => {
    const late = isOpen(t) && t.neededBy && String(t.neededBy).slice(0, 10) < today;
    const unit = t.items.length === 1 ? ` ${t.items[0].uom}` : '';
    return {
      id: t.docNo, date: D(t.requestDate), from: t.from.name,
      item: t.items[0] ? t.items[0].name + (t.items.length > 1 ? ` + ${t.items.length - 1} more` : '') : '—',
      a: `${num(t.requestedQty)}${unit}`, _s_a: t.requestedQty, g: t.ackedQty > 0.0005 ? `${num(t.ackedQty)}${unit}` : '—', _s_g: t.ackedQty,
      need: t.neededBy ? D(t.neededBy) : '—', needTone: late ? 'bad' : '', st: askState(t), _key: t.id, onClick: () => nav(`/site/transfers/${t.id}`),
    };
  });
  return (
    <>
      <Chips items={[{ label: 'Open', n: all.filter(isOpen).length, on: show === 'open', go: () => setShow('open') },
        { label: 'Closed', n: all.filter((t) => !isOpen(t)).length, on: show === 'all', go: () => setShow('all') }]} />
      <Card flush>
        <DataTable minw={900} rows={rows} empty={show === 'open' ? 'Your site has no open request. Ask another site for material it holds.' : 'Nothing closed yet.'}
          cols={[{ k: 'id', label: 'Request', kind: 'code', sub: 'date', w: 140 }, { k: 'from', label: 'From site' }, { k: 'item', label: 'Item' },
            { k: 'a', label: 'Asked', al: 'r' }, { k: 'g', label: 'Received', al: 'r' }, { k: 'need', label: 'Needed by' }, { k: 'st', label: 'Status', kind: 'tag' }]} />
      </Card>
    </>
  );
}

/* ------------------------------------------------ ask another site */
export function AskSite() {
  const { siteId, allSites } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const h = useApi(siteId ? `/transfers/holdings?siteId=${siteId}` : null, [siteId]);
  const [from, setFrom] = useState('');
  const [q, setQ] = useState({});
  const [find, setFind] = useState('');
  const [need, setNeed] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const me = (allSites || []).find((s) => Number(s.id) === Number(siteId));
  const head = <PageHead back={{ to: '/site/transfers', label: 'Site transfers' }} title="Ask another site"
    sub={`${me ? `${me.name} asks` : 'Your site asks'} for material another site holds. Procurement approves it, then that site sends it.`} />;
  const list = h.data?.sites || [];
  const site = list.find((s) => String(s.id) === String(from));
  const items = useMemo(() => {
    if (!site) return [];
    const w = find.trim().toLowerCase();
    return site.items.filter((i) => !w || `${i.code} ${i.name}`.toLowerCase().includes(w));
  }, [site, find]);
  if (!siteId) return <>{head}<div className="page-body"><Banner tone="info">Pick a site at the top.</Banner></div></>;
  if (h.error) return <>{head}<div className="page-body"><ErrorNote error={h.error} onRetry={h.reload} /></div></>;
  if (!h.data) return <>{head}<div className="page-body"><Loading what="what the other sites hold" /></div></>;
  const going = site ? site.items.filter((i) => N(q[i.itemId]) > 0) : [];
  const over = going.find((i) => N(q[i.itemId]) > i.qty + 0.0005);
  const send = async () => {
    if (over) { toast(`${over.name}: ${site.name} holds only ${num(over.qty)} ${over.uom}`, 'bad'); return; }
    setBusy(true);
    try {
      const r = await api.post('/transfers/ask', { siteId, fromSiteId: site.id, requestDate: todayIso(), neededBy: need || null, note: note.trim() || undefined,
        lines: going.map((i) => ({ itemId: i.itemId, qty: N(q[i.itemId]) })) });
      toast(`${r.docNo} sent to Procurement for approval.`, 'ok');
      nav(`/site/transfers/${r.id}`, { replace: true });
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  const pick = (v) => { setFrom(v); setQ({}); setFind(''); };
  return (
    <>
      {head}
      <div className="page-body">
        <Card>
          <div className="form" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, .8fr) minmax(0, 1.8fr)' }}>
            <Field label="Ask which site">
              <select className="inp" value={from} aria-label="Ask which site" onChange={(e) => pick(e.target.value)}>
                <option value="">Choose a site…</option>
                {list.map((s) => <option key={s.id} value={s.id} disabled={!s.items.length}>{`${s.name} · ${s.items.length ? `${s.items.length} ${s.items.length === 1 ? 'item' : 'items'} in stock` : 'holds nothing'}`}</option>)}
              </select>
            </Field>
            <Field label="Needed by · optional"><Inp type="date" value={need} min={todayIso()} onChange={setNeed} /></Field>
            <Field label="Note for Procurement and the site · optional"><Inp value={note} onChange={setNote} placeholder="What it is for" /></Field>
          </div>
        </Card>
        {!list.length ? <Card><Empty title="No other site in your branch">There is no site to ask.</Empty></Card> : null}
        {site ? (
          <Card flush title={`What ${site.name} holds`} sub="Type how much you need against each item. You can ask up to what they hold."
            act={<input className="inp" type="search" style={{ width: '240px' }} placeholder="Find an item" aria-label="Find an item" value={find} onChange={(e) => setFind(e.target.value)} />}>
            <div className="tw"><table className="t erp ask-t"><thead><tr>
              <th>Item</th><th style={{ width: '90px' }}>Unit</th><th className="r" style={{ width: '130px' }}>{`${site.name.split(' ')[0]} holds`}</th><th className="r" style={{ width: '150px' }}>Ask for</th>
            </tr></thead>
            <tbody>{items.length ? items.map((i) => {
              const v = N(q[i.itemId]); const bad = v > i.qty + 0.0005;
              return (
                <tr key={i.itemId} className={v > 0 ? 'on' : ''}>
                  <td><b>{i.name}</b><small className="muted" style={{ display: 'block' }}>{i.code}</small></td>
                  <td>{i.uom}</td><td className="r mono">{num(i.qty)}</td>
                  <td className="r"><input className={`inp num${bad ? ' bad' : ''}`} inputMode="decimal" placeholder="0" aria-label={`Quantity of ${i.name} to ask for`}
                    value={q[i.itemId] || ''} onChange={(e) => setQ({ ...q, [i.itemId]: clean(e.target.value) })} /></td>
                </tr>
              );
            }) : <tr><td colSpan="4"><Empty title={find ? `Nothing matches “${find}”` : 'They hold nothing'} /></td></tr>}</tbody></table></div>
          </Card>
        ) : list.length ? <Card><Empty title="Choose the site to ask">Its stock is listed here, item by item.</Empty></Card> : null}
        {site ? (
          <div className="gap ask-foot">
            <span className="muted">{going.length ? `${going.length} ${going.length === 1 ? 'item' : 'items'} to ask ${site.name} for` : 'Nothing typed yet'}</span>
            <span style={{ flex: 1 }} />
            <Btn onClick={() => nav('/site/transfers')}>Cancel</Btn>
            <Btn kind="pri" disabled={busy || !going.length || !!over} onClick={send}>Send to Procurement</Btn>
          </div>
        ) : null}
      </div>
    </>
  );
}

/* ------------------------------------------------ one request (TI) */
const ACT = { RAISED: 'Raised', APPROVED: 'Approved by Procurement', DECLINED: 'Rejected by Procurement', ACCEPTED: 'Accepted', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };

export function TransferDoc() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const r = useApi(`/transfers/${id}`, [id]);
  // a site goes back to its list; anyone else (Management, Procurement) back to where they came from
  const { access } = useApp();
  const back = ['Site', 'Project Manager'].includes(access?.role) ? { to: '/site/transfers', label: 'Site transfers' } : { to: -1, label: 'Back' };
  const [cancel, setCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  if (r.error) return <><PageHead back={back} title="Request" /><div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <><PageHead back={back} title="…" /><div className="page-body"><Loading what="the request" /></div></>;
  const t = r.data;
  const st = askState(t);
  const ev = (a) => t.events.find((e) => e.action === a);
  const raised = ev('RAISED'); const ok = ev('APPROVED'); const no = ev('DECLINED');
  const acc = ev('ACCEPTED'); const rej = ev('REJECTED');
  const sentAll = t.pendingQty <= 0.0005 && t.sentQty > 0.0005;
  const gotAll = sentAll && t.ackedQty >= t.sentQty - 0.0005;
  const at = (e) => (e ? day(e.created_at) : '');
  const steps = [
    { label: 'Raised', sub: raised ? `${raised.by_name || ''} · ${at(raised)}` : '', cls: 'done' },
    { label: 'Procurement', sub: ok ? `approved · ${at(ok)}` : no ? 'rejected' : 'to approve', cls: ok ? 'done' : no ? 'bad' : t.state === 'APPROVAL' ? 'now' : '' },
    { label: t.from.name, sub: acc ? `accepted · ${at(acc)}` : rej ? 'rejected' : ok ? 'to accept' : '', cls: acc ? 'done' : rej ? 'bad' : t.state === 'AWAITING' ? 'now' : '' },
    { label: 'Sent', sub: t.sentQty > 0.0005 ? (sentAll ? 'all of it' : `${num(t.sentQty)} of ${num(t.requestedQty)}`) : '', cls: sentAll ? 'done' : ['TO_SEND', 'PART_SENT'].includes(t.state) ? 'now' : '' },
    { label: 'Received', sub: t.ackedQty > 0.0005 ? (gotAll ? 'all of it' : `${num(t.ackedQty)} so far`) : '', cls: gotAll ? 'done' : t.state === 'IN_TRANSIT' ? 'now' : '' },
  ];
  if (t.state === 'CANCELLED') steps.forEach((s) => { if (s.cls === 'now') s.cls = ''; });
  const canCancel = t.origin === 'SITE' && ['APPROVAL', 'AWAITING', 'TO_SEND'].includes(t.state) && t.sentQty <= 0.0005 && canWrite(`/transfers/${t.id}/cancel`);
  const why = no ? `Procurement: “${t.procNote}”` : rej ? `${t.from.name}: “${t.decideNote}”` : null;
  const doCancel = async () => {
    setBusy(true);
    try { await api.post(`/transfers/${t.id}/cancel`, {}); toast(`${t.docNo} cancelled.`, 'ok'); setCancel(false); r.reload(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHead back={back} title={t.docNo}
        sub={`${t.from.name} → ${t.to.name} · site transfer request`} />
      <div className="page-body">
        <div className="gap">
          <Tag tone={st[1]}>{st[0]}</Tag>
          {t.daysLate > 0 ? <Tag tone="stopped">{`Late · needed ${D(t.neededBy)}`}</Tag> : null}
          <span style={{ flex: 1 }} />
          {t.state === 'IN_TRANSIT' ? <Btn kind="pri" icon="down" onClick={() => nav('/site/inbox')}>Receive it</Btn> : null}
          {canCancel ? <Btn kind="bad" onClick={() => setCancel(true)}>Cancel request</Btn> : null}
        </div>
        <DocTop items={[['From site', t.from.name], ['To site', t.to.name], ['Raised by', t.raisedBy || '—', D(t.requestDate)], ['Needed by', t.neededBy ? D(t.neededBy, true) : '—'],
          t.procBy ? ['Procurement', t.procBy, day(t.procAt)] : null]} steps={steps} />
        {why ? <Banner tone="bad">{why}</Banner> : t.note ? <Banner tone="info">{`Note: “${t.note}”`}</Banner> : null}
        <Card flush title="Items">
          <DataTable tools={false} dense rows={t.lines.map((l) => ({ i: l.itemName, c: l.itemCode, u: l.uom, a: num(l.requestedQty), s: l.sentQty > 0.0005 ? num(l.sentQty) : '—',
            g: l.ackedQty > 0.0005 ? num(l.ackedQty) : '—', p: l.pendingQty > 0.0005 && !['DECLINED', 'REJECTED', 'CANCELLED'].includes(t.state) ? num(l.pendingQty) : '—', _key: l.lineId }))}
            cols={[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'u', label: 'Unit' }, { k: 'a', label: 'Asked', al: 'r' }, { k: 's', label: 'Sent', al: 'r' }, { k: 'g', label: 'Received', al: 'r' }, { k: 'p', label: 'Still to send', al: 'r' }]} />
        </Card>
        <MoreTabs key={t.id} tabs={[
          { k: 'h', label: 'History', n: t.events.length, body: (
            <ol className="ti-h">{t.events.map((e, i) => (
              <li key={i}><b>{ACT[e.action] || e.action}</b><span className="muted">{` · ${e.by_name || '—'} · ${day(e.created_at)}`}</span>{e.note ? <small>{`“${e.note}”`}</small> : null}</li>
            ))}</ol>
          ) },
          { k: 'dc', label: 'Challans', n: t.challans.length, body: t.challans.length ? (
            <DataTable tools={false} dense rows={t.challans.map((c) => ({ d: c.doc_no, dt: D(c.dc_date), s: num(c.sent_qty), g: num(c.acked_qty), _key: c.dc_id, onClick: () => nav(`/challans/${c.dc_id}`) }))}
              cols={[{ k: 'd', label: 'Challan', kind: 'code', sub: 'dt' }, { k: 's', label: 'Sent', al: 'r' }, { k: 'g', label: 'Received', al: 'r' }]} />
          ) : <Empty title="Nothing sent yet">{`${t.from.name} writes a delivery challan when it sends.`}</Empty> },
        ]} />
      </div>
      {cancel ? (
        <Modal title={`Cancel ${t.docNo}`} sub="Nothing has been sent against it" onClose={() => setCancel(false)}
          footer={<><span className="sp" /><Btn onClick={() => setCancel(false)}>Keep it</Btn><Btn kind="bad" disabled={busy} onClick={doCancel}>Cancel request</Btn></>}>
          <p style={{ margin: 0 }}>{`${t.from.name} and Procurement will no longer see it.`}</p>
        </Modal>
      ) : null}
    </>
  );
}
