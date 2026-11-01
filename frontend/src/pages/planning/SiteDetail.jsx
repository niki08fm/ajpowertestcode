import { useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api, money, qtyRa, canWrite, plural } from '../../api';
import {
  useApi, Card as OldCard, Loading, ErrorNote, Code, Modal, Field, useToast, useDialog,
} from '../../components/ui';
import { Btn, Card, Banner, Empty } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { BoqSheet } from './BoqList';
import { BoqHistory, AmendSheet } from './BoqAmend';
import { prepareBoq } from './board';
import { DocMenu } from '../store/common';
import { woDocsFor, seesContract } from '../../lib/planDocs';
import { M, D, days, pct, todayIso, num } from '../../lib/fmt';

const STAGE = {
  NOWO: ['No work order yet', 'neutral'], NOBOQ: ['No BOQ yet', 'attention'],
  DRAFT: ['BOQ being prepared', 'attention'], RETURNED: ['BOQ sent back', 'stopped'],
  SUBMITTED: ['BOQ with approval', 'info'], LOCKED: ['Material moving', 'done'], AMEND: ['BOQ amendment due', 'stopped'],
};
const STEP_TONE = { done: 'var(--g)', now: 'var(--brand)', bad: 'var(--red)' };
// the live flow in one colour: the brand while it moves, green once a stage is complete
const flowTone = (pct) => (Number(pct) >= 100 ? 'var(--g)' : 'var(--brand)');
const AREA_TONE = { Site: 'neutral', BOQ: 'info', PRN: 'attention', Delivery: 'done', Expense: 'neutral', Transfer: 'info', Billing: 'done' };

/**
 * One site (design/prototype: Site). Where it stands above the name and
 * its documents in the header; the material flow from indent to bill (or,
 * before the BOQ is approved, the four setting-up steps and what to do
 * next); then tabs for its details, PRNs, amendments, BOQ change log and
 * activity, shown on the page (?tab= keeps the tab in the address).
 */
export default function SiteDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useApp();
  const { data: site, error, reload } = useApi(`/sites/${id}`, [id]);
  const ov = useApi(`/sites/${id}/overview`, [id]);
  const [sheet, setSheet] = useState(null);   // wo | boq | amendSheet (windows over the page)
  const [params, setParams] = useSearchParams();
  const [team, setTeam] = useState(false);
  const plan = user.department === 'Planning';
  const refresh = () => { reload(); ov.reload(); };

  if (error || ov.error) return <div className="page-body"><ErrorNote error={error || ov.error} onRetry={refresh} /></div>;
  if (!site || !ov.data) return <div className="page-body"><Loading what="the site" /></div>;
  const o = ov.data; const x = site; const b = o.boq; const wo = x.workOrder;
  const canTeam = plan || (user.department === 'General Manager' && x.gm?.id === user.id);
  const status = b?.status;
  const open = (k) => setSheet(k);
  const prepare = async () => { try { await prepareBoq(x, nav); } catch (e) { toast(e.message, 'bad'); } };
  const finish = () => (b ? nav(`/boq?open=${b.id}`) : prepare());
  const m = (v) => (o.seesMoney ? M(v) : '');
  const total = x.targetCompletion && x.startDate ? Math.max(1, days(x.startDate, x.targetCompletion)) : 0;
  const today = todayIso();
  const gone = total ? Math.max(0, Math.min(total, days(x.startDate, today))) : 0;

  const stages = [
    { t: 'Indented', c: flowTone(o.pct.ind), p: o.pct.ind, u: 'of the estimate', s: m(o.money.ind), bar: o.pct.ind },
    { t: 'Received at site', c: flowTone(o.pct.rx), p: o.pct.rx, u: 'of indented', s: m(o.money.rx), bar: o.pct.rx },
    { t: 'Consumed', c: flowTone(o.pct.consumed), p: o.pct.consumed, u: 'of received', s: m(o.money.consumed), bar: o.pct.consumed },
    { t: 'Billed', c: flowTone(o.pct.billed), p: o.pct.billed, u: 'of indented', s: m(o.money.billed), bar: o.pct.billed },
  ];
  const live = o.stage === 'LOCKED' || o.stage === 'AMEND';
  const ready = b ? b.prepared : 0; const n = wo ? wo.lineCount : 0;
  const ap = o.approval; const back = ap?.returned;
  const steps = [
    { t: 'Work order', c: 'var(--c1)', p: wo ? 'Entered' : o.draft ? 'Draft' : 'Not entered',
      s: wo ? `${n} lines${!b || status === 'DRAFT' ? ', can still be corrected' : ''}` : o.draft ? `${o.draft.lines} lines kept as a draft` : 'the client’s lines, typed or from Excel',
      bar: wo ? 100 : o.draft ? 40 : 0, tone: wo ? 'done' : 'now' },
    { t: 'BOQ prepared', c: 'var(--c2)', p: !wo || !b ? 'Not started' : `${pct(ready, n)}%`,
      s: wo && b ? `${ready} of ${n} lines ready${o.stage === 'RETURNED' ? ', sent back' : status === 'DRAFT' ? ' (draft)' : ''}` : 'items and estimate for each line',
      bar: wo ? pct(ready, n) : 0, tone: status === 'SUBMITTED' ? 'done' : wo ? 'now' : '' },
    { t: 'Approval', c: 'var(--c3)', p: status === 'SUBMITTED' ? `Level ${ap?.level || 1} of 2` : o.stage === 'RETURNED' ? 'Sent back' : 'Not sent',
      s: status === 'SUBMITTED' ? `with ${(ap?.waitingOnNames || []).join(' or ')}` : o.stage === 'RETURNED' ? (back ? `by ${back.by} on ${D(back.at)}` : '') : 'GM first, then Management',
      bar: status === 'SUBMITTED' ? ((ap?.level || 1) - 1) * 50 + 25 : 0, tone: o.stage === 'RETURNED' ? 'bad' : status === 'SUBMITTED' ? 'now' : '' },
    { t: 'Live', c: 'var(--brand)', p: 'Not yet', s: 'PRNs can be raised once the BOQ is approved', bar: 0, tone: '' },
  ];
  const next = !wo ? (o.draft ? 'Finish the work order. The draft is waiting.' : 'Enter the client’s work order: type it, or fill the Excel template and upload it.')
    : !b ? 'Prepare the BOQ: items, item qty and the estimate for each line.'
      : o.stage === 'DRAFT' ? `Finish the BOQ: ${n - ready} of ${n} lines still need items or an estimate. Then send it for approval.`
        : o.stage === 'RETURNED' ? 'Fix what was asked and send the BOQ again.'
          : `Nothing for Planning to do. It is with ${(ap?.waitingOnNames || []).join(' or ')}.`;

  const TABS = [
    ['details', 'Details', null],
    ['prn', 'PRNs', o.counts.prns],
    ['amend', 'Amendments', o.counts.amendments],
    ['boqlog', 'BOQ change log', o.counts.boqChanges],
    ['log', 'Activity', null],
  ];
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'details';
  const goTab = (k) => setParams(k === 'details' ? {} : { tab: k }, { replace: true });

  return (
    <>
      <PageHead back={{ to: '/sites', label: 'Sites' }} title={x.name}
        pre={<span className={`tag ${STAGE[o.stage][1]}`}>{STAGE[o.stage][0]}</span>}
        sub={`${x.client?.name || 'No client'}, ${x.branch.name}${wo ? `. Work order ${wo.docNo}` : ''}`}
        actions={<>
          {wo ? <Btn icon="list" onClick={() => open('wo')}>Work order</Btn> : null}
          {wo && b ? <Btn icon="grid" onClick={() => open('boq')}>BOQ</Btn> : null}
          {plan && live ? <Btn onClick={() => open('amendSheet')}>Amend the BOQ</Btn> : null}
          {canTeam ? <Btn icon="users" onClick={() => setTeam(true)}>Change the team</Btn> : null}
          {plan && !wo ? <Btn kind="pri" onClick={() => nav(`/sites/new?site=${x.id}`)}>{o.draft ? 'Continue the work order' : 'Enter the work order'}</Btn> : null}
          {plan && wo && (!b || ['DRAFT', 'RETURNED'].includes(o.stage)) ? <Btn kind="pri" onClick={finish}>{!b ? 'Prepare the BOQ' : 'Finish the BOQ'}</Btn> : null}
        </>} />
      <div className="page-body">
        {live ? (
          <section className="card">
            <header className="card-h">
              <div>
                <h3>Material</h3>
                <p>{(x.boq?.docNo || b?.docNo) ? `Against ${x.boq?.docNo || b?.docNo}${o.seesMoney && o.money.est ? `, estimate ${m(o.money.est)} of a ${m(o.money.contract)} contract` : ''}. Each step is measured against the one before it.` : ''}</p>
              </div>
            </header>
            <ol className="mflow" aria-label="Material from indent to bill">
              {stages.map((st) => (
                <li key={st.t}>
                  <span className="t">{st.t}</span>
                  <span className="v"><b>{st.p}%</b> {st.u}</span>
                  <span className="bar"><i style={{ width: `${Math.min(100, st.bar)}%`, background: st.c }} /></span>
                  {st.s ? <small>{st.s}</small> : null}
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <section className="card">
            <header className="card-h"><div><h3>Setting up the site</h3><p>Four steps before the site can raise PRNs.</p></div></header>
            <ol className="mflow setup" aria-label="Setting up the site">
              {steps.map((st, i) => {
                // one colour language with the rest of the app: done green, current brand, sent back red
                const c = STEP_TONE[st.tone] || 'var(--line)';
                return (
                  <li key={st.t} className={st.tone || 'todo'} aria-current={st.tone === 'now' ? 'step' : undefined}>
                    <span className="t">{`${i + 1}. ${st.t}`}</span>
                    <span className="v"><b>{st.p}</b></span>
                    <span className="bar"><i style={{ width: `${st.bar}%`, background: c }} /></span>
                    <small>{st.s}</small>
                  </li>
                );
              })}
            </ol>
            <p className={`next-note ${o.stage === 'RETURNED' ? 'bad' : ''}`}><b>Next:</b> {next}{back && back.note ? <> “{back.note}”</> : null}</p>
          </section>
        )}

        <div>
          <div className="chiprow" role="tablist" aria-label="About this site">
            {TABS.map(([k, l, c]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'on' : ''}`} onClick={() => goTab(k)}>
                {l}{c != null ? <span className="n">{c}</span> : null}
              </button>
            ))}
          </div>
          <div className="tab-body" role="tabpanel">
            {tab === 'details' && (
              <section className="card">
                <dl className="fields">
                  <div><dt>Client</dt><dd>{x.client?.name || '—'}<small>{wo ? `Their WO ${wo.clientWoNo || '—'}, ours ${wo.docNo}` : 'No work order yet'}</small></dd></div>
                  <div><dt>Branch</dt><dd>{x.branch.name}<small>{x.location || ''}</small></dd></div>
                  <div><dt>Dates</dt>
                    <dd>{`${D(x.startDate)} → ${x.targetCompletion ? D(x.targetCompletion, true) : '—'}`}
                      {total ? <>
                        <span className="bar"><i style={{ width: `${pct(gone, total)}%` }} /></span>
                        <small>{String(x.startDate).slice(0, 10) > today ? `Starts in ${days(today, x.startDate)} days` : `Day ${gone} of ${total} (${pct(gone, total)}% of the time gone)`}</small>
                      </> : null}
                    </dd>
                  </div>
                  {o.seesMoney && wo ? <div><dt>Contract value</dt><dd>{M(o.money.contract)}<small>{`${n} work order lines`}</small></dd></div> : null}
                  {x.billingAddress ? <div><dt>Billing address</dt><dd>{x.billingAddress}</dd></div> : null}
                  <div><dt>General manager</dt><dd>{x.gm?.name || '—'}<small>Signs level 1</small></dd></div>
                  <div><dt>Project manager</dt><dd>{x.pm ? x.pm.name : 'None'}<small>{x.pm ? 'Approves site PRNs alone' : 'PRNs go to the GM, then Management'}</small></dd></div>
                  <div><dt>Project engineer</dt><dd>{x.head ? x.head.name : 'Not named'}</dd></div>
                  <div><dt>Store keeper</dt><dd>{x.keeper ? x.keeper.name : 'Not named'}</dd></div>
                  <div><dt>Site team</dt><dd>{x.team.length ? x.team.map((u) => u.name).join(', ') : <span className="muted">Nobody yet</span>}</dd></div>
                </dl>
              </section>
            )}
            {tab === 'prn' && <PrnsSheet site={x} plan={plan} inline />}
            {tab === 'amend' && <AmendmentsSheet site={x} boqId={b?.id} inline />}
            {tab === 'boqlog' && (b ? <BoqHistory boqId={b.id} inline />
              : <section className="card"><Empty title="No BOQ yet">The log starts when the BOQ is prepared.</Empty></section>)}
            {tab === 'log' && <ActivitySheet site={x} inline />}
          </div>
        </div>
      </div>

      {sheet === 'wo' && (
        <Modal full title={`Work order: ${x.name}`} sub={`${wo.clientWoNo || wo.docNo}: the client’s lines`} onClose={() => setSheet(null)}
          footer={<DocMenu kind="" label="Download" items={woDocsFor(x.id, seesContract(user.department), toast)} />}>
          <WorkOrderLines siteId={x.id} onChanged={refresh} />
        </Modal>
      )}
      {sheet === 'boq' && b && (
        <BoqSheet boqId={b.id} onClose={() => { setSheet(null); refresh(); }}
          onHistory={() => { setSheet(null); goTab('boqlog'); }} onAmend={() => setSheet('amendSheet')} />
      )}
      {sheet === 'amendSheet' && b && <AmendSheet boqId={b.id} onClose={() => setSheet(null)} onDone={refresh} />}
      {team && <TeamModal site={x} plan={plan} onClose={() => setTeam(false)} onSaved={() => { setTeam(false); refresh(); }} />}
    </>
  );
}

/** A sheet's content: in a window of its own, or under a tab on the site page. */
function Frame({ inline, children, ...modal }) {
  return inline ? <div className="vstack">{children}</div> : <Modal full {...modal}>{children}</Modal>;
}

/** Every PRN raised for the site, open ones first; a click opens it. */
function PrnsSheet({ site, plan, onClose, inline }) {
  const nav = useNavigate();
  const r = useApi(`/indents?siteId=${site.id}`, [site.id]);
  const [f, setF] = useState('open');
  const all = r.data?.indents || [];
  const got = (p) => (Number(p.asked_qty) ? Math.round((Number(p.got_qty) / Number(p.asked_qty)) * 100) : 0);
  const isOpen = (p) => p.status !== 'APPROVED' || got(p) < 100;
  const kinds = [['open', 'Open', isOpen], ['over', 'Past the estimate', (p) => Number(p.over_lines) > 0], ['all', 'All', () => true]];
  const pick = kinds.find((k) => k[0] === f)[2];
  const today = todayIso();
  const st = (p) => {
    if (p.status === 'SUBMITTED') return [`With ${p.waiting_on === 'PM' ? p.pm_name || 'the PM' : p.waiting_on === 'GM' ? p.gm_name || 'the GM' : 'Management'}`, 'neutral'];
    if (p.status === 'RETURNED') return ['Sent back', 'stopped'];
    const n = got(p);
    return n >= 100 ? ['Fully received', 'done'] : [n ? 'Part received' : 'Approved, nothing yet', String(p.needed_by).slice(0, 10) < today ? 'attention' : 'info'];
  };
  const rows = all.filter(pick).map((p) => ({
    id: p.doc_no, by: p.raised_by_name, raised: D(p.indent_date || p.created_at), _s_raised: String(p.indent_date || p.created_at).slice(0, 10),
    need: D(p.needed_by), needSub: p.status === 'APPROVED' && got(p) < 100 && String(p.needed_by).slice(0, 10) < today ? `${days(p.needed_by, today)} days late` : '',
    _s_need: String(p.needed_by).slice(0, 10),
    rcv: [got(p), `${num(p.got_qty)} of ${num(p.asked_qty)} received`], st1: st(p), _key: p.id,
    onClick: () => nav(`/indents/${p.id}`),
  }));
  return (
    <Frame inline={inline} title={`PRNs: ${site.name}`} onClose={onClose}
      sub={plan ? 'Where each PRN stands: needed by, and how much has arrived. Click one to open it.' : 'Every PRN raised for this site. Click one to open it.'}>
      <div className="fchips" role="group" aria-label="Show">
        {kinds.map(([k, l, fn]) => (
          <button key={k} type="button" className="fchip" aria-pressed={f === k} onClick={() => setF(k)}>{l} <span className="n">{all.filter(fn).length}</span></button>
        ))}
      </div>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the PRNs" /> : (
        <div className="card">
          <DataTable minw={640} empty="No PRNs here." rows={rows} cols={[
            { k: 'id', label: 'PRN', kind: 'code', sub: 'by' }, { k: 'raised', label: 'Raised' },
            { k: 'need', label: 'Needed by', sub: 'needSub' }, { k: 'rcv', label: 'Received', kind: 'bar' },
            { k: 'st1', label: 'Status', kind: 'tag' }]} />
        </div>
      )}
    </Frame>
  );
}

/** Every change to the BOQ after it was approved, before → after. */
function AmendmentsSheet({ site, boqId, onClose, inline }) {
  const r = useApi(boqId ? `/boq/${boqId}/amendments` : null, [boqId]);
  const list = r.data || [];
  return (
    <Frame inline={inline} title={`Amendments: ${site.name}`} sub="Every change to the BOQ after it was approved, before and after" onClose={onClose}>
      {!boqId ? <Card><Empty title="No BOQ yet">Amendments start once the BOQ is approved.</Empty></Card>
        : r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the amendments" />
          : !list.length ? <Card><Empty title="No amendments">The BOQ is as it was approved.</Empty></Card>
            : list.map((a) => (
              <Card key={a.id} title={a.reason} sub={`${a.by || '—'}, ${D(a.at, true)}`} flush>
                <DataTable minw={640} rows={a.lines.map((l, i) => ({
                  line: l.kind === 'WO_LINE' ? `Line ${l.sno}: ${l.description}` : `${l.itemCode} ${l.itemName}`,
                  from: l.from != null ? `${num(l.from)} ${l.uom || ''}` : '—', to: l.to != null ? `${num(l.to)} ${l.uom || ''}` : '—',
                  by: `+${num(l.qty)}`, _key: i,
                }))} cols={[{ k: 'line', label: 'Line' }, { k: 'from', label: 'Before', al: 'r' }, { k: 'to', label: 'After', al: 'r' }, { k: 'by', label: 'Change', al: 'r' }]} />
              </Card>
            ))}
    </Frame>
  );
}

/** Everything that happened on this site, newest first. Read-only. */
function ActivitySheet({ site, onClose, inline }) {
  const r = useApi(`/sites/${site.id}/log`, [site.id]);
  const rows = (r.data || []).map((l) => ({
    at: D(l.at), _s_at: String(l.at), area: [l.area, AREA_TONE[l.area] || 'neutral'], doc: l.doc || '—', what: l.what,
    note: l.note ? `“${l.note}”` : '', by: l.by || 'System', _key: l.id,
  }));
  return (
    <Frame inline={inline} title={`Activity log: ${site.name}`} sub="Everything that happened on this site, newest first. Read-only." onClose={onClose}>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the log" /> : (
        <div className="card">
          <DataTable filters={['area']} minw={760} empty="Nothing has happened on this site yet." rows={rows} cols={[
            { k: 'at', label: 'When' }, { k: 'area', label: 'Area', kind: 'tag' }, { k: 'doc', label: 'Document', kind: 'code' },
            { k: 'what', label: 'What happened', sub: 'note' }, { k: 'by', label: 'By' }]} />
        </div>
      )}
    </Frame>
  );
}

/** Change the team: anyone, by Planning; the reason goes into the site's history. */
function TeamModal({ site, plan, onClose, onSaved }) {
  const toast = useToast();
  const { users } = useApp();
  const was = {
    gmUserId: String(site.gm?.id || ''), pmUserId: String(site.pm?.id || ''),
    headUserId: String(site.head?.id || ''), keeperUserId: String(site.keeper?.id || ''),
    team: site.team.map((u) => u.id),
  };
  const [f, setF] = useState({ ...was, why: '' });
  const [busy, setBusy] = useState(false);
  const of = (...d) => users.filter((u) => d.includes(u.department));
  const siteUsers = of('Site');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const changed = ['gmUserId', 'pmUserId', 'headUserId', 'keeperUserId'].filter((k) => f[k] !== was[k]);
  const teamChanged = [...f.team].sort().join() !== [...was.team].sort().join();
  const save = async () => {
    setBusy(true);
    try {
      const body = { reason: f.why.trim() };
      changed.forEach((k) => { body[k] = Number(f[k]); });
      if (teamChanged) body.team = f.team;
      await api.patch(`/sites/${site.id}`, body);
      toast('The team is changed.', 'ok');
      onSaved();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  const sel = (k, list, blank) => (
    <select className="inp" value={f[k]} onChange={set(k)} disabled={k === 'gmUserId' && !plan}>
      {blank && !was[k] ? <option value="">{blank}</option> : null}
      {list.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
    </select>
  );
  return (
    <Modal title="Change the team" onClose={onClose}
      sub={plan ? 'Planning can change anyone. The reason goes into the site’s history.' : 'As the GM you can change the engineer, PM, keeper and team. Only Planning can change the GM.'}
      footer={<>
        <span className="sp" />
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn kind="pri" disabled={busy || (!changed.length && !teamChanged) || f.why.trim().length < 4} onClick={save}>Save the change</Btn>
      </>}>
      <div className="form">
        <Field label="General manager" hint={plan ? '' : 'Only Planning can change this'}>{sel('gmUserId', of('General Manager', 'Management'))}</Field>
        <Field label="Project manager">{sel('pmUserId', of('Project Manager'), 'No PM')}</Field>
        <Field label="Project engineer">{sel('headUserId', siteUsers, 'Not named')}</Field>
        <Field label="Site store keeper">{sel('keeperUserId', siteUsers, 'Not named')}</Field>
      </div>
      <div style={{ margin: '12px 0' }}>
        <span className="lbl">Site team</span>
        <div className="gap" style={{ marginTop: '6px', gap: '6px' }}>
          {siteUsers.map((u) => {
            const on = f.team.includes(u.id);
            return (
              <button key={u.id} type="button" className="btn toggle" aria-pressed={on ? 'true' : 'false'}
                onClick={() => setF({ ...f, team: on ? f.team.filter((t) => t !== u.id) : f.team.concat([u.id]) })}>{u.name}</button>
            );
          })}
        </div>
      </div>
      <Field label="Reason for the change" hint="Required. It goes into the site’s history.">
        <textarea className="inp" rows={2} value={f.why} onChange={(e) => setF({ ...f, why: e.target.value })} />
      </Field>
    </Modal>
  );
}

function WorkOrderLines({ siteId, onChanged }) {
  const { data: wo, error, loading, reload } = useApi(`/work-orders/site/${siteId}`, [siteId]);
  const toast = useToast();
  const ask = useDialog();
  const [editing, setEditing] = useState(null);
  const mayEdit = canWrite('/work-orders/lines/0') && !!wo?.editable;

  const saved = () => { setEditing(null); reload(); onChanged?.(); };
  const remove = async (l) => {
    const ok = await ask({
      title: `Delete line ${l.sno}?`,
      consequence: 'It comes off the work order, and anything prepared under it on the BOQ goes with it. This cannot be undone.',
      confirm: 'Delete the line', tone: 'bad',
    });
    if (ok === null) return;
    try {
      await api.del(`/work-orders/lines/${l.id}`);
      toast(`Line ${l.sno} deleted`, 'ok');
      saved();
    } catch (e) { toast(e.message, 'bad'); }
  };

  return (
    <OldCard>
      <header>
        <h3>Work order {wo ? (wo.clientWoNo || wo.docNo) : ''}</h3>
        <div className="sp" />
        <p>{mayEdit ? 'Add, edit or delete a line until the BOQ goes for approval.' : "The client's document."}</p>
        {mayEdit && wo && (
          <button className="btn sm" onClick={() => setEditing({ adding: true, sno: (wo.lines.at(-1)?.sno || 0) + 1, description: '', uom: wo.lines.at(-1)?.uom || '', qty: '', supply_rate: '', inst_rate: '' })}>
            <Icon name="plus" size={14} /> Add a line
          </button>
        )}
      </header>
      {wo && !wo.editable && wo.lockedBecause && canWrite('/work-orders/lines/0') && (
        <div className="pad" style={{ paddingBottom: 0 }}><div className="banner">{wo.lockedBecause}.</div></div>
      )}
      {error && <div className="pad"><ErrorNote error={error} /></div>}
      {loading && !wo ? <Loading what="the work order" /> : wo && (
        <div className="tw">
          <table style={{ minWidth: 880 }}>
            <thead>
              <tr>
                <th style={{ width: 60 }}>Sl no</th><th>Description</th><th style={{ width: 70 }}>Unit</th>
                <th className="rt">Qty</th><th className="rt">Supply rate</th><th className="rt">Inst. rate</th>
                <th className="rt">Amount</th>
                {mayEdit && <th style={{ width: 92 }} />}
              </tr>
            </thead>
            <tbody>
              {wo.lines.map((l) => (
                <tr key={l.id}>
                  <td className="mono">{l.sno}</td>
                  <td>{l.description}</td>
                  <td style={{ color: 'var(--muted)' }}>{l.uom}</td>
                  <td className="rt mono">{qtyRa(l.qty)}</td>
                  <td className="rt mono">{money(l.supply_rate)}</td>
                  <td className="rt mono">{money(l.inst_rate)}</td>
                  <td className="rt mono" style={{ fontWeight: 600 }}>{Number(l.qty) === 0 ? 'RA' : money(l.line_total)}</td>
                  {mayEdit && (
                    <td className="rt" style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn sm ghost" aria-label={`Edit line ${l.sno}`} title="Edit this line"
                        onClick={() => setEditing(l)}><Icon name="edit" size={14} /></button>
                      <button className="btn sm ghost" aria-label={`Delete line ${l.sno}`}
                        title={l.deleteBlocked || 'Delete this line'} disabled={!!l.deleteBlocked}
                        onClick={() => remove(l)}><Icon name="x" size={14} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 24, padding: '12px 20px', borderTop: '1px solid var(--line)', fontSize: 13.5, flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--muted)' }}>Supply <Code style={{ color: 'var(--ink)' }}>{money(wo.supplyValue)}</Code></span>
            <span style={{ color: 'var(--muted)' }}>Installation <Code style={{ color: 'var(--ink)' }}>{money(wo.instValue)}</Code></span>
            <span>Total <Code as="b">{money(wo.value)}</Code></span>
          </div>
        </div>
      )}
      {editing && <EditWoLine line={editing} woId={wo?.id} onClose={() => setEditing(null)} onSaved={saved} />}
    </OldCard>
  );
}

/** One work order line, corrected in place. Rates are per unit; qty 0 is RA. */
function EditWoLine({ line, woId, onClose, onSaved }) {
  const toast = useToast();
  const adding = !!line.adding;
  const [f, setF] = useState(adding
    ? { description: '', uom: line.uom || '', qty: '', supplyRate: '', instRate: '' }
    : {
      description: line.description, uom: line.uom, qty: String(Number(line.qty)),
      supplyRate: String(Number(line.supply_rate)), instRate: String(Number(line.inst_rate)),
    });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const num = (v) => (v.trim() === '' ? NaN : Number(v));
  const ready = f.description.trim().length >= 2 && f.uom.trim()
    && num(f.qty) >= 0 && num(f.supplyRate) >= 0 && num(f.instRate) >= 0
    && (num(f.supplyRate) > 0 || num(f.instRate) > 0);

  const save = async () => {
    setBusy(true);
    try {
      const body = {
        description: f.description.trim(), uom: f.uom.trim(), qty: num(f.qty),
        supplyRate: num(f.supplyRate), instRate: num(f.instRate),
      };
      if (adding) {
        const r = await api.post(`/work-orders/${woId}/lines`, body);
        toast(`Line ${r.sno} added`, 'ok');
      } else {
        await api.put(`/work-orders/lines/${line.id}`, body);
        toast(`Line ${line.sno} updated`, 'ok');
      }
      onSaved();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };

  return (
    <Modal title={adding ? `Add line ${line.sno}` : `Edit line ${line.sno}`}
      sub={adding ? 'It goes at the end of the work order. Prepare it on the BOQ next.'
        : line.prnCount ? `${plural(line.prnCount, 'PRN')} raised against this line` : 'No PRN raised against this line yet'}
      onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Go back</button>
        <button className="btn pri" disabled={!ready || busy} onClick={save}>{busy ? 'Saving…' : adding ? 'Add the line' : 'Save line'}</button>
      </>}>
      <Field label="Description">
        <textarea className="inp" rows={3} value={f.description} onChange={set('description')} />
      </Field>
      <div className="row2">
        <Field label="Unit"><input className="inp" value={f.uom} onChange={set('uom')} maxLength={12} /></Field>
        <Field label="Quantity" hint="0 means RA: a rate agreed, no quantity">
          <input className="inp" type="number" min="0" step="any" value={f.qty} onChange={set('qty')} />
        </Field>
        <Field label="Supply rate">
          <input className="inp" type="number" min="0" step="any" value={f.supplyRate} onChange={set('supplyRate')} />
        </Field>
        <Field label="Installation rate">
          <input className="inp" type="number" min="0" step="any" value={f.instRate} onChange={set('instRate')} />
        </Field>
      </div>
      {Number(line.qty) !== num(f.qty) && (
        <Banner kind="info">A new quantity carries into the BOQ quantities under this line.</Banner>
      )}
    </Modal>
  );
}

/**
 * Changing a site after it is set up. The client, branch and work
 * order cannot change here; everything that can is on this form, and
 * a reason is asked for, which goes into the site's audit trail.
 */
