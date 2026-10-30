import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api, money, moneyShort, qty, qtyRa, dmy, plural, canWrite } from '../../api';
import {
  useApi, Card, Loading, ErrorNote, Banner, Meter, Code, Status, Modal, Field, useToast, useDialog,
} from '../../components/ui';
import { Icon } from '../../components/icons';
import { BoqSheet } from './BoqList';
import { BoqHistory, AmendSheet } from './BoqAmend';
import { describe, prepareBoq, readPins, writePins } from './board';

const policyWords = (p) => (!p ? '—' : !p.overAllow ? 'Not allowed (hard stop)'
  : Number(p.overPct) ? `Allowed, up to ${Number(p.overPct)}%` : 'Allowed, no ceiling');

/**
 * One site read end to end: who runs it, the work order it runs on,
 * the BOQ that prepares it, and what the site has asked for against it.
 */
export default function SiteDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { user, board } = useApp();
  const { data: site, error, loading, reload } = useApi(`/sites/${id}`, [id]);
  const { data: prog, reload: reloadProg } = useApi(`/progress/site/${id}`, [id]);
  const [woOpen, setWoOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [amend, setAmend] = useState(false);
  const [history, setHistory] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pins, setPins] = useState(() => readPins(user.id));

  if (loading && !site) return <Loading />;
  if (error) return <div className="page-body"><ErrorNote error={error} onRetry={reload} /></div>;

  const boq = prog?.boq;
  // the board's copy of the site knows where its BOQ is with the approvers
  const d = describe(board.sites.find((x) => x.id === site.id) || site);
  const pinned = pins.includes(site.id);
  const togglePin = () => {
    const next = pinned ? pins.filter((x) => x !== site.id) : [...pins, site.id];
    setPins(next);
    writePins(user.id, next);
    toast(pinned ? 'Taken off My desk' : 'Pinned to My desk', 'ok');
  };

  const primary = d.k === 'NOWO' ? ['Load the work order', () => nav(`/sites/new?site=${site.id}`)]
    : d.k === 'NOBOQ' ? ['Prepare BOQ', () => prepareBoq(site, nav).catch((e) => toast(e.message, 'bad'))]
      : ['Open BOQ', () => setSheet(true)];
  const itemLines = prog?.lines?.length || 0;

  return (
    <>
      <PageHead back={{ to: '/sites', label: 'Sites' }} title={site.name}
        sub={`${site.code} · ${site.client?.name || 'no client'} · ${site.branch.name}`}
        actions={(
          <>
            <button className="btn" onClick={togglePin} title="Pin to My desk"
              style={pinned ? { color: 'var(--st-attn)' } : undefined}>
              <Icon name="star" size={15} style={pinned ? { fill: 'currentColor' } : undefined} />
              {pinned ? 'Pinned' : 'Pin'}
            </button>
            {canWrite(`/sites/${site.id}`) && <button className="btn" onClick={() => setEditing(true)}>Edit</button>}
            {site.workOrder && (
              <button className="btn" onClick={() => setWoOpen((v) => !v)} aria-expanded={woOpen}>
                {woOpen ? 'Hide work order' : 'View work order'}
              </button>
            )}
            {(d.k !== 'NOWO' || canWrite('/work-orders')) && (
              <button className="btn pri" onClick={primary[1]}>{primary[0]}</button>
            )}
          </>
        )} />

      <div className="page-body">
        {d.k === 'AMEND' && (
          <Banner kind="warn"
            action={canWrite(`/boq/${boq?.id}/amendments`) && (
              <button className="btn sm" onClick={() => setAmend(true)}>Record the amendment</button>
            )}>
            <b>PRNs have gone past the estimate on {plural(site.boq.overLines, 'line')}, {Number(site.boq.worstOverPct).toFixed(1)}% at the worst line.</b>{' '}
            A variation quantity has to be recorded before the estimate reads true again.
          </Banner>
        )}

        {woOpen && site.workOrder && <WorkOrderLines siteId={site.id} onChanged={() => { reload(); reloadProg(); }} />}

        <section className="cols">
          <Card className="pad">
            <h3 style={{ fontSize: 19, marginBottom: 10 }}>The project</h3>
            <div className="facts">
              <div><span>Client</span><span>{site.client?.name || '—'}</span></div>
              <div><span>Project engineer</span><span>{site.head?.name || '—'}<small>Runs the site day to day</small></span></div>
              <div><span>Project manager</span><span>{site.pm?.name || 'Not named yet'}<small>{site.pm
                ? 'Oversees the project and approves its PRNs'
                : 'Until one is named, PRNs go to the GM and then Management'}</small></span></div>
              <div><span>Site store keeper</span><span>{site.keeper?.name || '—'}<small>Receives deliveries and issues material</small></span></div>
              <div><span>General manager</span><span>{site.gm?.name || '—'}<small>Signs level 1 on BOQs and bills, and on the project manager's own PRNs</small></span></div>
              <div>
                <span>Site team</span>
                <span>{site.team?.length ? site.team.map((t) => t.name).join(', ') : 'Nobody added'}
                  <small>Can raise PRNs and expense claims here</small></span>
              </div>
              <div><span>Period</span><span>{dmy(site.startDate)} to {site.targetCompletion ? dmy(site.targetCompletion) : 'open'}</span></div>
              <div><span>Location</span><span>{site.location || '—'}</span></div>
              <div><span>Billing address</span><span>{site.billingAddress || '—'}<small>Printed on every RA bill</small></span></div>
            </div>
          </Card>

          <Card className="pad">
            <h3 style={{ fontSize: 19, marginBottom: 14 }}>Work order and BOQ</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
              <div className="stat"><div className="n">{site.workOrder ? moneyShort(site.workOrder.value) : '—'}</div><div className="l">work order value</div></div>
              <div className="stat"><div className="n">{site.workOrder?.lineCount ?? '—'}</div><div className="l">work order lines</div></div>
              <div className="stat"><div className="n">{boq ? itemLines : '—'}</div><div className="l">BOQ item lines</div></div>
              <div className="stat"><div className="n" style={{ fontFamily: 'var(--font-mono)', fontSize: 15, paddingTop: 5 }}>{site.workOrder?.clientWoNo || site.workOrder?.docNo || '—'}</div><div className="l">client WO no.</div></div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '16px 0 12px', flexWrap: 'wrap' }}>
              <Status tone={d.tone} label={d.label} hint={d.hint} />
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>{d.hint}</span>
            </div>
            {site.boq && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                <Meter value={site.boq.prepared} max={site.boq.ofLines} label="Work order lines prepared" />
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  {site.boq.prepared} of {site.boq.ofLines} work order lines prepared
                </span>
              </div>
            )}
            <div className="note-tint"><b>Past the estimate on a PRN:</b> {boq?.status === 'LOCKED' || boq?.status === 'SUBMITTED' ? policyWords(boq.policy) : 'set when the BOQ is sent'}</div>
          </Card>
        </section>

        <Card>
          <header>
            <div>
              <h3>Requested on PRNs, against the BOQ</h3>
              <p>What has been asked for, and how much of it went past the estimate. Quantities only.</p>
            </div>
            <div className="sp" />
            {boq && <button className="btn sm" onClick={() => setHistory(true)}><Icon name="history" size={14} />History</button>}
          </header>
          {prog?.lines?.length && boq?.status === 'LOCKED' ? (
            <>
              <div className="tw">
                <table style={{ minWidth: 820 }}>
                  <thead>
                    <tr>
                      <th style={{ width: 60 }}>Sl no</th><th>Item</th><th style={{ width: 70 }}>Unit</th>
                      <th className="rt">BOQ qty</th><th className="rt">Estimate</th>
                      <th style={{ width: '26%' }}>Requested</th><th className="rt">Variation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prog.lines.map((l) => {
                      const est = Number(l.effective_est) || 0;
                      const req = Number(l.committed_qty ?? l.approved_qty) || 0;
                      const over = Number(l.over_qty) > 0;
                      const top = Math.max(est, req) * 1.05 || 1;
                      return (
                        <tr key={l.sno} className={over ? 'over' : ''}>
                          <td className="mono">{l.sno}</td>
                          <td>{l.item_name}<small className="code" style={{ fontSize: 10.5 }}>{l.item_code}</small></td>
                          <td style={{ color: 'var(--muted)' }}>{l.uom}</td>
                          <td className="rt mono">{qtyRa(l.boq_qty)}</td>
                          <td className="rt mono">
                            {qtyRa(est, Number(l.boq_qty) === 0)}
                            {Number(l.var_qty) > 0 && <small style={{ color: 'var(--brand)' }}>incl. +{qty(l.var_qty)} amended</small>}
                          </td>
                          <td>
                            <div className="overbar">
                              <span className="trk">
                                <i className={over ? 'r' : ''} style={{ width: `${(req / top) * 100}%` }} />
                                <em style={{ left: `${(est / top) * 100}%` }} />
                              </span>
                              <span>{qty(req)}</span>
                            </div>
                          </td>
                          <td className="rt mono" style={{ color: over ? 'var(--red)' : 'var(--muted)' }}>
                            {over ? `▲ ${qty(l.over_qty)} · ${Number(l.over_pct_actual).toFixed(1)}%` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div style={{ padding: '10px 20px', fontSize: 12, color: 'var(--muted)', borderTop: '1px solid var(--line-2)' }}>
                Black tick: the estimate. Red: past it.
              </div>
            </>
          ) : (
            <div className="empty left" style={{ borderTop: '1px solid var(--line-2)' }}>
              {!site.workOrder ? 'A site runs on its work order. Load it to get started.'
                : 'Nothing to measure until the BOQ is approved and the site raises PRNs.'}
            </div>
          )}
        </Card>
      </div>

      {sheet && boq && (
        <BoqSheet boqId={boq.id} onClose={() => { setSheet(false); reload(); reloadProg(); }}
          onHistory={() => setHistory(true)}
          onAmend={() => { setSheet(false); setAmend(true); }} />
      )}
      {amend && boq && (
        <AmendSheet boqId={boq.id} onClose={() => setAmend(false)} onDone={() => { reload(); reloadProg(); }} />
      )}
      {history && boq && <BoqHistory boqId={boq.id} onClose={() => setHistory(false)} />}
      {editing && (
        <EditSite site={site} onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); reload(); }} />
      )}
    </>
  );
}

/**
 * The work order as the client issued it, folded open on the page:
 * every line, its quantity and rates, and the totals. Planning can add,
 * correct or take off a line while the BOQ is being prepared or after it
 * was sent back; once the BOQ goes for approval, and after it is locked,
 * the work order is read-only (a locked one changes by amendment).
 */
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
    <Card>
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
    </Card>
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
function EditSite({ site, onClose, onSaved }) {
  const toast = useToast();
  const { users } = useApp();
  const was = {
    headUserId: String(site.head?.id || ''), pmUserId: String(site.pm?.id || ''),
    keeperUserId: String(site.keeper?.id || ''),
    targetCompletion: (site.targetCompletion || '').slice(0, 10),
    location: site.location || '', billingAddress: site.billingAddress || '',
  };
  const [f, setF] = useState({ ...was, reason: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const LABEL = {
    headUserId: 'Project engineer', pmUserId: 'Project manager', keeperUserId: 'Site store keeper',
    targetCompletion: 'Target completion',
    location: 'Location', billingAddress: 'Billing address',
  };
  const diff = Object.keys(LABEL).filter((k) => f[k] !== was[k]);
  const same = f.headUserId && f.headUserId === f.keeperUserId;
  const early = f.targetCompletion && site.startDate && f.targetCompletion < String(site.startDate).slice(0, 10);
  const ready = diff.length && f.reason.trim().length >= 4 && !same && !early && !busy;
  const onSite = users.filter((u) => u.department === 'Site');
  const siteUsers = onSite.length ? onSite : users;
  const pms = users.filter((u) => u.department === 'Project Manager');
  const changed = (k) => (diff.includes(k) ? { borderColor: 'var(--brand)' } : undefined);

  const save = async () => {
    setBusy(true);
    try {
      const body = { reason: f.reason.trim() };
      for (const k of diff) {
        body[k] = k.endsWith('UserId') ? Number(f[k]) : (f[k] || undefined);
      }
      await api.patch(`/sites/${site.id}`, body);
      toast(`${site.name} updated`, 'ok');
      onSaved();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };

  return (
    <Modal title={`Edit ${site.name}`} sub={`${site.code} · the client, branch and work order cannot change here`}
      onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Go back</button>
        <button className="btn pri" disabled={!ready} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
      </>}>
      <div className="row2">
        <Field label="Project engineer">
          <select className="inp" value={f.headUserId} onChange={set('headUserId')} style={changed('headUserId')}>
            {siteUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Project manager">
          <select className="inp" value={f.pmUserId} onChange={set('pmUserId')} style={changed('pmUserId')}>
            {/* a site that has one keeps one: it moves to someone else, it is not dropped */}
            {!was.pmUserId && <option value="">— not named yet —</option>}
            {pms.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Site store keeper">
          <select className="inp" value={f.keeperUserId} onChange={set('keeperUserId')} style={changed('keeperUserId')}>
            {siteUsers.filter((u) => String(u.id) !== f.headUserId || String(u.id) === was.keeperUserId)
              .map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Target completion" hint={early ? 'Cannot be before the start date' : undefined} bad={early}>
          <input className="inp" type="date" value={f.targetCompletion} onChange={set('targetCompletion')} style={changed('targetCompletion')} />
        </Field>
        <Field label="Location">
          <input className="inp" value={f.location} onChange={set('location')} style={changed('location')} />
        </Field>
      </div>
      <Field label="Billing address">
        <input className="inp" value={f.billingAddress} onChange={set('billingAddress')} style={changed('billingAddress')} />
      </Field>
      <Field label="Why the change (required, it goes into the site's history)">
        <textarea className="inp" rows={2} value={f.reason} onChange={set('reason')}
          placeholder="e.g. Client moved handover by three weeks" />
      </Field>
      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
        {!diff.length ? 'Change a field to save.'
          : same ? 'The project engineer and the store keeper must be different people.'
            : `${plural(diff.length, 'change')}: ${diff.map((k) => LABEL[k]).join(', ')}.${f.reason.trim().length < 4 ? ' Add a reason to save.' : ''}`}
      </div>
    </Modal>
  );
}
