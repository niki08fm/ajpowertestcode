import { useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../App';
import { api, withBranch } from '../api';
import { useApi, Loading, ErrorNote, useToast, Clamp } from '../components/ui';
import { Card, Chips, Tag, Btn, KV, Banner, Field, Inp, Area, Sheet, ChainView, DocTop } from '../components/proto';
import DataTable from '../components/DataTable';
import { PhotoStrip } from '../components/Photos';
import { M, D, inr } from '../lib/fmt';

/**
 * Approvals (design/prototype: SCR.Approvals, SCR.ApprovalSheet): what is
 * waiting for your signature, oldest first. Management and the GM also see
 * where everything else is waiting. A row opens the sheet: the document's
 * facts and lines, anything past an estimate or an indent, the signatures,
 * then sign or send it back.
 *
 * There is no second approval system behind this screen. Each decision is
 * the document's own call, so its history records it exactly as if it had
 * been decided on its own page.
 */
export const TYPE = { PRN: 'PRN', BOQ: 'BOQ', AMENDMENT: 'WO amendment', COMPARISON: 'Rate comparison', PO: 'Purchase order', BILL: 'RA bill', EXPENSE: 'Expense claim', TRANSFER: 'Transfer request', SITE_TRANSFER: 'Site transfer request', STORE_TRANSFER: 'Store transfer', RECON: 'Stock audit', DAMAGE: 'Damage / missing note' };
const ENDPOINT = {
  BOQ: (id) => `/boq/${id}/decide`,
  AMENDMENT: (id) => `/boq/amendments/${id}/decide`,
  PRN: (id) => `/indents/${id}/decide`,
  // the comparison's own /decide picks the winner; this approves that choice
  COMPARISON: (id) => `/comparisons/${id}/decide-approval`,
  PO: (id) => `/purchase-orders/${id}/decide`,
  BILL: (id) => `/bills/${id}/decide`,
  EXPENSE: (id) => `/expenses/${id}/decide`,
  TRANSFER: (id) => `/transfers/${id}/decide`,
  SITE_TRANSFER: (id) => `/transfers/${id}/approve`,
  STORE_TRANSFER: (id) => `/transfers/${id}/approve`,
  DAMAGE: (id, lv) => `/storeops/losses/${id}/${Number(lv) === 1 ? 'check' : 'decide'}`,
};
export const dW = (n) => (n <= 0 ? 'today' : `${n}${n === 1 ? ' day' : ' days'}`);
/** Who sees amounts on a row (design/prototype: SCR.apMoney). */
export const apMoney = (role) => (a) => role === 'Management' || role === 'General Manager'
  || (a.type === 'EXPENSE' && (role === 'Project Manager' || role === 'Site' || role === 'Accounts')) || (a.type === 'BILL' && role === 'Billing')
  || ((a.type === 'PO' || a.type === 'COMPARISON') && role === 'Procurement');
export const AP_COLS = [{ k: 'id', label: 'Document', kind: 'code', sub: 'type' }, { k: 'proj', label: 'Project', sub: 'by' }, { k: 'what', label: 'What' }, { k: 'amt', label: 'Amount', al: 'r' },
  { k: 'stage', label: 'Stage', render: (r) => <span><Tag tone="info">{r.stage[0]}</Tag><small>{r.with}</small></span> }, { k: 'age', label: 'Waiting', al: 'r' }];
export const apRows = (list, money, open) => list.map((a) => ({
  id: a.docNo, type: TYPE[a.type], proj: a.site?.name || a.branch?.name, by: `${a.raisedBy || '—'} · ${D(a.raisedOn)}`, what: a.summary,
  amt: money(a) && a.amount != null ? M(a.amount) : '—', _s_amt: a.amount,
  stage: [a.levels > 1 ? `Level ${a.level} of ${a.levels}` : 'One signature', 'info'], with: `with ${(a.with?.who || []).join(' or ') || '—'}`,
  age: dW(a.daysWaiting), ageTone: a.daysWaiting > 2 ? 'bad' : '', _s_age: a.daysWaiting, _key: `${a.type}:${a.id}`, onClick: () => open(`${a.type}:${a.id}`),
}));

export function Approvals() {
  const { access, branchId } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const [sp, setSp] = useSearchParams();
  const over = !!access?.overseer;
  const tab = ['all', 'decided'].includes(sp.get('tab')) && (sp.get('tab') !== 'all' || over) ? sp.get('tab') : 'mine';
  const openKey = sp.get('open');
  const [type, setType] = useState('ALL');
  const bId = over ? branchId : null;
  const mine = useApi(withBranch('/approvals', bId), [bId]);
  const all = useApi(over ? withBranch('/approvals?all=1', bId) : null, [bId, over]);
  const dec = useApi(withBranch('/approvals/decided?days=60', bId), [bId]);
  const set = (o) => { const n = { tab, open: openKey, ...o }; setSp(Object.fromEntries(Object.entries(n).filter(([k, v]) => v && !(k === 'tab' && v === 'mine'))), { replace: true }); };
  // a document opens as its own page, with a way back to this list
  const open = (k) => nav(`/approvals/${k.replace(':', '/')}`, { state: { from: `${loc.pathname}${loc.search}` } });
  const head = <PageHead title="Approvals" sub="What is waiting for your signature, oldest first. Management and GMs also see where everything else is waiting." />;
  // the old address of an open document (?open=TYPE:id) lands on its page
  if (openKey && openKey.includes(':')) return <Navigate to={`/approvals/${openKey.replace(':', '/')}`} replace />;
  const err = mine.error || all.error || dec.error;
  if (err) return <>{head}<div className="page-body"><ErrorNote error={err} onRetry={() => { mine.reload(); all.reload(); dec.reload(); }} /></div></>;
  if (!mine.data || (over && !all.data) || !dec.data) return <>{head}<div className="page-body"><Loading what="what is waiting" /></div></>;

  const money = apMoney(access.role);
  const tabs = [{ label: 'Waiting on me', n: mine.data.rows.length, on: tab === 'mine', go: () => { setType('ALL'); set({ tab: 'mine' }); } }];
  if (over) tabs.push({ label: access.role === 'General Manager' ? 'Everything waiting on my projects' : 'Everything waiting', n: all.data.rows.length, on: tab === 'all', go: () => { setType('ALL'); set({ tab: 'all' }); } });
  tabs.push({ label: 'Decided by me', n: dec.data.rows.length, on: tab === 'decided', go: () => set({ tab: 'decided' }) });
  const list = tab === 'all' ? all.data.rows : mine.data.rows;
  const types = {}; for (const a of list) types[a.type] = (types[a.type] || 0) + 1;
  const shown = list.filter((a) => type === 'ALL' || a.type === type);
  const WORD = { APPROVED: 'Approved', ACCEPTED: 'Accepted', RETURNED: 'Sent back', REJECTED: 'Refused', PARTIAL: 'Part approved' };

  return (
    <>
      {head}
      <div className="page-body">
        <Chips items={tabs} />
        {tab !== 'decided' && Object.keys(types).length > 1 ? (
          <Chips label="Type" items={[{ label: 'All', n: list.length, on: type === 'ALL', go: () => setType('ALL') }].concat(Object.keys(types).map((t) => ({ label: TYPE[t], n: types[t], on: type === t, go: () => setType(t) })))} />
        ) : null}
        {tab === 'decided' ? (
          <Card flush>
            <DataTable minw={520} empty="Nothing decided in the last 60 days."
              cols={[{ k: 'doc', label: 'Document', kind: 'code', sub: 'type' }, { k: 'proj', label: 'Project' }, { k: 'what', label: 'What you did' }, { k: 'at', label: 'When' }]}
              rows={dec.data.rows.map((d, i) => ({ doc: d.docNo, type: TYPE[d.type] || d.type, proj: d.site, what: `${WORD[d.action] || d.action}${d.stage ? ` · ${d.stage.toLowerCase()}` : ''}${d.amount != null ? ` · ${inr(d.amount)} allowed` : ''}${d.note ? ` — “${d.note}”` : ''}`, at: D(d.at), _key: i }))} />
          </Card>
        ) : (
          <Card flush foot="Oldest on the desk first. Click a row to read it, then sign or send it back.">
            <DataTable key={tab + type} filters={['proj']} cols={AP_COLS} rows={apRows(shown, money, open)} empty={tab === 'mine' ? 'Nothing is waiting on you.' : 'Nothing is waiting.'} minw={860} />
          </Card>
        )}
      </div>
    </>
  );
}

/** The old address of "Decided by me" lands on its tab. */
export const Decided = () => <Navigate to="/approvals?tab=decided" replace />;

/**
 * One document to read and sign, as a page of its own: the back button
 * returns to wherever it was opened from (the Approvals list, a Home).
 */
export function ApprovalPage() {
  const { type, id } = useParams();
  const nav = useNavigate();
  const loc = useLocation();
  const { refreshApprovals } = useApp();
  const from = loc.state?.from || '/approvals';
  // a stock audit is signed item by item on its own page
  if (type === 'RECON') return <Navigate to={`/recons/${id}`} replace state={{ from }} />;
  if (type === 'BILL') return <Navigate to={`/rabills/${id}`} replace state={{ from }} />;
  const back = { to: from, label: from.startsWith('/approvals') ? 'Approvals' : 'Back' };
  return (
    <ApprovalSheet page back={back} k={`${type}:${id}`} onClose={() => nav(from)}
      onDone={() => { refreshApprovals?.(); nav(from); }} onOpen={(to) => nav(to)} />
  );
}

/**
 * One document to read and sign (design/prototype: SCR.ApprovalSheet).
 * k is "TYPE:id". onOpen(path) leaves for the full document.
 */
export function ApprovalSheet({ k, onClose, onDone, onOpen, page, back }) {
  const toast = useToast();
  const { access } = useApp();
  const [type, id] = k.split(':');
  const r = useApi(`/approvals/sheet/${type}/${id}`, [k]);
  const [note, setNote] = useState('');
  const [amt, setAmt] = useState('');
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState('');
  const shell = (title, body) => (page
    ? <><PageHead back={back} title={title} /><div className="page-body">{body}</div></>
    : <Sheet title={title} onClose={onClose}>{body}</Sheet>);
  if (r.error) return shell(id, <ErrorNote error={r.error} onRetry={r.reload} />);
  if (!r.data) return shell('…', <Loading what="the document" />);
  const d = r.data;
  const run = async (body, word) => {
    setBusy(true);
    try {
      const res = await api.post(ENDPOINT[type](id, d.level), body);
      toast(res?.message || `${d.docNo} ${word}.`, 'ok');
      onDone?.();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  const n = note.trim();
  const amtNow = amt === '' ? Number(d.incoming ?? d.amount) : Number(amt);
  const comment = async () => {
    setBusy(true);
    try { await api.post(`/expenses/${id}/comment`, { note: say.trim() }); setSay(''); toast('Comment added.', 'ok'); r.reload(); } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  let foot = null;
  if (d.can) {
    if (type === 'EXPENSE') {
      // each desk allows an amount: it starts at what the desk before allowed, and may be cut or raised back (never above the claim)
      const a = amtNow; const ok = a > 0 && a <= d.amount + 0.004; const changed = Math.abs(a - d.incoming) > 0.004;
      const onward = !!d.next;
      foot = (
        <>
          <Btn kind="bad" disabled={!n || busy} onClick={() => run({ action: 'RETURNED', note: n }, 'sent back to the site')}>Send back</Btn>
          <Btn kind="bad" disabled={!n || busy} onClick={() => run({ action: 'REJECTED', note: n }, 'refused')}>Reject</Btn>
          <span className="sp" />
          <Btn kind="pri" disabled={!ok || (changed && !n) || busy}
            onClick={() => run({ action: 'APPROVED', amount: a, note: n || undefined }, onward ? `approved, now with ${d.next}` : 'approved')}>
            {`${a < d.amount - 0.004 ? 'Part approve' : 'Approve'} ${ok ? inr(a) : ''}${onward ? ` · send to ${d.next}` : ''}`}</Btn>
        </>
      );
    } else if (type === 'DAMAGE') {
      foot = <><Btn kind="bad" disabled={!n || busy} onClick={() => run({ action: 'REFUSE', note: n }, 'refused')}>Refuse</Btn><span className="sp" /><Btn kind="pri" disabled={busy} onClick={() => run({ action: 'APPROVE', note: n || undefined }, 'approved')}>{d.level === 1 ? 'Checked · send to Management' : 'Approve the write-off'}</Btn></>;
    } else if (type === 'SITE_TRANSFER') {
      foot = <><Btn kind="bad" disabled={!n || busy} onClick={() => run({ action: 'REJECTED', note: n }, 'rejected')}>Reject</Btn><span className="sp" /><Btn kind="pri" disabled={busy} onClick={() => run({ action: 'APPROVED', note: n || undefined }, 'approved')}>Approve · send to the site</Btn></>;
    } else if (type === 'STORE_TRANSFER') {
      foot = <><Btn kind="bad" disabled={!n || busy} onClick={() => run({ action: 'REJECTED', note: n }, 'rejected')}>Reject</Btn><span className="sp" /><Btn kind="pri" disabled={busy} onClick={() => run({ action: 'APPROVED', note: n || undefined }, 'approved')}>Approve · the store can send it</Btn></>;
    } else if (type === 'TRANSFER') {
      foot = <><Btn kind="bad" disabled={!n || busy} onClick={() => run({ action: 'REJECTED', note: n }, 'rejected')}>Reject</Btn><span className="sp" /><Btn kind="pri" disabled={busy} onClick={() => run({ action: 'ACCEPTED' }, 'accepted')}>Accept</Btn></>;
    } else {
      foot = <><Btn kind="bad" disabled={!n || busy} onClick={() => run({ action: 'RETURNED', note: n }, 'sent back')}>Send back</Btn><span className="sp" />{d.canBoth
        // both levels at once only when both are this person's: level 1 was routed to them as Management (lib/approvals.js, rule 4)
        ? <><Btn disabled={busy} onClick={() => run({ action: 'APPROVED' }, 'signed at level 1')}>Sign level 1 only</Btn>
          <Btn kind="pri" disabled={busy} onClick={() => run({ action: 'APPROVED', both: true }, 'approved at both levels')}>Approve both levels</Btn></>
        : <Btn kind="pri" disabled={busy} onClick={() => run({ action: 'APPROVED' }, 'approved')}>{d.level < d.levels ? `Sign level ${d.level} of ${d.levels}` : 'Approve'}</Btn>}</>;
    }
  }
  const who = (d.waiting || []).join(' or ') || 'the approver';
  const canFull = d.open && !(type === 'EXPENSE' && !['Site', 'Project Manager', 'General Manager', 'Management'].includes(access.role));
  const body = (
    <>
      {page ? <DocTop items={d.kv} /> : <KV items={d.kv} />}
      {d.text ? <p style={{ margin: 0 }}>{d.text}</p> : null}
      {d.photos ? <div className="ph-field"><span className="lbl">Bill · check the amount against it</span><PhotoStrip list={d.photos} title={d.docNo} empty="No photo — this claim was sent before bill photos were required." /></div> : null}
      {d.banners.map((b, i) => <Banner key={i} tone={b.tone}>{b.text}</Banner>)}
      {d.tables.map((t, i) => (
        <Card key={i} title={t.title} sub={t.sub} flush>{t.lead ? <Clamp bold className="clamp-lead" text={t.lead} /> : null}<DataTable tools={!!t.tools && t.rows.length > 5} cols={t.cols} rows={t.rows} minw={t.minw} /></Card>
      ))}
      {d.plan ? (
        <Card title={d.plan.title} sub={d.plan.sub}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>{d.plan.places.map((p) => <div key={p.name}><b>{p.name}</b> <span className="muted">{`· ${p.items}`}</span></div>)}</div>
          {d.plan.note ? <p className="muted" style={{ margin: '10px 0 0', fontSize: '13px' }}>{d.plan.note}</p> : null}
        </Card>
      ) : null}
      {d.steps ? (
        <Card title="The amount, desk by desk" sub="Each desk starts from what the one before allowed" flush>
          <div className="tw"><table className="t erp ex-steps"><tbody>{d.steps.map((x) => (
            <tr key={x.k}><td><b>{x.label}</b><small className="muted" style={{ display: 'block' }}>{[x.by, x.at ? new Date(x.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null].filter(Boolean).join(' · ') || '—'}</small></td>
              <td>{x.note ? `“${x.note}”` : <span className="muted">—</span>}</td>
              <td className={`r mono${x.k !== 'claimed' && x.amount < d.amount - 0.004 ? ' warn-t' : ''}`}><b>{inr(x.amount)}</b></td></tr>
          ))}</tbody></table></div>
        </Card>
      ) : null}
      {!['TRANSFER', 'SITE_TRANSFER', 'STORE_TRANSFER'].includes(type) ? <div><span className="lbl">Signatures</span><div style={{ marginTop: '8px' }}><ChainView trail={d.trail} steps={d.chainSteps} /></div></div> : null}
      {d.history ? <Thread list={d.history} claimed={d.amount} can={d.canComment} say={say} setSay={setSay} busy={busy} send={comment} /> : null}
      {d.can ? (
        <>
          {type === 'EXPENSE' ? (
            <div className="ex-dec">
              <Field label="Amount to allow (₹)" hint={`Came to you at ${inr(d.incoming)} · claimed ${inr(d.amount)}. Less is a part approval; up to ${inr(d.amount)}.`}>
                <Inp num value={amt === '' ? String(d.incoming) : amt} onChange={(v) => setAmt(v.replace(/[^0-9.]/g, ''))} />
              </Field>
              {amtNow > d.amount + 0.004 ? <small className="bad-t">{`More than the ${inr(d.amount)} claimed cannot be approved.`}</small> : null}
            </div>
          ) : null}
          <Field label={type === 'EXPENSE' ? 'Reason · needed to change the amount, reject or send back' : ['TRANSFER', 'SITE_TRANSFER', 'STORE_TRANSFER'].includes(type) ? 'Reason · needed to reject' : type === 'DAMAGE' ? 'Note · needed to refuse' : 'Note · needed to send back'}><Area value={note} onChange={setNote} /></Field>
        </>
      ) : (
        <Banner tone="info">{!d.pending ? (d.oneSigner ? 'Approved at both levels by one Management person.' : 'This has been decided.') : `Waiting on ${who}. You can read it; only they can sign at this level.`}</Banner>
      )}
      {!page && canFull ? (
        <div><button type="button" className="btn link" onClick={() => (onOpen ? onOpen(d.open) : null)}>{`Open the full ${d.typeName} →`}</button></div>
      ) : null}
    </>
  );
  if (!page) return <Sheet title={d.docNo} pre={<Tag tone="info">{d.typeName}</Tag>} sub={d.sub} onClose={onClose} foot={foot}>{body}</Sheet>;
  return (
    <>
      <PageHead back={back} pre={<Tag>{d.typeName}</Tag>} title={d.docNo} sub={d.sub}
        actions={canFull ? <Btn icon="eye" onClick={() => onOpen?.(d.open)}>{`Open the full ${d.typeName}`}</Btn> : null} />
      <div className="page-body ap-page">
        {body}
        {foot ? <div className="pk-bar ap-foot">{foot}</div> : null}
      </div>
    </>
  );
}

const EV = { SUBMITTED: ['Sent for approval', 'info'], EDITED: ['Changed', 'neutral'], WITHDRAWN: ['Pulled back', 'neutral'], LEVEL1: ['Approved by the GM', 'done'],
  LEVEL2: ['Approved by Accounts', 'done'], APPROVED: ['Approved by Management', 'done'], REJECTED: ['Rejected', 'stopped'], RETURNED: ['Sent back to the site', 'stopped'], COMMENT: ['Comment', 'info'] };
/** An expense claim's comments and decisions, oldest first, with a box to add a comment. */
export function Thread({ list, claimed, can, say, setSay, busy, send }) {
  return (
    <Card title="Comments and decisions" sub={`${list.length} ${list.length === 1 ? 'entry' : 'entries'} · everyone on the way sees them`}>
      <ol className="ex-thread">{list.map((h) => {
        const [t, tone] = EV[h.action] || [h.action, 'neutral'];
        const part = h.amount != null && ['LEVEL1', 'LEVEL2', 'APPROVED'].includes(h.action) && h.amount < claimed - 0.004;
        return (
          <li key={h.id} className={h.action === 'COMMENT' ? 'is-c' : ''}>
            <div className="ex-th-h"><b>{h.by_name || '—'}</b><small className="muted">{`${h.dept ? `${h.dept} · ` : ''}${new Date(h.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}</small>
              <span className="sp" /><Tag tone={part ? 'attention' : tone}>{part ? t.replace('Approved', 'Part approved') : t}</Tag>{h.amount != null && h.action !== 'COMMENT' ? <b className="mono">{inr(h.amount)}</b> : null}</div>
            {h.note ? <p>{h.note}</p> : null}
          </li>
        );
      })}</ol>
      {can ? (
        <div className="ex-say"><Area value={say} onChange={setSay} placeholder="Write a comment — it does not decide the claim" />
          <Btn disabled={busy || say.trim().length < 2} onClick={send}>Add comment</Btn></div>
      ) : null}
    </Card>
  );
}
