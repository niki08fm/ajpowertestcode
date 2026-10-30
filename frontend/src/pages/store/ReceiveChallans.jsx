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

const itemsText = (s) => (s || '').split('|').filter(Boolean).join(', ');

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
          <Card title="Orders to receive" sub="Only orders delivering to the central store; an order straight to a site is received by that site." flush>
            <DataTable minw={640} empty="Nothing due at the store."
              rows={due.map((x) => { const late = x.expected_date ? daysSince(String(x.expected_date).slice(0, 10)) : 0;
                return { id: x.doc_no, sup: x.supplier_name, what: left.get(x.po_id) || '—', due: x.expected_date ? D(x.expected_date) : '—', late: late > 0 ? `${late} days late` : '', dueTone: late > 0 ? 'bad' : '', _po: x.po_id, _key: x.po_id }; })}
              cols={[{ k: 'id', label: 'Order', kind: 'code', sub: 'sup' }, { k: 'what', label: 'Still to come' }, { k: 'due', label: 'Due', sub: 'late' },
                { k: 'x', label: '', render: (row) => <Btn kind="sm pri" onClick={() => setRcv(row._po)}>Receive</Btn> }]} />
          </Card>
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
