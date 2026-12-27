import { Fragment, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../App';
import { api } from '../api';
import { useApi, Loading, ErrorNote, useToast, Modal, Clamp } from '../components/ui';
import { Btn, Card, Banner, Tag, DocTop, Empty } from '../components/proto';
import DataTable from '../components/DataTable';
import { D, inr, num } from '../lib/fmt';

/**
 * RA bills, prepared by the site (28 Nov 2026).
 *
 *   /site/bills            the site: its RA bills, and Prepare the next one
 *   /rabills/site/:siteId  a new RA bill for a site (the site team or Billing)
 *   /rabills/:id           one RA bill: the sheet, each step's own quantity,
 *                          and its history; whoever has it changes, sends back
 *                          or approves it
 *
 * Received is what the material at the site makes in complete sets, shared
 * between the lines for the most billing (backend lib/lineFill.js). Bill now
 * starts at what is left to bill. The site sees quantities only.
 */
const E = 0.0005;
const q3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
const n0 = (v) => (v == null ? '—' : Math.abs(v) < E ? '—' : num(v));
const numOnly = (v) => String(v).replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
const STEP = { SITE: 'Site', BILLING: 'Billing', GM: 'GM', MGMT: 'Management' };
const WHERE = { SITE: ['With the site', 'neutral'], BILLING: ['With Billing', 'info'], GM: ['With the GM', 'info'], MGMT: ['With Management', 'info'], DONE: ['Raised', 'done'], CANCELLED: ['Cancelled', 'neutral'] };
const BACK_TO = { BILLING: 'the site', GM: 'Billing', MGMT: 'the GM' };
const NEXT = { SITE: 'Send to Billing', BILLING: 'Approve · send to the GM', GM: 'Approve · send to Management', MGMT: 'Approve · raise the bill' };
const when = (at) => { const d = new Date(at); return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`; };

/* ------------------------------------------------------------------ the site's list */
export function SiteBills() {
  const { siteId } = useApp();
  const nav = useNavigate();
  const r = useApi('/rabills');
  const [view, setView] = useState(null);
  const head = (act) => <PageHead title="RA bills" sub="Prepare the next running-account bill line by line and send it to Billing." actions={act} />;
  if (r.error) return <>{head()}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head()}<div className="page-body"><Loading what="the bills" /></div></>;
  const rows = r.data.rows.filter((b) => !siteId || Number(b.siteId) === Number(siteId));
  const sites = r.data.sites.filter((s) => s.woId && (!siteId || Number(s.id) === Number(siteId)));
  const open = (sid) => r.data.rows.find((b) => Number(b.siteId) === Number(sid) && b.stage !== 'DONE');
  const next = (sid) => r.data.rows.filter((b) => Number(b.siteId) === Number(sid)).reduce((m, b) => Math.max(m, b.ra), 0) + 1;
  const act = sites.length === 1 && !open(sites[0].id)
    ? <Btn kind="pri" icon="plus" onClick={() => nav(`/rabills/site/${sites[0].id}`)}>{`Prepare RA-${next(sites[0].id)}`}</Btn> : null;
  return (
    <>
      {head(act)}
      <div className="page-body">
        {sites.length > 1 ? (
          <Card title="Prepare a bill">{sites.map((s) => (
            <div key={s.id} className="gap" style={{ padding: '4px 0' }}><b style={{ flex: 1 }}>{s.name}</b>
              {open(s.id) ? <span className="muted">{`${open(s.id).docNo} is open`}</span> : <Btn kind="sm" onClick={() => nav(`/rabills/site/${s.id}`)}>{`Prepare RA-${next(s.id)}`}</Btn>}</div>
          ))}</Card>
        ) : null}
        <Card flush>
          {rows.length ? (
            <DataTable minw={720} empty="No bill yet."
              cols={[{ k: 'd', label: 'RA bill', kind: 'code', sub: 'dt' }, { k: 's', label: 'Site' }, { k: 'n', label: 'Lines', al: 'r' }, { k: 'w', label: 'Where it is', kind: 'tag' },
                { k: 'v', label: '', render: (x) => <Btn kind="sm" onClick={(e) => { e.stopPropagation(); setView(x._key); }}>View</Btn> }]}
              rows={rows.map((b) => ({ d: `${b.docNo} · RA-${b.ra}`, dt: D(b.date, true), s: b.site, n: b.lines, w: WHERE[b.stage] || [b.stage, 'neutral'], _key: b.id, onClick: () => nav(`/rabills/${b.id}`) }))} />
          ) : <Empty title="No RA bill yet">{act ? 'Prepare the first one: every line starts at what is left to bill.' : 'Bills prepared at this site show here.'}</Empty>}
        </Card>
      </div>
      {view ? <RaView id={view} onClose={() => setView(null)} /> : null}
    </>
  );
}

/* ------------------------------------------------------------------ a new bill */
export function RaNew() {
  const { siteId } = useParams();
  const r = useApi(`/rabills/sheet/${siteId}`, [siteId]);
  if (r.data?.bill) return <Navigate to={`/rabills/${r.data.bill.id}`} replace />;
  if (r.error) return <><PageHead back={{ to: -1, label: 'Back' }} title="RA bill" /><div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <><PageHead back={{ to: -1, label: 'Back' }} title="RA bill" /><div className="page-body"><Loading what="the bill sheet" /></div></>;
  return <RaDoc sh={r.data} reload={r.reload} />;
}

/* ------------------------------------------------------------------ one bill */
export function RaBillPage() {
  const { id } = useParams();
  const r = useApi(`/rabills/${id}`, [id]);
  if (r.error) return <><PageHead back={{ to: -1, label: 'Back' }} title="RA bill" /><div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <><PageHead back={{ to: -1, label: 'Back' }} title="RA bill" /><div className="page-body"><Loading what="the bill" /></div></>;
  return <RaDoc key={id} sh={r.data} reload={r.reload} />;
}

/** One bill in a window on the same screen, to read. */
export function RaView({ id, onClose }) {
  const nav = useNavigate();
  const r = useApi(`/rabills/${id}`, [id]);
  const sh = r.data;
  return (
    <Modal full title={sh?.bill ? `${sh.bill.docNo} · RA-${sh.bill.ra}` : 'RA bill'} sub={sh ? `${sh.project.name}${sh.project.client ? ` · ${sh.project.client}` : ''}` : ''} onClose={onClose}
      actions={<Btn kind="sm" onClick={() => nav(`/rabills/${id}`)}>Open the page</Btn>}>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !sh ? <Loading what="the bill" /> : (
        <>
          <div className="gap" style={{ marginBottom: 10 }}><Tag tone={(WHERE[sh.stage] || [])[1]}>{(WHERE[sh.stage] || [sh.stage])[0]}</Tag>
            {sh.money && sh.bill ? <b>{inr(sh.bill.value)}</b> : null}</div>
          <Card flush title="Lines"><Sheet sh={sh} q={null} /></Card>
          <Card title="History" sub="Every change, send-back and approval"><History list={sh.history} /></Card>
        </>
      )}
    </Modal>
  );
}

function RaDoc({ sh, reload }) {
  const nav = useNavigate();
  const { access } = useApp();
  const toast = useToast();
  const isNew = !sh.bill;
  const stage = sh.stage;
  const edit = isNew ? !!sh.can.prepare : sh.can.edit;
  const start = useMemo(() => {
    const o = {};
    for (const l of sh.lines) { const v = isNew ? Math.max(l.left, 0) : l.cur; if (v > E) o[l.woLineId] = String(q3(v)); }
    return o;
  }, [sh, isNew]);
  const [q, setQ] = useState(start);
  useEffect(() => setQ(start), [start]);
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState(null);
  const dirty = sh.lines.some((l) => q3(q[l.woLineId] || 0) !== q3(isNew ? -1 : l.cur));
  const lines = () => sh.lines.map((l) => ({ woLineId: l.woLineId, qty: q3(q[l.woLineId] || 0) }));
  const total = sh.money ? sh.lines.reduce((t, l) => t + q3(q[l.woLineId] || 0) * (l.rate || 0), 0) : null;
  const on = sh.lines.filter((l) => q3(q[l.woLineId] || 0) > E).length;
  const past = sh.lines.filter((l) => { const v = q3(q[l.woLineId] || 0); return v > E && v > l.left + E; });

  const go = async (what) => {
    setBusy(true);
    try {
      let id = sh.bill?.id;
      if (isNew) {
        const res = await api.post('/rabills', { siteId: sh.project.id, lines: lines().filter((l) => l.qty > E) });
        id = res.id;
      } else if (dirty && what !== 'back') {
        await api.put(`/rabills/${id}/lines`, { lines: lines() });
      }
      let msg = isNew ? 'Saved as a draft.' : 'Saved.';
      if (what === 'send') msg = (await api.post(`/rabills/${id}/send`, {})).message;
      if (what === 'approve' || what === 'both') msg = (await api.post(`/rabills/${id}/approve`, { both: what === 'both' })).message;
      if (what === 'back') msg = (await api.post(`/rabills/${id}/back`, { note: back })).message;
      toast(msg, 'ok');
      setBack(null);
      if (isNew) nav(`/rabills/${id}`, { replace: true }); else reload();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { toast((await api.del(`/rabills/${sh.bill.id}`)).message, 'ok'); nav(-1); } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };

  // a project with no GM: Billing sends it straight to Management
  const noGm = !sh.project.gm;
  const backTo = stage === 'MGMT' && noGm ? 'Billing' : BACK_TO[stage];
  const nextOf = (s) => (s === 'BILLING' && noGm ? 'Approve · send to Management' : NEXT[s]);
  const order = ['SITE', 'BILLING', 'GM', 'MGMT'].filter((s) => s !== 'GM' || !noGm || stage === 'GM');
  const at = isNew ? -1 : stage === 'DONE' ? order.length : order.indexOf(stage);
  const steps = [...order.map((s, i) => ({ label: STEP[s], cls: at > i ? 'done' : at === i ? 'now' : '' })), { label: 'Raised', cls: stage === 'DONE' ? 'done' : '' }];
  const lastBack = sh.lastBack && sh.lastBack.toStep === stage ? sh.lastBack : null;
  const title = isNew ? `RA-${sh.ra} · new` : `${sh.bill.docNo}`;
  return (
    <>
      <PageHead back={{ to: -1, label: 'Back' }} pre={<span className="tag">RA bill</span>} title={title}
        sub={`${sh.project.name}${sh.project.client ? ` · ${sh.project.client}` : ''}${sh.project.woNo ? ` · WO ${sh.project.woNo}` : ''}`} />
      <div className="page-body">
        {!isNew ? <div className="gap"><Tag tone={(WHERE[stage] || [])[1]}>{(WHERE[stage] || [stage])[0]}</Tag><span className="muted">{`RA-${sh.ra}`}</span></div> : null}
        <DocTop items={[['Project', sh.project.name], ['RA', `RA-${sh.ra}`, sh.prev ? `after ${sh.prev.docNo}` : 'the first bill'],
          ['Lines on it', `${on}`, `of ${sh.lines.length}`], sh.money ? ['This bill', inr(total)] : null, ['PM · GM', `${sh.project.pm || 'None'} · ${sh.project.gm || 'None'}`]]} steps={steps} />
        {lastBack ? <Banner tone="bad"><b>{`Sent back by ${lastBack.by || '—'} (${STEP[lastBack.step]}): `}</b>{`“${lastBack.note}”`}</Banner> : null}
        {isNew && edit ? <Banner tone="info">Every line starts at what is left to bill: received in complete sets, less billed till date. Change what you need, then save or send.</Banner> : null}
        {!isNew && !edit && stage !== 'DONE' ? <Banner tone="info">{`This bill is ${(WHERE[stage] || [''])[0].toLowerCase()}. You can read it; it is theirs to change.`}</Banner> : null}
        {edit ? (
          <div className="gap rb-tools"><span className="muted">{isNew ? 'Bill now starts at what is left to bill.' : 'Bill now is the bill as it stands; what anyone changed, before and after, is in the history below.'}</span><span className="sp" />
            <Btn kind="sm" onClick={() => { const o = {}; for (const l of sh.lines) if (l.left > E) o[l.woLineId] = String(q3(l.left)); setQ(o); }}>Fill what is left to bill</Btn>
            <Btn kind="sm" onClick={() => setQ({})}>Clear</Btn></div>
        ) : null}
        <Card flush><Sheet sh={sh} q={edit ? q : null} setQ={setQ} /></Card>
        {sh.beyond?.length ? <Banner tone="info">{`At the site but on no line of this work order: ${sh.beyond.map((b) => `${num(b.qty)} ${b.uom || ''} ${b.name || ''}`.trim()).join(', ')}.`}</Banner> : null}
        {edit ? (
          <div className="gap ask-foot">
            <span className="rb-tot"><small>{`RA-${sh.ra} · ${on} ${on === 1 ? 'line' : 'lines'}`}</small>{total != null ? <b>{inr(total)}</b> : null}</span>
            {past.length ? <span className="warn-t">{`${past.length} ${past.length === 1 ? 'line goes' : 'lines go'} past what is left to bill — allowed, and shown to everyone after you`}</span> : <span className="muted">{isNew ? (noGm ? (sh.money ? 'Goes to Management' : 'Goes to Billing, then Management') : sh.money ? 'Goes to the GM, then Management' : 'Goes to Billing, then the GM and Management') : ''}</span>}
            <span className="sp" />
            {sh.can.remove ? <Btn kind="ghost" disabled={busy} onClick={remove}>Delete draft</Btn> : null}
            {sh.can.back ? <Btn disabled={busy} onClick={() => setBack('')}>{`Send back to ${backTo}`}</Btn> : null}
            <Btn disabled={busy || !on || (!isNew && !dirty)} onClick={() => go('save')}>{isNew ? 'Save draft' : 'Save'}</Btn>
            {sh.can.both ? <Btn disabled={busy || !on} onClick={() => go('both')}>Approve both levels · raise</Btn> : null}
            {isNew ? <Btn kind="pri" icon="send" disabled={busy || !on} onClick={() => go(sh.money ? 'approve' : 'send')}>{nextOf(sh.money ? 'BILLING' : 'SITE')}</Btn>
              : sh.can.send || sh.can.approve ? <Btn kind="pri" icon="send" disabled={busy || !on} onClick={() => go(sh.can.send ? 'send' : 'approve')}>{nextOf(stage)}</Btn> : null}
          </div>
        ) : null}
        {stage === 'DONE' && access?.role === 'Billing' ? (
          <div className="gap" style={{ justifyContent: 'flex-end' }}>
            <span className="muted">The bill is raised. Check the material against it at the site:</span>
            <Btn kind="pri" icon="check" onClick={() => nav(`/billing/recons/new?site=${sh.project.id}`)}>Start reconciliation</Btn>
          </div>
        ) : null}
        {!isNew ? <Card title="History" sub="Every change, send-back and approval, oldest first"><History list={sh.history} /></Card> : null}
      </div>
      {back != null ? (
        <Modal title={`Send ${sh.bill.docNo} back to ${backTo}`} sub="Say what to fix; it shows on the bill and in its history" onClose={() => setBack(null)}
          footer={<><span className="sp" /><Btn onClick={() => setBack(null)}>Keep it</Btn><Btn kind="bad" disabled={busy || back.trim().length < 5} onClick={() => go('back')}>Send back</Btn></>}>
          <textarea className="inp" rows={4} style={{ width: '100%' }} placeholder="What needs to change" value={back} onChange={(e) => setBack(e.target.value)} />
        </Modal>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ the sheet */
function Sheet({ sh, q, setQ }) {
  const [open, setOpen] = useState({});
  const prevName = sh.prev ? `RA-${sh.prev.ra}` : null;
  // one quantity column: what each step changed is in the history, line by line, before and after
  const rate = sh.money;
  const val = (l) => (q ? q3(q[l.woLineId] || 0) : l.cur);
  return (
    <div className="tw"><table className="t erp rb-t"><thead>
      <tr>
        <th>Line</th><th className="r">Indented</th><th className="r">On the way</th><th className="r">Received</th>
        <th className="r">{prevName ? `Previous · ${prevName}` : 'Previous RA'}</th><th className="r">Billed till date</th><th className="r">Left to bill</th>
        <th className="r rb-now">{q ? 'Bill now' : `RA-${sh.ra}`}</th>{rate ? <th className="r">Amount</th> : null}
      </tr>
    </thead><tbody>
      {sh.lines.map((l) => {
        const v = val(l); const o = !!open[l.woLineId];
        const over = v > E && v > l.left + E; const overC = v > E && l.till + v > l.contract + E;
        return (
          <Fragment key={l.woLineId}>
            <tr className={v > E ? 'on' : ''}>
              <td><div className="rb-d">
                <button type="button" className="rb-x" aria-expanded={o} aria-label={`Material on line ${l.ln}`} onClick={() => setOpen({ ...open, [l.woLineId]: !o })} disabled={l.noMaterial}>{l.noMaterial ? '' : o ? '▾' : '▸'}</button>
                <span className="rb-dt"><Clamp bold text={`${l.ln}. ${l.desc}`} /><small>{`${l.unit} · contract ${num(l.contract)}${rate ? ` · ${inr(l.rate)} a ${l.unit}` : ''}`}</small>
                  {l.waiting.length ? <small className="rb-wait">{`Next one waiting for ${l.waiting.map((w) => `${num(w.qty)} ${w.uom || ''} ${w.name}`.replace(/\s+/g, ' ')).join(', ')}`}</small> : null}
                  {l.aheadBy > E ? <small className="rb-bad">{`Billed ${num(l.aheadBy)} ${l.unit} ahead of the material received`}</small> : null}</span>
              </div></td>
              <td className="r mono">{n0(l.ind)}</td>
              <td className="r mono muted">{l.noMaterial ? '' : n0(l.onWay)}</td>
              <td className={`r mono${l.aheadBy > E ? ' rb-bad' : ''}`}>{l.noMaterial ? <small className="muted">no material</small> : <b>{num(l.rec)}</b>}</td>
              <td className="r mono">{n0(l.prev)}</td>
              <td className="r mono">{n0(l.till)}</td>
              <td className={`r mono${l.left < -E ? ' rb-bad' : ''}`}>{l.left < -E ? `${num(-l.left)} over` : n0(l.left)}</td>
              <td className="r rb-now">{q ? (
                <span className="rb-in">
                  <input className={`inp num${overC ? ' bad' : over ? ' warn' : ''}`} inputMode="decimal" placeholder="0" value={q[l.woLineId] || ''} aria-label={`Bill now, line ${l.ln}`}
                    onChange={(e) => setQ({ ...q, [l.woLineId]: numOnly(e.target.value) })} />
                  {overC ? <small className="rb-bad">past the contract</small> : over ? <small className="warn-t">{`${num(v - Math.max(l.left, 0))} past received`}</small> : null}
                </span>
              ) : <b className="mono">{n0(v)}</b>}</td>
              {rate ? <td className="r mono">{v > E ? inr(v * l.rate) : '—'}</td> : null}
            </tr>
            {o ? (
              <tr className="rb-sub"><td colSpan={8 + (rate ? 1 : 0)}>
                <table className="rb-items"><thead><tr><th>Item on this line</th><th className="r">Per {l.unit}</th><th className="r">Indented</th><th className="r">Allotted here</th><th className="r">In complete sets</th><th className="r">Waiting for</th></tr></thead>
                  <tbody>{l.items.map((it) => (
                    <tr key={it.itemId}><td>{it.name}<small className="muted">{` ${it.code}`}</small></td><td className="r mono">{`${num(it.perUnit)} ${it.uom}`}</td><td className="r mono">{num(it.indented)}</td>
                      <td className="r mono">{num(it.allotted)}</td><td className="r mono">{num(it.inSets)}</td><td className={`r mono${it.waiting > E ? ' rb-wait' : ''}`}>{it.waiting > E ? num(it.waiting) : '—'}</td></tr>
                  ))}</tbody></table>
              </td></tr>
            ) : null}
          </Fragment>
        );
      })}
    </tbody></table></div>
  );
}

/* ------------------------------------------------------------------ history */
const SAID = {
  PREPARED: (h) => `prepared the bill · ${h.lines.length} ${h.lines.length === 1 ? 'line' : 'lines'} at what is left to bill`,
  SAVED: (h) => `changed ${h.lines.length} ${h.lines.length === 1 ? 'line' : 'lines'}`,
  SENT: () => 'sent it to Billing',
  SENT_BACK: (h) => `sent it back to ${h.toStep === 'SITE' ? 'the site' : h.toStep === 'GM' ? 'the GM' : 'Billing'}`,
  APPROVED: (h) => (h.toStep === 'DONE' ? 'approved it' : `approved it to ${h.toStep === 'GM' ? 'the GM' : 'Management'}`),
  RAISED: () => 'raised it to the client',
};
function History({ list }) {
  const [open, setOpen] = useState(null);
  if (!list.length) return <span className="muted">Nothing yet.</span>;
  return (
    <>
      <ol className="rb-h">{list.map((h) => (
        <li key={h.id} className={h.action === 'SENT_BACK' ? 'bk' : h.action === 'RAISED' ? 'ok' : ''}>
          <span className="rb-h-t">{when(h.at)}</span>
          <div className="rb-h-b">
            <span><b>{h.by || '—'}</b><span className="muted">{` · ${STEP[h.step] || h.dept || ''}`}</span>{` ${(SAID[h.action] || (() => h.action))(h)}`}</span>
            {h.note ? <small className="rb-h-n">{`“${h.note}”`}</small> : null}
          </div>
          {h.lines.length ? <Btn kind="sm" onClick={() => setOpen(h)}>View</Btn> : <span />}
        </li>
      ))}</ol>
      {open ? <Change h={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** What one save did to the bill, line by line: before and after. */
function Change({ h, onClose }) {
  const first = h.action === 'PREPARED';
  return (
    <Modal wide title={first ? 'The bill as it was prepared' : `${h.lines.length} ${h.lines.length === 1 ? 'line' : 'lines'} changed`}
      sub={`${h.by || '—'} · ${STEP[h.step] || h.dept || ''} · ${when(h.at)}`} onClose={onClose}>
      <div className="tw"><table className="t erp rb-chg-t"><thead><tr>
        <th>Line</th>{first ? null : <th className="r">Before</th>}<th className="r">{first ? 'Bill now' : 'After'}</th>{first ? null : <th className="r">Change</th>}
      </tr></thead><tbody>{h.lines.map((x) => {
        const d = x.from == null ? null : Math.round((x.to - x.from) * 1000) / 1000;
        return (
          <tr key={x.woLineId}><td className="clamp-td"><Clamp bold text={`${x.ln}. ${x.desc}`} /><small className="muted" style={{ display: 'block' }}>{x.unit}</small></td>
            {first ? null : <td className="r mono">{x.from == null ? 'not on the bill' : num(x.from)}</td>}
            <td className="r mono"><b>{x.to > E ? num(x.to) : 'taken off'}</b></td>
            {first ? null : <td className={`r mono ${d == null ? '' : d < 0 ? 'rb-bad' : 'rb-up'}`}>{d == null ? 'added' : `${d > 0 ? '+' : '−'}${num(Math.abs(d))}`}</td>}</tr>
        );
      })}</tbody></table></div>
    </Modal>
  );
}
