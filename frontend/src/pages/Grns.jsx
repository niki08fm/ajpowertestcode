import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, qty, units, dmy, today, canWrite, plural } from '../api';
import { printDoc } from '../download';
import {
  useApi, Card, Empty, Loading, ErrorNote, Banner, Field, Modal, Meter, useToast, Code, Status,
  DateField, DocHead, NextStep,
} from '../components/ui';
import { Icon } from '../components/icons';
import Success from '../components/Success';
import { useApp } from '../App';
import { Paper, Rail, Mini } from './store/Paper';

/**
 * Goods receipt notes.
 *
 * A GRN is not a form somebody fills in afterwards. It is what
 * receiving a delivery produces: you say what came off the lorry, the
 * stock goes in, and the GRN exists. So this screen is two halves — the
 * purchase orders still to receive, and the GRNs already created — and
 * the only action on it is receiving.
 */

/* ===================================================================
   Receiving against a purchase order. This is what writes the GRN.
   =================================================================== */
/**
 * The GRN as a receipt: what came off this lorry, signed for by the
 * store and by whoever delivered it. The driver takes a copy away as
 * proof of what was handed over. Ordered and still-owed stay off it —
 * the note claims only what arrived.
 */
export function printGrn(g) {
  printDoc({
    title: 'Goods Receipt Note',
    docNo: g.doc_no,
    sub: `Received at ${g.site_name}`,
    meta: [
      ['Received on', dmy(g.receipt_date)],
      ['Supplier', g.supplier_name],
      ["Supplier's challan / invoice", g.supplier_dc || '—'],
      ['Against PO', g.po_no],
      ['Received by', g.received_by_name || '—'],
      g.note ? ['Remark', g.note] : null,
    ],
    columns: [
      { label: 'Item code' }, { label: 'Item' }, { label: 'Unit' },
      { label: 'Received', rt: true },
    ],
    rows: g.lines.map((l) => [l.item_code, l.item_name, l.uom, qty(l.qty)]),
    totals: ['', '', 'Total', qty(g.grn_qty)],
    note: 'Received the goods listed above from the supplier\'s vehicle, in the quantities shown, '
      + 'subject to inspection. One copy for the store, one for the driver.',
    signs: ['Received by (store)', 'Delivered by (driver / supplier)'],
    footer: g.status === 'CONFIRMED'
      ? 'This material is in stock.'
      : 'DRAFT — this material is not in stock yet.',
  });
}

export function ReceiveGrn({ poId, at, atSiteId, onClose, onDone }) {
  const toast = useToast();
  const { data, loading } = useApi(`/purchase-orders/${poId}/pending`, [poId]);
  const [got, setGot] = useState({});
  const [head, setHead] = useState({ receiptDate: today(), supplierDc: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);     // the GRN just created

  const lines = (data?.lines || []).filter((l) => Number(got[l.po_line_id]) > 0);

  const printForDriver = async () => {
    try { printGrn(await api.get(`/grns/${done.id}`)); } catch (e) { toast(e.message, 'bad'); }
  };
  const total = lines.reduce((t, l) => t + Number(got[l.po_line_id]), 0);

  const save = async () => {
    if (!lines.length) return toast('Type what actually came off the lorry', 'bad');
    setBusy(true);
    try {
      const r = await api.post(`/purchase-orders/${poId}/receipts`, {
        receiptDate: head.receiptDate,
        atSiteId: atSiteId || undefined,
        supplierDc: head.supplierDc || undefined,
        note: head.note || undefined,
        lines: lines.map((l) => ({ poLineId: l.po_line_id, qty: Number(got[l.po_line_id]) })),
      });
      toast(r.poState === 'RECEIVED'
        ? `${r.docNo} created — the purchase order is received in full`
        : `${r.docNo} created — ${qty(r.pendingQty)} still to receive on this order`, 'ok');
      // stay open: the driver is standing there waiting for his copy
      setDone(r);
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
    return undefined;
  };

  if (loading) return <Modal wide title="Receive from supplier" onClose={onClose}><Loading what="the purchase order" /></Modal>;

  if (done) {
    const full = done.poState === 'RECEIVED';
    const grnPaper = async () => {
      try {
        const g = await api.get(`/grns/${done.id}`);
        const { grnPdf } = await import('../lib/docFiles');
        const { saveFile } = await import('../lib/reportFiles');
        const res = await saveFile(`Goods receipt note ${done.docNo.replace(/\//g, '-')}.pdf`, grnPdf(g));
        if (res === 'saved') toast(`${done.docNo} downloaded.`, 'ok');
      } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
    };
    return (
      <Modal wide title="Received" onClose={() => onDone(done)}>
        <Success title={`${done.docNo} created`}
          lead={full ? `${data.docNo} is received in full and the stock is on the shelf.` : `${qty(done.pendingQty)} is still to come on ${data.docNo}; the next delivery gets its own GRN.`}
          facts={[['Order', data.docNo], ['Supplier', data.supplier], ['Received now', qty(total)], ['Still to come', full ? 'Nothing' : qty(done.pendingQty)]]}
          steps={['Ordered', 'Part in', 'Received in full']} at={full ? 3 : 1}
          actions={<>
            <button type="button" className="btn pri" onClick={printForDriver}><Icon name="print" size={14} />Print the receipt for the driver</button>
            <button type="button" className="btn" onClick={grnPaper}><Icon name="down" size={14} />Download the GRN</button>
            <button type="button" className="btn" onClick={() => onDone(done)}>Done</button>
          </>} />
      </Modal>
    );
  }

  return (
    <Modal wide title={`Receive against ${data.docNo}`}
      sub={`${data.supplier} · into ${at || data.receivedAtName}`}
      onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <span className="sp" />
        <button className="btn" onClick={() => setGot(Object.fromEntries(
          data.lines.map((l) => [l.po_line_id, String(l.pending_qty)])))}>Fill in: everything arrived</button>
        <button className="btn pri" disabled={busy || !lines.length} onClick={save}>
          {busy ? 'Saving…' : total > 0 ? `Receive ${units(total)}` : 'Receive'}
        </button>
      </>}>
      <Banner kind="info">
        What you receive goes into stock at <b>{at || data.receivedAtName}</b> at the rate this
        purchase order agreed, and a GRN is created for it. Anything short keeps the order open
        until it arrives.
      </Banner>
      <div className="row2">
        <DateField label="Received on" value={head.receiptDate} max={today()}
          onChange={(e) => setHead((h) => ({ ...h, receiptDate: e.target.value }))} />
        <Field label="Supplier's challan or invoice number" hint="As printed on the supplier's own paper">
          <input className="inp code" spellCheck={false} autoComplete="off" value={head.supplierDc}
            onChange={(e) => setHead((h) => ({ ...h, supplierDc: e.target.value }))} />
        </Field>
      </div>
      <div className="tw">
        <table className="osheet">
          <thead>
            <tr>
              <th style={{ width: 110 }}>Item code</th><th>Item</th><th style={{ width: 60 }}>Unit</th>
              <th className="rt" style={{ width: 88 }}>Ordered</th>
              <th className="rt" style={{ width: 110 }}>Still to receive</th>
              <th className="rt" style={{ width: 110 }}>Arrived now</th>
            </tr>
          </thead>
          <tbody>
            {data.lines.map((l) => (
              <tr key={l.po_line_id}
                style={Number(got[l.po_line_id]) > 0 ? { background: 'var(--brand-soft)' } : undefined}>
                <td><Code>{l.item_code}</Code></td>
                <td>{l.item_name}</td><td>{l.uom}</td>
                <td className="rt mono">{qty(l.ordered_qty)}</td>
                <td className="rt mono"><b>{qty(l.pending_qty)}</b></td>
                <td><input className="inp rt" type="number" min="0" step="any" placeholder="0" inputMode="decimal"
                  aria-label={`Quantity of ${l.item_name} that arrived`}
                  value={got[l.po_line_id] ?? ''}
                  onChange={(e) => setGot((x) => ({ ...x, [l.po_line_id]: e.target.value }))} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 14 }}>
        <Field label="Note">
          <input className="inp" value={head.note}
            onChange={(e) => setHead((h) => ({ ...h, note: e.target.value }))}
            placeholder="e.g. two drums damaged, sent back with the driver" />
        </Field>
      </div>
    </Modal>
  );
}

/* ===================================================================
   One GRN, read end to end.
   =================================================================== */
export function GrnDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data, error, loading, reload } = useApi(`/grns/${id}`, [id]);
  const [inv, setInv] = useState(null);   // the number being typed while the box is open
  const { store } = useApp();

  if (loading && !data) return <Loading what="the GRN" />;
  if (error) return <div className="page-body" style={{ paddingTop: 24 }}><ErrorNote error={error} onRetry={reload} /></div>;

  const confirm = async () => {
    try {
      const r = await api.post(`/grns/${id}/confirm`);
      toast(`${units(r.qty)} put into stock`, 'ok');
      reload();
    } catch (e) { toast(e.message, 'bad'); }
  };

  // the supplier's number, left blank at the gate: it is what the invoices are made from
  const saveInvoice = async () => {
    try {
      const r = await api.post(`/grns/${id}/invoice`, { invoiceNo: inv.trim() });
      toast(r.message, 'ok'); setInv(null); reload();
    } catch (e) { toast(e.message, 'bad'); }
  };

  // The note is a record of what arrived. Ordered, still owed and the
  // rest belong to the order; putting them on the note invites somebody
  // to read a number off it that the note is not making a claim about.
  const grab = async () => {
    try {
      const { grnPdf } = await import('../lib/docFiles');
      const { saveFile } = await import('../lib/reportFiles');
      const res = await saveFile(`Goods receipt note ${data.doc_no.replace(/\//g, '-')}.pdf`, grnPdf(data));
      if (res === 'saved') toast(`${data.doc_no} downloaded.`, 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };

  // the Store department reads its goods receipt as paper, its status stamped on it (premium design, Dec 2026)
  if (store) {
    const inStock = data.status === 'CONFIRMED';
    const short = data.lines.filter((l) => Number(l.pending_qty) > 0.0005).length;
    const trail = [['Received', data.site_name, `${data.received_by_name || ''}${data.receipt_date ? ` · ${dmy(data.receipt_date)}` : ''}`, true],
      ['Put into stock', `Stock at ${data.site_name}`, inStock ? 'Done' : '', inStock],
      ['Order', data.po_no, data.po ? (Number(data.po.pendingQty) > 0 ? `${qty(data.po.pendingQty)} still to come` : 'Received in full') : '', !!data.po && Number(data.po.pendingQty) <= 0]];
    return (
      <>
        <div className="page-head">
          <div style={{ minWidth: 0, flex: '1 1 420px' }}>
            <button type="button" className="back" onClick={() => nav(-1)}>{'← Back'}</button>
            <h1>{data.doc_no}</h1><p>{`${data.supplier_name} · against ${data.po_no}`}</p>
          </div>
        </div>
        <div className="page-body">
          <div className="sv-dlay">
            <Paper kind="Goods receipt" no={data.doc_no}
              stamp={inStock ? ['In stock', 'g', short ? `${short} ${short === 1 ? 'item' : 'items'} still to come` : dmy(data.receipt_date)] : ['Not in stock yet', 'y', 'Draft']}
              meta={[['Received at', data.site_name, `on ${dmy(data.receipt_date)}`], ['Supplier', data.supplier_name, data.supplier_dc ? `Challan ${data.supplier_dc}` : 'No challan number yet'],
                ['Against', data.po_no, Number(data.days_late) > 0 ? `${plural(data.days_late, 'day')} late` : '']]}
              head={['#', 'Item', 'Unit', 'Ordered', 'This receipt', 'Still to receive']} num={[3, 4, 5]}
              rows={data.lines.map((l, i) => ({ flag: Number(l.pending_qty) > 0.0005, c: [i + 1,
                <>{l.item_name}<br /><small style={{ color: '#5d6b7e' }}>{`${l.item_code}${l.against ? ` · for ${l.against}` : ''}`}</small></>,
                l.uom, qty(l.ordered_qty), <>{qty(l.qty)}<Mini v={Number(l.qty)} of={Number(l.ordered_qty)} warn={Number(l.pending_qty) > 0.0005} /></>,
                Number(l.pending_qty) > 0.0005 ? <b>{qty(l.pending_qty)}</b> : '—'] }))}
              foot={['', `Total · ${data.lines.length} ${data.lines.length === 1 ? 'line' : 'lines'}`, '', '', qty(data.grn_qty), '']}
              note={data.note || ''} trail={trail} />
            <Rail pill={inStock ? <Status tone="done" label="In stock" /> : <Status tone="attention" label="Not in stock yet" />}
              next={inStock ? (short ? `${short} ${short === 1 ? 'item is' : 'items are'} still to come on the order.` : 'Nothing more to do.') : 'Put it into stock: until then nothing is on the shelf.'}
              trail={trail}
              actions={<>
                <button className="btn" onClick={grab}><Icon name="download" size={14} />PDF</button>
                {inStock && canWrite(`/grns/${id}/invoice`) ? <button className="btn" onClick={() => setInv(data.supplier_dc || '')}>{data.supplier_dc ? 'Change challan no.' : 'Add challan no.'}</button> : null}
                {data.canConfirm && canWrite('/grns') ? <button className="btn pri" onClick={confirm}>Put into stock</button> : null}
              </>}
              linked={(data.siblings || []).filter((x) => x.grn_id !== data.grn_id).map((x) => [x.doc_no, `Another receipt on ${data.po_no} · ${dmy(x.receipt_date)}`, x.grn_id])}
              onOpen={(gid) => nav(`/grns/${gid}`)} />
          </div>
        </div>
      {inv != null ? (
        <Modal title={data.supplier_dc ? "Change the supplier's challan / invoice number" : "Add the supplier's challan / invoice number"}
          sub={`${data.doc_no} · ${data.supplier_name}`} onClose={() => setInv(null)}
          footer={<><button className="btn" onClick={() => setInv(null)}>Cancel</button>
            <button className="btn pri" disabled={!inv.trim()} onClick={saveInvoice}>Save</button></>}>
          <Field label="Supplier's challan or invoice number" hint="As printed on the supplier's own paper. Supplier invoices are made from this number.">
            <input className="inp code" spellCheck={false} autoComplete="off" autoFocus value={inv} onChange={(e) => setInv(e.target.value)} />
          </Field>
        </Modal>
      ) : null}
      </>
    );
  }

  return (
    <>
      <DocHead kind="GRN · goods receipt note"
        back={<button type="button" className="btn sm ghost" style={{ marginLeft: -8 }} onClick={() => nav(-1)}><Icon name="arrowLeft" size={14} />Back</button>}
        docNo={<Code>{data.doc_no}</Code>}
        status={data.status === 'CONFIRMED'
          ? <Status tone="done" label="In stock" lg />
          : <Status tone="attention" label="Not in stock yet" lg />}
        meta={[<>Against <Code>{data.po_no}</Code></>, <b>{data.supplier_name}</b>,
          `Received at ${data.site_name} on ${dmy(data.receipt_date)}`]}
        actions={
          <>
            {data.status === 'CONFIRMED' && canWrite(`/grns/${id}/invoice`)
              ? <button className="btn" onClick={() => setInv(data.supplier_dc || '')}>
                {data.supplier_dc ? 'Change challan / invoice no.' : 'Add challan / invoice no.'}</button> : null}
            <button className="btn" onClick={grab}><Icon name="download" size={14} />Download GRN</button>
            {data.canConfirm && canWrite('/grns') && <button className="btn pri" onClick={confirm}>Put into stock</button>}
          </>
        } />
      <div className="page-body">
        {data.status === 'DRAFT' && (
          <NextStep tone="attention" now="Not in stock yet"
            then="This GRN is a draft. Nothing is in stock, and the purchase order does not count it received, until it is put into stock." />
        )}
        {Number(data.days_late) > 0 && (
          <Banner kind="warn" icon="clock">
            Arrived <b>{plural(data.days_late, 'day')}</b> after the date the purchase order
            asked for ({dmy(data.expected_date)}).
          </Banner>
        )}

        <div className="grid2">
          <div>
            <Card title="Items received"
              sub="Each line against what the purchase order asked for, and what is still to receive">
              <div className="tw">
                <table className="osheet">
                  <thead>
                    <tr>
                      <th style={{ width: 110 }}>Item code</th><th>Item</th><th style={{ width: 56 }}>Unit</th>
                      <th className="rt">Ordered</th><th className="rt">This GRN</th>
                      <th className="rt">Still to receive</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.lines.map((l) => (
                      <tr key={l.grn_line_id}>
                        <td><Code>{l.item_code}</Code></td>
                        <td>{l.item_name}
                          {l.against && <small>For <Code>{l.against}</Code></small>}</td>
                        <td>{l.uom}</td>
                        <td className="rt mono">{qty(l.ordered_qty)}</td>
                        <td className="rt mono"><b>{qty(l.qty)}</b></td>
                        <td className="rt mono">
                          {Number(l.pending_qty) > 0 ? qty(l.pending_qty) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th colSpan={4} className="rt">Total</th>
                      <th className="rt mono">{qty(data.grn_qty)}</th>
                      <th />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>

            <Card fold="closed" title="Stock this GRN added"
              sub="Read back from the stock ledger, not assumed">
              {data.moves.length ? (
                <div className="tw">
                  <table>
                    <thead>
                      <tr><th>Date</th><th>Item</th><th className="rt">In</th>
                        <th>Where</th></tr>
                    </thead>
                    <tbody>
                      {data.moves.map((m) => (
                        <tr key={m.id}>
                          <td className="mono">{dmy(m.moved_on)}</td>
                          <td>{m.item_name}<small><Code>{m.item_code}</Code></small></td>
                          <td className="rt mono">+{qty(m.qty)}</td>
                          <td>{m.site_name}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty title="Nothing is in stock from this GRN yet">
                  It is a draft — put it into stock to add the material.
                </Empty>
              )}
            </Card>
          </div>

          <div>
            <Card fold="closed" title="Details" sub="Supplier, challan number, who received it">
              <div className="pad">
                <table>
                  <tbody>
                    <tr><td style={{ color: 'var(--muted)', width: 150 }}>Received on</td>
                      <td><b>{dmy(data.receipt_date)}</b></td></tr>
                    <tr><td style={{ color: 'var(--muted)' }}>Supplier's challan</td>
                      <td>{data.supplier_dc ? <Code>{data.supplier_dc}</Code> : '—'}</td></tr>
                    <tr><td style={{ color: 'var(--muted)' }}>Received at</td>
                      <td>{data.site_name}</td></tr>
                    <tr><td style={{ color: 'var(--muted)' }}>Received by</td>
                      <td>{data.received_by_name || '—'}</td></tr>
                    <tr><td style={{ color: 'var(--muted)' }}>Lines</td>
                      <td>{data.line_count}</td></tr>
                  </tbody>
                </table>
                {data.note && (
                  <p style={{ marginTop: 12, color: 'var(--muted)', fontSize: 12.5 }}>{data.note}</p>
                )}
              </div>
            </Card>

            {data.po && (
              <Card fold="closed" title="Where the purchase order stands">
                <div className="pad">
                  <Link className="linkish" to={`/purchase-orders/${data.po.poId}`}>
                    <Code>{data.po.docNo}</Code></Link>
                  <div style={{ margin: '10px 0' }}>
                    <Meter value={Number(data.po.receivedQty)} max={Number(data.po.orderedQty)} label="Received" />
                    <small style={{ color: 'var(--muted)' }}>
                      {qty(data.po.receivedQty)} of {qty(data.po.orderedQty)} received
                    </small>
                  </div>
                  {Number(data.po.pendingQty) > 0 ? (
                    <p style={{ fontSize: 13, margin: 0 }}>
                      <b>{qty(data.po.pendingQty)} still to receive.</b> The purchase order stays open
                      until it has all arrived.
                    </p>
                  ) : (
                    <Status tone="done" label="Received in full" />
                  )}
                </div>
              </Card>
            )}

            <Card fold="closed" title="History" sub="Who received it and put it into stock">
              <div className="tw">
                <table>
                  <tbody>
                    {data.events.map((e, n) => (
                      <tr key={n}>
                        <td><Status tone={/confirm|receiv/i.test(e.action) ? 'done' : 'neutral'} label={e.action} /></td>
                        <td>{e.user_name || '—'}<small>{dmy(e.created_at)}</small></td>
                      </tr>
                    ))}
                    {!data.events.length && (
                      <tr><td colSpan={2} style={{ color: 'var(--faint)' }}>Nothing yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            {data.siblings.length > 1 && (
              <Card fold="closed" title="Other GRNs on this purchase order">
                <div className="tw">
                  <table>
                    <tbody>
                      {data.siblings.map((s) => (
                        <tr key={s.grn_id}
                          style={s.grn_id === data.grn_id ? { background: 'var(--brand-soft)' } : undefined}>
                          <td>{s.grn_id === data.grn_id
                            ? <Code as="b">{s.doc_no}</Code>
                            : <Link to={`/grns/${s.grn_id}`} className="linkish"><Code>{s.doc_no}</Code></Link>}
                            <small>{dmy(s.receipt_date)}</small></td>
                          <td className="rt mono">{qty(s.grn_qty)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
      {inv != null ? (
        <Modal title={data.supplier_dc ? "Change the supplier's challan / invoice number" : "Add the supplier's challan / invoice number"}
          sub={`${data.doc_no} · ${data.supplier_name}`} onClose={() => setInv(null)}
          footer={<><button className="btn" onClick={() => setInv(null)}>Cancel</button>
            <button className="btn pri" disabled={!inv.trim()} onClick={saveInvoice}>Save</button></>}>
          <Field label="Supplier's challan or invoice number" hint="As printed on the supplier's own paper. Supplier invoices are made from this number.">
            <input className="inp code" spellCheck={false} autoComplete="off" autoFocus value={inv} onChange={(e) => setInv(e.target.value)} />
          </Field>
        </Modal>
      ) : null}
    </>
  );
}
