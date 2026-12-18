import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Card, Chips } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { ReceiveGrn, printGrn } from '../Grns';
import { Tools, Pill, Summary, TableCard, Pager } from './kit';
import { downloadCsv } from '../../download';
import { Icon } from '../../components/icons';
import { D, todayIso } from '../../lib/fmt';
import { useStoreQs, daysSince, plural, DcPapers } from './common';


/**
 * Receive from suppliers. Orders delivering to this store, one table:
 * who, which order, when it is due, how much has come and what is still
 * to come, with Receive. The Received tab lists the goods receipts (GRN),
 * each printable and downloadable. An order straight to a site is
 * received by that site.
 */
export function StoreReceive() {
  const nav = useNavigate();
  const toast = useToast();
  const { branchId } = useApp();
  const qs = useStoreQs();
  const [tab, setTab] = useState('due');
  const [find, setFind] = useState('');
  const [flt, setFlt] = useState([]);
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(10);
  const [rcv, setRcv] = useState(null);
  const r = useApi(`/store/desk?${qs}${branchId && !qs.includes('branchId') ? `&branchId=${branchId}` : ''}`, [qs, branchId]);
  const store = r.data?.store;
  const done = useApi(store ? `/grns?siteId=${store.id}&status=CONFIRMED` : null, [store?.id]);
  const still = useApi(store ? `/storeops/home?storeId=${store.id}` : null, [store?.id]);
  const go = (fn) => (v) => { fn(v); setPage(1); };
  const due = r.data?.toReceive || []; const got = done.data?.rows || [];
  const left = new Map((still.data?.inbound || []).map((x) => [x.poId, x.still]));
  const until = (x) => (x.expected_date ? Math.round((Date.parse(String(x.expected_date).slice(0, 10)) - Date.parse(todayIso())) / 864e5) : null);
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hasAll = (hay) => words.every((w) => hay.toLowerCase().includes(w));
  const pass = (x) => !flt.length || flt.some((k) => (k === 'late' ? until(x) != null && until(x) < 0 : k === 'today' ? until(x) === 0 : k === 'part' ? Number(x.received_qty) > 0.0005 : true));
  const dueRows = due.filter((x) => hasAll(`${x.doc_no} ${x.supplier_name} ${(left.get(x.po_id) || []).join(' ')}`) && pass(x));
  const gotRows = got.filter((g) => hasAll(`${g.doc_no} ${g.po_no} ${g.supplier_name} ${g.supplier_dc || ''}`));
  const rows = tab === 'due' ? dueRows : gotRows;
  const at = Math.min(page, Math.max(1, Math.ceil(rows.length / per)));
  const shown = rows.slice((at - 1) * per, at * per);
  const weekAgo = new Date(Date.parse(todayIso()) - 6 * 864e5).toISOString().slice(0, 10);
  const grnFile = async (id, docNo, print) => {
    try {
      const g = await api.get(`/grns/${id}`);
      if (print) { printGrn(g); return; }
      const { grnPdf } = await import('../../lib/docFiles');
      const { saveFile } = await import('../../lib/reportFiles');
      const res = await saveFile(`Goods receipt note ${docNo.replace(/\//g, '-')}.pdf`, grnPdf(g));
      if (res === 'saved') toast(`${docNo} downloaded.`, 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  const exportList = () => (tab === 'due'
    ? downloadCsv('Orders to receive', dueRows.map((x) => ({ Order: x.doc_no, Supplier: x.supplier_name, Ordered: String(x.po_date || '').slice(0, 10), Due: String(x.expected_date || '').slice(0, 10),
      'Ordered qty': Number(x.ordered_qty), 'Received qty': Number(x.received_qty), 'Still to come': (left.get(x.po_id) || []).join('; ') })))
    : downloadCsv('Goods received', gotRows.map((g) => ({ GRN: g.doc_no, Order: g.po_no, Supplier: g.supplier_name, Date: String(g.receipt_date || '').slice(0, 10), "Supplier's challan": g.supplier_dc || '', Lines: Number(g.line_count) || '' }))));
  const head = <PageHead title="Receive from suppliers" sub="Orders delivering to this store · each delivery becomes a goods receipt (GRN)"
    actions={<button type="button" className="sk-ibtn" onClick={exportList} disabled={!r.data}><Icon name="download" size={15} />Export</button>} />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the orders" /></div></>;
  const nLate = due.filter((x) => until(x) != null && until(x) < 0).length;
  const nToday = due.filter((x) => until(x) === 0).length;
  const nPart = due.filter((x) => Number(x.received_qty) > 0.0005).length;
  const nWeek = got.filter((g) => String(g.receipt_date || '').slice(0, 10) >= weekAgo).length;
  const one = (k) => ({ on: tab === 'due' && flt.length === 1 && flt[0] === k, go: () => { setTab('due'); setPage(1); setFlt(flt.length === 1 && flt[0] === k ? [] : [k]); } });
  const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <>
      {head}
      <div className="page-body sd">
        <Summary items={[
          { k: 'all', label: 'To receive', v: due.length, sub: due.length === 1 ? 'order' : 'orders', on: tab === 'due' && !flt.length, go: () => { setTab('due'); setFlt([]); setPage(1); } },
          { k: 'today', label: 'Due today', v: nToday, tone: nToday ? 'ok' : '', sub: 'expected today', ...one('today') },
          { k: 'late', label: 'Late', v: nLate, tone: nLate ? 'bad' : '', sub: 'past the due date', ...one('late') },
          { k: 'part', label: 'Part received', v: nPart, sub: 'the rest still to come', ...one('part') },
          { k: 'week', label: 'Received this week', v: nWeek, sub: nWeek === 1 ? 'goods receipt' : 'goods receipts', on: tab === 'got', go: () => { setTab('got'); setPage(1); } },
        ]} />
        <TableCard title={tab === 'due' ? 'Orders to receive' : 'Received at this store'} sub={tab === 'due' ? 'soonest due first · Receive when the lorry arrives' : 'newest first · each GRN prints and downloads on its own'}
          tools={<Tools tabs={[{ k: 'due', label: 'To receive', n: due.length }, { k: 'got', label: 'Received', n: got.length }]} tab={tab} setTab={go(setTab)}
            find={find} setFind={go(setFind)} ph="Search supplier, order or item…"
            filters={tab === 'due' ? [{ k: 'late', label: 'Late' }, { k: 'today', label: 'Due today' }, { k: 'part', label: 'Part received' }] : undefined} flt={flt} setFlt={go(setFlt)} />}
          foot={rows.length ? <Pager total={rows.length} page={page} setPage={setPage} per={per} setPer={setPer} /> : null}>
          {!shown.length ? <div className="sd-empty">{words.length || flt.length ? 'Nothing matches. Change the search or clear the filter.' : tab === 'due' ? 'Nothing due at this store. An order straight to a site is received by that site.' : 'Nothing received at this store yet.'}</div>
            : tab === 'due' ? (
              <table className="sd-t">
                <thead><tr><th>Supplier</th><th>Order</th><th>Due</th><th className="r">Received</th><th>Still to come</th><th /></tr></thead>
                <tbody>{shown.map((x) => {
                  const ord = Number(x.ordered_qty) || 0; const rc = Number(x.received_qty) || 0; const pc = ord ? Math.min(100, Math.round((rc / ord) * 100)) : 0;
                  const st = left.get(x.po_id) || []; const u = until(x);
                  return (
                    <tr key={x.po_id} onClick={() => setRcv(x.po_id)}>
                      <td><span className="sk-who"><span className="av">{initials(x.supplier_name)}</span><b>{x.supplier_name}</b></span></td>
                      <td><span className="no">{x.doc_no}</span><span className="sub2">{x.po_date ? `ordered ${D(x.po_date)}` : ''}</span></td>
                      <td>{u == null ? <Pill>No date</Pill> : u < 0 ? <Pill tone="bad">{`${-u}d late`}</Pill> : u === 0 ? <Pill tone="warn">Today</Pill> : <Pill>{D(x.expected_date)}</Pill>}</td>
                      <td className="r"><span className="rb"><span className="sd-bar w"><i style={{ width: `${pc}%` }} className={pc < 100 ? 'part' : ''} /></span><span className="num">{`${pc}%`}</span></span></td>
                      <td className="dim sk-still">{st.length ? `${st[0]}${st.length > 1 ? ` · +${st.length - 1} more` : ''}` : '—'}</td>
                      <td className="r"><button type="button" className="sk-ibtn pri sm" onClick={(e) => { e.stopPropagation(); setRcv(x.po_id); }}><Icon name="download" size={14} />Receive</button></td>
                    </tr>
                  );
                })}</tbody>
              </table>
            ) : (
              <table className="sd-t">
                <thead><tr><th>GRN</th><th>Supplier</th><th>Order</th><th>Received</th><th>Supplier&apos;s challan</th><th className="r">Lines</th><th /></tr></thead>
                <tbody>{shown.map((g) => (
                  <tr key={g.grn_id} onClick={() => nav(`/grns/${g.grn_id}`)}>
                    <td className="no">{g.doc_no}</td>
                    <td>{g.supplier_name}</td>
                    <td className="dim">{g.po_no}</td>
                    <td className="dim">{D(g.receipt_date)}</td>
                    <td><span className="mono-s">{g.supplier_dc || '—'}</span></td>
                    <td className="r num">{g.line_count ? Number(g.line_count) : '—'}</td>
                    <td className="r"><span className="sk-icons">
                      <button type="button" title="Print the receipt" aria-label={`Print ${g.doc_no}`} onClick={(e) => { e.stopPropagation(); grnFile(g.grn_id, g.doc_no, true); }}><Icon name="print" size={15} /></button>
                      <button type="button" title="Download the GRN" aria-label={`Download ${g.doc_no}`} onClick={(e) => { e.stopPropagation(); grnFile(g.grn_id, g.doc_no); }}><Icon name="download" size={15} /></button>
                    </span></td>
                  </tr>
                ))}</tbody>
              </table>
            )}
        </TableCard>
      </div>
      {rcv ? <ReceiveGrn poId={rcv} at={store.name} atSiteId={store.id} onClose={() => setRcv(null)} onDone={() => { setRcv(null); r.reload(); done.reload(); still.reload(); }} /> : null}
    </>
  );
}

/**
 * Challans (design/prototype: SCR.Challans, store view). Every challan the
 * store sent, as a card with where it stands: packed, on the road, then
 * received in full or in part at the site. Each has its papers.
 */
const DC_STEPS = ['Packed', 'On the road', 'At site'];
export function StoreChallans() {
  const nav = useNavigate();
  const { storeId } = useApp();
  const [tab, setTab] = useState('open');
  const r = useApi(storeId ? `/challans?fromSiteId=${storeId}&state=ALL` : '/challans?state=ALL', [storeId]);
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Challans" sub="Every challan the store sent and where it stands. A challan is done when the site has received it in full." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the challans" /></div></>;
  const mine = r.data.filter((d) => d.state !== 'DRAFT' && d.state !== 'CANCELLED');
  const F = { open: (d) => d.state === 'IN_TRANSIT' || d.state === 'PART_ACK', road: (d) => d.state === 'IN_TRANSIT', part: (d) => d.state === 'PART_ACK', in: (d) => d.state === 'ACKNOWLEDGED', all: () => true };
  const shown = mine.filter(F[tab]);
  const chip = (k, l) => ({ label: l, n: mine.filter(F[k]).length, on: tab === k, go: () => setTab(k) });
  return (
    <>
      {head}
      <div className="page-body">
        <Chips items={[chip('open', 'Not received in full'), chip('road', 'On the road'), chip('part', 'Part received'), chip('in', 'Received'), chip('all', 'All')]} />
        {shown.length ? (
          <div className="wcards">{shown.map((d, i) => {
            const n = daysSince(String(d.dc_date).slice(0, 10));
            const at = d.state === 'ACKNOWLEDGED' ? 3 : d.state === 'PART_ACK' ? 2 : 1;
            const sent = Number(d.sent_qty) || 0; const got = Number(d.acked_qty) || 0;
            const tag = d.state === 'ACKNOWLEDGED' ? <span className="tag done">Received</span>
              : d.state === 'PART_ACK' ? <span className="tag attention">{`Part received, ${Number(d.in_transit_qty)} not yet`}</span>
                : <span className={`tag ${n > 3 ? 'warn' : ''}`}>{n ? `On the road, ${n} ${n === 1 ? 'day' : 'days'}` : 'On the road, sent today'}</span>;
            return (
              <article key={d.dc_id} className="wcard" style={{ '--i': Math.min(i, 10) }}>
                <div className="wcard-h">
                  <div className={`sq ${d.state === 'PART_ACK' ? 'red' : d.state === 'ACKNOWLEDGED' ? 'green' : 'blue'}`}><Icon name="truck" size={20} /></div>
                  <div className="who"><b>{d.to_name}</b><small><span className="code">{d.doc_no}</span>{`, sent ${D(d.dc_date)}`}</small></div>
                  {tag}
                </div>
                <div className={`wsteps ${d.state === 'PART_ACK' ? 'part' : ''}`}>
                  {DC_STEPS.map((l, k) => <div key={l} className={`s ${k < at ? 'done' : k === at ? 'now' : ''}`}><span className="d" />{k === 2 && d.state === 'PART_ACK' ? 'Part received' : l}</div>)}
                </div>
                <div className="wmeta">
                  <div><div className="lbl2">Received <b>{`${got.toLocaleString('en-IN')} of ${sent.toLocaleString('en-IN')}`}</b></div>
                    <span className="bar"><i style={{ width: `${sent ? Math.min(100, (got / sent) * 100) : 0}%`, background: d.state === 'PART_ACK' ? 'var(--red)' : undefined }} /></span></div>
                  <div><div className="lbl2">Vehicle <b>{d.vehicle_no || '—'}</b></div><div className="lbl2">Driver <b>{d.driver || '—'}</b></div></div>
                </div>
                <div className="wcard-f">
                  <span className="sum">{d.prns ? `For ${d.prns}` : 'No PRN'}<b>{`${Number(d.line_count)} ${Number(d.line_count) === 1 ? 'line' : 'lines'}`}</b></span>
                  <DcPapers id={d.dc_id} />
                  <Btn kind="sm" onClick={() => nav(`/challans/${d.dc_id}`)}>Open</Btn>
                </div>
              </article>
            );
          })}</div>
        ) : <div className="empty"><b>{tab === 'open' ? 'Every challan has been received in full' : 'No challan here'}</b>Every challan the store sent, with its papers, is also in Reports.</div>}
      </div>
    </>
  );
}
