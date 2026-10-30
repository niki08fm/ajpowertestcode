import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote, Modal } from '../../components/ui';
import { Btn, Card, Banner, Tiles } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { D } from '../../lib/fmt';

const num = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('en-IN');
const KIND = { GRN: 'Received from supplier', DC_IN: 'Received on a challan', DC_OUT: 'Sent on a challan', ISSUE: 'Issued', RETURN: 'Taken back', TR_OUT: 'Sent to a site', TR_IN: 'From a site', ADJUST: 'Adjusted', OPENING: 'Opening stock' };

/**
 * Site stock (design/prototype: SCR.SiteStock): what is in stock now,
 * what is on the road, and when each item last came in and went out.
 * The site's store keeper issues and takes back from here. Click an item
 * for every movement, dated, with the running balance. Quantities only.
 */
export default function SiteStock() {
  const { siteId, access } = useApp();
  const nav = useNavigate();
  const [hide, setHide] = useState(true);
  const [open, setOpen] = useState(null);
  const r = useApi(siteId ? `/site-store/${siteId}/stock?hideEmpty=false` : null, [siteId]);
  const keeper = (access?.keeperOf || []).map(Number).includes(Number(siteId));
  const head = <PageHead back={{ to: '/', label: 'Home' }} title={keeper ? 'Store' : 'Site stock'} sub="What is in stock now, what is on the road, and when each item last moved. Quantities only." />;
  if (!siteId) return <>{head}<div className="page-body"><Banner tone="info">Pick a site at the top to see its stock.</Banner></div></>;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the stock" /></div></>;
  const rows = r.data.rows.filter((x) => !hide || Number(x.qty) > 0.0005 || Number(x.incoming_qty) > 0.0005).map((x) => ({
    item: x.item_name, code: x.item_code, u: x.uom, h: num(x.qty), hTone: Number(x.qty) > 0.0005 ? '' : 'bad', _s_h: Number(x.qty),
    road: Number(x.incoming_qty) > 0.0005 ? num(x.incoming_qty) : '—', li: x.last_in ? D(x.last_in) : '—', _s_li: x.last_in ? String(x.last_in) : '',
    lo: x.last_out ? D(x.last_out) : '—', _s_lo: x.last_out ? String(x.last_out) : '', _key: x.item_id, onClick: () => setOpen(x),
  }));
  return (
    <>
      {head}
      <div className="page-body">
        {keeper ? (
          <div className="home-acts" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 300px))' }}>
            <button type="button" className="hact pri" onClick={() => nav('/site/issue')}><span className="ic"><Icon name="send" size={20} /></span><span><b>Issue</b><small>Material out, against a name</small></span></button>
            <button type="button" className="hact" onClick={() => nav('/site/returns')}><span className="ic"><Icon name="undo" size={20} /></span><span><b>Take back</b><small>What a worker brings back</small></span></button>
          </div>
        ) : null}
        <div className="gap">
          <label className={`check ${hide ? 'on' : ''}`}><input type="checkbox" checked={hide} onChange={() => setHide(!hide)} /><span>Hide items with nothing left</span></label>
          <span style={{ flex: 1 }} /><Btn kind="sm" icon="chart" onClick={() => nav('/report-center/stocksum')}>Stock summary for a period</Btn>
        </div>
        <Card flush foot="Quantities only. Click an item for every movement, dated, with the running balance.">
          <DataTable minw={720} empty="The store holds nothing yet. Material arrives here when a delivery is received." rows={rows}
            cols={[{ k: 'item', label: 'Item', sub: 'code' }, { k: 'u', label: 'Unit' }, { k: 'h', label: 'In stock', al: 'r' }, { k: 'road', label: 'On the road', al: 'r' }, { k: 'li', label: 'Last in' }, { k: 'lo', label: 'Last out' }]} />
        </Card>
      </div>
      {open ? <Ledger siteId={siteId} item={open} onClose={() => setOpen(null)} onReport={() => { setOpen(null); nav(`/report-center/ledger?project=${siteId}&item=${open.item_id}`); }} /> : null}
    </>
  );
}

/** One item's movements here, oldest first, with the running balance. */
function Ledger({ siteId, item, onClose, onReport }) {
  const r = useApi(`/site-store/${siteId}/stock/${item.item_id}`, [item.item_id]);
  const moves = r.data ? [...r.data.moves].reverse() : [];
  // the list holds the latest 200 moves: start from what was there before the first shown
  let bal = r.data ? Number(r.data.balance.qty || 0) - moves.reduce((a, m) => a + (Number(m.qty) || 0), 0) : 0;
  const rows = moves.map((m, i) => {
    bal += Number(m.qty) || 0;
    const into = Number(m.qty) > 0;
    return { date: D(m.moved_on, true), _s_date: String(m.moved_on), doc: m.ref_no || '—', dir: [KIND[m.kind] || (into ? 'In' : 'Out'), into ? 'done' : 'info'],
      q: `${into ? '+' : ''}${num(m.qty)}`, qTone: into ? 'good' : '', bal: num(bal), by: m.by_name || '—', mk: m.make_name || '', _key: m.id || i };
  });
  const ins = moves.filter((m) => Number(m.qty) > 0).reduce((a, m) => a + Number(m.qty), 0);
  const outs = moves.filter((m) => Number(m.qty) < 0).reduce((a, m) => a - Number(m.qty), 0);
  return (
    <Modal wide title={item.item_name} sub={`${item.item_code} · every movement, oldest first`} onClose={onClose}
      footer={<><span className="sp" /><Btn onClick={onClose}>Close</Btn><Btn kind="pri" icon="chart" onClick={onReport}>Open as a report</Btn></>}>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the movements" /> : (
        <>
          <Tiles items={[{ label: 'In stock now', value: `${num(r.data.balance.qty)} ${item.uom}` }, { label: 'Came in', value: num(ins) }, { label: 'Went out', value: num(outs) }]} />
          <DataTable tools={false} rows={rows} empty="This item has never moved here."
            cols={[{ k: 'date', label: 'Date' }, { k: 'doc', label: 'Document', kind: 'code', sub: 'mk' }, { k: 'dir', label: 'Movement', kind: 'tag' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'bal', label: 'Balance', al: 'r' }, { k: 'by', label: 'By' }]} />
        </>
      )}
    </Modal>
  );
}
