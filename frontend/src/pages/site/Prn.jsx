import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, useDialog } from '../../components/ui';
import { Btn, Card, Banner, Chips, KV, Tag } from '../../components/proto';
import { Icon } from '../../components/icons';
import DataTable from '../../components/DataTable';
import { D, todayIso, days } from '../../lib/fmt';
import { prnPdf } from '../../lib/docFiles';
import { saveFile } from '../../lib/reportFiles';

const num = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('en-IN');
const pct = (a, b) => (Number(b) ? Math.round((Number(a) / Number(b)) * 100) : 0);
const STAGE = {
  AT_SITE: 'At site', PART_AT_SITE: 'On the way', IN_TRANSIT: 'On the way', AT_STORE: 'At store · to dispatch', PART_RECEIVED: 'At store · to dispatch',
  ORDERED: 'Ordered', PART_ORDERED: 'Ordered', PO_WITH_GM: 'Being bought', AWAITING_PO: 'With procurement',
};
const FLOW = [['to_decide_qty', 'Waiting for Procurement'], ['being_bought_qty', 'Being bought'], ['at_store_qty', 'At the store'], ['in_transit_qty', 'On the road'], ['at_site_qty', 'Received']];

/**
 * One PRN (design/prototype: SCR.Prn): its approval and lateness, what
 * happens next, the facts, the items (by item, with where each has got
 * to; or as raised, against the BOQ estimate), the approval chain, the
 * orders and challans for it, and its history. PRN status PDF.
 */
export default function Prn() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const ask = useDialog();
  const { user } = useApp();
  const r = useApi(`/indents/${id}`, [id]);
  const [view, setView] = useState('item');
  // the project manager's own edit of a PRN waiting on them: typed quantities by BOQ line, and the lines struck out
  const [ed, setEd] = useState(null);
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
  const who = (ap?.waitingOnNames || []).join(' or ');
  const next = p.status === 'DRAFT' ? { tone: 'info', now: 'Draft — not sent for approval', then: `Nothing is held against the BOQ until it is sent. ${p.projectManager ? `${p.projectManager.name}, the project manager, approves it.` : 'The site’s GM approves it first (level 1), then Management (level 2).'}` }
    : p.status === 'SUBMITTED' ? (ap?.levels === 1 ? { tone: 'info', now: `With ${who} for approval`, then: 'Theirs is the only approval it needs. Once they approve, the store sends it from stock or Procurement orders it.' }
      : { tone: 'info', now: `With ${who} for approval · level ${ap?.level || 1} of 2`, then: ap?.level === 2 ? 'Level 1 is approved. Once Management approves, the store sends it from stock or Procurement orders it.' : 'The GM approves first, then Management.' })
      : p.status === 'RETURNED' ? { tone: 'warn', now: `Sent back${returned ? ` by ${returned.user_name} on ${D(returned.created_at)}` : ''}`, quote: returned?.note, then: 'Change the PRN and send it for approval again. It starts again at level 1.' }
        : { tone: full ? 'ok' : 'info', now: `${ap && !ap.levels ? 'Raised by the project manager · no approval needed · ' : 'Approved · '}${stTag[0].toLowerCase()}`, then: full ? 'Everything asked for has been received at site.' : 'Follow each item below, from Procurement to the site.' };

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
      ? await ask({ title: `Send ${p.docNo} back to the site?`, consequence: 'The site sees your reason at the top of the PRN, changes it and sends it for approval again from level 1.',
        confirm: 'Send back', tone: 'bad', note: true, noteLabel: 'Why is it going back?', noteRequired: true, noteHint: 'Required — the site sees this' })
      : '';
    if (note === null) return;
    run(() => api.post(`/indents/${p.id}/decide`, { action, note: note || undefined }), action === 'APPROVED' ? `${p.docNo} approved.` : `${p.docNo} sent back.`);
  };

  // Edit: the lines open up on this page; a quantity can be changed and any line deleted. Nothing is saved until Save.
  const canEdit = !!(ap?.canApprove && ap.waitingOn === 'PM' && p.status === 'SUBMITTED');
  const startEdit = () => setEd({ q: Object.fromEntries((p.lines || []).map((l) => [l.boq_line_id, String(Number(l.qty))])), gone: [] });
  const kept = ed ? (p.lines || []).filter((l) => !ed.gone.includes(l.boq_line_id)) : [];
  const badQty = kept.some((l) => !(Number(ed?.q[l.boq_line_id]) > 0));
  const changed = ed ? ed.gone.length > 0 || (p.lines || []).some((l) => Number(ed.q[l.boq_line_id]) !== Number(l.qty)) : false;
  const saveEdit = async (approve) => {
    setBusy(true);
    try {
      if (changed) {
        await api.put(`/indents/${p.id}`, { lines: kept.map((l) => ({ boqLineId: l.boq_line_id, qty: Number(ed.q[l.boq_line_id]), ...(l.make_id ? { makeId: Number(l.make_id) } : {}) })) });
      }
      if (approve) await api.post(`/indents/${p.id}/decide`, { action: 'APPROVED' });
      toast(`${p.docNo} ${changed ? 'changed' : ''}${changed && approve ? ' and ' : ''}${approve ? 'approved' : ''}${!changed && !approve ? 'left as it was' : ''}.`, 'ok');
      setEd(null); r.reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };

  const flow = FLOW;
  const itemRows = (p.flow || []).map((f, i) => {
    const left = Math.max(0, (Number(f.indented_qty) || 0) - (Number(f.at_site_qty) || 0));
    const lines = (p.lines || []).filter((l) => l.item_id === f.item_id);
    const over = lines.reduce((a, l) => a + (Number(l.over_qty) || 0), 0);
    const o = {
      c: f.item_code, n: f.item_name, sub: [f.make_name, over > 0.0005 ? `${num(over)} past the estimate` : ''].filter(Boolean).join(' · '),
      u: f.uom, q: num(f.indented_qty), b: lines.map((l) => `${l.sno}-${num(l.qty)}`).join(', ') || '—',
      left: left > 0.0005 ? num(left) : '—', leftTone: left > 0.0005 ? 'warn' : '', _s_left: left, _key: i,
    };
    flow.forEach(([k]) => { o[k] = Number(f[k]) > 0.0005 ? num(f[k]) : '—'; });
    o.at_site_qtyTone = left <= 0.0005 ? 'good' : '';
    return o;
  }).sort((a, b) => b._s_left - a._s_left);
  // before it is approved there is no flow yet: the PRN as raised
  const rawRows = (p.lines || []).map((l, i) => ({
    sn: l.sno, n: l.item_name, c: `${l.item_code}${l.make_name ? ` · ${l.make_name}` : ''}`, u: l.uom,
    e: Number(l.is_ra) ? 'RA' : num(l.effective_est), q: num(l.qty),
    f: Number(l.over_qty) > 0.0005 ? [`${num(l.over_qty)} over`, 'attention'] : [Number(l.is_ra) ? 'RA · rate only' : 'Within estimate', 'neutral'], _key: i,
  }));
  const over = (p.lines || []).filter((l) => Number(l.over_qty) > 0.0005);
  const decided = (p.flow || []).every((f) => !(Number(f.to_decide_qty) > 0.0005));
  const moving = (p.flow || []).some((f) => Number(f.in_transit_qty) > 0.0005);
  const steps = [
    { label: 'Raised', sub: `${p.raisedBy || '—'} · ${D(p.indentDate)}`, cls: p.status === 'DRAFT' ? 'now' : 'done' },
    { label: 'Approved', sub: p.status === 'SUBMITTED' ? 'waiting' : p.status === 'RETURNED' ? 'sent back' : sent ? 'yes' : '—', cls: p.status === 'RETURNED' ? 'bad' : p.status === 'SUBMITTED' ? 'now' : sent ? 'done' : '' },
    { label: 'Store or buy decided', sub: p.status === 'APPROVED' ? (decided ? 'all lines' : `${num((p.flow || []).reduce((a, f) => a + (Number(f.to_decide_qty) || 0), 0))} still to decide`) : '—', cls: p.status === 'APPROVED' ? (decided ? 'done' : 'now') : '' },
    { label: 'On the road', sub: moving ? 'material moving' : '—', cls: moving ? 'now' : full ? 'done' : '' },
    { label: 'Received at site', sub: `${gotPct}% by quantity`, cls: full ? 'done' : gotPct ? 'now' : '' },
  ];
  const chainDone = (ap?.steps || []).filter((s) => s.state === 'APPROVED').length;

  return (
    <>
      <PageHead back={{ to: '/indents', label: 'PRNs' }} title={p.docNo}
        sub={`${p.site.name}${p.neededBy ? ` · needed by ${D(p.neededBy, true)}` : ''}`} />
      <div className="page-body">
        <div className="gap">
          <Tag tone={approvalTag[1]}>{approvalTag[0]}</Tag>
          {late ? <Tag tone="stopped">{`Late · needed ${D(p.neededBy)}`}</Tag> : null}
          <span style={{ flex: 1 }} />
          <div className="gap">
            <Btn icon="down" onClick={pdf}>Download PDF</Btn>
            {mine && p.status === 'DRAFT' ? <Btn kind="bad" onClick={discard}>Delete draft</Btn> : null}
            {mine ? <Btn icon="edit" onClick={() => nav(`/indents/${p.id}/edit`)}>Change</Btn> : null}
            {mine ? <Btn kind="pri" onClick={submit}>Send for approval</Btn> : null}
            {canEdit && !ed ? <Btn icon="edit" onClick={startEdit}>Edit</Btn> : null}
            {ap?.canApprove && !ed ? <><Btn onClick={() => decide('RETURNED')}>Send back</Btn><Btn kind="pri" onClick={() => decide('APPROVED')}>Approve</Btn></> : null}
          </div>
        </div>
        <Banner tone={next.tone}><b>{next.now}.</b> {next.quote ? <>“{next.quote}” </> : null}{next.then}</Banner>
        <KV items={[['Site', p.site.name], ['Against', p.boqDocNo || '—'], ['Raised by', p.raisedBy || '—', D(p.indentDate)],
          ['Needed by', p.neededBy ? D(p.neededBy, true) : '—', late ? `${days(p.neededBy, today)} days late` : '']]} />
        {over.length ? (
          <Banner tone={!p.policy?.overAllow ? 'bad' : 'warn'}>
            <b>{`${over.length} ${over.length === 1 ? 'line' : 'lines'} past the BOQ estimate — ${Math.round(p.worstOverPct * 10) / 10}% at the worst.`}</b>{' '}
            {!p.policy?.overAllow ? 'This BOQ is a hard stop at the estimate.'
              : Number(p.policy?.overPct) ? `This BOQ allows up to ${Number(p.policy.overPct)}% over, so this is within what was agreed — but the BOQ still needs an amendment before its estimate is right.`
                : 'No ceiling was agreed on this BOQ, so nothing caps how far past the estimate it can go. Approve only if the extra quantity is really needed.'}
          </Banner>
        ) : null}
        <Card title="Items" flush
          sub={view === 'item' && p.status === 'APPROVED' ? `${itemRows.length} ${itemRows.length === 1 ? 'item' : 'items'} — the BOQ lines each was asked for on, and where it has got to`
            : `${rawRows.length} ${rawRows.length === 1 ? 'BOQ line' : 'BOQ lines'} — the PRN as the site raised it, against the estimate`}
          act={p.status === 'APPROVED' ? <Chips items={[{ label: 'By item', on: view === 'item', go: () => setView('item') }, { label: 'As raised', on: view === 'raised', go: () => setView('raised') }]} /> : null}>
          {sent && view === 'item' ? (
            <div className="pad"><div className="journey">{steps.map((s) => <div key={s.label} className={`jstep ${s.cls || ''}`}><b>{s.label}</b><small>{s.sub}</small></div>)}</div></div>
          ) : null}
          {view === 'item' && p.status === 'APPROVED' ? (
            <DataTable tools={false} minw={1100} rows={itemRows}
              cols={[{ k: 'c', label: 'Item code', kind: 'code' }, { k: 'n', label: 'Item', sub: 'sub' }, { k: 'u', label: 'Unit' }, { k: 'q', label: 'Asked for', al: 'r' }, { k: 'b', label: 'BOQ lines' },
                { k: 'left', label: 'Pending', al: 'r' }].concat(flow.map(([k, l]) => ({ k, label: l, al: 'r' })))} />
          ) : ed ? (
            <>
              <div className="tw"><table className="t prn-ed">
                <thead><tr><th>Sl no</th><th>Item</th><th>Unit</th><th className="r">Estimate</th><th className="r">Asked by the site</th><th className="r">Quantity</th><th /></tr></thead>
                <tbody>{(p.lines || []).map((l) => {
                  const gone = ed.gone.includes(l.boq_line_id); const v = ed.q[l.boq_line_id];
                  return (
                    <tr key={l.boq_line_id} className={gone ? 'gone' : ''}>
                      <td data-l="Sl no">{l.sno}</td>
                      <td data-l="Item"><span className="cell2"><b>{l.item_name}</b><small>{`${l.item_code}${l.make_name ? ` · ${l.make_name}` : ''}`}</small></span></td>
                      <td data-l="Unit">{l.uom}</td>
                      <td className="r" data-l="Estimate">{Number(l.is_ra) ? 'RA' : num(l.effective_est)}</td>
                      <td className="r" data-l="Asked by the site">{num(l.qty)}</td>
                      <td className="r" data-l="Quantity">{gone ? <span className="muted">Deleted</span> : (
                        <input className={`inp num${!(Number(v) > 0) ? ' err' : ''}`} inputMode="decimal" aria-label={`Quantity of ${l.item_name}`} value={v}
                          onChange={(e) => setEd({ ...ed, q: { ...ed.q, [l.boq_line_id]: e.target.value.replace(/[^0-9.]/g, '') } })} />
                      )}</td>
                      <td className="r">{gone
                        ? <button type="button" className="btn sm" onClick={() => setEd({ ...ed, gone: ed.gone.filter((k) => k !== l.boq_line_id) })}>Put back</button>
                        : <button type="button" className="btn sm bad-o" aria-label={`Delete ${l.item_name} from this PRN`} disabled={kept.length <= 1} title={kept.length <= 1 ? 'A PRN needs at least one line — send it back instead' : 'Delete this line'}
                          onClick={() => setEd({ ...ed, gone: ed.gone.concat([l.boq_line_id]) })}><Icon name="trash" size={14} />Delete</button>}</td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
              <div className="prn-ed-f">
                <span className="muted">{changed ? 'What you change is written in the PRN’s history, old and new, for the site to see.' : 'Change a quantity or delete a line.'}</span>
                <button type="button" className="btn link" onClick={() => nav(`/indents/${p.id}/edit`)}>Add a line from the BOQ</button>
                <span className="prn-ed-b">
                  <Btn disabled={busy} onClick={() => setEd(null)}>Cancel</Btn>
                  <Btn disabled={busy || badQty || !changed} onClick={() => saveEdit(false)}>Save changes</Btn>
                  <Btn kind="pri" disabled={busy || badQty} onClick={() => saveEdit(true)}>{changed ? 'Save and approve' : 'Approve'}</Btn>
                </span>
              </div>
            </>
          ) : (
            <DataTable tools={false} rows={rawRows}
              cols={[{ k: 'sn', label: 'Sl no' }, { k: 'n', label: 'Item', sub: 'c' }, { k: 'u', label: 'Unit' }, { k: 'e', label: 'Estimate', al: 'r' }, { k: 'q', label: 'This PRN', al: 'r' }, { k: 'f', label: 'Against estimate', kind: 'tag' }]} />
          )}
        </Card>
        {ap ? (
          <Card fold={ap.status === 'APPROVED' || !ap.levels ? 'closed' : 'open'} title={ap.levels ? `Approval — ${chainDone} of ${ap.levels} approved` : 'Approval'}
            sub={ap.status === 'APPROVED' ? 'Fully approved' : ap.status === 'RETURNED' ? 'Sent back to the site — it starts again from level 1 when resent' : `${ap.levels - chainDone} left`}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {ap.levels ? ap.steps.map((s) => {
                const state = s.state === 'APPROVED' ? `Signed ${D(s.at)}` : s.state === 'RETURNED' ? 'Sent back' : s.state === 'WAITING' ? 'Waiting' : 'After that';
                return (
                  <div key={s.level} className="chain"><span className="lvn">{s.level}</span>
                    <span><b>{s.role}</b><small className="muted" style={{ display: 'block' }}>{s.by || s.who.join(' or ') || 'Nobody active can sign'}</small></span>
                    <Tag tone={s.state === 'APPROVED' ? 'done' : s.state === 'RETURNED' ? 'stopped' : s.state === 'WAITING' ? 'attention' : 'neutral'}>{state}</Tag>
                  </div>
                );
              }) : (
                <div className="chain"><span className="lvn">✓</span><span><b>No approval needed</b><small className="muted" style={{ display: 'block' }}>Raised by the project manager, who approves the site’s PRNs himself</small></span><Tag tone="done">Approved on raising</Tag></div>
              )}
            </div>
          </Card>
        ) : null}
        {(p.orders || []).length ? (
          <Card fold="closed" count={p.orders.length} title="Purchase orders for this PRN" sub={p.orders.map((o) => o.doc_no).slice(0, 3).join(' · ') + (p.orders.length > 3 ? ` + ${p.orders.length - 3} more` : '')} flush>
            <DataTable tools={false} rows={p.orders.map((o) => ({
              id: o.doc_no, date: D(o.po_date), sup: o.supplier_name, to: o.deliver_to_name, how: o.deliver_to_type === 'STORE' ? 'Central store' : 'Straight to site',
              exp: D(o.expected_date), st: [o.status === 'APPROVED' ? (o.overdue ? 'Late from the supplier' : o.receipt_state === 'RECEIVED' ? 'Received' : 'Due from the supplier') : 'Waiting for approval', o.overdue ? 'stopped' : o.status === 'APPROVED' ? 'info' : 'neutral'],
              _key: o.id, onClick: () => nav(`/purchase-orders/${o.id}`),
            }))} cols={[{ k: 'id', label: 'PO', kind: 'code', sub: 'date' }, { k: 'sup', label: 'Supplier' }, { k: 'to', label: 'Delivered to', sub: 'how' }, { k: 'exp', label: 'Expected' }, { k: 'st', label: 'Status', kind: 'tag' }]} />
          </Card>
        ) : null}
        {(p.challans || []).length ? (
          <Card fold="closed" count={p.challans.length} title="Delivery challans for this PRN" sub={p.challans.map((c) => c.doc_no).slice(0, 3).join(' · ') + (p.challans.length > 3 ? ` + ${p.challans.length - 3} more` : '')} flush>
            <DataTable tools={false} minw={700} rows={p.challans.map((c) => {
              const [by, on] = String(c.last_ack || '').split('|');
              const st = c.status === 'ACKNOWLEDGED' ? ['Received in full', 'done'] : c.status === 'PART_ACK' ? ['Part received', 'attention'] : ['On the road', 'info'];
              return { id: c.doc_no, lines: `${c.line_count} ${Number(c.line_count) === 1 ? 'line' : 'lines'}`, from: c.from_name, to: c.to_name, date: D(c.dispatched_at || c.dc_date), st, sign: by ? `${by} · ${D(on)}` : '—', _key: c.id, onClick: () => nav(`/challans/${c.id}`) };
            })} cols={[{ k: 'id', label: 'Challan', kind: 'code', sub: 'lines' }, { k: 'from', label: 'From' }, { k: 'to', label: 'To' }, { k: 'date', label: 'Sent' }, { k: 'st', label: 'State', kind: 'tag' }, { k: 'sign', label: 'Last received by' }]} />
          </Card>
        ) : null}
        <Card fold="closed" count={(p.events || []).length} title="History" sub="Who raised, signed or sent it back, and when" flush>
          <DataTable tools={false} empty="Not sent for approval yet." rows={(p.events || []).map((e, i) => ({
            a: [e.action.charAt(0) + e.action.slice(1).toLowerCase().replace(/_/g, ' '), /RETURN/.test(e.action) ? 'stopped' : /APPROV/.test(e.action) ? 'done' : 'info'],
            b: e.user_name || '—', w: D(e.created_at), n: e.note || '—', _key: i,
          }))} cols={[{ k: 'a', label: 'What happened', kind: 'tag' }, { k: 'b', label: 'By' }, { k: 'w', label: 'When' }, { k: 'n', label: 'Note' }]} />
        </Card>
      </div>
    </>
  );
}
