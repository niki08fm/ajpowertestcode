import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { canWrite } from '../../api';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Btn, Card, Banner, Chips } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { AckModal } from '../Challans';
import { D, todayIso, days } from '../../lib/fmt';

const itemsText = (s) => { const ls = (s || '').split('|').filter(Boolean); return ls.slice(0, 2).join(', ') + (ls.length > 2 ? ` + ${ls.length - 2} more` : ''); };
const pct = (a, b) => (Number(b) ? Math.round((Number(a) / Number(b)) * 100) : 0);

/**
 * Receive deliveries (design/prototype: SCR.Receive): what is on its way
 * to the site (challans from the store and orders straight from the
 * supplier, in one list) and everything received so far. Count what
 * comes off the lorry and confirm only that. Quantities only.
 */
export default function Receive() {
  const { siteId, site } = useApp();
  const [params] = useSearchParams();
  const r = useApi(siteId ? `/site-store/${siteId}/inbox` : null, [siteId]);
  const [tab, setTab] = useState('to');
  const [ack, setAck] = useState(null);
  const nav = useNavigate();
  // a direct order is received on a screen of its own (19 Dec 2026)
  const receive = (id, replace) => nav(`/site/inbox/receive/${id}?at=${siteId}`, replace ? { replace: true } : undefined);
  const may = canWrite('/challans/0/acknowledge');
  // opened from Home's Receive button
  useEffect(() => {
    const o = params.get('open');
    if (!o || !r.data) return;
    const [k, id] = o.split(':');
    if (k === 'DC') setAck(Number(id)); else if (k === 'PO') receive(Number(id), true);
  }, [r.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Receive deliveries" sub="Challans and direct POs coming to your site, and everything received so far." />;
  if (!siteId) return <>{head}<div className="page-body"><Banner tone="info">Pick a site at the top to see what is coming to it.</Banner></div></>;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="deliveries" /></div></>;
  const d = r.data; const today = todayIso();
  const inc = d.challans.map((c) => {
    const sent = String(c.dispatched_at || c.dc_date).slice(0, 10); const ago = days(sent, today); const late = Math.max(0, ago - 3);
    return { key: `DC:${c.dc_id}`, kind: 'DC', id: c.dc_id, doc: c.doc_no, when: late ? `${late} ${late === 1 ? 'day' : 'days'} late` : ago ? `sent ${ago} ${ago === 1 ? 'day' : 'days'} ago` : 'sent today', late,
      from: c.from_name, prns: c.prns, what: itemsText(c.still), so: [pct(c.acked_qty, c.sent_qty), `${pct(c.acked_qty, c.sent_qty)}%`], ok: true };
  }).concat(d.orders.map((o) => {
    const due = o.expected_date ? String(o.expected_date).slice(0, 10) : null; const late = due && due < today ? days(due, today) : 0;
    return { key: `PO:${o.po_id}`, kind: 'PO', id: o.po_id, doc: o.doc_no, when: late ? `${late} ${late === 1 ? 'day' : 'days'} late` : due ? `due ${D(due)}` : 'no date given', late,
      from: o.supplier_name, prns: o.prns, what: itemsText(o.still), so: [pct(o.received_qty, o.ordered_qty), `${pct(o.received_qty, o.ordered_qty)}%`], ok: true };
  }));
  const late = inc.filter((x) => x.late).length;
  const typeTag = (k) => (k === 'DC' ? ['Delivery challan', 'info'] : ['Direct PO', 'attention']);
  return (
    <>
      {head}
      <div className="page-body">
        <Chips items={[{ label: 'To receive', n: inc.length, on: tab === 'to', go: () => setTab('to') }, { label: 'Received', n: d.signed.length, on: tab === 'got', go: () => setTab('got') }]} />
        {tab === 'to' ? (
          <>
            {late ? <Banner tone="warn"><b>{`${late} ${late === 1 ? 'delivery is late.' : 'deliveries are late.'}`}</b> If it has arrived, receive it; if not, the sender needs to know.</Banner> : null}
            <Card flush foot="Count what comes off the lorry and confirm only that. Anything short stays on the challan or the order as still to come.">
              <DataTable filters={['type', 'from']} minw={980} empty="Nothing is on its way to your site. Everything dispatched or ordered for it has been received."
                cols={[{ k: 'doc', label: 'Document', kind: 'code', sub: 'when' }, { k: 'type', label: 'Type', kind: 'tag' }, { k: 'from', label: 'From' },
                  { k: 'prn', label: 'For PRN' }, { k: 'what', label: 'Still to come' }, { k: 'so', label: 'Received so far', kind: 'bar' },
                  { k: 'x', label: '', render: (x) => (
                    <div className="gap" style={{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
                      {may && x._x.ok ? <Btn kind="sm pri" onClick={(e) => { e.stopPropagation(); if (x._x.kind === 'DC') setAck(x._x.id); else receive(x._x.id); }}>Confirm receipt</Btn> : <small className="muted">Order not approved yet</small>}
                    </div>
                  ) }]}
                rows={inc.map((x) => ({ doc: x.doc, when: x.when, whenTone: x.late ? 'bad' : '', type: typeTag(x.kind), from: x.from, prn: x.prns || '—', what: x.what, so: x.so, _x: x, _key: x.key }))} />
            </Card>
          </>
        ) : (
          <Card flush foot={`Receipts at ${site?.name || 'your site'}, newest first. Search by challan, PO, supplier or person.`}>
            <DataTable filters={['type', 'from', 'by']} minw={900} empty="Nothing received yet."
              cols={[{ k: 'date', label: 'Received on' }, { k: 'doc', label: 'Document', kind: 'code' }, { k: 'type', label: 'Type', kind: 'tag' }, { k: 'from', label: 'From' },
                { k: 'q', label: 'Quantity', al: 'r' }, { k: 'by', label: 'Received by' }, { k: 'note', label: 'Note' }]}
              rows={d.signed.map((g) => ({ date: D(g.on_date, true), _s_date: String(g.on_date), doc: g.doc_no, type: g.kind === 'DC' ? ['Delivery challan', 'info'] : ['Direct PO', 'attention'],
                from: g.from_name || '—', q: (Math.round(Number(g.qty) * 1000) / 1000).toLocaleString('en-IN'), by: g.by_name || '—', note: g.note || '—', _key: `${g.kind}${g.id}` }))} />
          </Card>
        )}
      </div>
      {ack ? <AckModal dcId={ack} onClose={() => setAck(null)} onDone={() => { setAck(null); r.reload(); }} /> : null}
    </>
  );
}
