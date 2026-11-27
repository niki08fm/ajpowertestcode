import { useSearchParams } from 'react-router-dom';
import { PageHead } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Chips } from '../../components/proto';
import { BillTable } from './common';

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
