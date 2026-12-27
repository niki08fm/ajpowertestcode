import { Fragment, useEffect, useMemo, useState } from 'react';
import { api, plural, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast, ItemPicker, Clamp, Code } from '../../components/ui';
import { Btn } from '../../components/proto';
import { Icon } from '../../components/icons';
import { M, D, inr, num } from '../../lib/fmt';
import { personName } from '../../components/ListCard';
import { MakePrefs, AddToMaster, Stepper } from './BoqList';
import DocFrame, { DocSteps } from '../../components/DocFrame';

/*
 * Work order amendment (Planning prototype, 25 Dec 2026).
 * The work order is what gets amended: in its own tab, quantities change
 * in place and new lines are added at the bottom. A new line needs its
 * BOQ items before it can go, so saving one asks to update the BOQ and
 * opens the BOQ with only the new lines to fill. Both go to the site's
 * GM, then Management, as one amendment; once approved the new lines are
 * on the work order and in the BOQ.
 */

const UNITS = ['m', 'nos', 'set', 'kg', 'lot', 'sqm', 'cum', 'ls'];
const n3 = (v) => Math.round(Number(v || 0) * 1000) / 1000;
const KEY = (boqId) => `ajp.wam.${boqId}`;
export const readDraft = (boqId) => { try { return JSON.parse(localStorage.getItem(KEY(boqId)) || 'null'); } catch { return null; } };
const writeDraft = (boqId, d) => localStorage.setItem(KEY(boqId), JSON.stringify(d));
const dropDraft = (boqId) => localStorage.removeItem(KEY(boqId));
const blankItem = () => ({ item: null, itemQty: '1', est: '', estManual: false, makes: [] });
const rateOf = (w) => (Number(w.supply_rate) || 0) + (Number(w.inst_rate) || 0);

/** What the server takes: quantity changes as deltas, new lines with their items. */
function payload(sheet, d) {
  const lines = sheet.woLines
    .filter((w) => d.to[w.boq_wo_line_id] !== undefined && d.to[w.boq_wo_line_id] !== '' && n3(d.to[w.boq_wo_line_id]) !== n3(w.effective_qty))
    .map((w) => ({ boqWoLineId: w.boq_wo_line_id, qty: n3(Number(d.to[w.boq_wo_line_id]) - Number(w.effective_qty)) }));
  const newLines = d.adds.map((l) => ({
    description: l.description.trim(), uom: l.uom, qty: Number(l.qty) || 0,
    supplyRate: Number(l.supplyRate) || 0, instRate: Number(l.instRate) || 0, estQty: Number(l.estQty === '' ? l.qty : l.estQty) || 0,
    items: (l.items || []).filter((x) => x.item).map((x) => ({
      itemId: x.item.id, itemQty: Number(x.itemQty), estQty: x.estManual && x.est !== '' ? Number(x.est) : null, makeIds: x.makes || [],
    })),
  }));
  return { reason: d.reason.trim(), lines, newLines };
}

/** A sent-back amendment, back on the sheet as it was sent. */
function seedFrom(sheet) {
  const o = sheet.open;
  if (!o || o.status !== 'RETURNED') return null;
  const to = {};
  o.lines.forEach((l) => { const w = sheet.woLines.find((x) => x.boq_wo_line_id === l.boqWoLineId); if (w) to[l.boqWoLineId] = String(n3(Number(w.effective_qty) + Number(l.qty))); });
  return {
    reason: o.reason || '', to,
    adds: o.newLines.map((nl) => ({
      description: nl.description, uom: nl.uom, qty: String(nl.qty), supplyRate: String(nl.supplyRate || ''), instRate: String(nl.instRate || ''),
      estQty: nl.qty ? String(nl.estQty) : '',
      items: nl.items.map((i) => ({ item: { id: i.itemId, code: i.code, name: i.name, uom: i.uom, makeList: i.makeList }, itemQty: String(i.itemQty),
        est: i.estQty == null ? '' : String(i.estQty), estManual: i.estQty != null, makes: i.makeIds })),
    })),
  };
}

/** The work order tab in amend mode: quantities in place, new lines at the bottom, why, then Save. */
export function WoAmendEdit({ boqId, woNo, nextNo, frame = {}, onCancel, onItems, onSent }) {
  const toast = useToast();
  const r = useApi(`/boq/${boqId}/amend-sheet`, [boqId]);
  const [d, setD] = useState(null);
  const [ask, setAsk] = useState(false);   // the confirm before it goes
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!r.data || d) return;
    setD(readDraft(boqId) || seedFrom(r.data) || { reason: '', to: {}, adds: [] });
  }, [r.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (d) writeDraft(boqId, d); }, [d, boqId]);   // the draft keeps itself
  const fr = { back: frame.back || onCancel, backLabel: frame.backLabel || woNo, sub: frame.sub };
  if (r.error) return <DocFrame {...fr} code={`Amend ${woNo}`}><div style={{ padding: 24 }}><ErrorNote error={r.error} onRetry={r.reload} /></div></DocFrame>;
  if (!r.data || !d) return <DocFrame {...fr} code={`Amend ${woNo}`}><div className="df-none"><Loading what="the work order" /></div></DocFrame>;
  const sheet = r.data;
  const set = (o) => setD((x) => ({ ...x, ...o }));
  const patchAdd = (n, o) => set({ adds: d.adds.map((x, k) => (k === n ? { ...x, ...o } : x)) });
  const old = sheet.woLines.reduce((a, w) => a + Number(w.effective_qty) * rateOf(w), 0);
  const qOf = (w) => (d.to[w.boq_wo_line_id] === undefined ? Number(w.effective_qty) : Number(d.to[w.boq_wo_line_id]) || 0);
  const tot = sheet.woLines.reduce((a, w) => a + qOf(w) * rateOf(w), 0)
    + d.adds.reduce((a, l) => a + (Number(l.qty) || 0) * ((Number(l.supplyRate) || 0) + (Number(l.instRate) || 0)), 0);
  const changed = sheet.woLines.filter((w) => d.to[w.boq_wo_line_id] !== undefined && d.to[w.boq_wo_line_id] !== '' && n3(d.to[w.boq_wo_line_id]) !== n3(w.effective_qty));
  const added = d.adds.filter((l) => l.description.trim());
  const delta = tot - old;
  const amNo = nextNo;
  const firstSno = Math.max(0, ...sheet.woLines.map((w) => Number(w.sno) || 0)) + 1;

  const check = () => {
    if (!changed.length && !added.length) { toast('Nothing has changed yet. Change a quantity or add a line.', 'bad'); return false; }
    if (changed.some((w) => qOf(w) <= 0)) { toast('A quantity cannot go to nothing. Type the new quantity.', 'bad'); return false; }
    const bad = d.adds.findIndex((l) => l.description.trim().length < 3 || l.qty === '' || Number.isNaN(Number(l.qty)));
    if (bad >= 0) { toast(`New line ${firstSno + bad}: type what the client added and its quantity (0 for RA).`, 'bad'); return false; }
    if (d.reason.trim().length < 5) { toast('Say why the work order changed, so it shows in the history.', 'bad'); return false; }
    return true;
  };
  // new lines need their BOQ items first: on to step 2; otherwise ask once, then send
  const next = () => { if (!check()) return; if (d.adds.length) { writeDraft(boqId, d); onItems(); } else setAsk(true); };
  const send = async () => {
    setBusy(true);
    try {
      const out = await api.post(`/boq/${boqId}/amendments`, payload(sheet, d));
      dropDraft(boqId); setAsk(false); toast(out.message || `${out.docNo} sent for approval.`, 'ok'); onSent();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  const pctD = old ? (delta / old) * 100 : 0;
  const addLine = () => set({ adds: [...d.adds, { description: '', uom: 'nos', qty: '', supplyRate: '', instRate: '', estQty: '', items: [blankItem()] }] });

  const back = sheet.open?.status === 'RETURNED' ? (
    <div className="am-back"><Icon name="alert" size={16} /><span><b>{`${sheet.open.docNo} was sent back${sheet.open.returned?.by ? ` by ${personName(sheet.open.returned.by)}` : ''}.`}</b>{sheet.open.returned?.note ? ` “${sheet.open.returned.note}”` : ' Change it and send it again.'}</span></div>
  ) : null;
  return (
    <DocFrame {...fr} code={`Amend ${woNo}`} tags={<span className="tag warn">{`Amendment ${amNo} · draft`}</span>}
      actions={<>
        <span className="bq-save ok" role="status"><Icon name="check" size={14} />Saved</span>
        <span className="df-chip">Lines added <b>{added.length}</b></span>
        <span className="df-chip">Quantities changed <b>{changed.length}</b></span>
        <span className="df-chip">Value <b className={delta >= 0 ? 'up' : 'dn'}>{`${delta >= 0 ? '+' : '−'}${Math.abs(pctD).toFixed(1)}%`}</b></span>
      </>}
      banner={back || d.adds.length ? <>{back}{d.adds.length ? <DocSteps step={1} labels={['Changes', 'Items for new lines']} /> : null}</> : null}
      foot={<>
        <button type="button" className="bq-link" onClick={addLine}><Icon name="plus" size={14} />Add a line</button>
        <span className="sp" />
        <Btn kind="ghost" onClick={() => { dropDraft(boqId); onCancel(); }}>Discard</Btn>
        <Btn kind="sec" onClick={onCancel}>Close</Btn>
        {d.adds.length
          ? <Btn kind="pri" icon="arrowRight" onClick={next}>{`Next: items for ${plural(d.adds.length, 'new line')}`}</Btn>
          : <Btn kind="pri" icon="send" disabled={busy} onClick={next}>Send for approval</Btn>}
      </>}>
      <div className="df-why"><label htmlFor="am-why">Why the change</label>
        <input id="am-why" className="inp" value={d.reason} placeholder="e.g. Client added 4 flood lights for the parking area, letter dated 22 Dec" onChange={(e) => set({ reason: e.target.value })} /></div>
      <table className="lt am-t">
        <thead><tr><th>Sl</th><th>Description</th><th>Unit</th><th className="r">Qty</th><th className="r">Supply rate</th><th className="r">Install rate</th><th className="r">Value</th><th /></tr></thead>
        <tbody>
          {sheet.woLines.map((w) => {
            const ch = changed.includes(w);
            return (
              <tr key={w.boq_wo_line_id} className={ch ? 'chg' : ''}>
                <td>{w.sno}</td><td className="wrap">{w.description}</td><td>{w.uom}</td>
                <td className="r"><input className="inp sm r qin" inputMode="decimal" aria-label={`Quantity of line ${w.sno}`}
                  value={d.to[w.boq_wo_line_id] ?? String(n3(w.effective_qty))}
                  onChange={(e) => set({ to: { ...d.to, [w.boq_wo_line_id]: e.target.value.replace(/[^\d.]/g, '') } })} />
                  {ch ? <small className="was">{`was ${num(w.effective_qty)}`}</small> : null}</td>
                <td className="r">{inr(w.supply_rate)}</td><td className="r">{inr(w.inst_rate)}</td>
                <td className="r">{inr(qOf(w) * rateOf(w))}</td><td />
              </tr>
            );
          })}
          {d.adds.map((l, n) => (
            <tr key={`n${n}`} className="nw">
              <td>{firstSno + n}</td>
              <td><span className="am-desc"><input className="inp sm" value={l.description} placeholder="What the client added" aria-label="New line description" autoFocus={!l.description && n === d.adds.length - 1}
                onChange={(e) => patchAdd(n, { description: e.target.value })} /><span className="newtag">New</span></span></td>
              <td><select className="inp sm" value={l.uom} aria-label="Unit" onChange={(e) => patchAdd(n, { uom: e.target.value })}>{UNITS.concat(UNITS.includes(l.uom) ? [] : [l.uom]).map((u) => <option key={u}>{u}</option>)}</select></td>
              <td className="r"><input className="inp sm r qin" inputMode="decimal" value={l.qty} aria-label="Quantity" onChange={(e) => patchAdd(n, { qty: e.target.value.replace(/[^\d.]/g, '') })} /></td>
              <td className="r"><input className="inp sm r" inputMode="decimal" value={l.supplyRate} aria-label="Supply rate" onChange={(e) => patchAdd(n, { supplyRate: e.target.value.replace(/[^\d.]/g, '') })} /></td>
              <td className="r"><input className="inp sm r" inputMode="decimal" value={l.instRate} aria-label="Install rate" onChange={(e) => patchAdd(n, { instRate: e.target.value.replace(/[^\d.]/g, '') })} /></td>
              <td className="r">{inr((Number(l.qty) || 0) * ((Number(l.supplyRate) || 0) + (Number(l.instRate) || 0)))}</td>
              <td><button type="button" className="dv-ib" aria-label="Remove new line" onClick={() => set({ adds: d.adds.filter((_, k) => k !== n) })}><Icon name="x" size={15} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {ask ? <SendAsk n={amNo} woNo={woNo} delta={pctD} added={added.length} changed={changed.length} why={d.reason} busy={busy} onClose={() => setAsk(false)} onSend={send} /> : null}
    </DocFrame>
  );
}

/** The BOQ, opened by an amendment: only the new lines, each with its items, then Send. */
export function AmendBoqPage({ boqId, onBack, onSent, frame = {} }) {
  const toast = useToast();
  const r = useApi(`/boq/${boqId}/amend-sheet`, [boqId]);
  const [d, setD] = useState(() => readDraft(boqId));
  const [busy, setBusy] = useState(false);
  const [addTo, setAddTo] = useState(null);
  const [ask, setAsk] = useState(false);
  useEffect(() => { if (d) writeDraft(boqId, d); }, [d, boqId]);
  const sheet = r.data;
  const firstSno = sheet ? Math.max(0, ...sheet.woLines.map((w) => Number(w.sno) || 0)) + 1 : 1;
  const gap = (l) => {
    if (Number(l.qty) > 0 && !(Number(l.estQty === '' ? l.qty : l.estQty) > 0)) return 'type its estimate';
    if (!(l.items || []).some((x) => x.item)) return 'add the items it needs';
    if (l.items.some((x) => x.item && !(Number(x.itemQty) > 0))) return 'every item needs an item qty';
    return null;
  };
  const gaps = useMemo(() => (d ? d.adds.map(gap) : []), [d]);
  const fr = { back: onBack, backLabel: frame.backLabel || 'Work order', sub: frame.sub };
  if (r.error) return <DocFrame {...fr} code="Amendment"><div style={{ padding: 24 }}><ErrorNote error={r.error} onRetry={r.reload} /></div></DocFrame>;
  if (!sheet) return <DocFrame {...fr} code="Amendment"><div className="df-none"><Loading what="the BOQ" /></div></DocFrame>;
  const woNo = sheet.workOrder.clientWoNo || sheet.workOrder.docNo;
  if (!d || !d.adds.length) {
    return (
      <DocFrame {...fr} code={`Amend ${woNo}`} sub={fr.sub || sheet.site.name}
        foot={<><span className="sp" /><Btn kind="pri" onClick={onBack}>Back to the work order</Btn></>}>
        <div className="df-none">There are no new lines waiting for items. Amend the work order first.</div>
      </DocFrame>
    );
  }
  const patch = (n, fn) => setD((x) => ({ ...x, adds: x.adds.map((l, k) => (k === n ? fn(l) : l)) }));
  const patchItem = (n, j, o) => patch(n, (l) => ({ ...l, items: l.items.map((x, k) => (k === j ? { ...x, ...o } : x)) }));
  const changed = sheet.woLines.filter((w) => d.to[w.boq_wo_line_id] !== undefined && d.to[w.boq_wo_line_id] !== '' && n3(d.to[w.boq_wo_line_id]) !== n3(w.effective_qty));
  const itemsIn = d.adds.reduce((a, l) => a + l.items.filter((x) => x.item).length, 0);
  const ready = d.adds.filter((_, n) => !gaps[n]).length;
  const allReady = ready === d.adds.length;
  const check = () => {
    const g = gaps.findIndex(Boolean);
    if (g >= 0) { toast(`Line ${firstSno + g}: ${gaps[g]}`, 'bad'); return; }
    setAsk(true);
  };
  const send = async () => {
    setBusy(true);
    try {
      const out = await api.post(`/boq/${boqId}/amendments`, payload(sheet, d));
      dropDraft(boqId); setAsk(false); toast(out.message || `${out.docNo} sent for approval.`, 'ok'); onSent();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  const old = sheet.woLines.reduce((a, w) => a + Number(w.effective_qty) * rateOf(w), 0);
  const tot = sheet.woLines.reduce((a, w) => a + (d.to[w.boq_wo_line_id] === undefined || d.to[w.boq_wo_line_id] === '' ? Number(w.effective_qty) : Number(d.to[w.boq_wo_line_id]) || 0) * rateOf(w), 0)
    + d.adds.reduce((a, l) => a + (Number(l.qty) || 0) * ((Number(l.supplyRate) || 0) + (Number(l.instRate) || 0)), 0);
  const pctD = old ? ((tot - old) / old) * 100 : 0;
  const pct = Math.round((ready / d.adds.length) * 100);
  return (
    <DocFrame {...fr} code={`Amend ${woNo}`} sub={fr.sub || sheet.site.name} progress={pct}
      tags={<><span className="tag warn">Amendment · draft</span><span className="tag df-pct">{`${pct}% ready`}</span></>}
      actions={<>
        <span className="bq-save ok" role="status"><Icon name="check" size={14} />Saved</span>
        <span className="df-chip">Quantities changed <b>{changed.length}</b></span>
        <span className="df-chip">Value <b className={pctD >= 0 ? 'up' : 'dn'}>{`${pctD >= 0 ? '+' : '−'}${Math.abs(pctD).toFixed(1)}%`}</b></span>
      </>}
      info={<>
        <div><small>Why</small><b>{d.reason}</b></div>
        <div><small>Items added</small><b>{itemsIn}</b></div>
        {changed.length ? <div><small>Also changed</small><b>{changed.map((w) => `line ${w.sno} ${num(w.effective_qty)} → ${num(d.to[w.boq_wo_line_id])}`).join(', ')}</b></div> : null}
        <div className="df-how"><Icon name="info" size={15} />Only the new lines need items. Lines whose quantity changed keep their items, and their BOQ quantities follow. Nothing changes until it is approved.</div>
      </>}
      banner={<DocSteps step={2} labels={['Changes', 'Items for new lines']} onStep={(n) => (n === 1 ? onBack() : null)} />}
      foot={<>
        {canWrite('/items') ? <button type="button" className="bq-link" onClick={() => setAddTo(d.adds.length - 1)}><Icon name="plus" size={14} />New item in the master</button> : null}
        <span className="sp" />
        <Btn kind="sec" icon="arrowLeft" onClick={onBack}>Back to the changes</Btn>
        <Btn kind="pri" icon="send" disabled={busy || !allReady} title={allReady ? '' : 'Every new line needs its items first'} onClick={check}>Send for approval</Btn>
      </>}>
      <table className="bq">
        <thead>
                <tr>
                  <th style={{ width: 52 }}>Sl</th><th style={{ width: 100 }}>Item code</th><th style={{ minWidth: 300 }}>Description</th><th style={{ width: 80 }}>Unit</th>
                  <th className="c" style={{ width: 120 }}>Item qty</th><th className="r" style={{ width: 96 }}>BOQ qty</th><th className="r" style={{ width: 110 }}>Estimate</th>
                  <th style={{ width: 180 }}>Makes</th><th style={{ width: 44 }} />
                </tr>
              </thead>
        <tbody>
                {d.adds.map((l, n) => {
                  const sno = firstSno + n;
                  const ra = Number(l.qty) === 0;
                  const est = l.estQty === '' ? l.qty : l.estQty;
                  const childEst = (x) => (x.estManual ? x.est : est === '' ? '' : n3((Number(x.itemQty) || 0) * (Number(est) || 0)));
                  return (
                    <Fragment key={n}>
                      <tr className="wo-row">
                        <td className="sn"><b>{sno}</b></td><td />
                        <td className="clamp-td"><Clamp bold text={l.description} /><small><span className="newtag" style={{ marginLeft: 0, marginRight: 6 }}>New</span>
                          {gaps[n] ? <span style={{ color: 'var(--st-attn)', fontWeight: 600 }}>{`Needs: ${gaps[n]}`}</span> : plural(l.items.filter((x) => x.item).length, 'item')}</small></td>
                        <td>{l.uom}</td>
                        <td /><td className="r mono"><b>{ra ? 'RA' : num(l.qty)}</b></td>
                        <td><input className="inp rt" inputMode="decimal" value={est} placeholder={ra ? 'RA' : undefined} aria-label={`Estimate for line ${sno}`}
                          onChange={(e) => patch(n, (x) => ({ ...x, estQty: e.target.value.replace(/[^\d.]/g, '') }))} /></td>
                        <td /><td />
                      </tr>
                      {l.items.map((x, j) => (
                        <tr key={j} className="kid">
                          <td>{`${sno}${String.fromCharCode(97 + j)}`}</td>
                          <td>{x.item?.code ? <Code>{x.item.code}</Code> : <span style={{ color: 'var(--faint)' }}>—</span>}</td>
                          <td><ItemPicker value={x.item} placeholder="Type any part of the code or name…" autoFocus={!x.item && j === l.items.length - 1 && n === 0}
                            onPick={(it) => patchItem(n, j, { item: it, makes: [] })} /></td>
                          <td>{x.item?.uom || <span style={{ color: 'var(--faint)' }}>—</span>}</td>
                          <td className="c"><Stepper value={x.itemQty} label="Item qty per unit of the line" onChange={(v) => patchItem(n, j, { itemQty: v })} /></td>
                          <td className="r mono calc">{ra ? 'RA' : num(n3((Number(x.itemQty) || 0) * (Number(l.qty) || 0)))}</td>
                          <td><input className="inp rt" inputMode="decimal" value={childEst(x)} placeholder={ra ? 'RA' : undefined} aria-label="Estimate for this item"
                            onChange={(e) => patchItem(n, j, { est: e.target.value.replace(/[^\d.]/g, ''), estManual: true })} /></td>
                          <td><MakePrefs options={x.item?.makeList || []} value={x.makes || []} onChange={(v) => patchItem(n, j, { makes: v })} /></td>
                          <td className="r"><button className="btn sm ghost" aria-label="Remove this item" onClick={() => patch(n, (y) => ({ ...y, items: y.items.length > 1 ? y.items.filter((_, k) => k !== j) : [blankItem()] }))}><Icon name="x" size={14} /></button></td>
                        </tr>
                      ))}
                      <tr className="add-row"><td colSpan={2} /><td colSpan={8} className="bq-addrow">
                        <button type="button" className="bq-add" onClick={() => patch(n, (y) => ({ ...y, items: [...y.items, blankItem()] }))}><Icon name="plus" size={14} />Add an item: type its code or name</button>
                      </td></tr>
                    </Fragment>
                  );
                })}
              </tbody>
      </table>
      {addTo != null ? (
        <AddToMaster onClose={() => setAddTo(null)} onSaved={async (saved) => {
          const n = addTo; setAddTo(null);
          try {
            const it = await api.get(`/items/${saved.id}`);
            const item = it;
            patch(n, (l) => { const k = l.items.findIndex((x) => !x.item); const row = { ...blankItem(), item }; return { ...l, items: k >= 0 ? l.items.map((x, j) => (j === k ? row : x)) : [...l.items, row] }; });
          } catch (e) { toast(e.message, 'bad'); }
        }} />
      ) : null}
      {ask ? <SendAsk woNo={woNo} delta={pctD} added={d.adds.length} changed={changed.length} why={d.reason} busy={busy} onClose={() => setAsk(false)} onSend={send} /> : null}
    </DocFrame>
  );
}

const STATUS = {
  SUBMITTED: (a) => [a.chain?.level === 2 || a.chain?.levels === 1 ? 'With Management' : 'With the GM', 'info'],
  RETURNED: () => ['Sent back', 'bad'],
  APPROVED: () => ['Approved, in the BOQ', 'ok'],
  REJECTED: () => ['Rejected', 'bad'],
  DRAFT: () => ['Being prepared', 'warn'],
};

/** One amendment, in the middle of the screen: before and after, the lines it moved and the lines it added. */
export function AmendDialog({ amId, n, woNo, siteName, money = true, onClose, onOpenBoq }) {
  const r = useApi(`/boq/amendments/${amId}`, [amId]);
  const a = r.data;
  const [label, tone] = a ? (STATUS[a.status] || STATUS.DRAFT)(a) : ['', ''];
  const qv = a ? a.lines.reduce((s, l) => s + l.qty * (l.rate || 0), 0) : 0;
  const nv = a ? a.newLines.reduce((s, l) => s + l.qty * ((l.supplyRate || 0) + (l.instRate || 0)), 0) : 0;
  return (
    <Modal title={`Work order amendment ${n || ''}`.trim()} sub={`${a?.docNo ? `${a.docNo} · ` : ''}${woNo || ''}${siteName ? ` · ${siteName}` : ''}`} onClose={onClose}
      footer={<>{onOpenBoq ? <Btn kind="sec" icon="list" onClick={onOpenBoq}>Open BOQ</Btn> : null}<span className="sp" /><Btn kind="sec" onClick={onClose}>Close</Btn></>}>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !a ? <Loading what="the amendment" /> : (
        <>
          <div className="dv-grid">
            <div><small>Status</small><b><span className={`tag ${tone}`}>{label}</span></b></div>
            <div><small>Recorded</small><b>{D(a.submittedAt || a.at, true)}</b><span>{`by ${personName(a.by) || 'Planning'}`}</span></div>
            <div style={{ gridColumn: '1 / -1' }}><small>Why</small><b className="w5">{a.reason || '—'}</b></div>
          </div>
          {money ? (
            <div className="dv-stats">
              <div><small>Quantities changed</small><b>{a.lines.length}</b></div>
              <div><small>Lines added</small><b>{a.newLines.length}</b></div>
              <span className="sp" />
              <div><small>Value change</small><b className={qv + nv >= 0 ? 'up' : 'dn'}>{`${qv + nv >= 0 ? '+' : '−'}${M(Math.abs(qv + nv)).replace('−', '')}`}</b></div>
            </div>
          ) : null}
          {a.returned ? <div className="am-back" style={{ margin: 0 }}><Icon name="alert" size={16} /><span><b>{`Sent back by ${personName(a.returned.by) || 'the approver'}.`}</b>{a.returned.note ? ` “${a.returned.note}”` : ''}</span></div> : null}
          {a.lines.length ? (
            <div><div className="dv-sect">Quantities changed</div>
              <table className="lt dv-t"><thead><tr><th>Sl</th><th>Line</th><th className="r">Before</th><th className="r">After</th>{money ? <th className="r">Value</th> : null}</tr></thead>
                <tbody>{a.lines.map((l) => (
                  <tr key={l.id}><td>{l.sno}</td><td className="wrap">{l.description}</td><td className="r">{`${num(l.from)} ${l.uom}`}</td><td className="r"><b>{`${num(l.to)} ${l.uom}`}</b></td>
                    {money ? <td className={`r ${l.qty >= 0 ? 'up' : 'dn'}`}>{`${l.qty >= 0 ? '+' : '−'}${inr(Math.abs(l.qty * (l.rate || 0)))}`}</td> : null}</tr>))}</tbody></table>
            </div>) : null}
          {a.newLines.length ? (
            <div><div className="dv-sect">Lines added</div>
              <table className="lt dv-t"><thead><tr><th>Line</th><th className="r">Qty</th><th className="r">Items</th>{money ? <th className="r">Value</th> : null}</tr></thead>
                <tbody>{a.newLines.map((l) => (
                  <tr key={l.id}><td className="wrap">{l.description}</td><td className="r">{`${num(l.qty)} ${l.uom}`}</td><td className="r">{l.items?.length || 0}</td>
                    {money ? <td className="r">{inr(l.qty * ((l.supplyRate || 0) + (l.instRate || 0)))}</td> : null}</tr>))}</tbody></table>
            </div>) : null}
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>{a.status === 'APPROVED' ? 'The work order and the BOQ carry these changes. PRNs are measured against them.' : 'Nothing on the work order or the BOQ changes until it is approved.'}</p>
        </>
      )}
    </Modal>
  );
}

/**
 * The work order while its BOQ is not yet locked (no BOQ, a draft,
 * or sent back): the same screen as an amendment, but saving changes the
 * work order straight away. New lines then need their items in the BOQ.
 */
export function WoEditInline({ w, boqNo, frame = {}, onCancel, onSaved, onToBoq }) {
  const toast = useToast();
  const lines = w.lines || [];
  const [to, setTo] = useState({});
  const [adds, setAdds] = useState([]);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);
  const rate = (l) => (Number(l.supply_rate) || 0) + (Number(l.inst_rate) || 0);
  const qOf = (l) => (to[l.id] === undefined ? Number(l.qty) : Number(to[l.id]) || 0);
  const changed = lines.filter((l) => to[l.id] !== undefined && to[l.id] !== '' && n3(to[l.id]) !== n3(l.qty));
  const added = adds.filter((l) => l.description.trim());
  const old = lines.reduce((a, l) => a + Number(l.qty) * rate(l), 0);
  const tot = lines.reduce((a, l) => a + qOf(l) * rate(l), 0) + adds.reduce((a, l) => a + (Number(l.qty) || 0) * ((Number(l.supplyRate) || 0) + (Number(l.instRate) || 0)), 0);
  const delta = tot - old;
  const firstSno = Math.max(0, ...lines.map((l) => Number(l.sno) || 0)) + 1;
  const patchAdd = (n, o) => setAdds((xs) => xs.map((x, k) => (k === n ? { ...x, ...o } : x)));
  const save = async () => {
    if (!changed.length && !added.length) return toast('Nothing has changed yet. Change a quantity or add a line.', 'bad');
    const bad = adds.findIndex((l) => l.description.trim().length < 2 || l.qty === '' || !(Number(l.supplyRate) > 0 || Number(l.instRate) > 0));
    if (bad >= 0) return toast(`Line ${firstSno + bad}: type what the client added, its quantity (0 for RA) and a rate.`, 'bad');
    setBusy(true);
    try {
      for (const l of changed) {
        await api.put(`/work-orders/lines/${l.id}`, { description: l.description, uom: l.uom, qty: Number(to[l.id]), supplyRate: Number(l.supply_rate) || 0, instRate: Number(l.inst_rate) || 0 });
      }
      for (const l of added) {
        await api.post(`/work-orders/${w.id}/lines`, { description: l.description.trim(), uom: l.uom, qty: Number(l.qty) || 0, supplyRate: Number(l.supplyRate) || 0, instRate: Number(l.instRate) || 0 });
      }
      const said = [added.length ? plural(added.length, 'line') + ' added' : '', changed.length ? plural(changed.length, 'quantity', 'quantities') + ' changed' : ''].filter(Boolean).join(', ');
      toast(`Work order saved: ${said}.`, 'ok');
      if (added.length && boqNo) setAsk(added.length); else onSaved();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
    return undefined;
  };
  const pctD = old ? (delta / old) * 100 : 0;
  const woNo = w.clientWoNo || w.docNo;
  return (
    <DocFrame back={frame.back || onCancel} backLabel={frame.backLabel || woNo} sub={frame.sub} code={`Amend ${woNo}`}
      tags={<span className="tag neutral">{boqNo ? 'BOQ not locked yet' : 'No BOQ yet'}</span>}
      actions={<>
        <span className="df-chip">Lines added <b>{added.length}</b></span>
        <span className="df-chip">Quantities changed <b>{changed.length}</b></span>
        <span className="df-chip">Value <b className={delta >= 0 ? 'up' : 'dn'}>{`${delta >= 0 ? '+' : '−'}${Math.abs(pctD).toFixed(1)}%`}</b></span>
      </>}
      info={<div className="df-how"><Icon name="info" size={15} />{boqNo ? `${boqNo} is not locked yet, so the work order changes as soon as you save. New lines go on the BOQ to fill with their items.` : 'There is no BOQ yet, so the work order changes as soon as you save.'}</div>}
      foot={<>
        <button type="button" className="bq-link" onClick={() => setAdds((xs) => [...xs, { description: '', uom: 'nos', qty: '', supplyRate: '', instRate: '' }])}><Icon name="plus" size={14} />Add a line</button>
        <span className="sp" />
        <Btn kind="sec" onClick={onCancel}>Close</Btn>
        <Btn kind="pri" disabled={busy} onClick={save}>Save changes</Btn>
      </>}>
      <table className="lt am-t">
            <thead><tr><th>Sl</th><th>Description</th><th>Unit</th><th className="r">Qty</th><th className="r">Supply rate</th><th className="r">Install rate</th><th className="r">Value</th><th /></tr></thead>
            <tbody>
              {lines.map((l) => {
                const ch = changed.includes(l);
                return (
                  <tr key={l.id} className={ch ? 'chg' : ''}>
                    <td>{l.sno}</td><td className="wrap">{l.description}</td><td>{l.uom}</td>
                    <td className="r"><input className="inp sm r qin" inputMode="decimal" aria-label={`Quantity of line ${l.sno}`} value={to[l.id] ?? String(n3(l.qty))}
                      onChange={(e) => setTo((x) => ({ ...x, [l.id]: e.target.value.replace(/[^\d.]/g, '') }))} />
                      {ch ? <small className="was">{`was ${num(l.qty)}`}</small> : null}</td>
                    <td className="r">{inr(l.supply_rate)}</td><td className="r">{inr(l.inst_rate)}</td><td className="r">{inr(qOf(l) * rate(l))}</td><td />
                  </tr>
                );
              })}
              {adds.map((l, n) => (
                <tr key={`n${n}`} className="nw">
                  <td>{firstSno + n}</td>
                  <td><span className="am-desc"><input className="inp sm" value={l.description} placeholder="What the client added" aria-label="New line description" autoFocus={!l.description && n === adds.length - 1}
                    onChange={(e) => patchAdd(n, { description: e.target.value })} /><span className="newtag">New</span></span></td>
                  <td><select className="inp sm" value={l.uom} aria-label="Unit" onChange={(e) => patchAdd(n, { uom: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></td>
                  <td className="r"><input className="inp sm r qin" inputMode="decimal" value={l.qty} placeholder="RA" aria-label="Quantity" onChange={(e) => patchAdd(n, { qty: e.target.value.replace(/[^\d.]/g, '') })} /></td>
                  <td className="r"><input className="inp sm r" inputMode="decimal" value={l.supplyRate} aria-label="Supply rate" onChange={(e) => patchAdd(n, { supplyRate: e.target.value.replace(/[^\d.]/g, '') })} /></td>
                  <td className="r"><input className="inp sm r" inputMode="decimal" value={l.instRate} aria-label="Install rate" onChange={(e) => patchAdd(n, { instRate: e.target.value.replace(/[^\d.]/g, '') })} /></td>
                  <td className="r">{inr((Number(l.qty) || 0) * ((Number(l.supplyRate) || 0) + (Number(l.instRate) || 0)))}</td>
                  <td><button type="button" className="dv-ib" aria-label="Remove new line" onClick={() => setAdds((xs) => xs.filter((_, k) => k !== n))}><Icon name="x" size={15} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
      {ask ? (
        <Modal title="Add the new lines to the BOQ" sub={`${w.clientWoNo || w.docNo} · ${boqNo}`} onClose={() => { setAsk(null); onSaved(); }}
          footer={<><span className="sp" /><Btn kind="sec" onClick={() => { setAsk(null); onSaved(); }}>Not yet</Btn><Btn kind="pri" icon="list" onClick={() => { setAsk(null); onToBoq(); }}>Update the BOQ</Btn></>}>
          <p style={{ margin: 0 }}>{`The work order has ${plural(ask, 'new line')}. Each one needs the items it takes in ${boqNo} before the BOQ can be locked.`}</p>
        </Modal>
      ) : null}
    </DocFrame>
  );
}

/** The one question before an amendment goes: to whom, what changes, why. */
function SendAsk({ n, woNo, delta, added, changed, why, busy, onClose, onSend }) {
  return (
    <Modal title={n ? `Send amendment ${n} for approval` : 'Send the amendment for approval'} sub={woNo} onClose={onClose}
      footer={<><span className="sp" /><Btn kind="sec" onClick={onClose}>Cancel</Btn><Btn kind="pri" icon="send" disabled={busy} onClick={onSend}>{busy ? 'Sending…' : 'Send for approval'}</Btn></>}>
      <div className="rv-grid" style={{ marginBottom: 14 }}>
        <div><small>Goes</small><b>For approval</b><small>ending with Management</small></div>
        <div><small>Value change</small><b>{`${delta >= 0 ? '+' : '−'}${Math.abs(delta).toFixed(1)}%`}</b>
          <small>{[added ? plural(added, 'line') + ' added' : '', changed ? plural(changed, 'quantity', 'quantities') + ' changed' : ''].filter(Boolean).join(', ')}</small></div>
      </div>
      <p style={{ margin: '0 0 8px' }}><b>Why:</b> {why}</p>
      <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>The work order and BOQ change once it is approved. Until then the site works to the current version.</p>
    </Modal>
  );
}
