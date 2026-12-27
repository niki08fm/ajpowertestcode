import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Card, Banner, Chips, Tiles, KV, Field, Inp, Area, Sel } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { PhotoPick, PhotoStrip } from '../../components/Photos';
import { D, M, todayIso } from '../../lib/fmt';
import { Thread } from '../Approvals';

const inr = (n) => `${Number(n) < 0 ? '−₹' : '₹'}${Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-IN')}`;
const N = (v) => Number(v) || 0;
const decided = (e) => e.approved_amount != null;

/** Where a claim is, as the prototype says it (ERP.expState). */
export function expState(e) {
  if (e.status === 'DRAFT') return ['Draft', 'neutral'];
  // three desks: the site's GM, Accounts, then Management
  if (e.status === 'SUBMITTED') {
    const lv = Number(e.level);
    // no GM on the project: Accounts is the first of two
    const n = e.gm_name ? 3 : 2; const at = lv - (3 - n);
    return lv >= 3 ? [`With Management · level ${at} of ${n}`, 'info'] : lv === 2 ? [`With Accounts · level ${at} of ${n}`, 'info'] : [`With ${e.gm_name || 'the GM'} · level 1 of 3`, 'info'];
  }
  if (e.status === 'RETURNED') return ['Sent back', 'stopped'];
  if (e.status === 'REJECTED') return ['Refused', 'stopped'];
  return e.outcome === 'PART_APPROVED' ? ['Part approved', 'done'] : ['Approved', 'done'];
}

/**
 * Expenses (design/prototype: SCR.Expenses, ExpenseForm, ExpenseCard).
 * The site claims money spent that never touched a shelf, with a photo
 * of the bill; the GM of the site signs it first, then Accounts, then Management. Until it is decided it is
 * not a cost, and only what is allowed counts. The one site screen that
 * shows money.
 */
export default function Expenses() {
  const { siteId, allSites, user } = useApp();
  const [tab, setTab] = useState('open');
  const [form, setForm] = useState(null);
  const [card, setCard] = useState(null);
  const r = useApi(`/expenses?ownDrafts=1&limit=500${siteId ? `&siteId=${siteId}` : ''}`, [siteId]);
  const cats = useApi('/expenses/categories');
  const canRaise = canWrite('/expenses');
  const sites = (allSites || []).filter((s) => !siteId || s.id === Number(siteId));
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Expenses" sub="Money spent at the site, with a photo of the bill. The GM, Accounts and Management decide each claim." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data || !cats.data) return <>{head}<div className="page-body"><Loading what="the claims" /></div></>;

  const list = r.data.rows;
  const done = list.filter(decided);
  const allowed = done.reduce((a, e) => a + N(e.approved_amount), 0);
  const dis = done.reduce((a, e) => a + N(e.claimed_amount) - N(e.approved_amount), 0);
  const wait = list.filter((e) => e.status === 'SUBMITTED').reduce((a, e) => a + N(e.claimed_amount), 0);
  const back = list.filter((e) => e.status === 'RETURNED' && Number(e.raised_by) === Number(user?.id));
  const shown = list.filter((e) => decided(e) === (tab === 'done'));
  const edit = (e) => {
    setCard(null);
    setForm(e ? {
      id: e.expense_id, docNo: e.doc_no, site: String(e.site_id), date: String(e.spent_on).slice(0, 10), cat: String(e.category_id),
      amt: String(N(e.claimed_amount)), desc: e.description || '', paidTo: e.paid_to || '', billNo: e.bill_no || '', claimNote: e.note || '',
      photos: (e.photos || []).slice(), status: e.status, back: e.decision_note,
    } : { site: String(sites[0]?.id || ''), date: todayIso(), cat: String(cats.data[0]?.id || ''), amt: '', desc: '', paidTo: '', billNo: '', claimNote: '', photos: [] });
  };
  const rows = shown.map((e) => {
    const ph = N(e.photo_count);
    return {
      id: e.doc_no, d: D(e.spent_on), _s_d: String(e.spent_on), p: e.site_name, cat: e.category, what: e.description, to: e.paid_to ? `paid to ${e.paid_to}` : '',
      amt: inr(e.claimed_amount), _s_amt: N(e.claimed_amount), ok: decided(e) ? inr(e.approved_amount) : '—', _s_ok: N(e.approved_amount),
      okTone: decided(e) && N(e.approved_amount) < N(e.claimed_amount) ? 'warn' : '',
      ph: ph ? (ph === 1 ? '1 photo' : `${ph} photos`) : e.status === 'DRAFT' ? 'not yet' : '—', phTone: !ph && e.status === 'DRAFT' ? 'warn' : '',
      st: expState(e), by: e.raised_by_name || '—', _key: e.expense_id, onClick: () => setCard(e.expense_id),
    };
  });

  return (
    <>
      {head}
      <div className="page-body">
        {canRaise ? <div><Btn kind="pri" icon="plus" onClick={() => edit(null)}>New expense claim</Btn></div> : null}
        {back.length ? <Banner tone="warn"><b>{`${back.length}${back.length === 1 ? ' claim' : ' claims'} sent back to you.`}</b> Open {back.length === 1 ? 'it' : 'each one'}, change it and send it again.</Banner> : null}
        <Chips items={[{ label: 'Open', n: list.length - done.length, on: tab === 'open', go: () => setTab('open') }, { label: 'Decided', n: done.length, on: tab === 'done', go: () => setTab('done') }]} />
        <Card flush foot={tab === 'open'
          ? `${wait ? `${M(wait)} is waiting for approval. ` : ''}Drafts, claims waiting for the GM, Accounts or Management, and claims sent back. Decided claims move to Decided.`
          : `Allowed ${M(allowed)}${dis ? ` · disallowed ${M(dis)}` : ''}. What is allowed is what counts as cost; the Expense report in Reports has every claim.`}>
          <DataTable minw={980} rows={rows} filters={['st', 'cat']} empty="No claims yet."
            cols={[{ k: 'id', label: 'Claim', kind: 'code' }, { k: 'd', label: 'Spent on' }, { k: 'p', label: 'Site' }, { k: 'cat', label: 'Kind' }, { k: 'what', label: 'What for', sub: 'to' },
              { k: 'amt', label: 'Claimed', al: 'r' }, { k: 'ok', label: 'Allowed', al: 'r' }, { k: 'ph', label: 'Bill' }, { k: 'st', label: 'Status', kind: 'tag' }, { k: 'by', label: 'Claimed by' }]} />
        </Card>
      </div>
      {card ? <ExpenseCard id={card} edit={edit} onClose={() => setCard(null)} onChanged={r.reload} /> : null}
      {form ? <ExpenseForm f={form} set={setForm} sites={sites} cats={cats.data} onSaved={() => { setForm(null); r.reload(); }} /> : null}
    </>
  );
}

function ExpenseForm({ f, set, sites, cats, onSaved }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const put = (patch) => set({ ...f, ...patch });
  const photos = f.photos || [];
  const save = async (send) => {
    if (!(Number(f.amt) > 0)) { toast('Type the amount', 'bad'); return; }
    if ((f.desc || '').trim().length < 3) { toast('Say what it was for', 'bad'); return; }
    if (f.date > todayIso()) { toast('The spent-on date cannot be in the future', 'bad'); return; }
    const body = { categoryId: Number(f.cat), spentOn: f.date, description: f.desc.trim(), amount: Number(f.amt),
      paidTo: f.paidTo.trim(), billNo: f.billNo.trim(), note: f.claimNote.trim(), photos: photos.map(({ name, type, src, at }) => ({ name, type, src, at })) };
    setBusy(true);
    try {
      let doc = f.docNo;
      if (f.id) {
        await api.put(`/expenses/${f.id}`, body);
        if (send) await api.post(`/expenses/${f.id}/submit`);
      } else {
        doc = (await api.post('/expenses', { ...body, siteId: Number(f.site), send })).docNo;
      }
      toast(`${doc}${send ? ' sent for approval.' : ' saved as a draft.'}`, 'ok');
      onSaved();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={f.id ? `Change ${f.docNo}` : 'New expense claim'} sub={f.status === 'RETURNED' ? `Sent back: ${f.back || ''}` : 'The GM, Accounts and Management decide it. Only what is allowed counts as cost.'} onClose={() => set(null)}
      footer={<>
        {photos.length ? null : <small className="muted">Attach the bill photo to send it</small>}
        <span className="sp" />
        <Btn onClick={() => set(null)}>Cancel</Btn>
        <Btn disabled={busy} onClick={() => save(false)}>Save as draft</Btn>
        <Btn kind="pri" disabled={busy || !photos.length} title={photos.length ? null : 'A claim cannot be sent without a photo of the bill'} onClick={() => save(true)}>Send for approval</Btn>
      </>}>
      <div className="form">
        <Field label="Site"><Sel value={f.site} disabled={!!f.id} onChange={(v) => put({ site: v })} options={sites.map((s) => [String(s.id), s.name])} /></Field>
        <Field label="Kind of expense"><Sel value={f.cat} onChange={(v) => put({ cat: v })} options={cats.map((c) => [String(c.id), c.name])} /></Field>
        <Field label="Spent on"><Inp type="date" value={f.date} max={todayIso()} onChange={(v) => put({ date: v })} /></Field>
        <Field label="Amount (₹)"><Inp num value={f.amt} onChange={(v) => put({ amt: v.replace(/[^0-9.]/g, '') })} /></Field>
      </div>
      <div className="ph-field"><span className="lbl">Photo of the bill<b className="req">Required</b></span>
        <PhotoPick value={photos} onChange={(v) => put({ photos: v })} />
        <small className="muted">Take it with the phone camera, or pick a photo or a PDF — up to 6. A claim cannot be sent without one; a draft can wait for it.</small></div>
      <Field label="What it was for"><Area value={f.desc} onChange={(v) => put({ desc: v })} /></Field>
      <div className="form">
        <Field label="Paid to · optional"><Inp value={f.paidTo} onChange={(v) => put({ paidTo: v })} /></Field>
        <Field label="Bill number · optional"><Inp value={f.billNo} onChange={(v) => put({ billNo: v })} /></Field>
      </div>
      <Field label="Note · optional"><Inp value={f.claimNote} onChange={(v) => put({ claimNote: v })} /></Field>
    </Modal>
  );
}

function ExpenseCard({ id, edit, onClose, onChanged }) {
  const toast = useToast();
  const nav = useNavigate();
  const r = useApi(`/expenses/${id}`, [id]);
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState(false);
  if (!r.data) {
    return <Modal wide title="Expense claim" onClose={onClose}>{r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : <Loading what="the claim" />}</Modal>;
  }
  const { head: e, photos, events, mine } = r.data;
  const claimed = N(e.claimed_amount); const allowed = e.approved_amount == null ? null : N(e.approved_amount);
  const st = expState(e);
  const comment = async () => {
    setBusy(true);
    try { await api.post(`/expenses/${id}/comment`, { note: say.trim() }); setSay(''); toast('Comment added.', 'ok'); r.reload(); } catch (x) { toast(x.message, 'bad'); }
    setBusy(false);
  };
  const lv = Number(e.level);
  const allowedSoFar = e.level2_amount ?? e.level1_amount;
  const pull = async () => {
    try { await api.post(`/expenses/${id}/withdraw`); toast(`${e.doc_no} pulled back. It is a draft again.`, 'ok'); r.reload(); onChanged(); } catch (x) { toast(x.message, 'bad'); }
  };
  return (
    <Modal wide title={e.doc_no} sub={`${e.site_name} · ${e.category} · spent ${D(e.spent_on)}`} onClose={onClose}
      footer={<>
        <span className="sp" />
        {mine && e.status === 'SUBMITTED' ? <Btn onClick={pull}>Pull back</Btn> : null}
        {mine && (e.status === 'DRAFT' || e.status === 'RETURNED') ? <Btn onClick={() => edit({ ...e, photos })}>Change</Btn> : null}
        {e.status === 'SUBMITTED' && canWrite(`/expenses/${id}/decide`) ? <Btn kind="pri" onClick={() => { onClose(); nav('/approvals'); }}>Decide</Btn> : null}
        <Btn onClick={onClose}>Close</Btn>
      </>}>
      <Tiles items={[
        { label: 'Claimed', value: inr(claimed) },
        { label: 'Allowed', value: allowed == null ? '—' : inr(allowed), tone: allowed != null && allowed < claimed ? 'attention' : allowed != null ? 'done' : '' },
        { label: 'Counts as cost', value: allowed == null ? '₹0' : inr(allowed) },
        { label: 'Disallowed', value: allowed == null ? '—' : inr(claimed - allowed) },
      ]} />
      {e.status === 'SUBMITTED' ? <Banner tone="info">{lv === 1 ? `With ${e.gm_name || 'the GM'} first, then Accounts, then Management. Until Management decides it is not a cost.`
        : `${!e.level1_by_name ? (lv === 3 ? 'Approved by Accounts' : 'Sent for approval') : lv === 3 ? 'Approved by the GM and Accounts' : `Approved by ${e.level1_by_name}`}${allowedSoFar != null && Number(allowedSoFar) < claimed ? `, allowing ${M(allowedSoFar)} so far` : ''}. Now with ${lv === 3 ? 'Management' : 'Accounts'}${lv === 2 ? ', then Management' : ''}. Until Management decides it is not a cost.`}</Banner>
        : e.status === 'DRAFT' ? <Banner tone="info">A draft — not sent for approval.</Banner>
          : (e.status === 'RETURNED' || e.status === 'REJECTED' || e.outcome === 'PART_APPROVED') && e.decision_note
            ? <Banner tone={e.status === 'REJECTED' ? 'bad' : 'warn'}><b>{st[0]}.</b> “{e.decision_note}”</Banner> : null}
      <p style={{ margin: 0 }}>{e.description}</p>
      <div className="ph-field"><span className="lbl">Bill</span>
        <PhotoStrip list={photos} title={e.doc_no} empty={e.status === 'DRAFT' ? 'No photo yet — attach one before sending.' : 'No photo attached.'} /></div>
      <KV items={[['Claimed by', e.raised_by_name || '—'], e.paid_to ? ['Paid to', e.paid_to] : null, e.bill_no ? ['Bill number', e.bill_no] : null, e.note ? ['Note', e.note] : null]} />
      {events.length ? <Thread list={events} claimed={claimed} can={r.data.canComment} say={say} setSay={setSay} busy={busy} send={comment} />
        : <p className="muted">Not sent for approval yet.</p>}
    </Modal>
  );
}
