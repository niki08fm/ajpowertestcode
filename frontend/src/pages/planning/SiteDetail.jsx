import { useEffect, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api, money, qtyRa, canWrite, plural } from '../../api';
import {
  useApi, Card as OldCard, Loading, ErrorNote, Code, Modal, Field, useToast, useDialog, Clamp } from '../../components/ui';
import { Btn, Card, Banner, Chips, Empty, Stats } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { BoqSheet } from './BoqList';
import { personName } from '../../components/ListCard';
import { BoqHistory } from './BoqAmend';
import { AmendBoqPage, AmendDialog } from './WoAmend';
import { prepareBoq } from './board';
import { DocMenu } from '../store/common';
import { woDocsFor, seesContract } from '../../lib/planDocs';
import { M, D, days, pct, todayIso, num } from '../../lib/fmt';
import { statusTone } from '../../vocab';
import { WoTab, TeamTab, HistoryTab } from './SiteTabs';
import { docOrigin, originLabel } from '../../lib/docNav';
import { Ring, Rings, Legend, CH, CH_MUTED } from '../../components/Charts';
import '../../storeDash.css';

const STAGE = {
  NOWO: ['No work order', 'attention'], NOBOQ: ['BOQ not started', 'attention'],
  DRAFT: ['Draft', 'neutral'], RETURNED: ['Sent back', 'stopped'],
  LOCKED: ['Live', 'done'], AMEND: ['Amendment due', 'attention'],
};
const AREA_TONE = { Site: 'neutral', BOQ: 'info', PRN: 'attention', Delivery: 'done', Expense: 'neutral', Transfer: 'info', Billing: 'done' };

/**
 * One site (design/prototype: Site). Where it stands as a tag, the
 * buttons for its documents, the material flow from the BOQ estimate to
 * the bill (or, before the BOQ is locked, the setting-up steps
 * and what to do next), the PRNs, amendments, BOQ change log and
 * activity log one click away, and the site's details.
 */

export default function SiteDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { user, board } = useApp();
  const { data: site, error, reload } = useApi(`/sites/${id}`, [id]);
  const ov = useApi(`/sites/${id}/overview`, [id]);
  const wol = useApi(`/work-orders/site/${id}`, [id]);
  const [sheet, setSheet] = useState(null);   // wo | boq | amendSheet | prn | amend | boqlog | log
  const [team, setTeam] = useState(false);
  const [tab, setTab] = useState('overview');
  const [qs, setQs] = useSearchParams();
  const boqPage = qs.get('boq') === '1';
  const amendBoq = qs.get('amendboq') === '1';
  const woPage = qs.get('wo') === '1';
  const [amending, setAmending] = useState(false);
  const [amView, setAmView] = useState(null);
  const boqIdNow = ov.data?.boq?.id;
  const ams = useApi(boqIdNow ? `/boq/${boqIdNow}/amendments` : null, [boqIdNow]);
  /* the BOQ and the work order open over the whole window; Back, Close, Lock BOQ go to the page
     they were opened from; an amendment goes back to the work order (prototype, 27 Dec 2026) */
  const go = (params, opts) => setQs(new URLSearchParams(params), opts);
  const origin = () => docOrigin(`/sites/${id}`);
  const setBoqPage = (on) => { if (on) go({ boq: '1' }); else nav(origin()); };
  const openWo = () => { setAmending(false); go({ wo: '1' }); };
  const startAmend = () => { setAmending(true); go({ wo: '1', am: '1' }); };
  const toItems = () => go({ amendboq: '1' });
  useEffect(() => { if (qs.get('amend') === '1') { setAmending(true); go({ wo: '1', am: '1' }, { replace: true }); } }, [qs]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = user.department === 'Planning';
  const refresh = () => { reload(); ov.reload(); wol.reload(); ams.reload?.(); };

  if (error || ov.error) return <div className="page-body"><ErrorNote error={error || ov.error} onRetry={refresh} /></div>;
  if (!site || !ov.data) return <div className="page-body"><Loading what="the site" /></div>;
  const o = ov.data; const x = site; const b = o.boq; const wo = x.workOrder;
  const canTeam = plan || (user.department === 'General Manager' && x.gm?.id === user.id);
  const status = b?.status;
  const open = (k) => (k === 'boq' ? setBoqPage(true) : setSheet(k));
  const prepare = async () => { try { await prepareBoq(x, nav); } catch (e) { toast(e.message, 'bad'); } };
  const finish = () => (b ? setBoqPage(true) : prepare());
  const m = (v) => (o.seesMoney ? M(v) : '');
  const total = x.targetCompletion && x.startDate ? Math.max(1, days(x.startDate, x.targetCompletion)) : 0;
  const today = todayIso();
  const gone = total ? Math.max(0, Math.min(total, days(x.startDate, today))) : 0;

  const live = o.stage === 'LOCKED' || o.stage === 'AMEND';
  const ready = b ? b.prepared : 0; const n = wo ? wo.lineCount : 0;
  const back = o.approval?.returned;
  const next = !wo ? (o.draft ? 'Finish the work order. The draft is waiting.' : 'Enter the client’s work order: type it, or fill the Excel template and upload it.')
    : !b ? 'Prepare the BOQ: items, item qty and the estimate for each line.'
      : o.stage === 'DRAFT' ? (n - ready > 0 ? `Finish the BOQ: ${n - ready} of ${n} lines still need items or an estimate. Then lock it.` : 'Every line is prepared. Lock the BOQ and the site can raise PRNs.')
        : 'Fix what was asked and lock the BOQ.';

  const startsIn = x.startDate && String(x.startDate).slice(0, 10) > today ? days(today, x.startDate) : 0;
  const facts = [
    o.seesMoney && wo ? { label: 'Contract value', value: M(o.money.contract), sub: plural(n, 'work-order line'), icon: 'rupee' } : null,
    total ? { label: 'Time', value: startsIn ? `In ${startsIn} days` : `Day ${gone} of ${total}`, sub: `${D(x.startDate)} to ${D(x.targetCompletion, true)}`, icon: 'calendar' } : null,
    { label: 'BOQ', value: wo ? `${ready} of ${n} lines` : 'No work order', sub: b?.docNo || STAGE[o.stage][0], icon: 'boq' },
    { label: 'Site engineer', value: x.head ? x.head.name : 'Not named', sub: x.keeper ? `keeper ${x.keeper.name}` : 'no keeper named', icon: 'helmet' },
  ].filter(Boolean).map((f) => ({ ...f, tone: 'plain' }));

  const more = [
    canTeam ? ['Change the team', () => setTeam(true)] : null,
    plan && wo && (live || wol.data?.editable) ? ['Amend the work order', startAmend] : null,
    ...(wo ? woDocsFor(x.id, seesContract(user.department), toast).map(([l, f]) => [`Download ${l.replace(' · ', ' ')}`, f]) : []),
  ].filter(Boolean);

  const history = [
    ['prn', 'clip', 'PRNs', o.counts.prns, 'Every PRN the site raised, with how much has arrived'],
    ['amend', 'list', 'Amendments', o.counts.amendments, 'Every change to the BOQ after it was locked'],
    ['boqlog', 'grid', 'BOQ change log', o.counts.boqChanges, 'Who changed the BOQ, and when'],
    ['log', 'clock', 'Activity log', null, 'Everything that happened on this site'],
  ];
  const TABS = [['overview', 'Overview'], ...(wo ? [['wo', 'Work order', n]] : []), ['details', 'Team'], ['history', 'History', (o.counts.prns || 0) + (o.counts.amendments || 0) + (o.counts.boqChanges || 0) || null]];

  const docSub = `${x.name}${x.client?.name ? ` · ${x.client.name}` : ''}`;
  const woNo = wo ? wo.clientWoNo || wo.docNo : '';
  if (amendBoq && b) {
    return <AmendBoqPage boqId={b.id} frame={{ backLabel: woNo || 'Work order', sub: docSub }} onBack={startAmend}
      onSent={() => { refresh(); openWo(); }} />;
  }
  if (boqPage && b) {
    return (
      <>
        <BoqSheet page backLabel={originLabel(origin(), x.name)} boqId={b.id} onClose={() => { refresh(); nav(origin()); }}
          onLocked={() => { refresh(); nav(origin()); }}
          onHistory={() => setSheet('boqlog')} onAmend={startAmend} />
        {sheet === 'boqlog' && <BoqHistory boqId={b.id} onClose={() => setSheet(null)} />}
      </>
    );
  }
  if (woPage && wo) {
    return (
      <>
        <WoTab site={x} w={wol.data} money={o.seesMoney} canAmend={plan && live} canEdit={plan && !!wol.data?.editable}
          back={() => nav(origin())} backLabel={originLabel(origin(), x.name)}
          onAmend={startAmend} amending={qs.get('am') === '1'} boqId={b?.id} boqNo={x.boq?.docNo || b?.docNo || b?.doc_no} amendments={ams.data || []} lockedWhy={wol.data?.lockedBecause}
          onToBoq={() => { setAmending(false); refresh(); go({ boq: '1' }); }}
          onAmendStop={openWo} onItems={toItems} onSent={() => { refresh(); openWo(); }} onAmView={(aid, k) => setAmView({ id: aid, n: k })}
          docs={<span className="ib-more"><DocMenu kind="" label="" icon="download" items={woDocsFor(x.id, seesContract(user.department), toast)} /></span>} />
        {amView ? <AmendDialog amId={amView.id} n={amView.n} woNo={woNo} siteName={x.name} money={o.seesMoney} onClose={() => setAmView(null)} onOpenBoq={b ? () => { setAmView(null); go({ boq: '1' }); } : null} /> : null}
      </>
    );
  }
  return (
    <>
      <PageHead back={{ to: '/sites', label: 'Sites' }} title={x.name}
        badge={<span className={`tag ${statusTone(STAGE[o.stage][0], STAGE[o.stage][1])} h1-tag`}>{o.stage === 'DRAFT' ? `Draft · ${ready} of ${n}` : o.stage === 'AMEND' ? `Amendment due · ${Number(b?.worstOverPct || 0) > 999 ? `${b?.overLines || 0} lines` : `${Number(b?.worstOverPct || 0).toFixed(1)}% over`}` : STAGE[o.stage][0]}</span>}
        sub={`${x.client?.name || 'No client'} · ${x.branch.name}${wo ? ` · ${wo.docNo}` : ''}`}
        actions={<>
          {wo && b ? <Btn kind="sec" icon="list" onClick={() => open('boq')}>Open BOQ</Btn> : null}
          {plan && !wo ? <Btn kind="pri" onClick={() => nav(`/sites/new?site=${x.id}`)}>{o.draft ? 'Continue the work order' : 'Enter the work order'}</Btn> : null}
          {plan && wo && (!b || ['DRAFT', 'RETURNED'].includes(o.stage)) ? <Btn kind="pri" onClick={finish}>{!b ? 'Prepare the BOQ' : o.stage === 'RETURNED' ? 'Fix and lock' : n - ready > 0 ? 'Finish the BOQ' : 'Lock the BOQ'}</Btn> : null}
          {plan && o.stage === 'AMEND' && !amending ? <Btn kind="pri" onClick={startAmend}>Amend work order</Btn> : null}
          {more.length ? <span className="ib-more"><DocMenu kind="" label="" icon="dots" items={more} /></span> : null}
        </>} />
      <div className="page-body">
        <div className="ph-tabrow"><div className="sh2-tabs" role="tablist" aria-label="This site">
          {TABS.map(([k, l, c]) => (k === 'wo'
            ? <button key={k} type="button" className="tab-go" onClick={openWo} title="Opens the work order over the whole window">{l}{c ? <em>{c}</em> : null}<Icon name="arrowRight" size={13} /></button>
            : <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{c ? <em>{c}</em> : null}</button>
          ))}
        </div></div>

        {tab === 'overview' && <SiteOverview x={x} o={o} w={wol.data} n={n} ready={ready} next={next} back={back} total={total} gone={gone} startsIn={startsIn} onSeeAll={openWo} />}


        {tab === 'details' && <TeamTab site={x} o={o} board={board} canTeam={canTeam} canEdit={plan} onTeam={() => setTeam(true)} onSaved={refresh} />}

        {tab === 'history' && <HistoryTab site={x} counts={o.counts} onOpen={open} amendments={ams.data || []} onAmView={(aid, k) => setAmView({ id: aid, n: k })} />}
      </div>

      {sheet === 'wo' && (
        <Modal full title={`Work order · ${x.name}`} sub={`${wo.clientWoNo || wo.docNo} · the client’s lines`} onClose={() => setSheet(null)}
          footer={<><DocMenu kind="" label="Download" items={woDocsFor(x.id, seesContract(user.department), toast)} /><span className="sp" /><Btn onClick={() => setSheet(null)}>Close</Btn></>}>
          <WorkOrderLines siteId={x.id} onChanged={refresh} />
        </Modal>
      )}
      {amView ? <AmendDialog amId={amView.id} n={amView.n} woNo={wo?.clientWoNo || wo?.docNo} siteName={x.name} money={o.seesMoney} onClose={() => setAmView(null)} onOpenBoq={b ? () => { setAmView(null); open('boq'); } : null} /> : null}
      {sheet === 'boqlog' && b && <BoqHistory boqId={b.id} onClose={() => setSheet(null)} />}
      {sheet === 'boqlog' && !b && (
        <Modal title={`BOQ change log · ${x.name}`} onClose={() => setSheet(null)}><Empty title="No BOQ yet">The log starts when the BOQ is prepared.</Empty></Modal>
      )}
      {sheet === 'prn' && <PrnsSheet site={x} plan={plan} onClose={() => setSheet(null)} />}
      {sheet === 'amend' && <AmendmentsSheet site={x} boqId={b?.id} onClose={() => setSheet(null)} />}
      {sheet === 'log' && <ActivitySheet site={x} onClose={() => setSheet(null)} />}
      {team && <TeamModal site={x} plan={plan} onClose={() => setTeam(false)} onSaved={() => { setTeam(false); refresh(); }} />}
    </>
  );
}

/** Every PRN raised for the site, open ones first; a click opens it. */
/* The site overview (Planning prototype, 25 Dec 2026): three rings on top (contract value,
   billing, time), the road to live with what comes next, every department as a ring and a row,
   and the work order's biggest lines as a donut beside the team. Each fact shows once. */
const DCOL = { Planning: CH[0], Procurement: CH[1], Store: CH[2], Site: CH[4], Billing: CH[3] };
function SiteOverview({ x, o, w, n, ready, next, back, total, gone, startsIn, onSeeAll }) {
  const nav = useNavigate();
  const wo = x.workOrder; const live = o.stage === 'LOCKED' || o.stage === 'AMEND';
  const dp = o.dept || {}; const money = o.seesMoney;
  const contract = Number(o.money.contract) || 0; const billed = Number(o.money.billed) || 0;
  const stepIdx = !wo ? 0 : ['NOBOQ', 'DRAFT', 'RETURNED'].includes(o.stage) ? 1 : 2;
  const done = o.stage === 'LOCKED';
  const steps = [
    ['Work order', wo ? 'Loaded' : o.draft ? 'Draft kept' : 'Not loaded'],
    ['BOQ', wo ? `${n ? Math.round((ready / n) * 100) : 0}% prepared` : 'Not started'],
    ['Ready', done ? 'Live' : o.stage === 'AMEND' ? 'Amendment due' : ''],
  ];
  const bad = o.stage === 'RETURNED' || o.stage === 'AMEND';
  const depts = [
    { n: 'Planning', p: live ? 100 : n ? Math.round((ready / n) * 80) : 0,
      note: o.stage === 'AMEND' ? 'Amendment due on the lines past the estimate' : live ? 'Done. PRNs are measured against the BOQ.' : next.split('.')[0],
      f: [['Work order', wo ? 'loaded' : 'not loaded'], ['BOQ', wo ? `${n ? Math.round((ready / n) * 100) : 0}% prepared` : 'not started'], ['Locked', live ? 'yes' : 'not yet']] },
    { n: 'Procurement', p: dp.arranged || 0, wait: !live, note: live ? (o.counts.prns ? `${dp.arranged || 0}% of what the site asked for is bought or found` : 'Waits for the site’s first PRN.') : 'Starts after the BOQ is locked.',
      f: [['Arranged', `${dp.arranged || 0}%`], ['To decide', dp.toDecide > 0 ? 'some' : 'none']] },
    { n: 'Store', p: dp.sent || 0, wait: !live, note: live ? (dp.sent ? `${dp.sent}% of what was asked is sent` : 'Nothing sent yet.') : 'Waits for material to send.',
      f: [['Sent', `${dp.sent || 0}%`], ['On the road', dp.inTransit > 0 ? 'some' : 'none']] },
    { n: 'Site', p: o.pct.rx, wait: !live, note: live ? (o.pct.rx ? `${o.pct.consumed}% of what came is used` : 'Nothing received yet.') : 'Waits for the first delivery.',
      f: [['Received', `${o.pct.rx}%`], ['Used', `${o.pct.consumed}%`], ['Asked for', `${o.pct.ind}%`]] },
    { n: 'Billing', p: o.pct.billed, wait: !live, note: live ? (dp.bills ? `${o.pct.billed}% of what was asked is billed` : 'No RA bill yet.') : 'Waits for work done at site.',
      f: [['Billed', `${contract ? Math.round((billed / contract) * 100) : o.pct.billed}%`], ['Of the asked', `${o.pct.billed}%`]] },
  ];
  const overall = Math.round(depts.reduce((a, d) => a + (d.wait ? 0 : d.p), 0) / depts.length);
  const lines = (w?.lines || []).map((l) => ({ n: l.description, v: Number(l.line_total) || 0 })).sort((a, b) => b.v - a.v);
  const top = lines.slice(0, 4); const rest = lines.slice(4).reduce((a, l) => a + l.v, 0);
  const parts = top.map((l, i) => ({ name: l.n, v: l.v, color: CH[i] }));
  if (rest) parts.push({ name: 'All other lines', v: rest, color: CH[4] });
  const allV = lines.reduce((a, l) => a + l.v, 0) || 1; const sh = (v) => `${Math.round((v / allV) * 100)}%`;
  const supV = Number(w?.supplyValue) || contract; const insV = Number(w?.instValue) || 0; const si = supV + insV || 1;
  const gonePct = total ? Math.round((gone / total) * 100) : 0;
  const billPct = contract ? Math.round((billed / contract) * 100) : o.pct.billed;
  return <>
    <div className="so-top">
      {money ? (
        <section className="sh2-panel"><header><div><h3>Contract value</h3></div></header><div className="so-rb">
          {wo ? <Ring parts={[{ name: 'Supply', v: supV, color: CH[0] }, { name: 'Installation', v: insV, color: CH[2] }]} big={`${Math.round((supV / si) * 100)}%`} small="supply" />
            : <Ring parts={[]} big="—" small="no work order" />}
          <Legend rows={[{ color: CH[0], name: 'Supply', value: wo ? `${Math.round((supV / si) * 100)}%` : '—' }, { color: CH[2], name: 'Installation', value: wo ? `${Math.round((insV / si) * 100)}%` : '—' }]} />
        </div></section>) : null}
      <section className="sh2-panel"><header><div><h3>Billing</h3></div></header><div className="so-rb">
        <Ring parts={[{ name: 'Billed', v: money ? billed : o.pct.billed, color: CH[1] }, { name: 'Not billed', v: money ? Math.max(0, contract - billed) : 100 - o.pct.billed, color: CH_MUTED }]} big={`${billPct}%`} small="billed" />
        <Legend rows={[{ color: CH[1], name: 'Billed', value: `${billPct}%` }, { color: 'oklch(0.85 0.02 240)', name: 'Not billed', value: `${100 - billPct}%` }]} />
      </div></section>
      <section className="sh2-panel"><header><div><h3>Time</h3></div></header><div className="so-rb">
        <Ring parts={total ? [{ name: 'Gone', v: gone, color: CH[4] }, { name: 'Left', v: Math.max(0, total - gone), color: CH_MUTED }] : []} big={total ? `${gonePct}%` : '—'} small={startsIn ? 'not started' : 'time gone'} />
        <Legend rows={[{ color: CH[4], name: 'Time gone', value: total ? `${gonePct}%` : '—' }, { color: 'oklch(0.85 0.02 240)', name: 'Time left', value: total ? `${100 - gonePct}%` : '—' }, { color: 'transparent', name: 'Target date', value: x.targetCompletion ? D(x.targetCompletion, true) : '—' }]} />
      </div></section>
    </div>
    <section className="sh2-panel"><header><div><h3>Road to live</h3></div></header>
      <ol className="so-step">{steps.map(([t, sub], i) => {
        const cls = i < stepIdx || done ? 'dn' : i === stepIdx ? (bad ? 'bad' : 'cur') : '';
        return <li key={t} className={cls}><span className="dot">{cls === 'dn' ? <Icon name="check" size={13} /> : cls === 'bad' ? '!' : i + 1}</span><b>{t}</b><small>{sub}</small></li>;
      })}</ol>
      {!done ? <div className={`so-next${bad ? ' warn' : ''}`}><b>Next</b><span>{next}{back && back.note && o.stage === 'RETURNED' ? ` “${back.note}”` : ''}</span></div> : null}
    </section>
    <section className="sh2-panel"><header><div><h3>Progress by department</h3></div></header>
      <div className="so-dring"><Rings list={depts.map((d) => ({ name: d.n, p: d.wait ? 0 : d.p, color: DCOL[d.n] }))} big={`${overall}%`} small="overall" />
        <div className="so-drows">{depts.map((d) => (
          <div key={d.n} className={`so-drow${d.wait ? ' wait' : ''}`}><i style={{ background: DCOL[d.n] }} />
            <div className="dn"><b>{d.n}</b><small>{d.note}</small></div>
            <div className="df">{d.wait ? null : d.f.map(([l, v]) => <span key={l}><small>{l}</small>{v}</span>)}</div>
            <span className="dp">{d.wait ? '—' : `${d.p}%`}</span>
          </div>))}</div>
      </div>
    </section>
    <div className="so-two">
      {money && wo ? (
        <section className="sh2-panel so-wo"><header><div><h3>Work order</h3></div>{onSeeAll ? <Btn kind="sec" onClick={onSeeAll}>Open full page</Btn> : null}</header>
          {lines.length ? <div className="so-rb"><Ring parts={parts} big={sh(top[0]?.v || 0)} small="biggest line" size={170} w={20} />
            <Legend rows={parts.map((p) => ({ color: p.color, name: p.name, value: sh(p.v) }))} /></div> : <Loading what="the work order" />}
        </section>) : null}
      <section className="sh2-panel"><header><div><h3>Site team</h3></div></header>
        <div className="so-people">{[['General manager', x.gm], ['Project manager', x.pm], ['Project engineer', x.head], ['Site store keeper', x.keeper]].map(([r, u]) => (
          <div key={r}><span className="av">{u ? personName(u).split(' ').map((y) => y[0]).slice(0, 2).join('').toUpperCase() : '—'}</span><div title={u?.name || ''}><b>{u ? personName(u) : /manager$/.test(r) ? 'None' : 'Not named'}</b><small>{r}</small></div></div>))}</div>
      </section>
    </div>
    {!wo && x ? <div><button type="button" className="btn pri" onClick={() => nav(`/sites/new?site=${x.id}`)}>{o.draft ? 'Continue the work order' : 'Enter the work order'}</button></div> : null}
  </>;
}

function PrnsSheet({ site, plan, onClose }) {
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
    if (p.status === 'SUBMITTED') return [`With ${p.waiting_on === 'PM' ? p.pm_name || 'the PM' : p.waiting_on === 'GM' ? p.gm_name || 'the GM' : 'Management'}`, 'info'];
    if (p.status === 'RETURNED') return ['Sent back', 'stopped'];
    const n = got(p);
    const late = p.needed_by && String(p.needed_by).slice(0, 10) < today;
    return n >= 100 ? ['Fully received', 'done'] : [`${n ? 'Part received' : 'Approved · nothing yet'}${late ? ' · late' : ''}`, late ? 'stopped' : n ? 'attention' : 'neutral'];
  };
  const rows = all.filter(pick).map((p) => ({
    id: p.doc_no, by: p.raised_by_name, raised: D(p.indent_date || p.created_at), _s_raised: String(p.indent_date || p.created_at).slice(0, 10),
    need: D(p.needed_by), needSub: p.status === 'APPROVED' && got(p) < 100 && String(p.needed_by).slice(0, 10) < today ? `${days(p.needed_by, today)} days late` : '',
    _s_need: String(p.needed_by).slice(0, 10),
    rcv: [got(p), `${num(p.got_qty)} of ${num(p.asked_qty)} received`], st1: st(p), _key: p.id,
    onClick: () => nav(`/indents/${p.id}`),
  }));
  return (
    <Modal full title={`PRNs · ${site.name}`} onClose={onClose}
      sub={plan ? 'Where each PRN stands: needed by, and how much has arrived. Click one to open it.' : 'Every PRN raised for this site. Click one to open it.'}>
      <Chips items={kinds.map(([k, l, fn]) => ({ label: l, n: all.filter(fn).length, on: f === k, go: () => setF(k) }))} />
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the PRNs" /> : (
        <div className="card">
          <DataTable minw={640} empty="No PRNs here." rows={rows} cols={[
            { k: 'id', label: 'PRN', kind: 'code', sub: 'by' }, { k: 'raised', label: 'Raised' },
            { k: 'need', label: 'Needed by', sub: 'needSub' }, { k: 'rcv', label: 'Received', kind: 'bar' },
            { k: 'st1', label: 'Status', kind: 'tag' }]} />
        </div>
      )}
    </Modal>
  );
}

/** Every change to the BOQ after it was locked, before → after. */
function AmendmentsSheet({ site, boqId, onClose }) {
  const r = useApi(boqId ? `/boq/${boqId}/amendments` : null, [boqId]);
  const list = r.data || [];
  return (
    <Modal full title={`Work order amendments · ${site.name}`} sub="Every change to the work order and its BOQ after it was locked: quantities before → after, and new lines" onClose={onClose}>
      {!boqId ? <Empty title="No BOQ yet">Amendments start once the BOQ is locked.</Empty>
        : r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the amendments" />
          : !list.length ? <Card><Empty title="No amendments">The BOQ is as it was locked.</Empty></Card>
            : list.map((a) => (
              <Card key={a.id} title={`${a.docNo ? `${a.docNo} · ` : ''}${a.reason}`}
                sub={`${a.by || '—'} · ${D(a.at, true)} · ${a.status === 'APPROVED' ? 'approved' : a.status === 'RETURNED' ? 'sent back to Planning' : 'with its approvers'}`} flush>
                <DataTable minw={640} rows={a.lines.map((l, i) => ({
                  line: l.kind === 'WO_LINE' ? `Line ${l.sno} · ${l.description}` : `${l.itemCode} · ${l.itemName}`,
                  from: l.from != null ? `${num(l.from)} ${l.uom || ''}` : '—', to: l.to != null ? `${num(l.to)} ${l.uom || ''}` : '—',
                  by: `${Number(l.qty) > 0 ? '+' : '−'}${num(Math.abs(Number(l.qty)))}`, _key: i,
                })).concat((a.added || []).map((x, i) => ({ line: `${x.sno ? `Line ${x.sno}` : 'New line'} · ${x.description} (new, ${x.items} BOQ ${x.items === 1 ? 'item' : 'items'})`,
                  from: '—', to: `${num(x.qty)} ${x.uom}`, by: `+${num(x.qty)}`, _key: `n${i}` })))} cols={[{ k: 'line', label: 'Line', clamp: true }, { k: 'from', label: 'Before', al: 'r' }, { k: 'to', label: 'After', al: 'r' }, { k: 'by', label: 'Change', al: 'r' }]} />
              </Card>
            ))}
    </Modal>
  );
}

/** Everything that happened on this site, newest first. Read-only. */
function ActivitySheet({ site, onClose }) {
  const r = useApi(`/sites/${site.id}/log`, [site.id]);
  const rows = (r.data || []).map((l) => ({
    at: D(l.at), _s_at: String(l.at), area: [l.area, AREA_TONE[l.area] || 'neutral'], doc: l.doc || '—', what: l.what,
    note: l.note ? `“${l.note}”` : '', by: l.by || 'System', _key: l.id,
  }));
  return (
    <Modal full title={`Activity log · ${site.name}`} sub="Everything that happened on this site, newest first. Read-only." onClose={onClose}>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the log" /> : (
        <div className="card">
          <DataTable filters={['area']} minw={760} empty="Nothing has happened on this site yet." rows={rows} cols={[
            { k: 'at', label: 'When' }, { k: 'area', label: 'Area', kind: 'tag' }, { k: 'doc', label: 'Document', kind: 'code' },
            { k: 'what', label: 'What happened', sub: 'note' }, { k: 'by', label: 'By' }]} />
        </div>
      )}
    </Modal>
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
      changed.forEach((k) => { body[k] = f[k] ? Number(f[k]) : null; });
      if (teamChanged) body.team = f.team;
      await api.patch(`/sites/${site.id}`, body);
      toast('The team is changed.', 'ok');
      onSaved();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  const sel = (k, list, blank, always) => (
    <select className="inp" value={f[k]} onChange={set(k)} disabled={k === 'gmUserId' && !plan}>
      {blank && (always || !was[k]) ? <option value="">{blank}</option> : null}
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
        <Field label="General manager" hint={plan ? '' : 'Only Planning can change this'}>{sel('gmUserId', of('General Manager', 'Management'), 'None', true)}</Field>
        <Field label="Project manager">{sel('pmUserId', of('Project Manager'), 'None', true)}</Field>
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
      <Field label="Why the change (required — it goes into the site’s history)">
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
        <p>{mayEdit ? 'Add, edit or delete a line until the BOQ is locked.' : "The client's document."}</p>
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
                  <td className="clamp-td"><Clamp text={l.description} /></td>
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
