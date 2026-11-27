import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { withBranch } from '../../api';
import { useApi, Loading, ErrorNote, useToast, SearchSelect } from '../../components/ui';
import { Btn, Card, Chips, DateRange, DocTop, MoreTabs, Empty } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { D, num } from '../../lib/fmt';
import { openDoc } from '../../components/DocPanel';

/**
 * Supplier invoices (26 Nov 2026). An invoice is the supplier's challan /
 * invoice number typed when the delivery is acknowledged (or added on the
 * GRN later), dated by the receipt. Procurement
 * and Accounts read them here: every invoice, every item line at the rate
 * the order agreed, and the receipts still waiting for an invoice. Filter
 * by period and supplier; the table sorts, searches, groups and downloads.
 */
// money to the paisa, without the symbol, so a download opens as numbers
const amt = (n) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rs = (n) => `₹${amt(n)}`;
const VIEWS = [['inv', 'Invoices'], ['lines', 'Item lines'], ['missing', 'Received without a number']];

export default function Invoices() {
  const { branchId } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const from = sp.get('from') || ''; const to = sp.get('to') || '';
  const sup = sp.get('s') || ''; const view = VIEWS.some((v) => v[0] === sp.get('v')) ? sp.get('v') : 'inv';
  const set = (o) => {
    const n = { from, to, s: sup, v: view === 'inv' ? '' : view, ...o };
    setSp(Object.fromEntries(Object.entries(n).filter(([, v]) => v)), { replace: true });
  };
  const q = new URLSearchParams(Object.entries({ from, to, supplierId: sup }).filter(([, v]) => v)).toString();
  const r = useApi(withBranch(`/invoices${q ? `?${q}` : ''}`, branchId), [q, branchId]);
  const ln = useApi(view === 'lines' ? withBranch(`/invoices/lines${q ? `?${q}` : ''}`, branchId) : null, [q, branchId, view]);
  const head = <PageHead title="Supplier invoices" sub="Every supplier challan / invoice number typed when a delivery was acknowledged, with its items at the rates the order agreed." />;

  const tables = useMemo(() => {
    if (!r.data) return null;
    const open = (key) => () => nav(`/invoices/view?${new URLSearchParams({ s: key.split(':')[0], no: key.slice(key.indexOf(':') + 1) })}`, { state: { from: `/invoices${sp.toString() ? `?${sp}` : ''}` } });
    return {
      inv: {
        cols: [{ k: 'no', label: 'Invoice', kind: 'code', sub: 'date', w: 150 }, { k: 'sup', label: 'Supplier' }, { k: 'at', label: 'Received at', sub: 'grns' },
          { k: 'po', label: 'Order' }, { k: 'n', label: 'Items', al: 'r' }, { k: 'b', label: 'Basic (₹)', al: 'r' }, { k: 'g', label: 'GST (₹)', al: 'r' }, { k: 't', label: 'Total (₹)', al: 'r' }],
        rows: r.data.rows.map((x) => ({ no: x.invoiceNo, date: x.invoiceDate ? D(x.invoiceDate, true) : '—', _s_no: x.invoiceDate, sup: x.supplier.name,
          at: x.places.join(', '), grns: x.grns.join(', '), po: x.orders.join(', '), n: x.lines, _s_n: x.lines,
          b: amt(x.basic), _s_b: x.basic, g: amt(x.gst), _s_g: x.gst, t: amt(x.total), _s_t: x.total, _key: x.key, onClick: open(x.key) })),
        empty: 'No supplier invoice in this period. Type the supplier challan / invoice number when acknowledging a delivery, or add it on the GRN.',
      },
      missing: {
        cols: [{ k: 'doc', label: 'Goods receipt', kind: 'code', sub: 'date', w: 150 }, { k: 'sup', label: 'Supplier' }, { k: 'po', label: 'Order' },
          { k: 'at', label: 'Received at' }, { k: 'v', label: 'Value (₹)', al: 'r' },
          { k: 'x', label: '', render: (row) => <Btn kind="sm" onClick={(e) => { e.stopPropagation(); nav(`/grns/${row._id}`); }}>Add number</Btn> }],
        rows: r.data.missing.map((m) => ({ doc: m.docNo, date: D(m.date, true), _s_doc: m.date, sup: m.supplier.name, po: m.po, at: m.place,
          v: amt(m.value), _s_v: m.value, _id: m.id, _key: m.id, onClick: () => openDoc(`/grns/${m.id}`) })),
        empty: 'Every goods receipt in this period has the supplier challan / invoice number.',
      },
      lines: ln.data ? {
        cols: [{ k: 'no', label: 'Invoice', kind: 'code', sub: 'date', w: 150 }, { k: 'sup', label: 'Supplier' }, { k: 'item', label: 'Item', sub: 'code' },
          { k: 'q', label: 'Qty', al: 'r' }, { k: 'u', label: 'Unit' }, { k: 'rate', label: 'Rate (₹)', al: 'r' }, { k: 'gr', label: 'GST %', al: 'r' },
          { k: 'b', label: 'Basic (₹)', al: 'r' }, { k: 'g', label: 'GST (₹)', al: 'r' }, { k: 't', label: 'Total (₹)', al: 'r' }, { k: 'grn', label: 'GRN', sub: 'at' }],
        rows: ln.data.rows.map((x) => ({ no: x.invoiceNo, date: x.invoiceDate ? D(x.invoiceDate, true) : '—', _s_no: x.invoiceDate, sup: x.supplier.name,
          item: x.item.name, code: [x.item.code, x.item.make].filter(Boolean).join(' · '), q: num(x.qty), _s_q: x.qty, u: x.uom,
          rate: amt(x.rate), _s_rate: x.rate, gr: num(x.gstRate), _s_gr: x.gstRate, b: amt(x.basic), _s_b: x.basic, g: amt(x.gst), _s_g: x.gst,
          t: amt(x.total), _s_t: x.total, grn: x.grn.docNo, at: x.place, _key: x.id, onClick: open(x.key) })),
        empty: 'No invoice lines in this period.',
      } : null,
    };
  }, [r.data, ln.data, nav, sp]);

  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the invoices" /></div></>;
  const t = r.data.totals;
  const supName = r.data.suppliers.find((x) => String(x.id) === sup)?.name;
  const cur = tables[view];
  const download = async () => {
    if (!cur) return;
    try {
      const { reportXlsx, saveFile } = await import('../../lib/reportFiles');
      const title = view === 'lines' ? 'Supplier invoice lines' : view === 'missing' ? 'Receipts without an invoice' : 'Supplier invoices';
      const filters = [from || to ? `${from ? D(from, true) : 'start'} to ${to ? D(to, true) : 'today'}` : 'All time', supName ? `Supplier: ${supName}` : 'All suppliers'];
      const res = await saveFile(`${title}.xlsx`, reportXlsx(title, { cols: cur.cols, rows: cur.rows }, 'AJ Power Solutions', filters));
      if (res === 'saved') toast(`${title} downloaded.`, 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  return (
    <>
      {head}
      <div className="page-body">
        <div className="gap fbar">
          <span className="lbl">Show</span>
          <DateRange from={from} to={to} set={(a, b) => set({ from: a, to: b })} />
          <SearchSelect width={280} value={sup} ariaLabel="Supplier" placeholder="Supplier: all — type to search" empty="No supplier by that name"
            options={[{ value: '', label: 'All suppliers' }].concat(r.data.suppliers.map((x) => ({ value: String(x.id), label: x.name })))}
            onChange={(v) => set({ s: String(v || '') })} />
          <span style={{ flex: 1 }} />
          <Btn icon="download" onClick={download}>Download Excel</Btn>
        </div>
        <Chips items={VIEWS.map(([k, label]) => ({ label, n: k === 'missing' ? t.missing : k === 'inv' ? t.invoices : undefined, on: view === k, go: () => set({ v: k === 'inv' ? '' : k }) }))} />
        {view !== 'missing' ? (
          <div className="rp-sum" aria-label="Summary">
            <span><small>Invoices</small><b>{t.invoices}</b></span>
            <span><small>Basic</small><b>{rs(t.basic)}</b></span>
            <span><small>GST</small><b>{rs(t.gst)}</b></span>
            <span><small>Total</small><b>{rs(t.total)}</b></span>
          </div>
        ) : null}
        {cur ? (
          <Card flush>
            <DataTable key={view} dense minw={view === 'lines' ? 1180 : 960} cols={cur.cols} rows={cur.rows} empty={cur.empty} filters={view === 'missing' ? ['sup', 'at'] : ['sup']} />
          </Card>
        ) : <Loading what="the item lines" />}
      </div>
    </>
  );
}

/* ------------------------------------------------------------ one invoice */
export function InvoiceView() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const s = sp.get('s'); const no = sp.get('no') || '';
  const r = useApi(s && no ? `/invoices/one?${new URLSearchParams({ supplierId: s, no })}` : null, [s, no]);
  const back = { to: -1, label: 'Back' };
  if (r.error) return <><PageHead back={back} title={no || 'Invoice'} /><div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <><PageHead back={back} title={no || '…'} /><div className="page-body"><Loading what="the invoice" /></div></>;
  const v = r.data;
  const range = v.received.first === v.received.last ? D(v.received.first, true) : `${D(v.received.first, true)} – ${D(v.received.last, true)}`;
  return (
    <>
      <PageHead back={back} pre={<span className="tag">Supplier invoice</span>} title={v.invoiceNo} sub={`${v.supplier.name} · received ${range}`} />
      <div className="page-body">
        <DocTop items={[['Supplier', v.supplier.name, v.supplier.gstin ? `GSTIN ${v.supplier.gstin}` : null], ['Against', v.orders.map((o) => o.docNo).join(', ') || '—'], ['Received', range, v.places.join(', ')], ['Basic', rs(v.basic)], ['GST', rs(v.gst)], ['Total', rs(v.total)]]} />
        <Card flush title="Against the purchase orders" sub="For each order on this invoice: what it asked for, what came before, what this invoice carries, and what it still waits for">
          <div className="tw"><table className="t erp iv-po"><thead><tr>
            <th>Item</th><th className="r">PO qty</th><th className="r">Received before</th><th className="r">On this invoice</th><th className="r">Received till now</th><th className="r">Still pending on the PO</th>
          </tr></thead><tbody>{v.orders.map((o) => [
            <tr key={`h${o.id}`} className="iv-po-h"><td colSpan={6}>
              <button type="button" className="iv-po-no" onClick={() => openDoc(`/purchase-orders/${o.id}`)}>{o.docNo}</button>
              <span className="muted">{` · ordered ${D(o.date, true)}${o.due ? ` · due ${D(o.due, true)}` : ''}`}</span></td></tr>,
            ...o.items.map((l) => (
              <tr key={l.poLineId}><td><b>{l.name}</b><small className="muted" style={{ display: 'block' }}>{[l.code, l.make, l.uom].filter(Boolean).join(' · ')}</small></td>
                <td className="r mono">{num(l.ordered)}</td><td className="r mono">{l.before ? num(l.before) : '—'}</td><td className="r mono"><b>{num(l.onInvoice)}</b></td>
                <td className="r mono">{num(l.receivedTillNow)}</td><td className={`r mono${l.pending > 0.0005 ? ' warn-t' : ''}`}>{l.pending > 0.0005 ? num(l.pending) : 'complete'}</td></tr>
            )),
          ])}</tbody></table></div>
        </Card>
        <Card flush title="Items" sub="At the rates the purchase order agreed">
          <DataTable tools={false} dense minw={860}
            cols={[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'u', label: 'Unit' }, { k: 'rate', label: 'Rate (₹)', al: 'r' },
              { k: 'gr', label: 'GST %', al: 'r' }, { k: 'b', label: 'Basic (₹)', al: 'r' }, { k: 'g', label: 'GST (₹)', al: 'r' }, { k: 't', label: 'Total (₹)', al: 'r' }]}
            rows={v.items.map((l) => ({ i: l.name, c: [l.code, l.make, v.receipts.length > 1 ? l.grn.docNo : null].filter(Boolean).join(' · '), q: num(l.qty), u: l.uom,
              rate: amt(l.rate), gr: num(l.gstRate), b: amt(l.basic), g: amt(l.gst), t: amt(l.total), _key: l.id }))
              .concat([{ i: 'Total', q: '', u: '', rate: '', gr: '', b: amt(v.basic), g: amt(v.gst), t: amt(v.total), _key: 'tot' }])} />
        </Card>
        <MoreTabs tabs={[
          { k: 'grn', label: 'Goods receipts', n: v.receipts.length, body: (
            <DataTable tools={false} dense rows={v.receipts.map((g) => ({ d: g.docNo, dt: D(g.date, true), po: g.po.docNo, at: g.place, by: g.by || '—',
              t: amt(g.total), _key: g.id, onClick: () => openDoc(`/grns/${g.id}`) }))}
              cols={[{ k: 'd', label: 'GRN', kind: 'code', sub: 'dt' }, { k: 'po', label: 'Order' }, { k: 'at', label: 'Received at', sub: 'by' }, { k: 't', label: 'Total (₹)', al: 'r' }]} />
          ) },
          { k: 'sup', label: 'Supplier', body: (
            <div className="pad" style={{ padding: '14px 16px', display: 'grid', gap: '6px' }}>
              <div><b>{v.supplier.name}</b> <span className="muted">{v.supplier.code}</span></div>
              <div className="muted">{v.supplier.gstin ? `GSTIN ${v.supplier.gstin}` : 'No GSTIN on file'}{` · ${v.supplier.terms} days credit`}</div>
              {v.supplier.address ? <div className="muted">{v.supplier.address}</div> : null}
            </div>
          ) },
        ]} />
        {!v.items.length ? <Empty title="No lines" /> : null}
      </div>
    </>
  );
}
