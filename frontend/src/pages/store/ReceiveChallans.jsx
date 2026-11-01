import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Card, Chips } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { ReceiveGrn } from '../Grns';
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
 * Challans (design/prototype: SCR.Challans, store view). Challans the
 * store sent that the site has not acknowledged in full yet. Each has its
 * slip, status report and the site's acknowledgement slips.
 */
export function StoreChallans() {
  const nav = useNavigate();
  const { storeId } = useApp();
  const [tab, setTab] = useState('all');
  const r = useApi(storeId ? `/challans?fromSiteId=${storeId}&state=PENDING` : '/challans?state=PENDING', [storeId]);
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Challans" sub="Challans the store sent that the site has not acknowledged in full yet. Each has its slip, status report and the site’s acknowledgement slips." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the challans" /></div></>;
  const mine = r.data; const nr = mine.filter((d) => d.state === 'IN_TRANSIT').length;
  const shown = mine.filter((d) => tab === 'all' || (tab === 'open' ? d.state === 'IN_TRANSIT' : d.state === 'PART_ACK'));
  return (
    <>
      {head}
      <div className="page-body">
        <Chips items={[{ label: 'Not received in full', n: mine.length, on: tab === 'all', go: () => setTab('all') }, { label: 'On the road', n: nr, on: tab === 'open', go: () => setTab('open') }, { label: 'Part received', n: mine.length - nr, on: tab === 'short', go: () => setTab('short') }]} />
        <Card flush foot={<span>A challan leaves this list once the site has acknowledged it in full. Every challan the store sent, with its papers, is in Reports. <button type="button" className="btn link" onClick={() => nav('/report-center/dcbook')}>Challans sent</button></span>}>
          <DataTable minw={700} filters={['to']} empty="Nothing on the road. Every challan the store sent has been received in full."
            rows={shown.map((d) => { const n = daysSince(String(d.dispatched_at || d.dc_date).slice(0, 10));
              return { id: d.doc_no, lines: plural(Number(d.line_count), 'line'), from: d.from_name, to: d.to_name, date: D(d.dc_date),
                st: d.state === 'PART_ACK' ? [`Part received · ${Number(d.in_transit_qty)} not yet`, 'stopped'] : [`On the road · ${n ? `${n} ${n === 1 ? 'day' : 'days'}` : 'today'}`, n > 3 ? 'attention' : 'info'],
                sign: '—', x: d.dc_id, _key: d.dc_id, onClick: () => nav(`/challans/${d.dc_id}`) }; })}
            cols={[{ k: 'id', label: 'Challan', kind: 'code', sub: 'lines' }, { k: 'from', label: 'From' }, { k: 'to', label: 'To' }, { k: 'date', label: 'Sent' }, { k: 'st', label: 'State', kind: 'tag' },
              { k: 'x', label: '', render: (row) => <DcPapers id={row.x} /> }]} />
        </Card>
      </div>
    </>
  );
}
