import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Chips, KV, Btn, ChainView } from '../../components/proto';
import { D, inr } from '../../lib/fmt';
import { BillTable, BillLines } from './common';

/** RA bills (design/prototype: SCR.Bills): open ones, and those raised to the client. */
export default function Bills() {
  const [sp, setSp] = useSearchParams();
  const r = useApi('/billdesk/bills');
  const head = <PageHead title="RA bills" sub="Running-account bills and where each one stands." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the bills" /></div></>;
  const all = r.data.rows; const open = all.filter((b) => b.status !== 'RAISED');
  const tab = sp.get('tab') === 'raised' || (!sp.get('tab') && !open.length) ? 'raised' : 'open';
  const list = tab === 'open' ? open : all.filter((b) => b.status === 'RAISED').sort((a, b) => (a.date < b.date ? 1 : -1));
  return (
    <>
      {head}
      <div className="page-body">
        <Chips items={[{ label: 'Open', n: open.length, on: tab === 'open', go: () => setSp({ tab: 'open' }, { replace: true }) }, { label: 'Raised to the client', n: all.length - open.length, on: tab === 'raised', go: () => setSp({ tab: 'raised' }, { replace: true }) }]} />
        <Card flush foot={tab === 'open' ? 'Drafts, bills sent back and bills with approval.' : 'Newest first. The RA bill register in Reports has every bill with its value.'}><BillTable list={list} /></Card>
      </div>
    </>
  );
}

/** One RA bill (design/prototype: SCR.Bill): its lines with the sheet's columns, and its approval. */
export function Bill() {
  const { id } = useParams();
  const nav = useNavigate();
  const { access } = useApp();
  const b = useApi(`/bills/${id}`, [id]);
  const siteId = b.data?.head?.site_id;
  const sh = useApi(siteId ? `/billdesk/sheet/${siteId}?billId=${id}` : null, [siteId, id]);
  const head0 = (t) => <PageHead back={{ to: '/billing/bills', label: 'RA bills' }} title={t} sub="RA bill" />;
  const err = b.error || sh.error;
  if (err) return <>{head0('RA bill')}<div className="page-body"><ErrorNote error={err} onRetry={() => { b.reload(); sh.reload(); }} /></div></>;
  if (!b.data || !sh.data) return <>{head0('RA bill')}<div className="page-body"><Loading what="the bill" /></div></>;
  const h = b.data.head; const st = sh.data.bill?.status || h.status;
  return (
    <>
      {head0(h.doc_no)}
      <div className="page-body">
        <KV items={[['Project', h.site_name], ['Client', h.client_name || '—'], ['RA number', h.ra_no], ['Date', D(h.bill_date, true)], ['Value', inr(h.bill_value)]]} />
        <BillLines sheet={sh.data} status={st} />
        <Card title="Approval"><ChainView trail={b.data.approval} /></Card>
        {access.role === 'Billing' && (st === 'DRAFT' || st === 'RETURNED') ? <div className="gap" style={{ justifyContent: 'flex-end' }}><Btn kind="pri" onClick={() => nav(`/billing/sheet/${h.site_id}`)}>Open on the bill sheet</Btn></div> : null}
        {access.role === 'Billing' && st === 'RAISED' ? (
          <div className="gap" style={{ justifyContent: 'flex-end' }}>
            <span className="muted">The bill is raised. Check the material against it at the site:</span>
            <Btn kind="pri" icon="check" onClick={() => nav(`/billing/recons/new?site=${h.site_id}`)}>Start reconciliation</Btn>
          </div>
        ) : null}
      </div>
    </>
  );
}
