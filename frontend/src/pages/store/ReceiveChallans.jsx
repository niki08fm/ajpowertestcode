import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Card, Chips } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { ReceiveGrn } from '../Grns';
import { Icon } from '../../components/icons';
import { D } from '../../lib/fmt';
import { useStoreQs, daysSince, plural, DcPapers } from './common';


/**
 * Receive from suppliers (design/prototype: SCR.Grn). Orders delivering to
 * the central store; each receipt is a GRN. An order straight to a site
 * is received by that site.
 */
export function StoreReceive() {
  const nav = useNavigate();
  const toast = useToast();
  const { branchId } = useApp();
  const qs = useStoreQs();
  const [tab, setTab] = useState('due');
  const [rcv, setRcv] = useState(null);
  const r = useApi(`/store/desk?${qs}${branchId && !qs.includes('branchId') ? `&branchId=${branchId}` : ''}`, [qs, branchId]);
  const store = r.data?.store;
  const done = useApi(store ? `/grns?siteId=${store.id}&status=CONFIRMED` : null, [store?.id]);
  const still = useApi(store ? `/storeops/home?storeId=${store.id}` : null, [store?.id]);
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Receive from suppliers" sub="Orders delivering to the central store. Each receipt is a GRN." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the orders" /></div></>;
  const left = new Map((still.data?.inbound || []).map((x) => [x.poId, x.still.join(', ')]));
  const due = r.data.toReceive; const got = done.data?.rows || [];
  const download = async (id, docNo) => {
    try {
      const g = await api.get(`/grns/${id}`);
      const { grnPdf } = await import('../../lib/docFiles');
      const { saveFile } = await import('../../lib/reportFiles');
      const res = await saveFile(`Goods receipt note ${docNo.replace(/\//g, '-')}.pdf`, grnPdf(g));
      if (res === 'saved') toast(`${docNo} downloaded.`, 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  return (
    <>
      {head}
      <div className="page-body">
        <Chips items={[{ label: 'To receive', n: due.length, on: tab === 'due', go: () => setTab('due') }, { label: 'Received', n: got.length, on: tab === 'done', go: () => setTab('done') }]} />
        {tab === 'due' ? (
          due.length ? (
            <div className="wcards" aria-label="Orders to receive">
              {due.map((x, i) => <OrderCard key={x.po_id} x={x} i={i} still={left.get(x.po_id)} onReceive={() => setRcv(x.po_id)} />)}
            </div>
          ) : <div className="empty"><b>Nothing due at the store</b>An order straight to a site is received by that site.</div>
        ) : (
          <Card title="Received at the store" sub="Newest first. Each GRN downloads on its own; the GRN book under Reports has them all." flush>
            <DataTable minw={700}
              rows={got.map((g) => ({ doc: g.doc_no, po: g.po_no, sup: g.supplier_name, date: D(g.receipt_date), what: g.line_count ? plural(Number(g.line_count), 'line') : '—', _id: g.grn_id, _key: g.grn_id, onClick: () => nav(`/grns/${g.grn_id}`) }))}
              cols={[{ k: 'doc', label: 'GRN', kind: 'code' }, { k: 'po', label: 'Order', sub: 'sup' }, { k: 'date', label: 'Date' }, { k: 'what', label: 'What came' },
                { k: 'x', label: '', render: (row) => <Btn kind="sm" icon="down" onClick={(e) => { e.stopPropagation(); download(row._id, row.doc); }}>GRN</Btn> }]} />
          </Card>
        )}
      </div>
      {rcv ? <ReceiveGrn poId={rcv} at={store.name} atSiteId={store.id} onClose={() => setRcv(null)} onDone={() => { setRcv(null); r.reload(); done.reload(); still.reload(); }} /> : null}
    </>
  );
}

/**
 * One order coming to the store, as a card: who, which order, how late,
 * where it stands (ordered, on the way, part in), what is still to come
 * and how much has arrived, with Receive.
 */
const PO_STEPS = ['Ordered', 'On the way', 'Part in', 'Received'];
function OrderCard({ x, i, still, onReceive }) {
  // days until it is due: negative once it is late
  const until = x.expected_date ? Math.round((new Date(`${String(x.expected_date).slice(0, 10)}T00:00:00`) - new Date(new Date().toDateString())) / 864e5) : null;
  const late = until != null && until < 0 ? -until : 0;
  const ordered = Number(x.ordered_qty) || 0; const got = Number(x.received_qty) || 0;
  const at = got > 0 ? 2 : until != null && until <= 1 ? 1 : 0;
  const initials = String(x.supplier_name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const chip = late > 0 ? <span className="tag bad">{`${late} ${late === 1 ? 'day' : 'days'} late`}</span>
    : until === 0 ? <span className="tag warn">Due today</span>
      : x.expected_date ? <span className="tag info">{`Due ${D(x.expected_date)}`}</span> : <span className="tag">No date given</span>;
  return (
    <article className="wcard" style={{ '--i': i }}>
      <div className="wcard-h">
        <div className={`sq ${late > 0 ? 'red' : 'blue'}`}>{initials}</div>
        <div className="who"><b>{x.supplier_name}</b><small><span className="code">{x.doc_no}</span>{x.po_date ? `, ordered ${D(x.po_date)}` : ''}</small></div>
        {chip}
      </div>
      <div className="wsteps">
        {PO_STEPS.map((l, n) => <div key={l} className={`s ${n < at ? 'done' : n === at ? 'now' : ''}`}><span className="d" />{l}</div>)}
      </div>
      <div className="wlines">
        {(still ? still.split(', ') : ['Lines load with the order']).map((s) => <div key={s} className="wline" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}><span className="n">{s}</span></div>)}
      </div>
      <div className="wmeta">
        <div><div className="lbl2">Received <b>{`${got.toLocaleString('en-IN')} of ${ordered.toLocaleString('en-IN')}`}</b></div>
          <span className="bar"><i style={{ width: `${ordered ? Math.min(100, (got / ordered) * 100) : 0}%` }} /></span></div>
        <div><div className="lbl2">Due <b>{x.expected_date ? D(x.expected_date) : '—'}</b></div>
          <span className="bar"><i style={{ width: `${late > 0 || until == null ? 100 : Math.max(10, 100 - until * 10)}%`, background: late > 0 ? 'var(--red)' : undefined }} /></span></div>
      </div>
      <div className="wcard-f">
        <span className="sum">Order value<b>{x.po_value != null ? `₹${Math.round(Number(x.po_value)).toLocaleString('en-IN')}` : '—'}</b></span>
        <Btn kind="sm pri" icon="down" onClick={onReceive}>Receive</Btn>
      </div>
    </article>
  );
}

/**
 * Challans (design/prototype: SCR.Challans, store view). Every challan the
 * store sent, as a card with where it stands: packed, on the road, then
 * received in full or in part at the site. Each has its papers.
 */
const DC_STEPS = ['Packed', 'On the road', 'At site'];
export function StoreChallans() {
  const nav = useNavigate();
  const { storeId } = useApp();
  const [tab, setTab] = useState('open');
  const r = useApi(storeId ? `/challans?fromSiteId=${storeId}&state=ALL` : '/challans?state=ALL', [storeId]);
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Challans" sub="Every challan the store sent and where it stands. A challan is done when the site has received it in full." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the challans" /></div></>;
  const mine = r.data.filter((d) => d.state !== 'DRAFT' && d.state !== 'CANCELLED');
  const F = { open: (d) => d.state === 'IN_TRANSIT' || d.state === 'PART_ACK', road: (d) => d.state === 'IN_TRANSIT', part: (d) => d.state === 'PART_ACK', in: (d) => d.state === 'ACKNOWLEDGED', all: () => true };
  const shown = mine.filter(F[tab]);
  const chip = (k, l) => ({ label: l, n: mine.filter(F[k]).length, on: tab === k, go: () => setTab(k) });
  return (
    <>
      {head}
      <div className="page-body">
        <Chips items={[chip('open', 'Not received in full'), chip('road', 'On the road'), chip('part', 'Part received'), chip('in', 'Received'), chip('all', 'All')]} />
        {shown.length ? (
          <div className="wcards">{shown.map((d, i) => {
            const n = daysSince(String(d.dc_date).slice(0, 10));
            const at = d.state === 'ACKNOWLEDGED' ? 3 : d.state === 'PART_ACK' ? 2 : 1;
            const sent = Number(d.sent_qty) || 0; const got = Number(d.acked_qty) || 0;
            const tag = d.state === 'ACKNOWLEDGED' ? <span className="tag done">Received</span>
              : d.state === 'PART_ACK' ? <span className="tag attention">{`Part received, ${Number(d.in_transit_qty)} not yet`}</span>
                : <span className={`tag ${n > 3 ? 'warn' : ''}`}>{n ? `On the road, ${n} ${n === 1 ? 'day' : 'days'}` : 'On the road, sent today'}</span>;
            return (
              <article key={d.dc_id} className="wcard" style={{ '--i': Math.min(i, 10) }}>
                <div className="wcard-h">
                  <div className={`sq ${d.state === 'PART_ACK' ? 'red' : d.state === 'ACKNOWLEDGED' ? 'green' : 'blue'}`}><Icon name="truck" size={20} /></div>
                  <div className="who"><b>{d.to_name}</b><small><span className="code">{d.doc_no}</span>{`, sent ${D(d.dc_date)}`}</small></div>
                  {tag}
                </div>
                <div className={`wsteps ${d.state === 'PART_ACK' ? 'part' : ''}`}>
                  {DC_STEPS.map((l, k) => <div key={l} className={`s ${k < at ? 'done' : k === at ? 'now' : ''}`}><span className="d" />{k === 2 && d.state === 'PART_ACK' ? 'Part received' : l}</div>)}
                </div>
                <div className="wmeta">
                  <div><div className="lbl2">Received <b>{`${got.toLocaleString('en-IN')} of ${sent.toLocaleString('en-IN')}`}</b></div>
                    <span className="bar"><i style={{ width: `${sent ? Math.min(100, (got / sent) * 100) : 0}%`, background: d.state === 'PART_ACK' ? 'var(--red)' : undefined }} /></span></div>
                  <div><div className="lbl2">Vehicle <b>{d.vehicle_no || '—'}</b></div><div className="lbl2">Driver <b>{d.driver || '—'}</b></div></div>
                </div>
                <div className="wcard-f">
                  <span className="sum">{d.prns ? `For ${d.prns}` : 'No PRN'}<b>{`${Number(d.line_count)} ${Number(d.line_count) === 1 ? 'line' : 'lines'}`}</b></span>
                  <DcPapers id={d.dc_id} />
                  <Btn kind="sm" onClick={() => nav(`/challans/${d.dc_id}`)}>Open</Btn>
                </div>
              </article>
            );
          })}</div>
        ) : <div className="empty"><b>{tab === 'open' ? 'Every challan has been received in full' : 'No challan here'}</b>Every challan the store sent, with its papers, is also in Reports.</div>}
      </div>
    </>
  );
}
