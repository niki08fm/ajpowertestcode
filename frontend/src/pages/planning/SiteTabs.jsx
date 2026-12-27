import { personName } from '../../components/ListCard';
import { useState } from 'react';
import { useApp } from '../../App';
import { api, plural } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Field, Inp } from '../../components/proto';
import { Icon } from '../../components/icons';
import { M, D, days, todayIso } from '../../lib/fmt';
import { CH } from '../../components/Charts';
import { WoAmendEdit, WoEditInline } from './WoAmend';
import DocFrame, { DocFind, findMatch } from '../../components/DocFrame';

/* The site page's Work order, Team and History tabs (Planning prototype, 25 Dec 2026). */

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const num = (n) => (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });

/** The work order over the whole window (prototype, 27 Dec 2026): the lines under a fixed head, the total
    fixed at the foot, details behind the info icon, Amend in the footer. Amending happens in the same frame. */
export function WoTab({ site, w, money, canAmend, canEdit, onAmend, docs, amending, boqId, boqNo, amendments = [], onAmendStop, onItems, onSent, onAmView, onToBoq, lockedWhy, back, backLabel }) {
  const [q, setQ] = useState('');
  const wo = site.workOrder;
  const woNo = w?.clientWoNo || wo?.docNo || 'Work order';
  const sub = `${site.name}${site.client?.name ? ` · ${site.client.name}` : ''}`;
  if (!w) return <DocFrame back={back} backLabel={backLabel} code={woNo} sub={sub}><div className="df-none"><Loading what="the work order" /></div></DocFrame>;
  const ams = [...amendments].sort((a, b) => a.id - b.id);
  const waiting = ams.find((a) => a.status === 'SUBMITTED');
  const nextNo = ams.filter((a) => a.status !== 'RETURNED').length + 1;
  const frame = { back: onAmendStop, backLabel: woNo, sub };
  if (amending && canEdit) return <WoEditInline w={w} boqNo={boqId ? boqNo : null} frame={frame} onCancel={onAmendStop} onSaved={onSent} onToBoq={onToBoq} />;
  if (amending && boqId && !waiting) {
    return <WoAmendEdit boqId={boqId} woNo={woNo} nextNo={nextNo} frame={frame} onCancel={onAmendStop} onItems={onItems} onSent={onSent} />;
  }
  const lines = w.lines || [];
  const eq = (l) => Number(l.qty) + (Number(l.amended) || 0);
  const sup = lines.reduce((a, l) => a + eq(l) * Number(l.supply_rate || 0), 0); const ins = lines.reduce((a, l) => a + eq(l) * Number(l.inst_rate || 0), 0); const tot = sup + ins || Number(w.value) || 0;
  const shown = lines.filter((l) => !q || findMatch(q, l.sno, l.description));
  const lastOk = [...ams].reverse().find((a) => a.status === 'APPROVED');
  const sentBack = !waiting ? [...ams].reverse().find((a) => a.status === 'RETURNED') : null;
  const pctOf = (v) => (tot ? Math.round((v / tot) * 100) : 0);
  const tags = <><span className="tag neutral">{lastOk ? `Amendment ${ams.indexOf(lastOk) + 1}` : 'Original'}</span>
    {waiting ? <span className="tag info">{`Amendment ${ams.indexOf(waiting) + 1} · with approval`}</span> : null}</>;
  const info = (
    <>
      <div><small>Loaded</small><b>{w.woDate ? D(w.woDate) : '—'}</b></div>
      {w.clientWoNo && wo?.docNo ? <div><small>Our number</small><b>{wo.docNo}</b></div> : null}
      {money ? (
        <div className="w2"><small>Supply and installation</small>
          <div className="wo-bar"><i style={{ width: `${pctOf(sup)}%`, background: CH[0] }} /><i style={{ width: `${pctOf(ins)}%`, background: CH[2] }} /></div>
          <div className="wo-leg"><span><i style={{ background: CH[0] }} />{`Supply ${pctOf(sup)}%`}</span><span><i style={{ background: CH[2] }} />{`Installation ${pctOf(ins)}%`}</span></div>
        </div>) : null}
      <div className="w2"><small>Versions</small>
        <div className="wo-ver-chips"><span className="wo-chip">{`Original · ${w.woDate ? D(w.woDate) : ''}`}</span>
          {ams.map((a, i) => <button key={a.id} type="button" className={`wo-chip go${a.status === 'APPROVED' ? '' : ' wait'}`} onClick={() => onAmView(a.id, i + 1)}>{`Amendment ${i + 1} · ${D(a.at)}`}</button>)}</div>
      </div>
    </>
  );
  const banner = waiting ? (
    <div className="bq-note info"><Icon name="clock" size={16} /><span><b>{`Amendment ${ams.indexOf(waiting) + 1} is with its approvers.`}</b>{' It changes the work order once it is approved.'}</span>
      <span className="sp" /><button type="button" className="bq-link" onClick={() => onAmView(waiting.id, ams.indexOf(waiting) + 1)}>View it</button></div>
  ) : sentBack ? (
    <div className="bq-note"><Icon name="alert" size={16} /><span><b>{`Amendment ${ams.indexOf(sentBack) + 1} was sent back.`}</b>{' Change it and send it again.'}</span></div>
  ) : null;
  const foot = (
    <>
      <span className="muted">{plural(lines.length, 'line')}</span>
      <span className="sp" />
      {!canEdit && !canAmend && lockedWhy ? <span className="tag info" title={lockedWhy}>Work order locked</span> : null}
      <Btn kind="sec" onClick={back}>Close</Btn>
      {canEdit ? <Btn kind="pri" icon="edit" onClick={onAmend}>Amend work order</Btn> : null}
      {canAmend && waiting ? <Btn kind="sec" icon="clock" disabled title={`Amendment ${ams.indexOf(waiting) + 1} is with approval`}>Amend work order</Btn> : null}
      {canAmend && !waiting ? <Btn kind="pri" icon="edit" onClick={onAmend}>{sentBack ? 'Change the amendment' : 'Amend work order'}</Btn> : null}
    </>
  );
  return (
    <DocFrame back={back} backLabel={backLabel} code={woNo} tags={tags} sub={sub} info={info} banner={banner} foot={foot}
      actions={<><DocFind value={q} onChange={setQ} placeholder="Find a line" />{docs}</>}>
      <table className="lt">
        <thead><tr><th>Sl</th><th>Description</th><th>Unit</th><th className="r">Qty</th>{money ? <><th className="r">Supply rate</th><th className="r">Install rate</th><th className="r">Value</th></> : null}</tr></thead>
        <tbody>{shown.map((l) => (
          <tr key={l.id} className={`go${l.amendment_id || Number(l.amended) ? ' amd' : ''}`}><td>{l.sno}</td>
            <td className="desc">{l.description}{l.amendment_id ? <span className="am-sub">Added in an amendment</span> : Number(l.amended) ? <span className="am-sub">{`Amended: qty ${num(l.qty)} to ${num(eq(l))}`}</span> : null}</td><td>{l.uom}</td>
            <td className="r">{Number(eq(l)) ? num(eq(l)) : 'RA'}</td>
            {money ? <><td className="r">{inr(l.supply_rate)}</td><td className="r">{inr(l.inst_rate)}</td><td className="r"><b>{inr(eq(l) * (Number(l.supply_rate || 0) + Number(l.inst_rate || 0)))}</b></td></> : null}</tr>))}</tbody>
        {money ? <tfoot><tr><td /><td><b>Total</b></td><td /><td /><td className="r"><b>{inr(sup)}</b></td><td className="r"><b>{inr(ins)}</b></td><td className="r"><b>{inr(tot)}</b></td></tr></tfoot> : null}
      </table>
      {q && !shown.length ? <div className="df-none">No line matches.</div> : null}
    </DocFrame>
  );
}

const ROLES = [['gm', 'General manager'], ['pm', 'Project manager'], ['head', 'Project engineer'], ['keeper', 'Site store keeper']];
const TONE = ['tl', 'bl', 'gr', 'ye'];

/** The team as four cards with what each has on, and the site's details as tiles. */
export function TeamTab({ site, o, board, canTeam, canEdit, onTeam, onSaved }) {
  const [ed, setEd] = useState(false);
  const sites = board?.sites || [];
  const dp = o.dept || {};
  const stat = {
    gm: [[sites.filter((s) => site.gm && s.gm?.id === site.gm.id).length, 'Sites']],
    pm: [[`${o.pct.rx}%`, 'Received at site'], [sites.filter((s) => site.pm && s.pm?.id === site.pm.id).length, 'Sites']],
    head: [[o.counts.prns, 'PRNs raised'], [dp.prnsWaiting || 0, 'PRNs waiting']],
    keeper: [[`${o.pct.rx}%`, 'Received'], [`${o.pct.consumed}%`, 'Used']],
  };
  const total = site.targetCompletion && site.startDate ? days(site.startDate, site.targetCompletion) : 0;
  const left = site.targetCompletion ? days(todayIso(), site.targetCompletion) : null;
  const tiles = [
    ['building', 'Branch', site.branch?.name, ''],
    ['person', 'Client', site.client?.name || '—', site.workOrder?.clientWoNo ? `their WO ${site.workOrder.clientWoNo}` : ''],
    ['pin', 'Site location', site.location || '—', ''],
    ['calendar', 'Project start', site.startDate ? D(site.startDate) : '—', ''],
    ['calendar', 'Target completion', site.targetCompletion ? D(site.targetCompletion, true) : '—', left == null ? '' : left >= 0 ? `${left} days left` : `${-left} days past the target`],
    ['receipt', 'Billing address', site.billingAddress || '—', ''],
  ];
  return <>
    <section className="sh2-panel"><header><div><h3>Site team</h3></div>{canTeam ? <Btn kind="sec" icon="users" onClick={onTeam}>Change the team</Btn> : null}</header>
      <div className="tm-grid">{ROLES.map(([k, r], i) => {
        const u = site[k];
        const none = !u && (k === 'gm' || k === 'pm');   // the project has none: its approvals skip that level
        return (
          <div key={k} className="tm-card">
            <div className="tm-h"><span className={`tm-av ${TONE[i]}`}>{u ? personName(u).split(/\s+/).filter(Boolean).map((y) => y[0]).slice(0, 2).join('').toUpperCase() : '—'}</span>
              <div title={u?.name || ''}><b>{u ? personName(u) : none ? 'None' : 'Not named'}</b><small>{r}</small></div></div>
            {none ? null : <div className="tm-s">{stat[k].map(([v, l]) => <div key={l}><b>{v}</b><small>{l}</small></div>)}</div>}
            {none ? null : <div className="tm-f"><span><Icon name="person" size={14} />{u?.email || r}</span>{u?.email ? <a href={`mailto:${u.email}`}>Contact</a> : null}</div>}
          </div>
        );
      })}</div>
      {site.team?.length ? <div className="tm-more"><small>Also on the site</small>{site.team.map((u) => <span key={u.id} className="tag info" title={u.name}>{personName(u)}</span>)}</div> : null}
    </section>
    <section className="sh2-panel"><header><div><h3>Site details</h3></div>{canEdit ? <Btn kind="sec" icon="edit" onClick={() => setEd(true)}>Edit</Btn> : null}</header>
      <div className="sdt-grid">{tiles.map(([ic, l, v, sub]) => (
        <div key={l} className="sdt"><span className="sdt-i"><Icon name={ic} size={16} /></span><div><small>{l}</small><b>{v}</b>{sub ? <span>{sub}</span> : null}</div></div>))}</div>
    </section>
    {ed ? <EditSite site={site} onClose={() => setEd(false)} onSaved={() => { setEd(false); onSaved(); }} /> : null}
  </>;
}

/** Edit the site's location, billing address and dates; the reason goes into the site's history. */
function EditSite({ site, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ location: site.location || '', billing: site.billingAddress || '', start: String(site.startDate || '').slice(0, 10), end: String(site.targetCompletion || '').slice(0, 10), why: '' });
  const [busy, setBusy] = useState(false);
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/sites/${site.id}`, {
        ...(f.location ? { location: f.location.trim() } : {}), ...(f.billing ? { billingAddress: f.billing.trim() } : {}),
        ...(f.start ? { startDate: f.start } : {}), ...(f.end ? { targetCompletion: f.end } : {}), ...(f.why.trim() ? { reason: f.why.trim() } : {}),
      });
      toast(`${site.name} saved.`, 'ok'); onSaved();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  return (
    <Modal title={`Edit ${site.name}`} onClose={onClose}
      footer={<><span className="sp" /><Btn onClick={onClose}>Cancel</Btn><Btn kind="pri" disabled={busy} onClick={save}>Save changes</Btn></>}>
      <div className="rv-form">
        <div className="full"><Field label="Site location"><Inp value={f.location} onChange={(v) => set({ location: v })} /></Field></div>
        <div className="full"><Field label="Billing address"><Inp value={f.billing} onChange={(v) => set({ billing: v })} /></Field></div>
        <Field label="Project start"><input className="inp" type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} /></Field>
        <Field label="Target completion"><input className="inp" type="date" value={f.end} onChange={(e) => set({ end: e.target.value })} /></Field>
        <div className="full"><Field label="Why (goes into the history)"><Inp value={f.why} onChange={(v) => set({ why: v })} /></Field></div>
      </div>
    </Modal>
  );
}

const ICON = { BOQ: ['check', 'gr'], PRN: ['clipboard', 'bl'], Delivery: ['truck', 'gr'], Site: ['edit', ''], Expense: ['wallet', ''], Transfer: ['refresh', 'bl'], Billing: ['receipt', 'tl'] };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const SAY = {
  PRN: { SUBMITTED: 'PRN sent', GM_APPROVED: 'PRN signed by the GM', PM_APPROVED: 'PRN signed by the project manager', APPROVED: 'PRN approved',
    RETURNED: 'PRN sent back', REJECTED: 'PRN rejected', CANCELLED: 'PRN cancelled', CLOSED: 'PRN closed' },
};
/** A log line in plain words: no CODE_WORDS, no e-mail addresses. */
function sayOf(l) {
  const raw = String(l.what || '');
  const known = SAY[l.area]?.[raw.toUpperCase().replace(/\s+/g, '_')];
  let t = known || (raw === raw.toUpperCase() ? raw.toLowerCase().replace(/_/g, ' ') : raw);
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (l.area === 'PRN' && !/prn/i.test(t)) t = `PRN ${t.toLowerCase()}`;
  return t;
}
const dYY = (d) => { const x = new Date(d); return `${x.getDate()} ${MON[x.getMonth()]} ${String(x.getFullYear()).slice(2)}`; };

/** Everything that happened on the site, newest first, grouped by month, in a list that scrolls inside the card. */
export function HistoryTab({ site, counts, onOpen, amendments = [], onAmView }) {
  const r = useApi(`/sites/${site.id}/log`, [site.id]);
  const ams = [...amendments].sort((a, b) => a.id - b.id);
  const amOf = (l) => { const no = String(l.note || '').split(' · ')[0]; const k = ams.findIndex((a) => a.docNo === no); return k >= 0 ? [ams[k], k + 1] : null; };
  const groups = [];
  (r.data || []).forEach((l) => {
    const d = new Date(l.at); const k = `${MON[d.getMonth()]} ${d.getFullYear()}`;
    const g = groups[groups.length - 1];
    if (g && g.k === k) g.rows.push(l); else groups.push({ k, rows: [l] });
  });
  const bad = (l) => /sent back|returned|past the estimate|rejected|amendment due/i.test(`${l.what} ${l.note || ''}`);
  return (
    <section className="sh2-panel hs-card">
      <header><div><h3>History</h3><small>{r.data ? `${plural(r.data.length, 'entry', 'entries')} on this site` : ''}</small></div>
        <span className="wo-acts">
          {counts.prns ? <Btn kind="sec" icon="clipboard" onClick={() => onOpen('prn')}>{`PRNs (${counts.prns})`}</Btn> : null}
        </span>
      </header>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the history" /> : !r.data.length ? <p className="muted">Nothing has happened on this site yet.</p> : (
        <div className="hs-list">{groups.map((g) => (
          <div key={g.k}><div className="hs-m">{g.k}</div>
            {g.rows.map((l) => {
              const [ic, tone] = bad(l) ? ['alert', 'rd'] : ICON[l.area] || ['edit', ''];
              const am = l.area === 'BOQ' && /amend/i.test(l.what) ? amOf(l) : null;
              const note = am ? (am[0].reason || '') : String(l.note || '').replace(/[\w.+-]+@[\w.-]+/g, (e) => personName(e));
              return (
                <button key={l.id} type="button" className={`hs-r${am ? ' go' : ''}`} disabled={!am} onClick={() => am && onAmView(am[0].id, am[1])}>
                  <span className={`hs-i ${tone}`}><Icon name={ic} size={15} /></span>
                  <span className="hs-t"><b>{am ? `Work order amendment ${am[1]} ${sayOf(l).toLowerCase().replace(/^amendment /, '').replace(/^amended$/, 'approved, in the BOQ')}` : `${sayOf(l)}${l.doc ? ` · ${l.doc}` : ''}`}</b>
                    <small>{[personName(l.by) || 'System', note].filter(Boolean).join(' · ')}</small></span>
                  <span className="hs-d">{dYY(l.at)}</span>
                  {am ? <Icon name="chevronRight" size={15} /> : null}
                </button>
              );
            })}
          </div>))}</div>
      )}
    </section>
  );
}

export { useApp };
