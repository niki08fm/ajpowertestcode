import { Fragment, useEffect, useMemo, useState } from 'react';
import { api, qty, qtyRa, dmy, plural } from '../../api';
import {
  useApi, Card, Empty, Loading, ErrorNote, Modal, Field, Banner, useToast, Code, Status, ItemPicker, Clamp,
} from '../../components/ui';
import { Icon } from '../../components/icons';
import { MakePrefs, MakeList } from './BoqList';
import { prnApproval } from '../../vocab';
import { PrnPeek, StageTag } from '../../components/PrnPeek';

const n3 = (v) => Math.round(Number(v || 0) * 1000) / 1000;

/* =====================================================================
   AMEND
   The same sheet as preparation. The quantity is typed once against the
   work order line and every item under it recomputes on the formula
   preparation already uses — item qty x the line quantity. Nobody
   retypes fifteen numbers to say the client added twenty points.
   ===================================================================== */
export function AmendSheet({ boqId, onClose, onDone }) {
  const toast = useToast();
  const { data, loading, error, reload } = useApi(`/boq/${boqId}/amend-sheet`, [boqId]);
  const [by, setBy] = useState({});          // boq_wo_line_id -> typed string
  const [reason, setReason] = useState('');
  const [adds, setAdds] = useState([]);      // new work-order lines, each with its BOQ items
  const [busy, setBusy] = useState(false);
  const [seeded, setSeeded] = useState(false);

  // one sent back comes back onto the sheet as it was sent, to change and send again
  useEffect(() => {
    if (!data || seeded) return;
    setSeeded(true);
    const o = data.open;
    if (!o || o.status !== 'RETURNED') return;
    setBy(Object.fromEntries(o.lines.map((l) => [l.boqWoLineId, String(l.qty)])));
    setReason(o.reason || '');
    setAdds(o.newLines.map((nl) => ({
      description: nl.description, uom: nl.uom, qty: String(nl.qty), supplyRate: String(nl.supplyRate || ''),
      instRate: String(nl.instRate || ''), estQty: nl.qty ? String(nl.estQty) : '',
      items: nl.items.map((i) => ({ item: { id: i.itemId, code: i.code, name: i.name, uom: i.uom, makeList: i.makeList }, itemQty: String(i.itemQty),
        est: i.estQty == null ? '' : String(i.estQty), estManual: i.estQty != null, makes: i.makeIds })),
    })));
  }, [data, seeded]);

  /** What each changed line becomes. Same arithmetic as the server. */
  const project = useMemo(() => {
    const out = {};
    for (const w of data?.woLines || []) {
      const raw = by[w.boq_wo_line_id];
      const amend = raw === undefined || raw === '' ? 0 : Number(raw);
      if (!amend || Number.isNaN(amend)) continue;
      const newQty = n3(Number(w.effective_qty) + amend);
      out[w.boq_wo_line_id] = {
        amend,
        newQty,
        newEst: n3(Number(w.effective_est) + amend),
        leavesNothing: newQty <= 0,
        items: Object.fromEntries(w.items.map((i) => {
          const iq = Number(i.item_qty);
          const newVar = n3(iq * (Number(w.var_qty) + amend));
          return [i.boq_line_id, {
            newBoqQty: n3(iq * newQty),
            newEst: n3(Number(i.est_qty) + newVar),
          }];
        })),
      };
    }
    return out;
  }, [by, data]);

  const blankItem = () => ({ item: null, itemQty: '1', est: '', estManual: false, makes: [] });
  const blankLine = () => ({ description: '', uom: '', qty: '', supplyRate: '', instRate: '', estQty: '', items: [blankItem()] });
  const patch = (n, fn) => setAdds((xs) => xs.map((x, k) => (k === n ? fn(x) : x)));
  const patchItem = (n, j, fn) => patch(n, (x) => ({ ...x, items: x.items.map((r, k) => (k === j ? fn(r) : r)) }));

  /** What is missing on a new line before it can go, in words; null when it is complete. */
  const lineGap = (l) => {
    if (l.description.trim().length < 3) return 'type the line as the client wrote it';
    if (!l.uom.trim()) return 'give it a unit';
    if (l.qty === '' || Number(l.qty) < 0 || Number.isNaN(Number(l.qty))) return 'type its quantity (0 for RA, rate only)';
    if (Number(l.qty) > 0 && !(Number(l.estQty) > 0)) return 'type its estimate';
    if (!l.items.some((r) => r.item)) return 'add its BOQ items';
    if (l.items.some((r) => r.item && !(Number(r.itemQty) > 0))) return 'every item needs an item qty';
    return null;
  };

  const touched = Object.values(project);
  const broken = touched.filter((p) => p.leavesNothing);
  const gaps = adds.map(lineGap);
  const open = data?.open;
  const waiting = open?.status === 'SUBMITTED';
  const nothing = !touched.length && !adds.length;

  const save = async () => {
    if (nothing) return toast('Change a quantity or add a new line', 'bad');
    if (broken.length) return toast('A cut cannot leave a line at nothing', 'bad');
    const g = gaps.findIndex(Boolean);
    if (g >= 0) return toast(`New line ${g + 1}: ${gaps[g]}`, 'bad');
    if (reason.trim().length < 5) return toast('Type why the work order changed', 'bad');
    setBusy(true);
    try {
      const r = await api.post(`/boq/${boqId}/amendments`, {
        reason: reason.trim(),
        lines: Object.entries(project).map(([id, p]) => ({ boqWoLineId: Number(id), qty: p.amend })),
        newLines: adds.map((l) => ({
          description: l.description.trim(), uom: l.uom.trim(), qty: Number(l.qty) || 0,
          supplyRate: Number(l.supplyRate) || 0, instRate: Number(l.instRate) || 0, estQty: Number(l.estQty) || 0,
          items: l.items.filter((x) => x.item).map((x) => ({
            itemId: x.item.id, itemQty: Number(x.itemQty),
            estQty: x.estManual && x.est !== '' ? Number(x.est) : null, makeIds: x.makes,
          })),
        })),
      });
      toast(r.message || `${r.docNo} sent for approval`, 'ok');
      onDone?.();
      onClose();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
    return undefined;
  };

  if (loading) return <Modal full title="Work order amendment" onClose={onClose}><Loading /></Modal>;
  if (error) {
    return (
      <Modal full title="Work order amendment" onClose={onClose}>
        <ErrorNote error={error} onRetry={reload} />
      </Modal>
    );
  }

  const nextSno = Math.max(0, ...data.woLines.map((w) => Number(w.sno) || 0)) + 1;
  const parts = [touched.length ? plural(touched.length, 'quantity change') : null, adds.length ? plural(adds.length, 'new line') : null].filter(Boolean);

  return (
    <Modal
      full
      title={waiting ? `${open.docNo} · with its approvers` : open?.status === 'RETURNED' ? `${open.docNo} · sent back` : 'Amend the work order'}
      sub={`${data.site.name} · ${data.docNo} · against ${data.workOrder.clientWoNo || data.workOrder.docNo}`}
      onClose={onClose}
      footer={waiting ? <><span className="sp" /><button className="btn" onClick={onClose}>Close</button></> : <>
        <span style={{ color: 'var(--muted)', fontSize: 12.5, marginRight: 'auto' }}>
          {parts.length ? `${parts.join(' · ')} · goes for approval` : 'Change a quantity, or add a new line'}
        </span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn pri" disabled={busy || nothing} onClick={save}>
          {open?.status === 'RETURNED' ? 'Send again' : 'Send for approval'}
        </button>
      </>}
    >
      <div className="vstack" style={{ padding: '4px 24px 24px' }}>
      {waiting ? (
        <>
          <Banner kind="info">
            <b>{open.docNo}</b> is with {open.chain?.level === 2 || open.chain?.levels === 1 ? 'Management' : 'the site’s GM'}{open.chain?.levels === 1 ? '' : ` (level ${open.chain?.level || 1} of ${open.chain?.levels || 2})`}.
            Nothing on the work order or the BOQ changes until it is approved. Another amendment can be raised once this one is decided.
          </Banner>
          <AmendmentView am={open} />
        </>
      ) : (
        <>
      {open?.status === 'RETURNED' && (
        <Banner kind="bad">
          <b>Sent back by {open.returned?.by || 'the approver'}.</b> Change it and send it again; approval starts again.
          {open.returned?.note && <div style={{ marginTop: 4 }}>“{open.returned.note}”</div>}
        </Banner>
      )}
      <Banner kind="info">
        Two kinds of change, sent for approval together: a <b>quantity change</b> on a work-order line (a plus to add, a minus to cut —
        the BOQ items under it recompute on their own), and a <b>new line</b> the client added, with its BOQ items. Nothing changes
        until it is approved.
      </Banner>

      {data.state === 'AMENDMENT_DUE' && (
        <Banner kind="warn">
          PRNs on this BOQ have gone past its estimate. Raising the line to cover what was actually
          asked for is what brings it back in line.
        </Banner>
      )}

      <Card title="Change quantities"
        sub="“Change by” is the only column you type. BOQ qty and the estimate follow from it. The client's own quantity is never overwritten.">
        <div className="tw">
          <table className="osheet">
            <thead>
              <tr>
                <th style={{ width: 62 }}>Sl no</th>
                <th style={{ width: 110 }}>Item code</th>
                <th style={{ minWidth: 260 }}>Description</th>
                <th style={{ width: 76 }}>Unit</th>
                <th className="rt" style={{ width: 82 }}>Item qty</th>
                <th className="rt" style={{ width: 92 }}>BOQ qty</th>
                <th className="rt" style={{ width: 92 }}>Estimate</th>
                <th className="rt" style={{ width: 104 }}>Change by</th>
                <th className="rt" style={{ width: 150 }}>Becomes</th>
              </tr>
            </thead>
            <tbody>
              {data.woLines.map((w) => {
                const p = project[w.boq_wo_line_id];
                return (
                  <Fragment key={w.boq_wo_line_id}>
                    <tr className="wo-row">
                      <td className="sn"><b>{w.sno}</b></td>
                      <td />
                      <td className="clamp-td">
                        <Clamp bold text={w.description} />
                        <small>
                          Work order line · {plural(w.item_count, 'item')}
                          {Number(w.var_qty) !== 0
                            && ` · contracted ${qtyRa(w.contracted_qty)}, amended by ${Number(w.var_qty) > 0 ? '+' : ''}${qty(w.var_qty)}`}
                        </small>
                      </td>
                      <td>{w.uom}</td>
                      <td />
                      <td className="rt mono"><b>{qtyRa(w.effective_qty)}</b></td>
                      <td className="rt mono">{qtyRa(w.effective_est, Number(w.effective_qty) === 0)}</td>
                      <td className="rt">
                        <input
                          className="inp rt" type="number" step="any" placeholder="+ / −" inputMode="decimal"
                          aria-label={`Change to work order line ${w.sno}: plus to add, minus to cut`}
                          value={by[w.boq_wo_line_id] ?? ''}
                          onChange={(e) => setBy((x) => ({ ...x, [w.boq_wo_line_id]: e.target.value }))}
                        />
                      </td>
                      <td className="rt mono">
                        {p ? (
                          p.leavesNothing
                            ? <Status tone="stopped" label="Leaves nothing"
                              hint={Number(w.effective_qty) === 0 ? 'This line is RA, rate only: there is no quantity to cut'
                                : 'A cut cannot take a line to zero'} />
                            : <><b>{qty(p.newQty)}</b><small>estimate {qty(p.newEst)}</small></>
                        ) : <span style={{ color: 'var(--faint)' }}>—</span>}
                      </td>
                    </tr>

                    {w.items.map((i) => {
                      const np = p?.items?.[i.boq_line_id];
                      return (
                        <tr key={i.boq_line_id} className="kid">
                          <td>{i.sno}</td>
                          <td><Code>{i.item_code}</Code></td>
                          <td>{i.item_name}</td>
                          <td>{i.uom}</td>
                          <td className="rt mono">{qty(i.item_qty)}</td>
                          <td className="rt mono">{qtyRa(i.boq_qty)}</td>
                          <td className="rt mono">
                            {qtyRa(i.effective_est, Number(i.boq_qty) === 0)}
                            {Number(i.var_qty) !== 0 && (
                              <small style={{ color: 'var(--brand)' }}>
                                incl. {Number(i.var_qty) > 0 ? '+' : ''}{qty(i.var_qty)} amended
                              </small>
                            )}
                          </td>
                          <td className="rt" style={{ color: 'var(--faint)' }}>
                            {np ? <small>calculated</small> : ''}
                          </td>
                          <td className="rt mono">
                            {np && !p.leavesNothing ? (
                              <>
                                <b>{qty(np.newBoqQty)}</b>
                                <small>est {qty(np.newEst)}</small>
                              </>
                            ) : <span style={{ color: 'var(--faint)' }}>—</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="New work-order lines"
        sub="A line the client added. Type it as the client wrote it, then its BOQ items: item qty is how many go into one unit of the line, the estimate follows the line's unless you type one. Makes in order of preference.">
        {adds.map((l, n) => {
          const sno = nextSno + n;
          const ra = l.qty !== '' && Number(l.qty) === 0;
          const value = (Number(l.qty) || 0) * ((Number(l.supplyRate) || 0) + (Number(l.instRate) || 0));
          const est = (r) => (r.estManual ? r.est : l.estQty === '' ? '' : n3((Number(r.itemQty) || 0) * (Number(l.estQty) || 0)));
          return (
            <div key={n} className="am-new">
              <div className="am-new-h">
                <span className="am-sno">{sno}</span>
                <b>{`New line ${n + 1}`}</b>
                <span className={gaps[n] ? 'warn-t' : 'muted'} style={{ fontSize: 12.5 }}>{gaps[n] ? `To send: ${gaps[n]}` : `Ready · ${plural(l.items.filter((r) => r.item).length, 'BOQ item')}`}</span>
                <span className="sp" />
                <button type="button" className="btn sm ghost" onClick={() => setAdds((xs) => xs.filter((_, k) => k !== n))}><Icon name="x" size={14} />Remove this line</button>
              </div>
              <div className="am-new-f">
                <Field label="Description, as the client wrote it">
                  <textarea className="inp" rows={2} value={l.description} placeholder="e.g. Supply and fixing of lobby light points with 2.5 sq mm FRLS wire"
                    onChange={(e) => patch(n, (x) => ({ ...x, description: e.target.value }))} />
                </Field>
                <div className="am-new-nums">
                  <Field label="Unit"><input className="inp" value={l.uom} placeholder="pts" onChange={(e) => patch(n, (x) => ({ ...x, uom: e.target.value }))} /></Field>
                  <Field label="Quantity" hint="0 for RA, rate only"><input className="inp rt" type="number" min="0" step="any" inputMode="decimal" value={l.qty} onChange={(e) => patch(n, (x) => ({ ...x, qty: e.target.value, estQty: x.estQty === '' || x.estQty === x.qty ? e.target.value : x.estQty }))} /></Field>
                  <Field label="Supply rate (₹)"><input className="inp rt" type="number" min="0" step="any" inputMode="decimal" value={l.supplyRate} onChange={(e) => patch(n, (x) => ({ ...x, supplyRate: e.target.value }))} /></Field>
                  <Field label="Installation rate (₹)"><input className="inp rt" type="number" min="0" step="any" inputMode="decimal" value={l.instRate} onChange={(e) => patch(n, (x) => ({ ...x, instRate: e.target.value }))} /></Field>
                  <Field label="Estimate" hint={ra ? 'RA: not needed' : 'what you expect to procure'}><input className="inp rt" type="number" min="0" step="any" inputMode="decimal" value={l.estQty} placeholder={ra ? 'RA' : ''} onChange={(e) => patch(n, (x) => ({ ...x, estQty: e.target.value }))} /></Field>
                  <div className="am-val"><small className="muted">Line value</small><b className="mono">{`₹${Math.round(value).toLocaleString('en-IN')}`}</b></div>
                </div>
              </div>
              <div className="tw">
                <table className="bq">
                  <thead>
                    <tr>
                      <th style={{ width: 62 }}>Sl no</th><th style={{ width: 110 }}>Item code</th><th style={{ minWidth: 280 }}>BOQ item</th><th style={{ width: 70 }}>Unit</th>
                      <th className="r" style={{ width: 88 }}>Item qty</th><th className="r" style={{ width: 92 }}>BOQ qty</th><th className="r" style={{ width: 96 }}>Estimate</th>
                      <th style={{ width: 170 }}>Make</th><th style={{ width: 44 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {l.items.map((r, j) => (
                      <tr key={j} className="kid">
                        <td>{`${sno}${String.fromCharCode(97 + j)}`}</td>
                        <td>{r.item?.code ? <Code>{r.item.code}</Code> : <span style={{ color: 'var(--faint)' }}>—</span>}</td>
                        <td><ItemPicker value={r.item} placeholder="Type any part of the code or name…" autoFocus={j === l.items.length - 1 && !r.item && j > 0}
                          onPick={(it) => patchItem(n, j, (x) => ({ ...x, item: it, makes: [] }))} /></td>
                        <td>{r.item?.uom || <span style={{ color: 'var(--faint)' }}>—</span>}</td>
                        <td><input className="inp rt" type="number" min="0" step="any" inputMode="decimal" value={r.itemQty} aria-label="Item qty per unit of the line"
                          onChange={(e) => patchItem(n, j, (x) => ({ ...x, itemQty: e.target.value }))} /></td>
                        <td className="r mono calc">{qtyRa(n3((Number(r.itemQty) || 0) * (Number(l.qty) || 0)), ra)}</td>
                        <td><input className="inp rt" type="number" min="0" step="any" inputMode="decimal" value={est(r)} placeholder={ra ? 'RA' : undefined} aria-label="Estimate for this item"
                          onChange={(e) => patchItem(n, j, (x) => ({ ...x, est: e.target.value, estManual: true }))} /></td>
                        <td><MakePrefs options={r.item?.makeList || []} value={r.makes} onChange={(v) => patchItem(n, j, (x) => ({ ...x, makes: v }))} /></td>
                        <td className="r"><button type="button" className="btn sm ghost" aria-label="Remove this item"
                          onClick={() => patch(n, (x) => ({ ...x, items: x.items.length > 1 ? x.items.filter((_, k) => k !== j) : [blankItem()] }))}><Icon name="x" size={14} /></button></td>
                      </tr>
                    ))}
                    <tr><td colSpan={9} style={{ paddingLeft: 26 }}>
                      <button type="button" className="btn sm" onClick={() => patch(n, (x) => ({ ...x, items: [...x.items, blankItem()] }))}><Icon name="plus" size={14} />{`Add item to line ${sno}`}</button>
                    </td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: adds.length ? 14 : 0 }}>
          <button type="button" className="btn" onClick={() => setAdds((xs) => [...xs, blankLine()])}><Icon name="plus" size={14} />Add a new work-order line</button>
          <span className="muted" style={{ fontSize: 13 }}>{adds.length ? `It comes on as line ${nextSno + adds.length} once approved.` : 'Only a quantity changing? Then there is nothing to add here.'}</span>
        </div>
      </Card>

      <div style={{ marginTop: 16 }}>
        <Field label="Why" hint="This goes with the amendment to the approvers and stays on the record. Be specific.">
          <textarea className="inp" rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. client added the lobby lighting and 20 points on the east riser, letter dated 20/11" />
        </Field>
      </div>
        </>
      )}
      </div>
    </Modal>
  );
}

/** An amendment as sent: its quantity changes and new lines, read-only. */
export function AmendmentView({ am }) {
  return (
    <>
      {am.lines.length ? (
        <Card title="Quantity changes" sub="The BOQ items under each line recompute on their own">
          <div className="tw"><table>
            <thead><tr><th style={{ width: 62 }}>Sl no</th><th>Line</th><th style={{ width: 76 }}>Unit</th><th className="rt" style={{ width: 90 }}>Now</th><th className="rt" style={{ width: 100 }}>Change</th><th className="rt" style={{ width: 90 }}>Becomes</th></tr></thead>
            <tbody>{am.lines.map((l) => (
              <tr key={l.id}><td className="sn">{l.sno}</td><td className="clamp-td"><Clamp bold text={l.description} /><small>{`${plural(l.items, 'BOQ item')} ${l.items === 1 ? 'follows' : 'follow'}`}</small></td><td>{l.uom}</td>
                <td className="rt mono">{qty(l.from)}</td><td className="rt mono"><b>{`${l.qty > 0 ? '+' : '−'}${qty(Math.abs(l.qty))}`}</b></td><td className="rt mono"><b>{qty(l.to)}</b></td></tr>
            ))}</tbody>
          </table></div>
        </Card>
      ) : null}
      {am.newLines.map((nl, n) => (
        <Card key={nl.id} title={`New line ${n + 1}`}
          sub={`${nl.qty ? `${qty(nl.qty)} ${nl.uom}` : `RA, rate only (${nl.uom})`} · supply ₹${nl.supplyRate.toLocaleString('en-IN')} + installation ₹${nl.instRate.toLocaleString('en-IN')} a unit · line value ₹${Math.round(nl.value).toLocaleString('en-IN')}${nl.qty ? ` · estimate ${qty(nl.estQty)}` : ''}`}>
          <Clamp bold className="clamp-lead" text={nl.description} />
          <div className="tw"><table>
            <thead><tr><th style={{ width: 110 }}>Item code</th><th>BOQ item</th><th style={{ width: 70 }}>Unit</th><th className="rt" style={{ width: 88 }}>Item qty</th><th className="rt" style={{ width: 92 }}>BOQ qty</th><th className="rt" style={{ width: 92 }}>Estimate</th><th style={{ width: 170 }}>Make</th></tr></thead>
            <tbody>{nl.items.map((i) => (
              <tr key={i.itemId}><td><Code>{i.code}</Code></td><td>{i.name}</td><td>{i.uom}</td><td className="rt mono">{qty(i.itemQty)}</td>
                <td className="rt mono">{nl.qty ? qty(i.boqQty) : 'RA'}</td><td className="rt mono">{nl.qty ? qty(i.est) : '—'}</td>
                <td><MakeList makes={i.makes.map((m, k) => ({ ...m, pref: k + 1 }))} /></td></tr>
            ))}</tbody>
          </table></div>
        </Card>
      ))}
      {am.reason ? <Card title="Why"><p style={{ margin: 0 }}>{am.reason}</p></Card> : null}
    </>
  );
}

/* =====================================================================
   HISTORY
   One BOQ read backwards: what was done to it, what each amendment
   moved, and every indent raised against it.
   ===================================================================== */
const csv = (rows) => rows.map((r) => r
  .map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c))
  .join(',')).join('\n');

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function BoqHistory({ boqId, onClose }) {
  const toast = useToast();
  const { data, loading, error, reload } = useApi(`/boq/${boqId}/history`, [boqId]);
  const { data: amendments } = useApi(`/boq/${boqId}/amendments`, [boqId]);
  const [tab, setTab] = useState('all');
  const [peek, setPeek] = useState(null);   // a PRN opened over the history, read-only

  const grab = async (ind) => {
    try {
      const full = await api.get(`/indents/${ind.id}`);
      download(`${ind.doc_no.replace(/\//g, '-')}.csv`, csv([
        ['PRN', ind.doc_no], ['Site', data.site.name], ['Raised', dmy(ind.indent_date)],
        ['Needed by', ind.needed_by ? dmy(ind.needed_by) : ''], ['Status', ind.status], [],
        ['Sl no', 'Item code', 'Item', 'Qty', 'Estimate', 'Past estimate'],
        ...full.lines.map((l) => [
          l.sno, l.item_code, l.item_name, l.qty, l.effective_est, l.over_qty,
        ]),
      ]));
      toast('Downloaded', 'ok');
    } catch (e) { toast(e.message, 'bad'); }
  };

  if (loading) return <Modal full title="History" onClose={onClose}><Loading /></Modal>;
  if (error) {
    return (
      <Modal full title="History" onClose={onClose}>
        <ErrorNote error={error} onRetry={reload} />
      </Modal>
    );
  }

  // every entry in the trail is one of three kinds, so it can be
  // filtered the way the chips say
  const kindOf = (e) => (/amend/i.test(e.action) ? 'amend'
    : /approv|sign|sent for|submit|return|lock/i.test(e.action) ? 'approval' : 'edit');
  const TONE = { amend: 'y', approval: 'g', edit: '' };
  const events = data.events.map((e) => ({ ...e, kind: kindOf(e) }));
  const tabs = [
    ['all', 'All', events.length],
    ['amendments', 'Amendments', amendments?.length || 0],
    ['edit', 'BOQ edits', events.filter((e) => e.kind === 'edit').length],
    ['approval', 'Locked and approvals', events.filter((e) => e.kind === 'approval').length],
    ['indents', 'PRNs', data.indents.length],
  ];
  const trail = tab === 'all' ? events : events.filter((e) => e.kind === tab);
  const when = (t) => {
    const d = new Date(t);
    return `${dmy(t)} · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  };

  return (
    <Modal
      full
      title={`History · ${data.docNo}`}
      sub={`${data.site.name} · every edit, approval and amendment, newest first. Nothing is overwritten.`}
      onClose={onClose}
      footer={<button className="btn" onClick={onClose}>Close</button>}
    >
      <div className="vstack" style={{ padding: '4px 24px 24px' }}>
      <div className="fchips" role="group" aria-label="Show">
        {tabs.map(([k, label, n]) => (
          <button key={k} type="button" className="fchip sm" aria-pressed={tab === k} onClick={() => setTab(k)}>
            <span>{label}</span><span className="n">{n}</span>
          </button>
        ))}
      </div>

      {(tab === 'all' || tab === 'edit' || tab === 'approval') && (
        <Card className="pad" >
          {trail.map((e, n) => (
            <div key={n} className="hist-row" style={n === 0 ? { borderTop: 0, paddingTop: 0 } : undefined}>
              <i className={/return/i.test(e.action) ? 'r' : TONE[e.kind]} />
              <div style={{ minWidth: 0 }}>
                <div className="h1"><b>{e.action}</b><time>{when(e.created_at)}</time></div>
                {e.detail && <div className="d">{e.detail}</div>}
                <div className="by">{e.by_name || 'System'} · {e.kind === 'amend' ? 'AMENDMENT' : e.kind === 'approval' ? (/lock/i.test(e.action) ? 'LOCKED' : 'APPROVAL') : 'BOQ EDIT'}</div>
              </div>
            </div>
          ))}
          {!trail.length && <div style={{ fontSize: 13.5, color: 'var(--muted)' }}>Nothing of this kind yet.</div>}
        </Card>
      )}

      {tab === 'amendments' && (
        (amendments || []).length ? (amendments.map((a) => (
          <Card key={a.id} title={`${a.docNo || 'Amended'} · ${a.status === 'APPROVED' ? `approved ${dmy(a.appliedAt || a.at)}` : a.status === 'RETURNED' ? 'sent back' : 'with its approvers'}`}
            sub={`${a.by || 'someone'} · ${dmy(a.at)} · ${a.reason}`}>
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 62 }}>Sl no</th><th>Line</th><th style={{ width: 76 }}>Unit</th>
                    <th className="rt" style={{ width: 90 }}>Was</th>
                    <th className="rt" style={{ width: 100 }}>Change</th>
                    <th className="rt" style={{ width: 90 }}>Became</th>
                  </tr>
                </thead>
                <tbody>
                  {a.lines.map((l, n) => (
                    <tr key={n}>
                      <td className="sn">{l.sno}</td>
                      <td className="clamp-td">{l.kind === 'WO_LINE'
                        ? <Clamp bold text={l.description} />
                        : <>{l.itemName}<small><Code>{l.itemCode}</Code> · recorded before amendments moved to the work order line</small></>}
                      </td>
                      <td>{l.uom || ''}</td>
                      <td className="rt mono">{l.from != null ? qty(l.from) : '—'}</td>
                      <td className="rt">
                        <span className="mono" style={{ fontWeight: 600 }}>
                          {Number(l.qty) > 0 ? '+' : Number(l.qty) < 0 ? '−' : ''}{qty(Math.abs(Number(l.qty)))}
                        </span>
                      </td>
                      <td className="rt mono"><b>{l.to != null ? qty(l.to) : '—'}</b></td>
                    </tr>
                  ))}
                  {(a.added || []).map((x, n) => (
                    <tr key={`n${n}`}>
                      <td className="sn">{x.sno || 'new'}</td>
                      <td className="clamp-td"><Clamp bold text={x.description} /><small>New line · {plural(x.items, 'BOQ item')}</small></td>
                      <td>{x.uom}</td>
                      <td className="rt mono">—</td>
                      <td className="rt"><span className="mono" style={{ fontWeight: 600 }}>{`+${qty(x.qty)}`}</span></td>
                      <td className="rt mono"><b>{qty(x.qty)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))) : (
          <Card><Empty title="Never amended">
            Nothing on this BOQ has moved since it was locked.
          </Empty></Card>
        )
      )}

      {tab === 'indents' && (
        <Card title="PRNs raised against this BOQ" sub="Every PRN, whatever became of it">
          {data.indents.length ? (
            <div className="tw">
              <table>
                <thead>
                  <tr>
                    <th>PRN</th><th>Raised</th><th>Needed by</th><th>By</th>
                    <th className="rt">Lines</th><th className="rt">Qty</th>
                    <th>Status</th><th>Delivered to site</th><th style={{ width: 170 }} />
                  </tr>
                </thead>
                <tbody>
                  {data.indents.map((i) => (
                    <tr key={i.id}>
                      <td><Code as="b">{i.doc_no}</Code></td>
                      <td className="mono">{dmy(i.indent_date)}</td>
                      <td className="mono">{i.needed_by ? dmy(i.needed_by) : '—'}</td>
                      <td>{i.raised_by_name || '—'}</td>
                      <td className="rt mono">{i.line_count}</td>
                      <td className="rt mono">{qty(i.total_qty)}</td>
                      <td>
                        <Status is={prnApproval(i)} />
                        {i.severity !== 'none' && (
                          <small><Status tone="attention" icon="alert" label={`${i.over_lines} past the estimate`} /></small>
                        )}
                      </td>
                      <td>
                        {i.status === 'APPROVED' && i.stage ? (
                          <>
                            <StageTag stage={i.stage} />
                            <small>{Number(i.to_deliver_qty) > 0
                              ? `${qty(i.at_site_qty)} of ${qty(i.indented_qty)} at site · ${qty(i.to_deliver_qty)} pending`
                              : 'Everything asked for is at site'}</small>
                          </>
                        ) : <span style={{ color: 'var(--faint)' }}>—</span>}
                      </td>
                      <td className="rt">
                        <button className="btn sm" onClick={() => setPeek(i.id)}>
                          View PRN
                        </button>{' '}
                        <button className="btn sm" onClick={() => grab(i)}>Download</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="Nothing raised yet">
              This BOQ is locked and ready; no PRN has been raised against it yet.
            </Empty>
          )}
        </Card>
      )}

      {peek && <PrnPeek id={peek} onClose={() => setPeek(null)} />}

      </div>
    </Modal>
  );
}
