import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { api, qty, money, dmy, canWrite, plural } from '../api';
import {
  useApi, Card, Empty, Loading, ErrorNote, Banner, Field, Modal, useToast, Code,
  Status, DocHead, NextStep,
} from '../components/ui';
import { Icon } from '../components/icons';
import { poStage, withWhom } from '../vocab';
import { ReceiveGrn } from './Grns';
import { DocMenu } from './store/common';
import { DocTop, MoreTabs } from '../components/proto';
import { useStatusDocs } from './procure/Orders';
import { useApp } from '../App';

/**
 * Purchase orders: two approvals, then the delivery.
 *
 * One column says where an order is, whether that is its approvals or
 * its delivery — which is what makes a single filter useful. A partly
 * delivered order stays open until it is fully received; there is no
 * closing one short.
 */
export const PoTag = ({ stage }) => <Status is={poStage(stage)} />;

/** Who has the order and what happens next, in words. */
function poNext(data) {
  const w = withWhom(data.approval);
  const back = [...(data.events || [])].reverse().find((e) => e.action === 'RETURNED');
  switch (data.status) {
    case 'DRAFT':
      return { tone: 'neutral', icon: 'draft', now: 'Draft — not sent for approval',
        then: 'Nothing is held for these PRNs until it is sent. It is approved before it can go to the supplier.' };
    case 'SUBMITTED':
      return { tone: 'info', icon: 'clock',
        now: `With ${w?.who || 'the approvers'} for approval${w ? ` · level ${w.level} of ${w.levels}` : ''}`,
        then: w?.level === 2
          ? 'Level 1 is approved. Once Management approves, the order can go to the supplier.'
          : 'It holds the quantity so the same PRN cannot be ordered twice, but nothing goes to the supplier and nothing can be received until it is approved.' };
    case 'RETURNED':
      return { tone: 'attention', icon: 'alert',
        now: `Sent back${back?.user_name ? ` by ${back.user_name}` : ''}${back?.created_at ? ` on ${dmy(back.created_at)}` : ''}`,
        quote: back?.note || undefined,
        then: 'Correct the rates and send it for approval again. To buy from another supplier, cancel it and order again.' };
    case 'APPROVED':
      return Number(data.pending_qty) > 0
        ? { tone: Number(data.overdue) === 1 ? 'stopped' : Number(data.received_qty) > 0 ? 'attention' : 'neutral', icon: 'truck',
          now: Number(data.received_qty) > 0
            ? `Approved · partly received — ${qty(data.pending_qty)} still to receive`
            : `Approved · with the supplier — nothing received yet`,
          then: Number(data.overdue) === 1
            ? `Past the expected date (${dmy(data.expected_date)}). The order stays open until everything arrives.`
            : `Expected by ${data.expected_date ? dmy(data.expected_date) : 'no date given'}. It stays open until everything arrives.` }
        : { tone: 'done', icon: 'check', now: 'Received in full', then: 'Everything ordered has arrived.' };
    case 'CANCELLED':
      return { tone: 'stopped', icon: 'stop', now: 'Cancelled', then: 'Nothing can be received against it.' };
    default:
      return { tone: 'neutral', now: poStage(data.stage).label };
  }
}

/* ===================================================================
   One order, end to end: what it covers, what has arrived, who approved.
   =================================================================== */
export function PurchaseOrderDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data, error, loading, reload } = useApi(`/purchase-orders/${id}`, [id]);
  const [sign, setSign] = useState(null);       // 'APPROVED' | 'RETURNED' | 'CANCELLED'
  const [note, setNote] = useState('');
  const [receiving, setReceiving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rates, setRates] = useState({});       // po line id -> { rate, gst } while the order is Procurement's to fix
  const docs = useStatusDocs(toast);
  const role = useApp().access?.role;
  const seesMoney = ['Management', 'General Manager', 'Procurement'].includes(role);
  // site screens show quantities only
  const noMoney = ['Site', 'Project Manager'].includes(role);

  if (loading && !data) return <Loading what="the purchase order" />;
  if (error) return <div className="page-body" style={{ paddingTop: 24 }}><ErrorNote error={error} onRetry={reload} /></div>;

  const level = data.approval?.level || 1;
  const decide = async () => {
    setBusy(true);
    try {
      let r;
      if (sign === 'CANCELLED') r = await api.post(`/purchase-orders/${id}/cancel`, { note });
      else r = await api.post(`/purchase-orders/${id}/decide`, { action: sign, note: note || undefined });
      toast(r?.message || (sign === 'APPROVED' ? `${data.doc_no} approved`
        : sign === 'RETURNED' ? `${data.doc_no} sent back to Procurement` : `${data.doc_no} cancelled`), 'ok');
      setSign(null); setNote(''); reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };

  const fixing = data.canEdit && canWrite('/purchase-orders');
  const rateOf = (l) => rates[l.po_line_id]?.rate ?? String(Number(l.rate));
  const gstOf = (l) => rates[l.po_line_id]?.gst ?? String(Number(l.gst_rate));
  const setLine = (l, o) => setRates((r) => ({ ...r, [l.po_line_id]: { rate: rateOf(l), gst: gstOf(l), ...o } }));
  const amount = (l) => Number(l.ordered_qty) * (Number(rateOf(l)) || 0) * (1 + (Number(gstOf(l)) || 0) / 100);
  const fr = rates.freight?.v ?? String(Number(data.freight || 0)); const fg = rates.freight?.gst ?? String(Number(data.freight_gst || 0));
  const setFreight = (o) => setRates((r) => ({ ...r, freight: { v: fr, gst: fg, ...o } }));
  const freightGst = Math.round((Number(fr) || 0) * (Number(fg) || 0)) / 100;
  const noRate = fixing && data.lines.some((l) => !(Number(rateOf(l)) > 0));
  const submit = async () => {
    try {
      if (Object.keys(rates).length) {
        await api.put(`/purchase-orders/${id}/rates`, { lines: data.lines.map((l) => ({ poLineId: l.po_line_id, rate: Number(rateOf(l)), gstRate: Number(gstOf(l)) })), freight: Number(fr) || 0, freightGst: Number(fg) || 0 });
        setRates({});
      }
      await api.post(`/purchase-orders/${id}/submit`);
      toast(`${data.doc_no} sent for approval`, 'ok');
      reload();
    } catch (e) { toast(e.message, 'bad'); }
  };


  const mayDecide = data.canApprove && canWrite(`/purchase-orders/${id}/decide`);
  // Management and the GM read an order on one page only: the order with its history. They stay here only to sign.
  if (['Management', 'General Manager'].includes(role) && !mayDecide) return <Navigate to={`/procure/orders/${data.comparison_id ? `C${data.comparison_id}` : `P${data.po_id || id}`}`} replace />;
  const next = poNext(data);

  return (
    <>
      <DocHead kind="Purchase order"
        back={<button type="button" className="btn sm ghost" style={{ marginLeft: -8 }} onClick={() => nav('/purchase-orders')}><Icon name="arrowLeft" size={14} />Purchase orders</button>}
        docNo={<Code>{data.doc_no}</Code>}
        status={<Status is={poStage(data.stage)} lg />}
        actions={
          <>
            {seesMoney ? <DocMenu label="Download status" kind="" items={docs({ key: data.comparison_id ? `C${data.comparison_id}` : `P${data.po_id || id}`, pos: [{ docNo: data.doc_no }] })} /> : null}
            {['DRAFT', 'RETURNED', 'SUBMITTED', 'APPROVED'].includes(data.status)
              && Number(data.received_qty) === 0 && canWrite(`/purchase-orders/${id}/cancel`) && (
              <button className="btn bad" onClick={() => setSign('CANCELLED')}>Cancel order</button>
            )}
            {data.canEdit && canWrite('/purchase-orders') && (
              <button className="btn pri" disabled={noRate} onClick={submit}><Icon name="send" />Send for approval</button>
            )}
            {mayDecide && (
              <>
                <button className="btn" onClick={() => setSign('RETURNED')}>Send back</button>
                <button className="btn pri" onClick={() => setSign('APPROVED')}><Icon name="check" />Approve PO</button>
              </>
            )}
            {data.status === 'APPROVED' && Number(data.pending_qty) > 0 && canWrite(`/purchase-orders/${id}/receipts`) && (
              <button className="btn pri" onClick={() => setReceiving(true)}>Receive delivery</button>
            )}
          </>
        } />

      <div className="page-body">
        <DocTop items={[['Supplier', data.supplier_name], ['Delivers to', data.deliver_to_name], ['Ordered', dmy(data.po_date), data.created_by_name || ''],
          ['Due', data.expected_date ? dmy(data.expected_date) : '—'], noMoney ? null : ['Value incl. GST', money(data.po_value)]]}
          steps={[
            { label: 'Raised', sub: data.created_by_name || '', cls: 'done' },
            { label: 'Approved', sub: data.decided_by_name ? `${data.decided_by_name} · ${dmy(data.decided_at)}` : '', cls: data.status === 'APPROVED' ? 'done' : data.status === 'RETURNED' ? 'bad' : 'now' },
            { label: Number(data.received_qty) ? `Received ${Math.round((Number(data.received_qty) / Number(data.ordered_qty || 1)) * 100)}%` : 'Received', sub: `${qty(data.received_qty)} of ${qty(data.ordered_qty)}`, cls: data.status !== 'APPROVED' ? '' : Number(data.pending_qty) > 0 ? 'now' : 'done' },
            { label: 'All received', sub: '', cls: data.status === 'APPROVED' && !(Number(data.pending_qty) > 0) ? 'done' : '' },
          ]} />
        <NextStep {...next} />
        <Card title="Items ordered" sub="Ordered, received, and what is still to receive">
          <div className="tw">
            <table className="osheet">
              <thead>
                <tr>
                  <th style={{ width: 110 }}>Item code</th><th>Item</th><th style={{ width: 62 }}>Unit</th>
                  <th className="rt">Ordered</th><th className="rt">Received</th>
                  <th className="rt">Still to receive</th>{noMoney ? null : <><th className="rt">Rate</th>
                  <th className="rt">Amount</th></>}
                </tr>
              </thead>
              <tbody>
                {data.lines.map((l) => (
                  <tr key={l.po_line_id}>
                    <td><Code>{l.item_code}</Code></td>
                    <td>{l.item_name}
                      {l.against && <small>For <Code>{l.against}</Code></small>}</td>
                    <td>{l.uom}</td>
                    <td className="rt mono">{qty(l.ordered_qty)}</td>
                    <td className="rt mono">{Number(l.received_qty) ? qty(l.received_qty) : '—'}</td>
                    <td className="rt mono"><b>{Number(l.pending_qty) ? qty(l.pending_qty) : '—'}</b></td>
                    {noMoney ? null : fixing ? <><td className="rt"><span className="gap" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                      <input className="inp" style={{ width: 96, textAlign: 'right' }} inputMode="decimal" aria-label={`Rate of ${l.item_name}`} value={rateOf(l)} onChange={(e) => setLine(l, { rate: e.target.value.replace(/[^\d.]/g, '') })} />
                      <select className="inp" style={{ width: 78 }} aria-label={`GST on ${l.item_name}`} value={gstOf(l)} onChange={(e) => setLine(l, { gst: e.target.value })}>{[...new Set(['0', '5', '12', '18', '28', String(Number(l.gst_rate))])].map((v) => <option key={v} value={v}>{`${v}%`}</option>)}</select></span></td>
                    <td className="rt mono">{money(amount(l))}</td></> : <><td className="rt mono">{money(l.rate)}<small>{l.gst_rate}% GST</small></td>
                    <td className="rt mono">{money(l.total)}</td></>}
                  </tr>
                ))}
              </tbody>
              {noMoney ? null : (<tfoot>
                {fixing ? (
                  <tr><td colSpan={6} className="rt">Freight</td>
                    <td className="rt"><span className="gap" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                      <input className="inp" style={{ width: 96, textAlign: 'right' }} inputMode="decimal" aria-label="Freight" value={fr} onChange={(e) => setFreight({ v: e.target.value.replace(/[^\d.]/g, '') })} />
                      <select className="inp" style={{ width: 78 }} aria-label="GST on freight" value={fg} onChange={(e) => setFreight({ gst: e.target.value })}>{[...new Set(['0', '5', '12', '18', '28', fg])].map((v) => <option key={v} value={v}>{`${v}%`}</option>)}</select></span></td>
                    <td className="rt mono">{money((Number(fr) || 0) + freightGst)}</td></tr>
                ) : Number(data.freight) ? (
                  <tr><td colSpan={6} className="rt">Freight</td><td className="rt mono">{money(data.freight)}<small>{`${Number(data.freight_gst)}% GST`}</small></td>
                    <td className="rt mono">{money(Number(data.freight) + freightGst)}</td></tr>
                ) : null}
                <tr>
                  <th colSpan={7} className="rt">Order value incl. GST</th>
                  <th className="rt mono">{money(fixing ? data.lines.reduce((a, l) => a + amount(l), (Number(fr) || 0) + freightGst) : data.po_value)}</th>
                </tr>
              </tfoot>)}
            </table>
          </div>
        </Card>
        <MoreTabs tabs={[
          { k: 'prn', label: 'PRNs', n: (data.indents || []).length, body: (data.indents || []).length ? (
            <div className="tw"><table>
              <thead><tr><th>PRN</th><th>Site</th><th>Needed by</th></tr></thead>
              <tbody>{data.indents.map((i) => (
                <tr key={i.id}><td><Link className="linkish" to={`/indents/${i.id}`}><Code>{i.doc_no}</Code></Link></td><td>{i.site_name}</td><td className="mono">{i.needed_by ? dmy(i.needed_by) : '—'}</td></tr>
              ))}</tbody>
            </table></div>
          ) : <div className="mt-empty">This order is not for any PRN: it was bought for the store's own stock.</div> },
        ]} />
      </div>

      {sign && (
        <Modal title={sign === 'APPROVED' ? `Approve ${data.doc_no}?`
          : sign === 'RETURNED' ? `Send ${data.doc_no} back to Procurement?` : `Cancel ${data.doc_no}?`}
          onClose={() => { setSign(null); setNote(''); }}
          footer={<>
            <button className="btn" onClick={() => { setSign(null); setNote(''); }}>Go back</button>
            <button className={`btn ${sign === 'APPROVED' ? 'pri' : 'bad'}`}
              disabled={busy || (sign !== 'APPROVED' && !note.trim())} onClick={decide}>
              {busy ? 'Saving…' : sign === 'APPROVED' ? 'Approve PO' : sign === 'RETURNED' ? 'Send back' : 'Cancel order'}
            </button>
          </>}>
          <p className="consequence">
            {sign === 'APPROVED'
              ? (level === 1 && data.approval?.levels !== 1
                ? 'This is level 1 of 2. It then goes to Management for level 2; the supplier gets it after both.'
                : 'This is the final approval. The order can go to the supplier, and the store can receive against it.')
              : sign === 'RETURNED'
                ? 'It goes back to Procurement with your reason. They change it and send it again; approval starts again at level 1.'
                : 'The order is cancelled. Nothing can be received against it, and its items are to be decided again under PRNs.'}
          </p>
          {sign === 'APPROVED' && (
            <Banner kind="info">
              <b className="mono">{money(data.po_value)}</b> to {data.supplier_name}, delivered to {data.deliver_to_name}.
            </Banner>
          )}
          <Field label={sign === 'APPROVED' ? 'Note (optional)' : 'Reason'}
            hint={sign === 'APPROVED' ? undefined : 'Required — Procurement sees this. Be specific enough to act on.'}>
            <textarea className="inp" rows={3} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={sign === 'RETURNED'
                ? 'e.g. The rate is above the last comparison — renegotiate before sending'
                : ''} />
          </Field>
        </Modal>
      )}

      {receiving && (
        <ReceiveGrn poId={id} onClose={() => setReceiving(false)}
          onDone={() => { setReceiving(false); reload(); }} />
      )}
    </>
  );
}
