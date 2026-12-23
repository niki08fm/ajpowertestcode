import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../App';
import { api, qty, units, dmy, today, canWrite } from '../api';
import { printDoc } from '../download';
import { useApi, Loading, ErrorNote, Banner, Field, Modal, useToast, Code, Status, DateField } from '../components/ui';
import { Workbench, DocList, Doc, Lines, LineDetail, Linked, Story, FilterButton, IconMenu, useLines, useNarrow } from '../components/DocView';
import { openDoc } from '../components/DocPanel';
import { useDcPapers, daysSince } from './store/common';
import { Icon } from '../components/icons';
import { dcState } from '../vocab';
import { D } from '../lib/fmt';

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

const F = { all: () => true, part: (d) => d.state === 'PART_ACK', road: (d) => d.state === 'IN_TRANSIT', in: (d) => d.state === 'ACKNOWLEDGED' };
const NAMES = { all: 'All challans', part: 'Not received in full', road: 'On the road', in: 'Received' };
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * Challans: every one the store sent on the left, the open one beside it
 * (components/DocView.jsx). A challan opened by a site, a manager or from a
 * link has the page to itself.
 */
export default function Challans() {
  const { id } = useParams();
  const nav = useNavigate();
  const phone = useNarrow();
  const { store, storeId, setCrumb } = useApp();
  const solo = !!id && !store;
  const r = useApi(solo ? null : storeId ? `/challans?fromSiteId=${storeId}&state=ALL` : '/challans?state=ALL', [storeId, solo]);
  const [find, setFind] = useState('');
  const [show, setShow] = useState('all');
  const mine = (r.data || []).filter((d) => d.state !== 'DRAFT' && d.state !== 'CANCELLED');
  const cur = id ? Number(id) : (!phone && (mine.find(F.part) || mine.find(F.road) || mine[0])?.dc_id) || null;
  const no = mine.find((d) => d.dc_id === cur)?.doc_no;
  useEffect(() => { setCrumb?.({ path: id ? `/challans/${id}` : '/challans', title: id && no ? no : '' }); }, [id, no, setCrumb]);

  if (solo) return <Workbench open><ChallanDoc key={id} id={id} wide back={() => nav(-1)} /></Workbench>;
  if (r.error) return <div className="page-body" style={{ paddingTop: 24 }}><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <Loading what="the challans" />;
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = mine.filter(F[show]).filter((d) => words.every((w) => `${d.doc_no} ${d.to_name} ${d.vehicle_no || ''} ${d.driver || ''} ${d.prns || ''}`.toLowerCase().includes(w)));
  const line = (d) => {
    const n = daysSince(String(d.dc_date).slice(0, 10)); const pct = Number(d.sent_qty) ? Math.floor((Number(d.acked_qty) / Number(d.sent_qty)) * 100) : 0;
    return { id: d.dc_id, title: d.to_name, sub: d.doc_no, right: D(d.dc_date), pct: d.state === 'PART_ACK' ? pct : 0,
      note: d.state === 'PART_ACK' ? `${pct}% received` : d.state === 'ACKNOWLEDGED' ? '' : n ? `${days(n)} out` : 'Sent today', tone: d.state === 'PART_ACK' ? 'bad' : d.state === 'IN_TRANSIT' && n > 1 ? 'warn' : '' };
  };
  return (
    <Workbench open={!!id} list={(
      <DocList sel={cur} onPick={(k) => nav(`/challans/${k}`)} find={find} setFind={setFind} ph="Site, challan, vehicle or PRN"
        groups={['part', 'road', 'in'].map((k) => ({ k, label: NAMES[k], rows: list.filter(F[k]).map(line) }))}
        filters={<FilterButton label="Filter challans" sets={[{ k: 'show', label: 'Show', value: show, set: setShow, options: ['all', 'part', 'road', 'in'].filter((k) => k === 'all' || mine.some(F[k])).map((k) => [k, NAMES[k], mine.filter(F[k]).length]) }]} />}
        empty={words.length || show !== 'all' ? 'No challan matches.' : 'No challan has been sent yet.'} />)}>
      {cur ? <ChallanDoc key={cur} id={cur} back={() => nav('/challans')} changed={r.reload} /> : <section className="dv-doc" />}
    </Workbench>
  );
}

/** One challan: what went, what the site has signed for, and what is still owed. Quantities only. */
function ChallanDoc({ id, back, changed, wide }) {
  const nav = useNavigate();
  const toast = useToast();
  const { store } = useApp();
  const { data, error, reload } = useApi(`/challans/${id}`, [id]);
  const papers = useDcPapers(id);
  const [acking, setAcking] = useState(false);
  const [tab, setTab] = useState('items');
  const rows = useMemo(() => (data?.lines || []).map((l) => ({ key: l.dc_line_id, name: l.item_name, code: l.item_code, make: l.make_name, cat: l.category, uom: l.uom, full: Number(l.sent_qty), got: Number(l.acked_qty), against: l.against })), [data]);
  const gone = !!data && data.status !== 'DRAFT' && data.status !== 'CANCELLED';
  const ctl = useLines(rows, gone ? { left: 'Pending', part: 'Part received', done: 'Received in full' } : null);
  if (error) return <section className="dv-doc"><div style={{ padding: 24 }}><ErrorNote error={error} onRetry={reload} /></div></section>;
  if (!data) return <section className="dv-doc"><Loading what="the challan" /></section>;

  const fresh = () => { reload(); changed?.(); };
  const dispatch = async () => {
    try {
      const r = await api.post(`/challans/${id}/dispatch`);
      toast(`Dispatched — ${units(r.inTransitQty)} on the road until the site confirms receipt`, 'ok');
      fresh();
    } catch (e) { toast(e.message, 'bad'); }
  };
  const full = rows.filter((x) => x.got >= x.full - 0.0005).length;
  const out = Number(data.days_out) || 0;
  const last = data.acks[data.acks.length - 1];
  const st = dcState(data.state);
  // what happened, newest first, with what the site or the store wrote
  const story = [...data.events.map((e) => ({ t: e.created_at, at: D(e.created_at), by: e.user_name, title: EVENT_WORD[e.action] || e.action, sub: e.detail })),
    ...data.acks.filter((a) => a.note).map((a) => ({ t: a.created_at, at: D(a.ack_date), by: a.acked_by_name, title: `Note from ${data.to_name}`, note: a.note })),
    ...(data.note ? [{ t: data.dispatched_at || '', at: D(data.dispatched_at || data.dc_date), by: data.created_by_name, title: 'Note from the store', note: data.note }] : [])]
    .sort((a, b) => new Date(b.t) - new Date(a.t));
  const detail = (x) => (
    <LineDetail facts={[x.make ? ['Make', x.make] : null, ['For', x.against || 'No PRN']]} title="Signed for at site" none={gone ? 'The site has not signed for this yet.' : 'Not dispatched yet.'}
      rows={data.acks.flatMap((a) => (a.lines || []).filter((l) => l.dc_line_id === x.key).map((l) => [D(a.ack_date), a.acked_by_name || 'Site', l.remark || '', `${qty(l.qty)} ${x.uom}`]))} />
  );
  return (
    <>
      <Doc wide={wide} title={data.to_name} no={data.doc_no} status={[st.label, st.tone]} onBack={back} tab={tab} setTab={setTab}
        actions={<>
          {data.canDispatch && canWrite('/challans') ? <button type="button" className="btn pri" onClick={dispatch}><Icon name="truck" />Dispatch</button> : null}
          {data.canAck && canWrite(`/challans/${id}/acknowledge`) ? <button type="button" className="btn pri" onClick={() => setAcking(true)}>Confirm receipt</button> : null}
          <IconMenu label="Papers" items={papers.items(data.acks)} />
        </>}
        facts={[['From', data.from_name], data.dispatched_at ? ['Sent', D(data.dispatched_at), gone && full < rows.length && out > 0 ? `${days(out)} out` : data.dispatched_by_name, gone && full < rows.length && out > 3 ? 'bad' : ''] : ['Packed by', data.created_by_name || '—'],
          data.vehicle_no ? ['Vehicle', data.vehicle_no] : null, data.driver ? ['Driver', data.driver, data.driver_phone] : null, last ? ['Signed by', last.acked_by_name || 'Site', D(last.ack_date)] : null]}
        progress={gone ? { done: full, of: rows.length, pct: rows.length ? Math.floor((full / rows.length) * 100) : 0, word: 'items received in full' } : null}
        tabs={[
          { k: 'items', label: 'Items', n: rows.length, tools: rows.length > 8 ? ctl.tools : null, body: <Lines ctl={ctl} plain={!gone} heads={['Sent', 'Received', 'Pending']} detail={detail} /> },
          data.prns.length ? { k: 'prn', label: 'PRNs', n: data.prns.length, body: <Linked rows={data.prns.map((p) => { const pc = Number(p.indented_qty) ? Math.floor((Number(p.at_site_qty) / Number(p.indented_qty)) * 100) : 0; return { id: p.indent_id, a: p.doc_no, b: p.needed_by ? `needed ${D(p.needed_by)}` : '', pct: Math.min(100, pc),
            right: `${qty(p.on_this_dc)} on this challan`, note: Number(p.to_deliver_qty) > 0 ? `${qty(p.to_deliver_qty)} still to deliver` : 'nothing left to deliver', go: () => (store ? nav(`/store/fulfil/${p.indent_id}`) : openDoc(`/indents/${p.indent_id}`)) }; })} /> } : null,
          { k: 'story', label: 'History', body: <Story rows={story} /> },
        ]} />
      {acking ? <AckModal dcId={id} onClose={() => setAcking(false)} onDone={() => { setAcking(false); fresh(); }} /> : null}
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
