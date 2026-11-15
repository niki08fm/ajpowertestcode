import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, useDialog } from '../../components/ui';
import { Btn, Card, Chips, Empty, Tag, KV, Avatar, useFold } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { D, M, inr, todayIso, num } from '../../lib/fmt';
import { DocMenu } from '../store/common';
import { plural, q, wordsOf, match, SearchBox } from './common';

const TAB = { you: 'Needs you', wait: 'Waiting for approval', way: 'On the way', done: 'Delivered', all: 'All orders' };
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

async function statusPdf(o, grns) {
  const { PDF: P } = await import('../../lib/pdfWriter');
  const doc = P.doc(); const no = orderNo(o);
  const top = () => P.head(doc, 'PURCHASE ORDER STATUS', no, `As on ${D(todayIso(), true)}`); let y = top();
  const locs = o.pos.map(locOf); const lines = locs.reduce((a, l) => a + l.n, 0); const done = locs.reduce((a, l) => a + l.done, 0);
  y = P.kv(doc, y, [['Supplier', o.supplier], ['Placed', `${D(o.date, true)} · ${o.pos[0]?.by || '—'}`], ['Status', o.tag[0], P.TONE[PT[o.tag[1]] || 'none'][1]],
    ['Expected', `${D(o.expected, true)}${o.late ? ` · ${o.late} days late` : ''}`], ['Against', o.cmp ? `Rate comparison ${o.cmp.docNo}` : 'Direct order'], ['Value incl. GST', inr(o.value)]]);
  y = P.note(doc, y, o.who || o.tag[0], o.late ? 'bad' : o.pct >= 100 ? 'good' : o.pct ? 'warn' : 'info');
  y = P.tiles(doc, y, [{ label: 'Received', value: `${o.pct}%`, tone: o.pct >= 100 ? 'good' : o.pct ? 'warn' : 'none' }, { label: 'Items fully received', value: `${done} of ${lines}`, tone: done === lines ? 'good' : 'none' },
    { label: 'Locations', value: o.pos.length, tone: 'info' }, { label: 'Deliveries (GRNs)', value: grns.length, tone: 'info' }, { label: 'Late', value: o.late ? `${o.late} days` : 'No', tone: o.late ? 'bad' : 'good' }]) + 8;
  if ((o.history || []).length) y = P.table(doc, { y, top, title: 'What has happened, oldest first', accent: '#6b7785', cols: [{ label: 'When', w: 62 }, { label: 'What happened', w: 150 }, { label: 'By', w: 90 }, { label: 'Detail', w: 221 }],
    rows: o.history.filter((h) => h.at).map((h) => [D(h.at, true), h.title, h.by || '-', [h.sub, h.note ? `"${h.note}"` : ''].filter(Boolean).join(' - ') || '-']) }) + 8;
  else o.pos.forEach((p) => {
    y = P.table(doc, { y, top, title: `Approvals · ${p.docNo}`, cols: [{ label: 'Level', w: 38 }, { label: 'Who signs', w: 200 }, { label: 'Signed by / with', w: 120 }, { label: 'When', w: 100 }, { label: 'State', w: 65 }],
      rows: apvOf(p).map((a) => [String(a.lv), a.role, a.who, a.at, P.chip(a.st[0], a.st[1])]), empty: 'Not sent for approval yet.' }) + 8;
  });
  y = P.table(doc, { y, top, title: 'By location', accent: '#1f4e9c', cols: [{ label: 'Location', w: 160 }, { label: 'How it goes', w: 150 }, { label: 'Items fully received', w: 70, al: 'r' }, { label: 'Received', w: 60, al: 'r' }, { label: 'State', w: 83 }],
    rows: locs.map((l) => [l.p.place, l.p.placeKind === 'STORE' ? 'To the central store, then to sites' : 'Straight to site', `${l.done} of ${l.n}`, `${l.pct}%`, P.chip(l.state[0], l.state[1])]) });
  const rows = [];
  o.pos.forEach((p) => p.lines.forEach((l) => { const left = Math.max(0, l.qty - l.rcv); rows.push([p.place, l.code, l.name, l.uom, num(l.qty), l.rcv > 0.0005 ? { t: num(l.rcv), c: '#1e7b3a', b: true } : '-', left > 0.0005 ? { t: num(left), c: '#8a5a00', b: true } : '-', left < 0.0005 ? P.chip('Received', 'good') : l.rcv > 0.0005 ? P.chip('Part received', 'warn') : P.chip('Not yet', 'none')]); }));
  y = P.table(doc, { y: y + 8, top, title: 'Items, location by location', cols: [{ label: 'Location', w: 96 }, { label: 'Item code', w: 62 }, { label: 'Item', w: 124 }, { label: 'Unit', w: 28 }, { label: 'Ordered', w: 46, al: 'r' }, { label: 'Received', w: 48, al: 'r' }, { label: 'To come', w: 44, al: 'r' }, { label: 'State', w: 75 }], rows });
  P.table(doc, { y: y + 8, top, title: 'Deliveries received', accent: '#1e7b3a', cols: [{ label: 'GRN', w: 84 }, { label: 'Received on', w: 66 }, { label: 'Where', w: 106 }, { label: 'What came', w: 197 }, { label: 'Received by', w: 70 }],
    rows: grns.map((g) => [g.docNo, D(g.date, true), g.place, g.what || '', g.by || '']), empty: 'Nothing has been delivered against this order yet.' });
  doc.footer(P.pageFoot(`AJ Power Solutions · Status of purchase order ${no}`));
  return doc.blob();
}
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
    return [['Order status · PDF', () => save(name, async () => { const x = await full(); return statusPdf(x, x.grns); }, '.pdf')], ['Order status · Excel', () => save(name, async () => { const x = await full(); return statusXlsx(x, x.grns); }, '.xlsx')]];
  };
}

/**
 * Orders (design/prototype: SCR.Pos). Every order from the moment it is
 * sent: the approvals, then the deliveries at each location.
 */
export default function Orders() {
  const nav = useNavigate();
  const toast = useToast();
  const ask = useDialog();
  const { branchId, access } = useApp();
  const proc = access.role === 'Procurement';
  const r = useApi(`/procure/orders${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const [find, setFind] = useState('');
  const [tab, setTab] = useState(null);
  const [busy, setBusy] = useState(false);
  const fold = useFold(find);
  const docs = useStatusDocs(toast);
  const head = <PageHead title={proc ? 'Orders' : 'Purchase orders'} sub="Every order from the moment it is sent: the approvals, then the deliveries at each location." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the orders" /></div></>;
  const all = r.data;
  const n = { wait: 0, you: 0, way: 0, done: 0 }; all.forEach((o) => { n[o.group] += 1; });
  const cur = tab || (n.you && proc ? 'you' : n.wait ? 'wait' : 'way');
  const words = wordsOf(find);
  const list = all.filter((o) => (cur === 'all' || o.group === cur)
    && match(words, `${o.key} ${orderNo(o)} ${o.cmp?.docNo || ''} ${o.supplier || ''} ${o.items.map((x) => `${x.code} ${x.name}`).join(' ')}`));
  const chip = (k, l) => ({ label: l, n: k === 'all' ? all.length : n[k], on: cur === k, go: () => setTab(k) });
  const act = async (fn) => { setBusy(true); try { const out = await fn(); toast(out.message || 'Done.', 'ok'); r.reload(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); } };
  const dlList = async (kind) => {
    try {
      const { reportPdf, reportXlsx, saveFile } = await import('../../lib/reportFiles');
      const cnt = (g) => list.filter((o) => o.group === g).length;
      const out = { tiles: [{ label: 'Orders', value: list.length }, { label: 'Waiting for approval', value: cnt('wait') }, { label: 'On the way', value: cnt('way') }, { label: 'Delivered', value: cnt('done'), tone: 'done' }],
        cols: [{ k: 'id', label: 'Order', sub: 'from' }, { k: 'sup', label: 'Supplier' }, { k: 'sent', label: 'Sent' }, { k: 'st', label: 'Stage', kind: 'tag' }, { k: 'who', label: 'Where it stands' }, { k: 'to', label: 'Delivers to' }, { k: 'rcv', label: 'Received', kind: 'bar' }, { k: 'due', label: 'Due' }, { k: 'late', label: 'Late by', al: 'r' }, { k: 'val', label: 'Value', al: 'r' }],
        rows: list.map((o) => ({ id: orderNo(o), from: o.cmp && o.pos.length ? `from ${o.cmp.docNo}` : o.pos.length ? 'direct order' : 'order request', sup: o.supplier || '—', sent: D(o.date), st: o.tag, who: o.who, to: o.to || '—',
          rcv: o.pos.length && o.pos.every((p) => p.status === 'APPROVED') ? [o.pct, `${o.pct}%`] : [0, '—'], due: o.expected ? D(o.expected) : '—', late: lateBy(o) ? `${lateBy(o)} days` : '—', lateTone: lateBy(o) ? 'bad' : '', val: o.value ? M(o.value) : '—' })),
        foot: 'Newest first.' };
      const fl = [`Showing: ${TAB[cur]}`].concat(words.length ? [`Search: ${find.trim()}`] : []);
      const res = await saveFile(`Order status - ${TAB[cur]} - ${todayIso()}${kind === 'pdf' ? '.pdf' : '.xlsx'}`, kind === 'pdf' ? reportPdf('Order status', TAB[cur], out, fl) : reportXlsx('Order status', out, TAB[cur], fl));
      if (res === 'saved') toast('Order status downloaded.', 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  const card = (o) => {
    const op = fold.is(o.key); const now = o.steps.find((x) => x.st === 'now' || x.st === 'bad');
    const rv = o.pos.length && o.pos.every((p) => p.status === 'APPROVED') ? o.pct : null;
    const c = o.cmp;
    const acts = proc && !o.pos.length && c && c.status === 'RETURNED' ? (
      <><Btn kind="sm" disabled={busy} onClick={async () => { if (await ask({ title: `Cancel ${c.docNo}?`, consequence: 'Its items are free in the cart again.', confirm: 'Cancel the request', tone: 'bad' }) !== null) act(() => api.post(`/procure/orders/${c.id}/cancel`, {})); }}>Cancel the request</Btn>
        <Btn kind="sm pri" onClick={() => nav(`/procure/checkout?cmp=${c.id}`)}>Fix and resend</Btn></>)
      : proc && !o.pos.length && c && c.status === 'APPROVED' ? <Btn kind="sm pri" onClick={() => nav(`/procure/checkout?cmp=${c.id}`)}>Choose delivery and place</Btn>
        : proc && o.pos.some((p) => p.status === 'RETURNED') ? <Btn kind="sm pri" disabled={busy} onClick={() => act(async () => { for (const p of o.pos.filter((x) => x.status === 'RETURNED')) await api.post(`/purchase-orders/${p.id}/submit`, {}); return { message: 'Sent again for approval.' }; })}>Send again</Btn> : null;
    return (
      <article key={o.key} className={`od-card${op ? ' open' : ''}`}>
        <header className="od-h"><button type="button" className="od-tg" aria-expanded={op ? 'true' : 'false'} onClick={() => fold.flip(o.key)}><span className="pc-chev" aria-hidden="true"><Icon name="chevr" size={16} /></span>
          <span className="t"><b>{`${orderNo(o)}${o.supplier ? ` · ${o.supplier}` : ''}`}</b><small>{`Sent ${D(o.date)} · ${plural(o.items.length, 'item')}${o.pos.length && c ? ` · from ${c.docNo}` : ''}`}</small></span></button>
          {o.value ? <span className="od-v">{M(o.value)}</span> : null}<Tag tone={o.tag[1]}>{o.tag[0]}</Tag></header>
        {!op ? (
          <div className="od-sum">{rv != null ? <span className="od-rv"><span className="bar"><i style={{ width: `${rv}%` }} /></span><small>{`${rv}% received`}</small></span> : null}
            <span className="od-now">{now ? (now.st === 'bad' ? <b className="bad-t">Sent back</b> : <>{'Next: '}<b>{now.l.replace(/ approved$/, ' approval').replace(/^Delivered \d.*$/, 'the rest of the delivery').replace(/^Delivered$/, 'delivery')}</b>{now.who ? (now.k === 'del' ? ` · ${now.who}` : ` · with ${now.who}`) : ''}</>) : rv >= 100 ? 'Everything has arrived' : ''}</span>
            {acts ? <span className="od-acts">{acts}</span> : null}</div>
        ) : (
          <>
            <ol className="od-steps">{o.steps.map((x) => <li key={x.k} className={x.st}><i aria-hidden="true">{x.st === 'done' ? '✓' : x.st === 'bad' ? '!' : ''}</i><b>{x.st === 'done' ? x.l : x.l.replace(/ approved$/, ' approval')}</b><small>{x.at ? D(x.at) : x.who ? (x.st === 'now' && x.k !== 'del' && !/^you /.test(x.who) ? `waiting with ${x.who}` : x.who) : ''}</small></li>)}</ol>
            {o.stage === 'back' ? <div className="od-back"><b>{'Sent back: '}</b>{o.returnNote || ''}</div> : null}
            <div className="od-its">{o.items.slice(0, 4).map((x) => <span key={x.itemId}><Avatar code={x.code} size={26} /><span>{`${q(x.qty, x.uom)} ${x.name}`}</span></span>)}{o.items.length > 4 ? <span className="muted">{`+ ${o.items.length - 4} more`}</span> : null}</div>
            {o.pos.length ? <div className="od-locs">{o.pos.map((p) => <div key={p.id} className="od-loc"><span>{p.place}</span><span className="bar"><i style={{ width: `${p.pct}%` }} /></span><small>{`${p.pct}%`}</small></div>)}</div>
              : c?.plan ? <div className="od-locs muted" style={{ fontSize: '13px' }}>{`Delivers ${Object.keys(c.plan.direct || {}).length ? 'to the central store and straight to site' : 'to the central store'}`}</div> : null}
            <footer className="od-f"><span className="sp" />
              {c ? <Btn kind="sm" onClick={() => nav(`/comparisons/${c.id}`)}>Rate comparison</Btn> : null}
              {o.pos.length ? <DocMenu label="Download status" items={docs(o)} /> : null}
              {o.pos.length ? <Btn kind="sm" onClick={() => nav(`/procure/orders/${o.key}`)}>Open the order</Btn> : null}
              {acts}
            </footer>
          </>
        )}
      </article>
    );
  };
  return (
    <>
      {head}
      <div className="page-body">
        <div className="st-tools"><SearchBox value={find} set={setFind} ph="Find an order, supplier or item" /><span className="sp" style={{ flex: 1 }} />
          <DocMenu kind="" label={`Download ${cur === 'all' ? 'all orders' : 'this list'}`} items={[['Order status · PDF', () => dlList('pdf')], ['Order status · Excel', () => dlList('xlsx')]]} />
          {list.length > 1 ? fold.btn(list.map((o) => o.key)) : null}
          {proc ? <Btn icon="cart" onClick={() => nav('/procure/cart')}>Cart</Btn> : null}</div>
        <Chips items={(proc ? [chip('you', 'Needs you')] : []).concat([chip('wait', 'Waiting for approval'), chip('way', 'On the way'), chip('done', 'Delivered'), chip('all', 'All')])} />
        <div className="fp-list">{list.map(card)}{!list.length ? <Card><Empty title={words.length ? `Nothing matches “${find}”` : 'Nothing here'}>{cur === 'you' ? 'Nothing is waiting on you.' : 'Orders show here from the moment they are sent.'}</Empty></Card> : null}</div>
      </div>
    </>
  );
}

/** One order in full (design/prototype: SCR.Po): each location, every item and every delivery. */
const TL_ICON = { sent: 'send', ok: 'check', back: 'undo', in: 'truck', next: 'clock', done: 'check' };
const when = (at) => { const d = new Date(at); return String(at).length <= 10 ? D(at) : `${D(todayIsoOf(d))} · ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`; };
const todayIsoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function OrderDetail() {
  const { key } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const r = useApi(`/procure/orders/${key}`, [key]);
  const [sel, setSel] = useState(-1);
  const [paper, setPaper] = useState(false);
  const docs = useStatusDocs(toast);
  const head = (o) => <PageHead back={{ to: '/procure/orders', label: 'Orders' }} title={o ? orderNo(o) : 'Order'} sub={o ? o.supplier : ''} />;
  if (r.error) return <>{head()}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head()}<div className="page-body"><Loading what="the order" /></div></>;
  const o = r.data;
  const locs = o.pos.filter((_, i) => sel < 0 || i === sel);
  const itemRows = [];
  locs.forEach((p) => p.lines.forEach((l) => { const left = Math.max(0, l.qty - l.rcv); const pc = l.qty ? Math.round((Math.min(l.rcv, l.qty) / l.qty) * 100) : 0;
    itemRows.push({ i: l.name, at: p.place, o: q(l.qty, l.uom), r: q(l.rcv, l.uom), rTone: 'good', d: left > 0.0005 ? q(left, l.uom) : '—', dTone: left > 0.0005 ? 'warn' : '', b: [pc, `${pc}%`], _key: `${p.id}:${l.itemId}` }); }));
  const basic = o.pos.reduce((a, p) => a + p.lines.reduce((x, l) => x + l.qty * l.rate, 0), 0);
  return (
    <>
      {head(o)}
      <div className="page-body">
        <div className="gap"><Tag tone={o.tag[1]}>{o.tag[0]}</Tag><span className="sp" style={{ flex: 1 }} /><Btn kind="sm" icon="eye" onClick={() => setPaper(true)}>Purchase order document</Btn><DocMenu label="Download status" items={docs(o)} /></div>
        <KV items={[['Supplier', o.supplier], ['Placed', D(o.date, true), `by ${o.pos[0]?.by || '—'}`], ['Expected', D(o.expected, true), o.late ? `${o.late} days late` : ''],
          ['Value incl. GST', inr(o.value), `basic ${inr(basic)}`], ['Received', `${o.pct}%`, plural(o.pos.length, 'location')]]} />
        {o.pos.length > 1 ? (
        <Card title="Received by location" sub="Click a location to see only its items. Click it again for all.">
          <div className="cards">{o.pos.map((p, i) => { const l = locOf(p); const on = sel === i; return (
            <button key={p.id} type="button" className="dcard" style={on ? { borderColor: 'var(--brand)', background: 'var(--brand-soft)' } : undefined} aria-pressed={on ? 'true' : 'false'} onClick={() => setSel(on ? -1 : i)}>
              <span className="h"><b>{p.place}</b><Tag tone={p.status !== 'APPROVED' ? 'neutral' : l.done === l.n ? 'done' : l.pct ? 'attention' : 'neutral'}>{p.status !== 'APPROVED' ? 'Not approved yet' : l.done === l.n ? 'Fully received' : l.pct ? 'Partly received' : 'Not received yet'}</Tag></span>
              <small className="muted">{`${p.docNo} · ${p.placeKind === 'STORE' ? 'Central store, then dispatched to sites' : 'Straight to site · signed by the site'}`}</small>
              <span className="bar ok"><i style={{ width: `${l.pct}%` }} /></span><small className="muted">{`${l.pct}% received · ${l.done} of ${l.n} items complete`}</small>
            </button>); })}</div>
        </Card>
        ) : null}
        <Card title={sel < 0 ? 'All items on this order' : `Items for ${o.pos[sel].place}`} flush>
          <DataTable minw={620} cols={[{ k: 'i', label: 'Item', sub: 'at' }, { k: 'o', label: 'Ordered', al: 'r' }, { k: 'r', label: 'Received', al: 'r' }, { k: 'd', label: 'To receive', al: 'r' }, { k: 'b', label: '', kind: 'bar' }]} rows={itemRows} />
        </Card>
        <div className="row">
          <Card fold="closed" count={o.grns.length} title="Deliveries received" sub={o.grns.length ? `Last: ${o.grns[o.grns.length - 1].docNo} · ${D(o.grns[o.grns.length - 1].date)}` : 'Nothing received yet'} flush>
            <DataTable minw={560} empty="Nothing received yet." cols={[{ k: 'doc', label: 'GRN', kind: 'code' }, { k: 'date', label: 'Date' }, { k: 'at', label: 'Where' }, { k: 'what', label: 'What came' }, { k: 'by', label: 'By' }]}
              rows={o.grns.slice().reverse().map((g) => ({ doc: g.docNo, date: D(g.date), at: g.place, what: g.what, by: g.by || '—', _key: g.id }))} />
          </Card>
          <Card fold="closed" count={(o.history || []).filter((h) => h.at).length} title="History" sub={`Now: ${o.who}`}>
            <ol className="tl">{(o.history || []).map((h, i) => (
              <li key={i} className={`tl-r k-${h.kind}`}>
                <i aria-hidden="true"><Icon name={TL_ICON[h.kind] || 'clock'} size={14} /></i>
                <div className="tl-b">
                  <div className="tl-h"><b>{h.title}</b>{h.at ? <time>{when(h.at)}</time> : null}</div>
                  {h.sub ? <small>{h.go ? <button type="button" className="tl-go" onClick={() => nav(h.go)}>{h.sub}</button> : h.sub}</small> : null}
                  {h.by ? <small>{`by ${h.by}`}</small> : null}
                  {h.note ? <p className="tl-n">{`“${h.note}”`}</p> : null}
                </div>
              </li>
            ))}</ol>
          </Card>
        </div>
      </div>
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
