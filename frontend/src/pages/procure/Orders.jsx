import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, useDialog } from '../../components/ui';
import { Btn } from '../../components/proto';
import { Workbench, DocList, Doc, Lines, LineDetail, Linked, Story, FilterButton, IconMenu, useLines, useNarrow } from '../../components/DocView';
import { D, M, inr, todayIso, num } from '../../lib/fmt';
import { plural, q, wordsOf, match } from './common';
import { openDoc } from '../../components/DocPanel';

const TAB = { all: 'All orders', you: 'Needs you', way: 'On the way', late: 'Late', wait: 'Waiting for approval', done: 'Delivered' };
const PT = { done: 'good', attention: 'warn', stopped: 'bad', info: 'info', neutral: 'none' };
const lateBy = (o) => o.late || 0;
const orderNo = (o) => (o.pos.length ? o.pos.map((p) => p.docNo).join(' + ') : `${o.cmp.docNo} · order request`);

/* ------------------------------------------------------------ order status, to download (SCR.poStatusPdf / poStatusXlsx) */
const locOf = (p) => {
  const n = p.lines.length; const done = p.lines.filter((l) => l.rcv >= l.qty - 0.0005).length;
  return { p, n, done, pct: p.pct, state: p.status !== 'APPROVED' ? ['Not approved yet', 'none'] : done === n ? ['Fully received', 'good'] : p.pct > 0 ? ['Partly received', 'warn'] : ['Not received yet', 'none'] };
};
const apvOf = (p) => (p.approval?.steps || []).map((s) => ({ lv: s.level, role: s.role, who: s.by || s.who.join(' or ') || 'nobody active', at: s.at ? D(s.at, true) : s.state === 'WAITING' ? `waiting since ${D(p.approval.waitingSince, true)}` : '—',
  st: s.state === 'APPROVED' ? ['Signed', 'good'] : s.state === 'RETURNED' ? ['Sent back', 'bad'] : s.state === 'WAITING' ? ['Waiting', 'info'] : [`After level ${s.level - 1}`, 'none'] }));

async function statusXlsx(o, grns) {
  const { XL } = await import('../../lib/xlsx');
  const T = (v, s) => ({ v, s: s || 'data' }); const tn = (t) => ({ good: 'good', warn: 'warn', bad: 'bad', info: 'info' }[t] || 'data');
  const no = orderNo(o); const locs = o.pos.map(locOf); const lines = locs.reduce((a, l) => a + l.n, 0); const done = locs.reduce((a, l) => a + l.done, 0);
  const sum = [[T(`AJ Power Solutions — status of purchase order ${no}`, 'title')], [T(`As on ${D(todayIso(), true)}`, 'sub')], [],
    [T('Supplier', 'bold'), T(o.supplier)], [T('Placed', 'bold'), T(`${D(o.date, true)} · ${o.pos[0]?.by || '—'}`)], [T('Status', 'bold'), T(o.tag[0], tn(PT[o.tag[1]]))],
    [T('Expected', 'bold'), T(`${D(o.expected, true)}${o.late ? ` · ${o.late} days late` : ''}`, o.late ? 'bad' : 'data')], [T('Against', 'bold'), T(o.cmp ? `Rate comparison ${o.cmp.docNo}` : 'Direct order')],
    [T('Value incl. GST', 'bold'), T(Math.round(o.value))], [T('Received', 'bold'), { v: o.pct / 100, s: o.pct >= 100 ? 'goodpct' : 'pct' }], [T('Lines complete', 'bold'), T(`${done} of ${lines}`)], [], [T('Approvals', 'bold')],
    ['Order', 'Level', 'Who signs', 'Signed by / with', 'When', 'State'].map((h) => T(h, 'head'))]
    .concat(o.pos.flatMap((p) => apvOf(p).map((a) => [T(p.docNo), T(a.lv), T(a.role), T(a.who), T(a.at), T(a.st[0], tn(a.st[1]))])))
    .concat([[], [T('By location', 'bold')], ['Location', 'How it goes', 'Lines complete', 'Received', 'State'].map((h) => T(h, 'head'))])
    .concat(locs.map((l) => [T(l.p.place), T(l.p.placeKind === 'STORE' ? 'To the central store, then to sites' : 'Straight to site'), T(`${l.done} of ${l.n}`), { v: l.pct / 100, s: l.pct >= 100 ? 'goodpct' : 'pct' }, T(l.state[0], tn(l.state[1]))]));
  const ih = [[T(`Items on ${no}, location by location`, 'title')], []]; const ihead = ih.length; const items = [];
  o.pos.forEach((p) => p.lines.forEach((l) => { const z = items.length % 2 ? 'zebra' : 'data'; const left = Math.max(0, l.qty - l.rcv);
    items.push([T(p.place, z), T(l.code, z), T(l.name, z), T(l.uom, z), T(l.qty, z), T(l.rcv, l.rcv > 0.0005 ? 'good' : z), T(left, left > 0.0005 ? 'warn' : z), T(left < 0.0005 ? 'Received' : l.rcv > 0.0005 ? 'Part received' : 'Not received yet', left < 0.0005 ? 'good' : l.rcv > 0.0005 ? 'warn' : z)]); }));
  const gh = [[T(`Deliveries received against ${no}`, 'title')], []]; const ghead = gh.length;
  const gr = grns.map((g, i) => { const z = i % 2 ? 'zebra' : 'data'; return [T(g.docNo, z), T(D(g.date, true), z), T(g.place, z), T(g.what || '', z), T(g.by || '', z)]; });
  return XL.write([
    { name: 'Status', widths: [22, 40, 26, 22, 18, 18], rows: sum },
    { name: 'Items', headAt: ihead, filter: items.length ? { from: ihead, to: ihead + items.length } : null, widths: [26, 14, 40, 8, 12, 12, 12, 20], rows: ih.concat([['Location', 'Item code', 'Item', 'Unit', 'Ordered', 'Received', 'To come', 'State'].map((h) => T(h, 'head'))], items) },
    { name: 'Deliveries', headAt: ghead, widths: [14, 16, 26, 60, 20], rows: gh.concat([['GRN', 'Received on', 'Where', 'What came', 'Received by'].map((h) => T(h, 'head'))], gr.length ? gr : [[T('Nothing has been delivered against this order yet.', 'sub')]]) },
  ]);
}
export function useStatusDocs(toast) {
  const save = async (name, make, ext) => {
    try {
      const { saveFile } = await import('../../lib/reportFiles');
      const res = await saveFile(`${name.replace(/[\\/:*?"<>|]/g, '-')}${ext}`, await make());
      if (res === 'saved') toast(`${name} downloaded.`, 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  return (o) => {
    const full = () => (o.history ? Promise.resolve(o) : api.get(`/procure/orders/${o.key}`));
    const name = `Order status ${orderNo(o)}`;
    // the purchase order itself, and its status: the same paper, with received and pending (lib/poPdf.js)
    const paper = (status) => async () => { const [{ poPdf }, x] = await Promise.all([import('../../lib/poPdf'), api.get(`/procure/orders/${o.key}/paper`)]); return poPdf(x, { status }); };
    return [...(o.pos.length ? [['Purchase order · PDF', () => save(`Purchase order ${orderNo(o)}`, paper(false), '.pdf')], ['Order status · PDF', () => save(name, paper(true), '.pdf')]] : []),
      ['Order status · Excel', () => save(name, async () => { const x = await full(); return statusXlsx(x, x.grns); }, '.xlsx')]];
  };
}

/* ------------------------------------------------------------ the screen: every order on the left, the open one beside it */
const DOT = { rates: 'info', back: 'stopped', toorder: 'attention', draft: '', order: 'info', placed: 'info', part: 'attention', done: 'done' };
const SAY = { rates: 'Rates waiting for approval', back: 'Sent back', toorder: 'Ready to place', draft: 'Draft', order: 'Waiting for signature', placed: 'With the supplier', part: 'Part delivered', done: 'Delivered' };
const GROUPS = [['you', 'Needs you'], ['way', 'On the way'], ['wait', 'Waiting for approval'], ['done', 'Delivered']];

export default function Orders() {
  const { key } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const phone = useNarrow();
  const { branchId, access, setCrumb } = useApp();
  const proc = access.role === 'Procurement';
  const r = useApi(`/procure/orders${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const [find, setFind] = useState('');
  const [stage, setStage] = useState('all');
  const all = r.data || [];
  const cur = key || (!phone && (GROUPS.map(([g]) => all.find((o) => o.group === g)).find(Boolean) || all[0])?.key) || null;
  const no = all.find((o) => o.key === cur);
  useEffect(() => { setCrumb?.({ path: key ? `/procure/orders/${key}` : '/procure/orders', title: key && no ? orderNo(no) : '' }); }, [key, no, setCrumb]);
  if (r.error) return <div className="page-body" style={{ paddingTop: 24 }}><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <Loading what="the orders" />;

  const F = { all: () => true, you: (o) => o.group === 'you', wait: (o) => o.group === 'wait', way: (o) => o.group === 'way', late: (o) => lateBy(o) > 0, done: (o) => o.group === 'done' };
  const words = wordsOf(find);
  const list = all.filter((o) => F[stage](o) && match(words, `${o.key} ${orderNo(o)} ${o.cmp?.docNo || ''} ${o.supplier || ''} ${o.to || ''} ${o.items.map((x) => `${x.code} ${x.name}`).join(' ')}`));
  const count = (k) => all.filter(F[k]).length;
  const line = (o) => {
    const late = lateBy(o); const way = o.group === 'way';
    return { id: o.key, title: o.supplier || 'No supplier yet', sub: o.pos.length ? orderNo(o) : o.cmp.docNo, right: o.value ? M(o.value) : '', pct: way ? o.pct : 0,
      note: o.stage === 'back' ? 'Sent back' : o.stage === 'toorder' ? 'Place it' : o.stage === 'draft' ? 'Draft' : o.group === 'wait' ? (o.stage === 'rates' ? 'Rates' : 'Order') : late ? `${late} ${late === 1 ? 'day' : 'days'} late` : way && o.expected ? `Due ${D(o.expected)}` : D(o.date),
      tone: o.stage === 'back' || late ? 'bad' : o.stage === 'toorder' ? 'warn' : '' };
  };
  const dlList = async (kind) => {
    try {
      const { reportPdf, reportXlsx, saveFile } = await import('../../lib/reportFiles');
      const cnt = (g) => list.filter((o) => o.group === g).length;
      const out = { tiles: [{ label: 'Orders', value: list.length }, { label: 'Waiting for approval', value: cnt('wait') }, { label: 'On the way', value: cnt('way') }, { label: 'Delivered', value: cnt('done'), tone: 'done' }],
        cols: [{ k: 'id', label: 'Order', sub: 'from' }, { k: 'sup', label: 'Supplier' }, { k: 'sent', label: 'Sent' }, { k: 'st', label: 'Stage', kind: 'tag' }, { k: 'who', label: 'Where it stands' }, { k: 'to', label: 'Delivers to' }, { k: 'rcv', label: 'Received', kind: 'bar' }, { k: 'due', label: 'Due' }, { k: 'late', label: 'Late by', al: 'r' }, { k: 'val', label: 'Value', al: 'r' }],
        rows: list.map((o) => ({ id: orderNo(o), from: o.cmp && o.pos.length ? `from ${o.cmp.docNo}` : o.pos.length ? 'direct order' : 'order request', sup: o.supplier || '—', sent: D(o.date), st: o.tag, who: o.who, to: o.to || '—',
          rcv: o.pos.length && o.pos.every((p) => p.status === 'APPROVED') ? [o.pct, `${o.pct}%`] : [0, '—'], due: o.expected ? D(o.expected) : '—', late: lateBy(o) ? `${lateBy(o)} days` : '—', lateTone: lateBy(o) ? 'bad' : '', val: o.value ? M(o.value) : '—' })),
        foot: 'Newest first.' };
      const fl = [`Showing: ${TAB[stage]}`].concat(words.length ? [`Search: ${find.trim()}`] : []);
      const res = await saveFile(`Order status - ${TAB[stage]} - ${todayIso()}${kind === 'pdf' ? '.pdf' : '.xlsx'}`, kind === 'pdf' ? reportPdf('Order status', TAB[stage], out, fl) : reportXlsx('Order status', out, TAB[stage], fl));
      if (res === 'saved') toast('Order status downloaded.', 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  return (
    <Workbench open={!!key} list={(
      <DocList sel={cur} onPick={(k) => nav(`/procure/orders/${k}`)} find={find} setFind={setFind} ph="Order, supplier or item"
        groups={GROUPS.map(([g, l]) => ({ k: g, label: g === 'you' && !proc ? 'With Procurement' : l, rows: list.filter((o) => o.group === g).map(line) }))}
        filters={<FilterButton label="Filter orders" sets={[{ k: 'stage', label: 'Show', value: stage, set: setStage, options: ['all', 'you', 'way', 'late', 'wait', 'done'].filter((k) => k === 'all' || count(k)).map((k) => [k, k === 'you' && !proc ? 'With Procurement' : TAB[k], count(k)]) }]} />}
        tools={<IconMenu label="Download this list" items={[['This list · PDF', () => dlList('pdf')], ['This list · Excel', () => dlList('xlsx')]]} />}
        empty={words.length || stage !== 'all' ? 'No order matches.' : 'Orders show here from the moment they are sent.'} />)}>
      {cur ? <OrderDoc key={cur} k={cur} proc={proc} back={() => nav('/procure/orders')} changed={r.reload} /> : <section className="dv-doc" />}
    </Workbench>
  );
}

/** One order: its head stays, its items scroll; deliveries, PRNs and its history are a tab away. */
function OrderDoc({ k, proc, back, changed }) {
  const nav = useNavigate();
  const toast = useToast();
  const ask = useDialog();
  const r = useApi(`/procure/orders/${k}`, [k]);
  const docs = useStatusDocs(toast);
  const [tab, setTab] = useState('items');
  const [paper, setPaper] = useState(false);
  const [busy, setBusy] = useState(false);
  const o = r.data;
  const many = (o?.pos.length || 0) > 1;
  const rows = useMemo(() => (!o ? [] : o.pos.length
    ? o.pos.flatMap((p) => p.lines.map((l) => ({ key: l.lineId, name: l.name, code: l.code, make: l.make, cat: l.cat, place: p.place, sub: many ? p.place : '', uom: l.uom, full: l.qty, got: l.rcv, l })))
    : o.items.map((x) => ({ key: x.itemId, name: x.name, code: x.code, uom: x.uom, full: x.qty, got: 0 }))), [o, many]);
  const placed = !!o?.pos.length;
  const ctl = useLines(rows, placed ? { left: 'Pending', part: 'Part received', done: 'Received in full' } : null);
  if (r.error) return <section className="dv-doc"><div style={{ padding: 24 }}><ErrorNote error={r.error} onRetry={r.reload} /></div></section>;
  if (!o) return <section className="dv-doc"><Loading what="the order" /></section>;

  const act = async (fn) => { setBusy(true); try { const out = await fn(); toast(out.message || 'Done.', 'ok'); r.reload(); changed(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); } };
  const c = o.cmp; const ok = placed && o.pos.every((p) => p.status === 'APPROVED');
  const acts = !proc ? null : !placed && c?.status === 'RETURNED' ? (<>
    <Btn disabled={busy} onClick={async () => { if (await ask({ title: `Cancel ${c.docNo}?`, consequence: 'Its items are free in the cart again.', confirm: 'Cancel the request', tone: 'bad' }) !== null) act(() => api.post(`/procure/orders/${c.id}/cancel`, {})); }}>Cancel the request</Btn>
    <Btn kind="pri" onClick={() => nav(`/procure/checkout?cmp=${c.id}`)}>Fix and resend</Btn></>)
    : !placed && c?.status === 'APPROVED' ? <Btn kind="pri" onClick={() => nav(`/procure/checkout?cmp=${c.id}`)}>Choose delivery and place</Btn>
      : o.pos.some((p) => p.status === 'RETURNED') ? <Btn kind="pri" disabled={busy} onClick={() => act(async () => { for (const p of o.pos.filter((x) => x.status === 'RETURNED')) await api.post(`/purchase-orders/${p.id}/submit`, {}); return { message: 'Sent again for approval.' }; })}>Send again</Btn> : null;
  const full = rows.filter((x) => x.got >= x.full - 0.0005).length;
  const pct = rows.length ? Math.floor((full / rows.length) * 100) : 0;
  const detail = (x) => {
    if (!x.l) return <LineDetail rows={[]} none="Nothing is ordered until the rates are approved." />;
    const g = (o.grns || []).flatMap((d) => d.items.filter((i) => i.lineId === x.key).map((i) => [D(d.date), d.docNo, [d.supplierDc ? `challan ${d.supplierDc}` : '', d.by].filter(Boolean).join(' · '), q(i.qty, x.uom), () => openDoc(`/grns/${d.id}`)]));
    const prns = (o.prns || []).filter((d) => d.items.some((i) => i.lineId === x.key));
    return <LineDetail facts={[['Rate', `${inr(x.l.rate)} / ${x.uom}`], ['GST', `${x.l.gst}%`], ['Amount', inr(x.l.total)], x.make ? ['Make', x.make] : null, prns.length ? ['For', prns.map((d) => `${d.docNo}, ${d.site}`).join(' · ')] : null]}
      title="Received" rows={g} none={ok ? 'Nothing received yet.' : 'Not with the supplier yet.'} />;
  };
  const grnN = new Map((o.grns || []).map((g) => [`/grns/${g.id}`, g.items.length]));
  const story = [...(o.history || [])].reverse().filter((h) => h.kind !== 'done').map((h) => ({ at: h.at ? D(h.at) : '', by: h.by, title: h.kind === 'next' ? h.sub : h.title, note: h.note,
    sub: h.kind === 'next' ? '' : h.go ? `${h.sub.split(' · ')[0]} · ${plural(grnN.get(h.go) || 1, 'item')}` : h.sub, go: h.go ? () => openDoc(h.go) : null, tone: h.kind === 'next' ? 'now' : h.kind === 'back' ? 'bad' : '' }));
  return (
    <>
      <Doc title={o.supplier || 'No supplier yet'} no={orderNo(o)} status={[SAY[o.stage], DOT[o.stage]]} onBack={back} tab={tab} setTab={setTab}
        actions={<>{acts}{placed ? <IconMenu label="Papers" items={[['See the purchase order', () => setPaper(true)], ...docs(o)]} /> : null}</>}
        facts={[o.to ? ['Delivers to', o.to] : null, ['Ordered', D(o.date), o.pos[0]?.by], o.expected ? ['Due', D(o.expected), o.late ? `${o.late} ${o.late === 1 ? 'day' : 'days'} late` : '', 'bad'] : null,
          ['Value with GST', inr(o.value)], c ? ['Rates', <button key="c" type="button" onClick={() => nav(`/comparisons/${c.id}`)}>{c.docNo}</button>] : null]}
        alert={o.stage === 'back' ? (o.returnNote ? [`“${o.returnNote}”`, 'bad'] : null) : !ok ? [o.who] : null}
        progress={ok ? { done: full, of: rows.length, pct, word: 'items received in full' } : null}
        tabs={[
          { k: 'items', label: 'Items', n: rows.length, tools: rows.length > 8 ? ctl.tools : null,
            body: <Lines ctl={ctl} plain={!ok} heads={['Ordered', 'Received', 'Pending']} detail={detail} foot={<>Total with GST<b>{inr(o.value)}</b></>} /> },
          many ? { k: 'locs', label: 'Locations', n: o.pos.length, body: <Linked rows={o.pos.map((p) => { const l = locOf(p); return { id: p.id, a: p.place, b: `${p.docNo} · ${p.placeKind === 'STORE' ? 'central store' : 'straight to site'}`, pct: p.status === 'APPROVED' ? Math.floor((l.done / l.n) * 100) : null,
            right: p.status === 'APPROVED' ? `${l.done} of ${l.n}` : 'Not approved', note: p.status === 'APPROVED' ? 'items in full' : '', go: () => { ctl.clear(); ctl.setPlace(p.place); setTab('items'); } }; })} /> } : null,
          (o.grns || []).length ? { k: 'grn', label: 'Deliveries', n: o.grns.length, body: <Linked rows={[...o.grns].reverse().map((g) => ({ id: g.id, a: D(g.date, true), b: [g.docNo, g.supplierDc ? `supplier challan ${g.supplierDc}` : ''].filter(Boolean).join(' · '), right: plural(g.items.length, 'item'), note: [g.place, g.by].filter(Boolean).join(' · '), go: () => openDoc(`/grns/${g.id}`) }))} /> } : null,
          (o.prns || []).length ? { k: 'prn', label: 'PRNs', n: o.prns.length, body: <Linked rows={o.prns.map((x) => { const pc = x.asked ? Math.floor((Math.min(x.atSite, x.asked) / x.asked) * 100) : 0; return { id: x.id, a: x.site, b: [x.docNo, x.by].filter(Boolean).join(' · '), pct: pc, right: `${pc}% at site`, note: x.need ? `needed ${D(x.need)}` : '', go: () => openDoc(`/indents/${x.id}`) }; })} /> } : null,
          { k: 'story', label: 'History', body: <Story rows={story} /> },
        ]} />
      {paper ? <PoPaper o={o} onClose={() => setPaper(false)} /> : null}
    </>
  );
}
function PoPaper({ o, onClose }) {
  const lines = o.pos.flatMap((p) => p.lines);
  const sup = o.supplierInfo || {};
  const total = o.pos.reduce((a, p) => a + p.value, 0);
  return (
    <div className="scrim center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-label={`Purchase order ${orderNo(o)}`}>
        <header className="sh-h"><div><h2>{`Purchase order ${orderNo(o)}`}</h2><p>With its delivery schedule. Each location receives its own quantity.</p></div><span><button type="button" className="btn sm" onClick={onClose}>Close</button></span></header>
        <div className="sh-b"><div className="paper">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', borderBottom: '2px solid #141414', paddingBottom: '10px' }}><div><h2>AJ Power Solutions</h2><div>Electrical contracting</div></div><div style={{ textAlign: 'right' }}><b>PURCHASE ORDER</b><div>{orderNo(o)}</div><div>{D(o.date, true)}</div></div></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '14px', margin: '14px 0' }}><div><b>Supplier</b><div>{o.supplier}</div><div>{sup.gstin ? `GSTIN ${sup.gstin}` : ''}</div></div><div><b>Against</b><div>{o.cmp?.docNo || 'Direct order'}</div></div><div><b>Delivery</b><div>{`Expected by ${D(o.expected, true)}`}</div><div>{plural(o.pos.length, 'location')}</div></div></div>
          <div className="pt h" style={{ gridTemplateColumns: '30px 1fr 80px 80px 50px 100px' }}><span>Sl</span><span>Item</span><span style={{ textAlign: 'right' }}>Qty</span><span style={{ textAlign: 'right' }}>Rate</span><span style={{ textAlign: 'right' }}>GST</span><span style={{ textAlign: 'right' }}>Amount</span></div>
          {lines.map((l, i) => <div key={i} className="pt" style={{ gridTemplateColumns: '30px 1fr 80px 80px 50px 100px' }}><span>{i + 1}</span><span>{l.name}</span><span style={{ textAlign: 'right' }}>{q(l.qty, l.uom)}</span><span style={{ textAlign: 'right' }}>{inr(l.rate)}</span><span style={{ textAlign: 'right' }}>{`${l.gst}%`}</span><span style={{ textAlign: 'right' }}>{inr(l.total)}</span></div>)}
          <div style={{ textAlign: 'right', fontWeight: 700, fontSize: '14px', padding: '10px 0' }}>{`Total ${inr(total)}`}</div>
          <div style={{ marginTop: '14px', fontWeight: 700, textTransform: 'uppercase', fontSize: '11px', letterSpacing: '.1em', borderBottom: '1.5px solid #141414', paddingBottom: '4px' }}>Delivery schedule</div>
          {o.pos.map((p, i) => (
            <div key={p.id} className="box"><b>{`${i + 1}. ${p.place}`}</b><div style={{ color: '#555' }}>{p.placeKind === 'STORE' ? 'Central store, then dispatched to sites' : 'Straight to site'}</div>
              {p.lines.map((l) => <div key={l.itemId} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dotted #bbb', padding: '4px 0' }}><span>{l.name}</span><span>{q(l.qty, l.uom)}</span></div>)}
              <div className="ack"><div>Received by (name)</div><div>Signature</div><div>Date</div></div></div>
          ))}
          <div className="ack" style={{ marginTop: '20px' }}><div>Prepared · Procurement</div><div>Approved · GM</div><div>Approved · Management</div></div>
        </div></div>
      </div>
    </div>
  );
}
