import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../App';
import { api, qty, units, dmy, today, canWrite, plural } from '../api';
import { printDoc } from '../download';
import {
  useApi, Card, Empty, Loading, ErrorNote, Banner, Field, Modal, Meter, useToast, Code, Status,
  DateField, DocHead, NextStep,
} from '../components/ui';
import { PrnLink } from '../components/StorePrn';
import { DcPapers } from './store/common';
import { Paper, Rail, Mini } from './store/Paper';
import { Icon } from '../components/icons';
import { DocTop, MoreTabs } from '../components/proto';
import { dcState, prnStage } from '../vocab';

/**
 * Delivery challans.
 *
 * Dispatching and receiving are two events. What is dispatched leaves
 * the store at once; what arrives becomes the site's stock only when the
 * site confirms receipt. The difference is on the road — it belongs to
 * nobody, and it stays on the screen until somebody accounts for it.
 */
export const DcTag = ({ state }) => <Status is={dcState(state)} />;

/** History rows written before the wording was settled, said the new way. */
const EVENT_WORD = {
  'Acknowledged in full': 'Received in full',
  'Part acknowledged': 'Part received',
  Drafted: 'Saved as draft',
};

/**
 * Where a challan has got to, left to right.
 *
 * A lorry goes through four states and it should be readable at a
 * glance which one it is in.
 */
/** The challan's steps for the head of its page. */
function dcSteps(dc) {
  const acked = Number(dc.acked_qty); const sent = Number(dc.sent_qty); const left = Number(dc.in_transit_qty);
  const gone = dc.status !== 'DRAFT' && dc.status !== 'CANCELLED';
  const shortNow = gone && acked > 0 && left > 0.0005;
  return [
    { label: 'Packed', sub: dc.created_by_name || '', cls: 'done' },
    { label: 'Dispatched', sub: dc.dispatched_at ? dmy(dc.dispatched_at) : '', cls: gone ? 'done' : 'now' },
    { label: 'Received at site', sub: gone ? `${qty(acked)} of ${qty(sent)}` : '', cls: acked > 0 ? 'done' : gone ? 'now' : '' },
    { label: shortNow ? `${qty(left)} not received` : 'Complete', sub: shortNow ? 'short or still on the road' : '', cls: shortNow ? 'bad' : gone && left <= 0.0005 && acked > 0 ? 'done' : '' },
  ];
}


/* ===================================================================
   One challan: what went, and what the site has received.
   =================================================================== */
export function ChallanDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { data, error, loading, reload } = useApi(`/challans/${id}`, [id]);
  const [acking, setAcking] = useState(false);
  const { store } = useApp();

  if (loading && !data) return <Loading what="the delivery challan" />;
  if (error) return <div className="page-body" style={{ paddingTop: 24 }}><ErrorNote error={error} onRetry={reload} /></div>;

  const dispatch = async () => {
    try {
      const r = await api.post(`/challans/${id}/dispatch`);
      toast(`Dispatched — ${units(r.inTransitQty)} on the road until the site confirms receipt`, 'ok');
      reload();
    } catch (e) { toast(e.message, 'bad'); }
  };

  // the Store department reads its challan as paper, its status stamped on it (premium design, Dec 2026)
  if (store) {
    const sent = Number(data.sent_qty); const acked = Number(data.acked_qty); const left = Number(data.in_transit_qty);
    const gone = data.status !== 'DRAFT' && data.status !== 'CANCELLED';
    const last = data.acks[data.acks.length - 1];
    const stamp = data.status === 'DRAFT' ? ['Draft', 'b', 'Not dispatched yet'] : data.status === 'CANCELLED' ? ['Cancelled', 'r', '']
      : data.state === 'ACKNOWLEDGED' ? ['Received', 'g', `In full, ${dmy(last?.ack_date)}`]
        : acked > 0 ? ['Part received', 'r', `${qty(left)} not received`] : ['On the way', 't', data.dispatched_at ? `Left ${dmy(data.dispatched_at)}` : ''];
    const trail = [['Packed', data.from_name, data.created_by_name || '', true],
      ['Dispatched', data.vehicle_no ? `Vehicle ${data.vehicle_no}` : 'On the vehicle', data.dispatched_at ? dmy(data.dispatched_at) : '', gone],
      ['Signed at site', data.to_name, last ? `${last.acked_by_name || ''} · ${dmy(last.ack_date)}` : '', acked > 0 && left <= 0.0005, acked > 0 && left > 0.0005 ? 'r' : '']];
    const next = !gone ? 'Dispatch it when the lorry leaves the store.' : left > 0.0005 ? (acked > 0 ? `${qty(left)} still not received at ${data.to_name}. The site counts it again or it is reported short.` : `${data.to_name} signs for it when it arrives.`) : 'Nothing more to do.';
    return (
      <>
        <div className="page-head">
          <div style={{ minWidth: 0, flex: '1 1 420px' }}>
            <button type="button" className="back" onClick={() => nav('/challans')}>{'← Challans'}</button>
            <h1>{data.doc_no}</h1><p>{`${data.from_name} to ${data.to_name}`}</p>
          </div>
        </div>
        <div className="page-body">
          <div className="sv-dlay">
            <Paper kind="Delivery challan" no={data.doc_no} stamp={stamp}
              meta={[['From', data.from_name, data.dispatched_by_name ? `Packed by ${data.dispatched_by_name}` : ''],
                ['To', data.to_name, data.prns.length ? `Against ${data.prns.map((x) => x.doc_no).join(', ')}` : 'No PRN behind it'],
                ['Vehicle', data.vehicle_no || '—', data.driver ? `Driver: ${data.driver}` : '']]}
              head={['#', 'Item', 'Unit', 'Sent', 'Received at site', 'Not yet received']} num={[3, 4, 5]}
              rows={data.lines.map((l, i) => ({ flag: Number(l.in_transit_qty) > 0.0005 && Number(l.acked_qty) > 0, c: [i + 1,
                <>{l.item_name}<br /><small style={{ color: '#5d6b7e' }}>{`${l.item_code}${l.make_name ? ` · ${l.make_name}` : ''}${l.against ? ` · for ${l.against}` : ''}`}</small></>,
                l.uom, qty(l.sent_qty), <>{Number(l.acked_qty) ? qty(l.acked_qty) : '—'}<Mini v={Number(l.acked_qty)} of={Number(l.sent_qty)} warn={Number(l.in_transit_qty) > 0.0005 && Number(l.acked_qty) > 0} /></>,
                Number(l.in_transit_qty) > 0.0005 ? <b>{qty(l.in_transit_qty)}</b> : '—'] }))}
              foot={['', `Total · ${data.lines.length} ${data.lines.length === 1 ? 'line' : 'lines'}`, '', qty(sent), qty(acked), qty(left)]}
              note={last?.note ? `${data.to_name}: “${last.note}”` : data.note || ''}
              trail={trail} />
            <Rail pill={<DcTag state={data.state} />} next={next} trail={trail}
              actions={<>
                <DcPapers id={id} label="PDF" kind="" />
                {data.canDispatch && canWrite('/challans') ? <button className="btn pri" onClick={dispatch}><Icon name="truck" />Dispatch</button> : null}
                {data.canAck && canWrite(`/challans/${id}/acknowledge`) ? <button className="btn pri" onClick={() => setAcking(true)}>Confirm receipt</button> : null}
              </>}
              linked={data.prns.map((p) => [p.doc_no, `${qty(p.on_this_dc)} on this challan · ${qty(p.to_deliver_qty)} still to deliver`, p.indent_id])}
              onOpen={(pid) => nav(`/store/fulfil/${pid}`)} />
          </div>
        </div>
        {acking && <AckModal dcId={id} onClose={() => setAcking(false)} onDone={() => { setAcking(false); reload(); }} />}
      </>
    );
  }

  return (
    <>
      <DocHead kind="Delivery challan"
        back={<button type="button" className="btn sm ghost" style={{ marginLeft: -8 }} onClick={() => nav('/challans')}><Icon name="arrowLeft" size={14} />Delivery challans</button>}
        docNo={<Code>{data.doc_no}</Code>}
        status={<DcTag state={data.state} />}
        actions={
          <>
            <DcPapers id={id} label="Download" kind="" />
            {data.canDispatch && canWrite('/challans') && <button className="btn pri" onClick={dispatch}><Icon name="truck" />Dispatch challan</button>}
            {data.canAck && canWrite(`/challans/${id}/acknowledge`) && (
              <button className="btn pri" onClick={() => setAcking(true)}>Confirm receipt</button>
            )}
          </>
        } />
      <div className="page-body">
        <DocTop items={[['From', data.from_name], ['To', data.to_name],
          ['Sent', data.dispatched_at ? dmy(data.dispatched_at) : 'Not yet', data.dispatched_by_name || ''],
          ['Vehicle', data.vehicle_no || '—', data.driver || ''],
          data.acks.length ? ['Signed by site', data.acks[data.acks.length - 1].acked_by_name || '—', dmy(data.acks[data.acks.length - 1].ack_date)] : ['Raised by', data.created_by_name || '—']]}
          steps={dcSteps(data)} />

        {Number(data.in_transit_qty) > 0 && data.status !== 'DRAFT' && (
          <NextStep tone={Number(data.days_out) > 3 ? 'attention' : 'info'} icon="truck"
            now={`${units(data.in_transit_qty)} not yet received at ${data.to_name}${Number(data.days_out) > 0 ? ` · on the road ${plural(data.days_out, 'day')}` : ''}`}
            then={`It has left the store's stock and is not yet in stock at ${data.to_name}. Next: the site confirms what arrived.`} />
        )}
        {data.state === 'ACKNOWLEDGED' && (
          <NextStep tone="done" icon="check"
            now="Received in full"
            then={`Everything sent (${units(data.sent_qty)}) is in stock at ${data.to_name}.`} />
        )}
        {data.status === 'DRAFT' && (
          <NextStep tone="neutral" icon="draft" now="Draft — not dispatched"
            then="Nothing has left the store. Dispatch it when the lorry leaves." />
        )}

                <Card title="Items on this challan" sub="Dispatched, received at site, and what is still on the road">
          <div className="tw">
            <table className="osheet">
              <thead>
                <tr>
                  <th style={{ width: 110 }}>Item code</th><th>Item</th><th style={{ width: 60 }}>Unit</th>
                  <th className="rt">Dispatched</th><th className="rt">Received at site</th>
                  <th className="rt">Not yet received</th>
                </tr>
              </thead>
              <tbody>
                {data.lines.map((l) => (
                  <tr key={l.dc_line_id}>
                    <td><Code>{l.item_code}</Code></td>
                    <td>{l.item_name}
                      {l.against && <small>For <Code>{l.against}</Code></small>}</td>
                    <td>{l.uom}</td>
                    <td className="rt mono">{qty(l.sent_qty)}</td>
                    <td className="rt mono">{Number(l.acked_qty) ? qty(l.acked_qty) : '—'}</td>
                    <td className="rt mono">
                      <b>{Number(l.in_transit_qty) ? qty(l.in_transit_qty) : '—'}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={3} className="rt">Total</th>
                  <th className="rt mono">{qty(data.sent_qty)}</th>
                  <th className="rt mono">{qty(data.acked_qty)}</th>
                  <th className="rt mono">{qty(data.in_transit_qty)}</th>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
        <MoreTabs tabs={[
          { k: 'prn', label: 'PRNs', n: data.prns.length, body: (
              <div className="tw">
                <table>
                  <thead>
                    <tr><th>PRN</th><th>Needed by</th><th className="rt">On this challan</th>
                      <th style={{ width: 150 }}>Received at site</th>
                      <th className="rt">Still to deliver</th><th>Material</th></tr>
                  </thead>
                  <tbody>
                    {data.prns.map((p) => (
                      <tr key={p.indent_id}>
                        <td><PrnLink id={p.indent_id}>
                          <Code>{p.doc_no}</Code></PrnLink></td>
                        <td className="mono">{p.needed_by ? dmy(p.needed_by) : '—'}</td>
                        <td className="rt mono"><b>{qty(p.on_this_dc)}</b></td>
                        <td>
                          <Meter value={Number(p.at_site_qty)} max={Number(p.indented_qty)} label="Received at site" />
                          <small className="mono">
                            {qty(p.at_site_qty)} of {qty(p.indented_qty)}</small>
                        </td>
                        <td className="rt mono">{qty(p.to_deliver_qty)}</td>
                        <td><Status is={prnStage(p.stage)} /></td>
                      </tr>
                    ))}
                    {!data.prns.length && (
                      <tr><td colSpan={6}>
                        <Empty title="This challan is not for any PRN">
                          Stock can be dispatched without a PRN behind it.
                        </Empty>
                      </td></tr>
                    )}
                  </tbody>
                </table>
              </div>
          ) },
        ]} />
      </div>

      {acking && (
        <AckModal dcId={id} onClose={() => setAcking(false)}
          onDone={() => { setAcking(false); reload(); }} />
      )}
    </>
  );
}

/* =================================================================== */
export function AckModal({ dcId, onClose, onDone }) {
  const toast = useToast();
  const { me } = useApp();
  const { data, loading } = useApi(`/challans/${dcId}/pending`, [dcId]);
  const [got, setGot] = useState({});
  const [head, setHead] = useState({ ackDate: today(), note: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const lines = (data?.lines || []).filter((l) => Number(got[l.dc_line_id]) > 0);

  /** The slip for what was just received, while the driver is still there. */
  const slip = (r) => printDoc({
    title: 'Material Receipt',
    docNo: `${data.docNo} — ${dmy(head.ackDate)}`,
    sub: `Received at ${data.to}`,
    meta: [
      ['Challan', data.docNo],
      ['Sent from', data.from],
      ['Received on', dmy(head.ackDate)],
      ['Received by', me?.name || '—'],
      head.note ? ['Remark', head.note] : null,
    ],
    columns: [
      { label: 'Item code' }, { label: 'Item' }, { label: 'Unit' },
      { label: 'On the challan', rt: true }, { label: 'Received', rt: true },
    ],
    rows: lines.map((l) => [l.item_code, l.item_name, l.uom,
      qty(l.sent_qty), qty(got[l.dc_line_id])]),
    totals: ['', '', 'Total received', '',
      qty(lines.reduce((t, l) => t + Number(got[l.dc_line_id]), 0))],
    note: Number(r.inTransitQty) > 0
      ? `${qty(r.inTransitQty)} of this challan is not yet received.`
      : 'This challan is received in full.',
    footer: 'The signature below confirms the quantities received only.',
  });

  const save = async () => {
    if (!lines.length) return toast('Type what actually arrived', 'bad');
    setBusy(true);
    try {
      const r = await api.post(`/challans/${dcId}/acknowledge`, {
        ackDate: head.ackDate, note: head.note || undefined,
        lines: lines.map((l) => ({ dcLineId: l.dc_line_id, qty: Number(got[l.dc_line_id]) })),
      });
      toast(r.state === 'ACKNOWLEDGED'
        ? 'Received in full — it is all in site stock now'
        : `Received. ${qty(r.inTransitQty)} is not yet received and stays on the challan.`, 'ok');
      // a receipt is wanted while the driver is still standing there
      setDone(r);
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
    return undefined;
  };

  if (loading) return <Modal wide title="Confirm receipt" onClose={onClose}><Loading what="the challan" /></Modal>;

  if (done) {
    const took = lines.reduce((t, l) => t + Number(got[l.dc_line_id]), 0);
    return (
      <Modal title="Receipt confirmed" sub={data.docNo} onClose={onDone}
        footer={<>
          <button className="btn" onClick={onDone}>Done</button>
          <button className="btn pri" onClick={() => slip(done)}><Icon name="print" size={14} />Print receipt slip</button>
        </>}>
        <Banner kind={Number(done.inTransitQty) > 0 ? 'warn' : 'ok'}>
          <b>{qty(took)} received at {data.to}.</b>{' '}
          {Number(done.inTransitQty) > 0
            ? `${qty(done.inTransitQty)} of this challan is not yet received and stays on it
               until somebody accounts for it.`
            : 'This challan is received in full.'}
        </Banner>
        <p style={{ color: 'var(--muted)', fontSize: 12.5 }}>
          The slip records what was counted off the lorry — hand it to the driver, or keep it
          with the site file.
        </p>
      </Modal>
    );
  }

  return (
    <Modal wide title={`Confirm receipt: ${data.docNo}`} sub={`${data.from} → ${data.to}`}
      onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <span className="sp" />
        <button className="btn" onClick={() => setGot(Object.fromEntries(
          data.lines.map((l) => [l.dc_line_id, String(l.in_transit_qty)])))}>
          Fill in: everything arrived
        </button>
        <button className="btn pri" disabled={busy || !lines.length} onClick={save}>
          {busy ? 'Saving…' : 'Confirm receipt'}
        </button>
      </>}>
      <Banner kind="info">
        Count what came off the lorry and type that. Only what you confirm goes into this site's
        stock; anything short stays on the challan as not yet received until it is accounted for.
      </Banner>
      <div className="row2">
        <DateField label="Received on" value={head.ackDate} max={today()}
          onChange={(e) => setHead((h) => ({ ...h, ackDate: e.target.value }))} />
        <Field label="Note">
          <input className="inp" value={head.note} placeholder="e.g. two bundles short"
            onChange={(e) => setHead((h) => ({ ...h, note: e.target.value }))} />
        </Field>
      </div>
      <div className="tw">
        <table className="osheet">
          <thead>
            <tr>
              <th style={{ width: 110 }}>Item code</th><th>Item</th><th style={{ width: 60 }}>Unit</th>
              <th className="rt" style={{ width: 96 }}>Dispatched</th>
              <th className="rt" style={{ width: 120 }}>Not yet received</th>
              <th className="rt" style={{ width: 110 }}>Arrived now</th>
            </tr>
          </thead>
          <tbody>
            {data.lines.map((l) => (
              <tr key={l.dc_line_id}
                style={Number(got[l.dc_line_id]) > 0 ? { background: 'var(--brand-soft)' } : undefined}>
                <td><Code>{l.item_code}</Code></td>
                <td>{l.item_name}</td><td>{l.uom}</td>
                <td className="rt mono">{qty(l.sent_qty)}</td>
                <td className="rt mono"><b>{qty(l.in_transit_qty)}</b></td>
                <td><input className="inp rt" type="number" min="0" step="any" placeholder="0" inputMode="decimal"
                  aria-label={`Quantity of ${l.item_name} that arrived`}
                  value={got[l.dc_line_id] ?? ''}
                  onChange={(e) => setGot((x) => ({ ...x, [l.dc_line_id]: e.target.value }))} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
