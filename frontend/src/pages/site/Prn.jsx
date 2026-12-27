import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BarTitle, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, useDialog } from '../../components/ui';
import { Btn, Tag } from '../../components/proto';
import { Icon } from '../../components/icons';
import { D, todayIso, days } from '../../lib/fmt';
import { prnPdf } from '../../lib/docFiles';
import { saveFile } from '../../lib/reportFiles';
import '../../prn.css';

const num = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('en-IN');
const pct = (a, b) => (Number(b) ? Math.round((Number(a) / Number(b)) * 100) : 0);
const has = (v) => Number(v) > 0.0005;
const STAGE = {
  AT_SITE: 'At site', PART_AT_SITE: 'On the way', IN_TRANSIT: 'On the way', AT_STORE: 'At store · to dispatch', PART_RECEIVED: 'At store · to dispatch',
  ORDERED: 'Ordered', PART_ORDERED: 'Ordered', PO_WITH_GM: 'Being bought', AWAITING_PO: 'With procurement',
};
const STEPS = ['Raised', 'Approved', 'Arranging', 'On the way', 'At site'];
/** The items behind a step of the status line. */
const IN_STEP = { 2: (f) => has(f.to_decide_qty) || has(f.being_bought_qty) || has(f.at_store_qty), 3: (f) => has(f.in_transit_qty), 4: (f) => has(f.at_site_qty) };
const whereIs = (f) => (Number(f.at_site_qty) >= Number(f.indented_qty) - 0.0005 ? ['Received', 'done'] : has(f.in_transit_qty) ? ['On the way', 'info'] : has(f.at_store_qty) ? ['At store', 'info']
  : has(f.being_bought_qty) ? ['Being bought', 'attention'] : has(f.to_decide_qty) ? ['With Procurement', 'neutral'] : ['Part received', 'attention']);

/**
 * One PRN, billable or consumable: its status line (a step opens the items
 * behind it), the overview, the items with where each has got to, the lines as
 * raised against the BOQ, its orders, challans and history. The project
 * manager it waits on corrects quantities in Items and approves in one go.
 */
export default function Prn() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const ask = useDialog();
  const { user } = useApp();
  const r = useApi(`/indents/${id}`, [id]);
  const [tab, setTab] = useState('view');
  const [step, setStep] = useState(null);
  // the project manager's own edit of a PRN waiting on them: typed quantities by line, and the lines taken off
  const [ed, setEd] = useState({ q: {}, gone: [] });
  const [busy, setBusy] = useState(false);
  if (r.error) return <div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <div className="page-body"><Loading what="the PRN" /></div>;
  const p = r.data; const ap = p.approval;
  const today = todayIso();
  const sent = p.status !== 'DRAFT' && p.status !== 'RETURNED';
  const stage = p.pipeline?.stage;
  const full = p.status === 'APPROVED' && stage === 'AT_SITE';
  const late = p.status === 'APPROVED' && !full && p.neededBy && String(p.neededBy).slice(0, 10) < today;
  const mine = Number(p.raisedById) === Number(user.id) && (p.status === 'DRAFT' || p.status === 'RETURNED');
  const asked = (p.flow || []).reduce((a, f) => a + (Number(f.indented_qty) || 0), 0);
  const got = (p.flow || []).reduce((a, f) => a + (Number(f.at_site_qty) || 0), 0);
  const gotPct = pct(got, asked);
  const returned = [...(p.events || [])].reverse().find((e) => e.action === 'RETURNED');
  const approvalTag = p.status === 'DRAFT' ? ['Draft · not sent', 'neutral'] : p.status === 'RETURNED' ? ['Sent back', 'stopped']
    : p.status === 'SUBMITTED' ? ['Waiting for approval', 'info'] : ['Approved', 'done'];
  const stTag = p.status !== 'APPROVED' ? approvalTag : full ? ['Fully received', 'done'] : [`${STAGE[stage] || 'With procurement'}${gotPct && gotPct < 100 ? ` · ${gotPct}% at site` : ''}`, late ? 'attention' : 'info'];
  const con = p.kind === 'CONSUMABLE';
  const pdf = async () => {
    try {
      const res = await saveFile(`${p.docNo.replace('/', '-')} status - ${p.site.name}.pdf`, prnPdf(p, stTag, late));
      if (res === 'saved') toast(`${p.docNo} status downloaded.`);
    } catch (e) { toast(e.message, 'bad'); }
  };
  const run = async (fn, okText) => { try { await fn(); toast(okText, 'ok'); r.reload(); } catch (e) { toast(e.message, 'bad'); } };
  const submit = () => run(() => api.post(`/indents/${p.id}/submit`, {}), `${p.docNo} sent for approval.`);
  const discard = async () => {
    const ok = await ask({ title: `Delete ${p.docNo}?`, consequence: 'The draft goes. Nothing was sent.', confirm: 'Delete', tone: 'bad' });
    if (ok === null) return;
    try { await api.del(`/indents/${p.id}`); toast(`${p.docNo} deleted.`, 'ok'); nav('/indents'); } catch (e) { toast(e.message, 'bad'); }
  };
  const decide = async (action) => {
    const note = action === 'RETURNED'
      ? await ask({ title: `Send ${p.docNo} back to the site?`, consequence: 'The site sees your reason, changes the PRN and sends it for approval again.',
        confirm: 'Send back', tone: 'bad', note: true, noteLabel: 'Why is it going back?', noteRequired: true, noteHint: 'Required — the site sees this' })
      : '';
    if (note === null) return;
    run(() => api.post(`/indents/${p.id}/decide`, { action, note: note || undefined }), action === 'APPROVED' ? `${p.docNo} approved.` : `${p.docNo} sent back.`);
  };

  // a line is its BOQ line; on a consumables PRN, its item
  const keyOf = (l) => l.boq_line_id || l.item_id;
  const canEdit = !!(ap?.canApprove && ap.waitingOn === 'PM' && p.status === 'SUBMITTED');
  const val = (l) => ed.q[keyOf(l)] ?? String(Number(l.qty));
  const lines = p.lines || [];
  const kept = lines.filter((l) => !ed.gone.includes(keyOf(l)));
  const badQty = kept.some((l) => !has(val(l)));
  const changed = ed.gone.length > 0 || lines.some((l) => Number(val(l)) !== Number(l.qty));
  const saveEdit = async (approve) => {
    setBusy(true);
    try {
      if (changed) {
        await api.put(`/indents/${p.id}`, { lines: kept.map((l) => ({ ...(con ? { itemId: l.item_id } : { boqLineId: l.boq_line_id }), qty: Number(val(l)), ...(l.make_id ? { makeId: Number(l.make_id) } : {}) })) });
      }
      if (approve) await api.post(`/indents/${p.id}/decide`, { action: 'APPROVED' });
      toast(`${p.docNo} ${changed ? 'changed' : ''}${changed && approve ? ' and ' : ''}${approve ? 'approved' : ''}.`, 'ok');
      setEd({ q: {}, gone: [] }); r.reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };

  const approved = p.status === 'APPROVED';
  const flow = p.flow || []; const orders = p.orders || []; const challans = p.challans || [];
  const over = lines.filter((l) => has(l.over_qty));
  const count = (k) => flow.filter(IN_STEP[k]).length;
  const items = (n) => `${n} ${n === 1 ? 'item' : 'items'}`;
  const lastSign = (ap?.steps || []).filter((x) => x.state === 'APPROVED').pop();
  const waitWho = (ap?.waitingOnNames || []).join(' or ');
  // done, part, bad or nothing yet, for each step
  const st = [p.status === 'DRAFT' ? 'part' : 'done', approved ? 'done' : p.status === 'RETURNED' ? 'bad' : p.status === 'SUBMITTED' ? 'part' : '',
    !approved ? '' : count(2) ? 'part' : 'done', !approved ? '' : full ? 'done' : count(3) || got ? 'part' : '', full ? 'done' : got ? 'part' : ''];
  const sub = [p.status === 'DRAFT' ? 'Not sent' : D(p.indentDate), approved ? (lastSign ? D(lastSign.at) : 'Yes') : p.status === 'RETURNED' ? 'Sent back' : p.status === 'SUBMITTED' ? `With ${waitWho || 'the approver'}` : '',
    approved && count(2) ? `${items(count(2))} left` : '', approved && count(3) ? items(count(3)) : '', approved ? `${gotPct >= 100 && !full ? 99 : gotPct}%` : ''];
  const goStep = (k) => { if (k < 2) { setTab('log'); setStep(null); } else { setTab('items'); setStep(k); } };
  const goTab = (k) => { setTab(k); setStep(null); };
  const rows = step && approved ? flow.filter(IN_STEP[step]) : flow;
  const snoOf = (f) => lines.filter((l) => l.item_id === f.item_id && (l.make_id || null) === (f.make_id || null)).map((l) => l.sno).join(', ');
  const make = (m) => (!m || m === 'GENERAL' ? 'General' : m);
  const cell = (v) => (has(v) ? num(v) : '—');

  const approvedItems = (
    <table className="lt cp-t">
      <thead><tr><th>Item code</th><th>Item</th><th>Make</th>{con ? null : <th>BOQ line</th>}<th>Unit</th><th>Status</th><th className="r">Asked</th><th className="r">On the way</th><th className="r">At site</th><th className="r">Pending</th></tr></thead>
      <tbody>{rows.map((f) => {
        const left = Math.max(0, Number(f.indented_qty) - Number(f.at_site_qty));
        return (
          <tr key={`${f.item_id}:${f.make_id || 0}`}>
            <td className="hs"><span className="code">{f.item_code}</span></td><td className="nmc"><span className="nm">{f.item_name}</span></td><td data-l="Make">{make(f.make_name)}</td>
            {con ? null : <td data-l="BOQ line">{snoOf(f)}</td>}<td data-l="Unit">{f.uom}</td><td data-l="Status"><Tag tone={whereIs(f)[1]}>{whereIs(f)[0]}</Tag></td>
            <td className="r" data-l="Asked">{num(f.indented_qty)}</td><td className="r" data-l="On the way">{cell(f.in_transit_qty)}</td><td className="r" data-l="At site">{cell(f.at_site_qty)}</td><td className={`r${has(left) ? ' due' : ''}`} data-l="Pending">{cell(left)}</td>
          </tr>);
      })}{!rows.length ? <tr><td className="empty nmc" colSpan={10}>Nothing at this step</td></tr> : null}</tbody>
    </table>);
  // as the site raised it; the project manager it waits on types over a quantity or takes a line off
  const raised = (edit) => (
    <table className="lt cp-t">
      <thead><tr>{con ? null : <th>BOQ line</th>}<th>Item code</th><th>Item</th><th>Make</th><th>Unit</th>{con ? null : <th className="r">Estimate</th>}<th className="r">Asked</th>{con ? null : <th>Against estimate</th>}{edit ? <th aria-label="Remove" /> : null}</tr></thead>
      <tbody>{(edit ? kept : lines).map((l) => (
        <tr key={l.id}>
          {con ? null : <td className="hs">{l.sno}</td>}<td className="hs"><span className="code">{l.item_code}</span></td><td className="nmc"><span className="nm">{l.item_name}</span></td>
          <td data-l="Make">{make(l.make_name)}</td><td data-l="Unit">{l.uom}</td>
          {con ? null : <td className="r" data-l="Estimate">{Number(l.is_ra) ? 'RA' : num(l.effective_est)}</td>}
          <td className="r" data-l="Asked">{edit ? <input className={`inp num q${has(val(l)) ? '' : ' need'}`} inputMode="decimal" aria-label={`Quantity of ${l.item_name}`} value={val(l)}
            onChange={(e) => setEd({ ...ed, q: { ...ed.q, [keyOf(l)]: e.target.value.replace(/[^0-9.]/g, '') } })} /> : num(l.qty)}</td>
          {con ? null : <td data-l="Against estimate"><Tag tone={has(l.over_qty) ? 'attention' : 'neutral'}>{has(l.over_qty) ? `${num(l.over_qty)} over` : Number(l.is_ra) ? 'RA · rate only' : 'Within estimate'}</Tag></td>}
          {edit ? <td className="act"><button type="button" className="rm" aria-label={`Remove ${l.item_name}`} title={kept.length <= 1 ? 'A PRN needs at least one item' : 'Remove'} disabled={kept.length <= 1} onClick={() => setEd({ ...ed, gone: ed.gone.concat([keyOf(l)]) })}><Icon name="x" size={17} /></button></td> : null}
        </tr>))}</tbody>
    </table>);

  const facts = [['Site', p.site.name], con ? null : ['Against', p.boqDocNo], ['Raised by', p.raisedBy], ['Raised on', D(p.indentDate, true)],
    ['Needed at site by', p.neededBy ? D(p.neededBy, true) : null, late ? `${days(p.neededBy, today)} days late` : ''],
    ['Items', approved ? flow.length : lines.length], approved ? ['Received', `${gotPct >= 100 && !full ? 99 : gotPct}%`] : null,
    ...(ap?.steps || []).map((s) => [s.state === 'APPROVED' ? 'Approved by' : s.role, s.state === 'APPROVED' ? s.by : s.state === 'WAITING' ? `Waiting for ${s.who.join(' or ') || 'an approver'}` : s.state === 'RETURNED' ? 'Sent back' : 'After that'])];
  const word = (a) => (a === 'GM_APPROVED' ? 'Approved by the GM' : a === 'PM_APPROVED' ? 'Approved by the project manager' : a.charAt(0) + a.slice(1).toLowerCase().replace(/_/g, ' '));
  const log = [...(p.events || [])].reverse();
  const none = (t) => <div className="cp-none">{t}</div>;
  const link = (to) => ({ className: 'go', tabIndex: 0, onClick: () => nav(to), onKeyDown: (e) => { if (e.key === 'Enter') nav(to); } });
  const TABS = [['view', 'Overview'], ['items', `Items ${approved ? flow.length : lines.length}`], approved && !con ? ['raw', 'As raised'] : null, sent ? ['po', `Orders ${orders.length}`] : null, sent ? ['dc', `Deliveries ${challans.length}`] : null, ['log', 'History']].filter(Boolean);
  const body = {
    view: () => <dl className="cp-facts">{facts.filter((x) => x && x[1] != null && x[1] !== '').map(([k, v, bad], i) => <div key={k + i}><dt>{k}</dt><dd>{v}{bad ? <span className="late">{` · ${bad}`}</span> : null}</dd></div>)}</dl>,
    items: () => (approved ? approvedItems : raised(canEdit)),
    raw: () => raised(false),
    po: () => (orders.length ? (
      <table className="lt cp-t"><thead><tr><th>Order</th><th>Supplier</th><th>Delivered to</th><th>Expected</th><th>Status</th></tr></thead>
        <tbody>{orders.map((o) => <tr key={o.id} {...link(`/purchase-orders/${o.id}`)}><td className="nmc"><span className="nm">{o.doc_no}</span></td><td data-l="Supplier">{o.supplier_name}</td><td data-l="Delivered to">{o.deliver_to_name}</td><td data-l="Expected">{D(o.expected_date)}</td>
          <td data-l="Status"><Tag tone={o.overdue ? 'stopped' : o.status !== 'APPROVED' ? 'neutral' : o.receipt_state === 'RECEIVED' ? 'done' : 'info'}>{o.status !== 'APPROVED' ? 'Waiting for approval' : o.overdue ? 'Late' : o.receipt_state === 'RECEIVED' ? 'Received' : 'With the supplier'}</Tag></td></tr>)}</tbody></table>) : none('No orders yet')),
    dc: () => (challans.length ? (
      <table className="lt cp-t"><thead><tr><th>Challan</th><th>From</th><th>Sent on</th><th className="r">Items</th><th>Status</th><th>Received by</th></tr></thead>
        <tbody>{challans.map((c) => { const [by, on] = String(c.last_ack || '').split('|'); return (
          <tr key={c.id} {...link(`/challans/${c.id}`)}><td className="nmc"><span className="nm">{c.doc_no}</span></td><td data-l="From">{c.from_name}</td><td data-l="Sent on">{D(c.dispatched_at || c.dc_date)}</td><td className="r" data-l="Items">{c.line_count}</td>
            <td data-l="Status"><Tag tone={c.status === 'ACKNOWLEDGED' ? 'done' : c.status === 'PART_ACK' ? 'attention' : 'info'}>{c.status === 'ACKNOWLEDGED' ? 'Received' : c.status === 'PART_ACK' ? 'Part received' : 'On the way'}</Tag></td><td data-l="Received by">{by ? `${by}, ${D(on)}` : '—'}</td></tr>); })}</tbody></table>) : none('No deliveries yet')),
    log: () => (
      <ol className="cp-log">
        {p.status === 'SUBMITTED' ? <li><span>Now</span><div>{`Waiting for ${waitWho || 'an approver'}`}</div></li> : null}
        {log.map((e, i) => <li key={i}><span>{D(e.created_at)}</span><div><b>{e.user_name || '—'}</b>{` · ${word(e.action)}`}{e.note ? <q>{e.note}</q> : null}</div></li>)}
        {log.some((e) => e.action === 'SUBMITTED') ? null : <li><span>{D(p.indentDate)}</span><div><b>{p.raisedBy || '—'}</b> · Draft started</div></li>}
      </ol>),
  };
  const cur = TABS.some((x) => x[0] === tab) ? tab : 'view';

  return (
    <div className="cp">
      <BarTitle title="PRNs" back={() => (['Site', 'Project Manager'].includes(user.department) ? nav('/indents') : nav(-1))} />
      <section className="cp-card cp-fix">
        <div className="cp-doc">
          <span className="cp-ic"><Icon name={con ? 'box' : 'clipboard'} size={22} /></span>
          <div><h2>{p.docNo}<Tag tone={stTag[1]}>{stTag[0]}</Tag>{late ? <Tag tone="stopped">Late</Tag> : null}</h2><p>{con ? 'Consumable' : 'Billable'}</p></div>
          <span className="sp" />
          <div className="acts">
            <Btn icon="down" title="Download the PRN status" onClick={pdf}>PDF</Btn>
            {mine && p.status === 'DRAFT' ? <Btn kind="bad" onClick={discard}>Delete draft</Btn> : null}
            {mine ? <Btn icon="edit" onClick={() => nav(`/indents/${p.id}/edit`)}>Change</Btn> : null}
            {mine ? <Btn kind="pri" onClick={submit}>Send for approval</Btn> : null}
            {canEdit && !changed ? <Btn icon="plus" onClick={() => nav(`/indents/${p.id}/edit`)}>Add items</Btn> : null}
            {canEdit && changed ? <><Btn disabled={busy} onClick={() => setEd({ q: {}, gone: [] })}>Undo changes</Btn><Btn disabled={busy || badQty} onClick={() => saveEdit(false)}>Save changes</Btn></> : null}
            {ap?.canApprove ? <>{changed ? null : <Btn onClick={() => decide('RETURNED')}>Send back</Btn>}<Btn kind="pri" icon="check" disabled={busy || (canEdit && badQty)} onClick={() => (canEdit ? saveEdit(true) : decide('APPROVED'))}>{changed ? 'Save and approve' : 'Approve'}</Btn></> : null}
          </div>
        </div>
        {p.status === 'RETURNED' && returned?.note ? <p className="cp-alert bad"><b>Sent back: </b>{returned.note}</p> : null}
        {over.length && !full ? <p className={`cp-alert${p.policy?.overAllow ? '' : ' bad'}`}>{`${over.length} ${over.length === 1 ? 'line' : 'lines'} past the BOQ estimate, ${Math.round(p.worstOverPct * 10) / 10}% at the worst${p.policy?.overAllow ? '' : '. This BOQ stops at its estimate'}`}</p> : null}
        <div className="cp-pl">{STEPS.map((s, i) => <button key={s} type="button" className={`${st[i]}${step === i ? ' on' : ''}`} disabled={i > 1 && !approved} onClick={() => goStep(i)}><b>{s}</b><small>{sub[i] || '\u00a0'}</small></button>)}</div>
      </section>
      <section className="cp-card cp-grow">
        <div className="cp-tabs" role="tablist">{TABS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={cur === k ? 'true' : 'false'} onClick={() => goTab(k)}>{t}</button>)}</div>
        {cur === 'items' && step ? <div className="cp-bar"><span className="fb-chip">{STEPS[step]}<button type="button" aria-label="Show all items" onClick={() => setStep(null)}><Icon name="x" size={13} /></button></span></div> : null}
        <div className="cp-sc">{body[cur]()}</div>
      </section>
    </div>
  );
}
