import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BarTitle, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast, Clamp } from '../../components/ui';
import { Btn, Card, Banner, Tag } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { D, todayIso } from '../../lib/fmt';
import { XL } from '../../lib/xlsx';
import '../../prn.css';

const num = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('en-IN');
const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const ra = (v, isRa) => (isRa ? 'RA' : num(v));
const clean = (v) => v.replace(/[^\d.]/g, '');
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

/** The PRN sheet as an Excel file: the BOQ lines with an empty "This PRN" column to fill. */
function prnSheet(sheet) {
  const rows = [['Sl no', 'Item code', 'Description', 'Unit', 'BOQ qty', 'Estimate', 'Already requested', 'This PRN']];
  sheet.woLines.forEach((w) => {
    const isRa = !!Number(w.is_ra);
    rows.push([String(w.sno), '', w.description, w.uom, isRa ? 'RA' : r3(w.effective_qty), isRa ? 'RA' : r3(w.effective_est), '', '']);
    w.items.forEach((c) => rows.push([c.sno, c.item_code, c.item_name, c.uom, Number(c.is_ra) ? 'RA' : r3(c.boq_qty), Number(c.is_ra) ? 'RA' : r3(c.effective_est), r3(c.item_indented_qty), '']));
  });
  return XL.write([
    { name: 'PRN', header: true, widths: [8, 14, 52, 8, 11, 11, 16, 12], rows,
      validations: [{ type: 'decimal', op: 'greaterThanOrEqual', ref: 'H2:H2000', f: '0', title: 'This PRN', prompt: 'Quantity you need now. On a work-order line it fills every item under it.', error: 'Type a quantity of 0 or more' }] },
    { name: 'How to fill', wrap: true, widths: [100], rows: [[`How to fill the PRN — ${sheet.site.name} · ${sheet.docNo}`], ['Type the quantity you need in the “This PRN” column. Leave the rest blank.'],
      ['On a work-order line (1, 2, 3 …) the quantity fills every item under it, per unit of the line. On an item row (1a, 1b …) it is that item only, and wins over the line.'],
      ['Do not change the Sl no column. Save as .xlsx and upload it on the Raise a PRN screen.'], ['If quantities are already typed there, you are asked whether to replace them or add these to them.']] },
  ]);
}
function readPrnSheet(grid, sheet) {
  let head = -1; let ci = {};
  for (let r = 0; r < Math.min(grid.length, 10) && head < 0; r += 1) {
    const cells = grid[r].map((c) => String(c || '').trim().toLowerCase());
    const sl = cells.findIndex((c) => c === 'sl no' || c === 'sl. no' || c === 'sl');
    const q = cells.findIndex((c) => c === 'this prn' || c.includes('this prn') || c === 'qty');
    if (sl >= 0 && q >= 0) { head = r; ci = { sl, q }; }
  }
  if (head < 0) throw new Error('This is not the PRN sheet: the “Sl no” and “This PRN” headings were not found. Download the sheet from this screen and fill that.');
  const byLn = {}; const byItem = {}; let skipped = 0; const wo = {}; const item = {};
  sheet.woLines.forEach((w) => { byLn[String(w.sno).toLowerCase()] = w; w.items.forEach((c) => { byItem[String(c.sno).toLowerCase()] = c; }); });
  grid.slice(head + 1).forEach((row) => {
    const sl = String(row[ci.sl] ?? '').trim().toLowerCase(); const v = String(row[ci.q] ?? '').trim();
    if (!sl || !v) return;
    const n = Number(v.replace(/,/g, ''));
    if (!Number.isFinite(n) || n < 0) { skipped += 1; return; }
    if (n === 0) return;
    if (byItem[sl]) item[sl] = n; else if (byLn[sl]) wo[sl] = n; else skipped += 1;
  });
  const ask = {};
  sheet.woLines.forEach((w) => w.items.forEach((c) => {
    const k = String(c.sno).toLowerCase();
    if (item[k] != null) ask[c.boq_line_id] = item[k];
    else if (wo[String(w.sno).toLowerCase()] != null) ask[c.boq_line_id] = r3(Number(c.item_qty) * wo[String(w.sno).toLowerCase()]);
  }));
  return { ask, n: Object.keys(ask).length, skipped };
}

/**
 * Raise a PRN (design/prototype: SCR.PrnForm). The site's BOQ exactly as
 * prepared, work-order line by line. A quantity typed on the work-order
 * line fills every item under it (item qty × what was typed); any item can
 * be typed over. An item that comes in two or more makes (the BOQ's, or
 * else the item master's) is never ordered without one: the site chooses,
 * nothing is chosen for it. One make is that make; no makes is one item.
 * Or download the sheet, fill it in
 * Excel and upload it. Quantities only.
 * `keep`: where what is typed is held while the PRN is changed to
 * consumables and back (RaisePrn); `onChange` goes to that question.
 */
export default function PrnForm({ keep, onChange }) {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { allSites, siteId } = useApp();
  const ex = useApi(id ? `/indents/${id}` : null, [id]);
  const ready = (allSites || []).filter((s) => s.boq && ['LOCKED', 'AMENDMENT_DUE'].includes(s.boq.state));
  const [f, setF] = useState(keep?.boq || null);
  useEffect(() => { if (keep && f) keep.boq = f; }, [f, keep]);
  const [go, setGo] = useState(!!id || !!keep?.go);
  useEffect(() => { if (keep) keep.go = go; }, [go, keep]);
  const [up, setUp] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const mine = useApi(!id ? `/sitedesk/prns${siteId ? `?siteId=${siteId}` : ''}` : null, [siteId]);

  // the starting state: an existing PRN's lines, or the site in the top bar
  useEffect(() => {
    if (f) return;
    if (id) {
      if (!ex.data) return;
      const ask = {}; const make = {};
      (ex.data.lines || []).forEach((l) => { ask[l.boq_line_id] = String(r3(l.qty)); if (l.make_id) make[l.boq_line_id] = String(l.make_id); });
      setF({ site: String(ex.data.site.id), need: String(ex.data.neededBy || addDays(14)).slice(0, 10), ask, make, wo: {}, auto: {} });
    } else if (ready.length) {
      const pick = ready.find((s) => s.id === siteId) || ready[0];
      setF({ site: String(pick.id), need: addDays(14), ask: {}, make: {}, wo: {}, auto: {} });
    }
  }, [id, ex.data, ready.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // another site picked in the top bar: its own BOQ, nothing typed yet
  useEffect(() => {
    if (id || !siteId || !ready.some((s) => s.id === siteId)) return;
    setF((x) => (!x || x.site === String(siteId) ? x : { site: String(siteId), need: x.need, ask: {}, make: {}, wo: {}, auto: {} }));
  }, [siteId]); // eslint-disable-line react-hooks/exhaustive-deps

  const site = f ? (allSites || []).find((s) => String(s.id) === f.site) : null;
  const boqId = id ? ex.data?.boqId : site?.boq?.id;
  const sh = useApi(boqId ? `/indents/boq/${boqId}/sheet` : null, [boqId]);
  const head = <BarTitle title={id ? `Change ${ex.data?.docNo || ''}` : 'Raise a PRN'} back={id || !onChange ? () => nav(-1) : onChange} />;
  const type = <span className="cp-type" style={id ? { paddingRight: 14 } : null}>Billable{id ? null : <button type="button" onClick={onChange}>Change</button>}</span>;
  const body = (x) => <>{head}<div className="page-body" style={{ paddingTop: 20 }}><div>{type}</div>{x}</div></>;

  if (ex.error) return body(<ErrorNote error={ex.error} onRetry={ex.reload} />);
  // the project manager a sent PRN is waiting on may correct it, then approve it
  const byPm = !!(id && ex.data && ex.data.status === 'SUBMITTED' && ex.data.approval?.canApprove && ex.data.approval.waitingOn === 'PM');
  if (id && ex.data && !byPm && !['DRAFT', 'RETURNED'].includes(ex.data.status)) return body(<Banner tone="info">{`${ex.data.docNo} has been sent, so it cannot be changed here.`}</Banner>);
  if (!id && !ready.length) return body(<Banner tone="warn">No site of yours has an approved, locked BOQ yet, and a PRN is always raised against one. Planning prepares it; the GM and Management approve it.</Banner>);

  // before a new PRN: finish a draft, or be sure another PRN is wanted
  if (!id && !go && mine.data) {
    const drafts = mine.data.filter((p) => p.kind !== 'CONSUMABLE' && p.status === 'DRAFT' && p.mine);
    const open = mine.data.filter((p) => p.kind !== 'CONSUMABLE' && p.order === 2);
    if (drafts.length || open.length) {
      return body(
        <div style={{ maxWidth: '860px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {drafts.length ? (
            <Card title={drafts.length === 1 ? 'You have a draft PRN' : `You have ${drafts.length} draft PRNs`} flush>
              <DataTable tools={false} rows={drafts.map((p) => ({ id: p.docNo, proj: p.site, need: D(p.neededBy), what: p.what || 'nothing typed yet', _key: p.id, _id: p.id }))}
                cols={[{ k: 'id', label: 'Draft', kind: 'code', sub: 'proj' }, { k: 'need', label: 'Needed by' }, { k: 'what', label: 'What is on it' },
                  { k: 'x', label: '', render: (r) => <div className="gap" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}><Btn kind="sm pri" onClick={() => nav(`/indents/${r._id}/edit`)}>Continue it</Btn></div> }]} />
            </Card>
          ) : null}
          {open.length ? (
            <Card title={open.length === 1 ? 'One PRN is still open' : `${open.length} PRNs are still open`} flush>
              <DataTable tools={false} rows={open.map((p) => ({ id: p.docNo, raised: `raised ${D(p.raised)}`, st: p.stage, pend: p.status === 'APPROVED' ? p.stillToCome : p.what, need: D(p.neededBy), _key: p.id, onClick: () => nav(`/indents/${p.id}`) }))}
                cols={[{ k: 'id', label: 'PRN', kind: 'code', sub: 'raised' }, { k: 'st', label: 'Status', kind: 'tag' }, { k: 'pend', label: 'Still to come' }, { k: 'need', label: 'Needed by' }]} />
            </Card>
          ) : null}
          <div className="card pad" style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ flex: 1, minWidth: '240px' }}><b>{drafts.length && open.length ? 'Still want a new PRN?' : drafts.length ? 'Start a new PRN instead?' : 'Raise another PRN anyway?'}</b></span>
            <Btn onClick={() => nav(-1)}>Cancel</Btn><Btn kind="pri" icon="plus" onClick={() => setGo(true)}>Raise a new PRN</Btn>
          </div>
        </div>,
      );
    }
  }
  if (!f || sh.error) return body(sh.error ? <ErrorNote error={sh.error} onRetry={sh.reload} /> : <Loading what="the BOQ" />);
  if (!sh.data) return body(<Loading what="the BOQ" />);

  // a PRN that is with its approver already holds its quantities on the BOQ: take them off, so a line is not counted against itself
  const held = {}; const heldItem = {};
  if (byPm) (ex.data.lines || []).forEach((l) => { held[l.boq_line_id] = (held[l.boq_line_id] || 0) + Number(l.qty); heldItem[l.item_id] = (heldItem[l.item_id] || 0) + Number(l.qty); });
  const S = !byPm ? sh.data : { ...sh.data, woLines: sh.data.woLines.map((w) => ({ ...w, items: w.items.map((c) => ({ ...c,
    balance: Number(c.balance) + (held[c.boq_line_id] || 0), committed_qty: Number(c.committed_qty) - (held[c.boq_line_id] || 0),
    item_indented_qty: Math.max(0, Number(c.item_indented_qty) - (heldItem[c.item_id] || 0)) })) })) };
  const pol = S.policy; const stop = !pol.overAllow;
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const items = S.woLines.flatMap((w) => w.items.map((c) => ({ w, c })));
  const rows = items.map(({ w, c }) => {
    const typed = Number(f.ask[c.boq_line_id]) || 0;
    const isRa = !!Number(c.is_ra);
    const free = isRa && !stop;
    const bal = Math.max(0, Number(c.balance) || 0);
    const over = free ? 0 : Math.max(0, typed - bal);
    const lim = c.ceiling_qty == null ? Infinity : Number(c.ceiling_qty);
    const bad = over > 0.0005 && (stop || Number(c.committed_qty) + typed > lim + 0.0005);
    return { w, c, typed, over, bad, free, isRa, pct: Number(c.effective_est) ? (over / Number(c.effective_est)) * 100 : 0 };
  });
  const asked = rows.filter((r) => r.typed > 0);
  const overRows = asked.filter((r) => r.over > 0.0005);
  // two or more makes: the site must choose; one make is that make
  const makeOf = (c) => f.make[c.boq_line_id] || (c.makes?.length === 1 ? String(c.makes[0].id) : '');
  const noMake = asked.filter((r) => r.c.makes?.length > 1 && !makeOf(r.c));
  const roll = {}; const order = [];
  asked.forEach((r) => { const k = `${r.c.item_id}-${makeOf(r.c)}`; if (!roll[k]) { order.push(k); roll[k] = 1; } });
  const setWo = (w, v) => {
    const n = Number(v); const a = { ...f.ask }; const au = { ...f.auto }; const wo = { ...f.wo, [w.wo_line_id]: v };
    w.items.forEach((c) => { if (!v || !(n > 0)) { delete a[c.boq_line_id]; delete au[c.boq_line_id]; } else { a[c.boq_line_id] = String(r3(Number(c.item_qty) * n)); au[c.boq_line_id] = 1; } });
    set({ ask: a, wo, auto: au });
  };
  const setItem = (k, v) => { const au = { ...f.auto }; delete au[k]; set({ ask: { ...f.ask, [k]: v }, auto: au }); };
  const lines = asked.map((r) => ({ boqLineId: r.c.boq_line_id, qty: r.typed, ...(makeOf(r.c) ? { makeId: Number(makeOf(r.c)) } : {}) }));
  const save = async (send) => {
    setBusy(true);
    try {
      let out;
      if (byPm) {
        // corrected by the project manager: saved on the PRN as it stands, and approved in the same go if asked
        await api.put(`/indents/${id}`, { neededBy: f.need, lines });
        if (send) await api.post(`/indents/${id}/decide`, { action: 'APPROVED' });
        toast(`${ex.data.docNo} ${send ? 'changed and approved.' : 'changed. It is still waiting for your approval.'}`, 'ok');
        nav(`/indents/${id}`);
        return;
      }
      if (id) {
        await api.put(`/indents/${id}`, { neededBy: f.need, lines });
        if (send) await api.post(`/indents/${id}/submit`, {});
        out = { id: Number(id), docNo: ex.data.docNo };
      } else {
        out = await api.post('/indents', { siteId: Number(f.site), indentDate: todayIso(), neededBy: f.need, lines, send });
      }
      if (keep) delete keep.boq;
      toast(`${out.docNo || 'The PRN'} ${send ? 'sent for approval.' : 'saved as a draft.'}`, 'ok');
      nav(`/indents/${out.id}`);
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  const send = () => { if (overRows.length && !overRows.some((r) => r.bad)) { setConfirm(true); return; } save(true); };
  const take = (r, how) => {
    const a = how === 'replace' ? {} : { ...f.ask };
    Object.keys(r.ask).forEach((k) => { a[k] = String(how === 'add' ? r3((Number(a[k]) || 0) + r.ask[k]) : r.ask[k]); });
    set({ ask: a, wo: {}, auto: {} }); setUp(null);
    toast(`${r.n} ${r.n === 1 ? 'item line' : 'item lines'} ${how === 'add' ? 'added from' : 'filled from'} ${r.file}${r.skipped ? ` · ${r.skipped} rows skipped (not on this BOQ, or not a number)` : ''}.`);
  };
  const onFile = async (e) => {
    const file = e.target.files && e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const r = readPrnSheet(await XL.readFile(file), S);
      if (!r.n) throw new Error(`No quantities found in the “This PRN” column of ${file.name}.`);
      r.file = file.name;
      if (Object.values(f.ask).some((v) => Number(v) > 0)) setUp(r); else take(r, 'replace');
    } catch (err) { toast(err.message || 'That file could not be read', 'bad'); }
  };
  const getSheet = async () => {
    try { const r = await XL.save(`PRN sheet - ${S.site.name} - ${S.docNo.replace(/\//g, '-')}.xlsx`, prnSheet(S)); if (r === 'saved') toast('PRN sheet downloaded. Fill “This PRN” and upload it here.'); }
    catch (err) { toast(err.message, 'bad'); }
  };
  const amendDue = S.woLines.some((w) => w.items.some((c) => Number(c.over_qty) > 0));

  return (
    <>
      {head}
      <div className="cp">
        {byPm ? <p className="cp-alert"><b>{`${ex.data.docNo} is waiting for your approval.`}</b></p> : null}
        {ex.data?.status === 'RETURNED' ? <p className="cp-alert bad"><b>Sent back: </b>{[...(ex.data.events || [])].reverse().find((e) => e.action === 'RETURNED')?.note || ''}</p> : null}
        {amendDue || stop ? <p className="cp-alert">{amendDue ? 'Some lines are already past the estimate and wait for an amendment.' : ''}{amendDue && stop ? ' ' : ''}{stop ? 'This BOQ stops at its estimate: a PRN cannot ask for more.' : ''}</p> : null}
        <div className="cp-row">
          {type}
          <Btn kind="sm" icon="down" onClick={getSheet}>Download sheet</Btn>
          <label className="btn sm"><Icon name="up" size={15} />Upload filled sheet<input type="file" accept=".xlsx,.csv" aria-label="Upload the filled PRN sheet" style={{ display: 'none' }} onChange={onFile} /></label>
          <span className="sp" />
          {!id && allSites.length > 1 && String(siteId) !== f.site ? <label className="cp-lab">Site <select className="inp" value={f.site} onChange={(e) => setF({ site: e.target.value, need: f.need, ask: {}, make: {}, wo: {}, auto: {} })}>{ready.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label> : null}
          <label className="cp-lab">Needed at site by <input className="inp" type="date" min={todayIso()} value={f.need} onChange={(e) => set({ need: e.target.value })} /></label>
        </div>
        <section className="cp-card cp-grow">
          <div className="cp-sc"><table className="lt cp-t">
            <thead><tr><th>Sl no</th><th>Item code</th><th>Description</th><th>Unit</th><th className="r">BOQ qty</th><th className="r">Estimate</th><th className="r">Already asked</th><th className="r">This PRN</th><th>Against estimate</th></tr></thead>
            <tbody>
              {S.woLines.filter((w) => w.items.length).map((w) => {
                const mineRows = rows.filter((r) => r.w === w); const wv = f.wo[w.wo_line_id] || '';
                const isRa = !!Number(w.is_ra);
                return [
                  <tr key={`w${w.wo_line_id}`} className="wo">
                    <td className="hs">{w.sno}</td><td className="hs" />
                    <td className="nmc clamp-td"><Clamp bold text={w.description} /></td>
                    <td data-l="Unit">{w.uom}</td><td className="r" data-l="BOQ qty">{ra(w.effective_qty, isRa)}</td><td className="r" data-l="Estimate">{ra(w.effective_est, isRa)}</td><td className="hs" />
                    <td className="r" data-l="This PRN"><input className="inp num q" placeholder="Qty" inputMode="decimal" title="Fills every item under this line"
                      aria-label={`Quantity for work order line ${w.sno}; fills every item under it`} value={wv} onChange={(e) => setWo(w, clean(e.target.value))} /></td>
                    <td className="hs" />
                  </tr>,
                  ...mineRows.map((r) => {
                    const c = r.c; const auto = f.auto[c.boq_line_id];
                    return (
                      <tr key={c.boq_line_id} className={`kid${r.typed ? ' has' : ''}`}>
                        <td className="hs">{c.sno}</td><td className="hs"><span className="code">{c.item_code}</span></td>
                        <td className="nmc">{c.item_name}
                          {c.makes?.length > 1 ? (
                            <select className={`inp mk${r.typed > 0 && !makeOf(c) ? ' need' : ''}`} aria-label={`Make for ${c.item_name}`} aria-invalid={r.typed > 0 && !makeOf(c) ? 'true' : undefined} style={{ display: 'block', marginTop: 6 }}
                              value={makeOf(c)} onChange={(e) => set({ make: { ...f.make, [c.boq_line_id]: e.target.value } })}>
                              <option value="" disabled>{`Choose a make (${c.makes.length})`}</option>
                              {c.makes.map((m) => <option key={m.id} value={m.id}>{m.pref ? `Preference ${m.pref} · ${m.name}` : m.name}</option>)}
                            </select>
                          ) : c.makes?.length === 1 ? <span className="sub">{c.makes[0].name}</span> : null}
                        </td>
                        <td data-l="Unit">{c.uom}</td><td className="r" data-l="BOQ qty">{ra(c.boq_qty, r.isRa)}</td>
                        <td className="r" data-l="Estimate">{ra(c.effective_est, r.isRa)}{Number(c.var_qty) ? <span className="sub">{`incl. ${Number(c.var_qty) > 0 ? '+' : ''}${num(c.var_qty)} amended`}</span> : null}</td>
                        <td className="r" data-l="Already asked">{Number(c.item_indented_qty) > 0 ? num(c.item_indented_qty) : '—'}</td>
                        <td className="r" data-l="This PRN"><input className="inp num q" placeholder="0" inputMode="decimal" aria-label={`Quantity of ${c.item_name} on line ${c.sno}`}
                          title={auto ? `${num(c.item_qty)} per unit of the work order line` : undefined} value={f.ask[c.boq_line_id] || ''} onChange={(e) => setItem(c.boq_line_id, clean(e.target.value))} /></td>
                        <td data-l="Against estimate">{!r.typed ? '—' : c.makes?.length > 1 && !makeOf(c) ? <Tag tone="stopped">Choose a make</Tag>
                          : r.over > 0.0005 ? <Tag tone={r.bad ? 'stopped' : 'attention'}>{r.isRa ? 'RA · hard stop' : `${num(r.over)} over · ${r.pct.toFixed(1)}%`}</Tag>
                            : <Tag tone="done">{r.free ? 'RA · rate only' : 'Within estimate'}</Tag>}</td>
                      </tr>
                    );
                  }),
                ];
              })}
            </tbody>
          </table></div>
          <footer className="cp-foot">
            <span>{asked.length ? <><b>{order.length}</b>{order.length === 1 ? ' item' : ' items'}{overRows.length ? <span className={overRows.some((r) => r.bad) ? 'bad' : ''}>{` · ${overRows.length} past the estimate`}</span> : null}{noMake.length ? <span className="bad">{` · ${noMake.length} without a make`}</span> : null}</> : null}</span>
            <span className="sp" />
            <Btn kind="sec" disabled={!asked.length || busy || noMake.length > 0 || (byPm && overRows.some((r) => r.bad))} onClick={() => save(false)}>{byPm ? 'Save changes' : 'Save as draft'}</Btn>
            <Btn kind="pri" disabled={!asked.length || busy || noMake.length > 0 || overRows.some((r) => r.bad)} onClick={byPm ? () => save(true) : send}>{byPm ? 'Save and approve' : 'Send for approval'}</Btn>
          </footer>
        </section>
      </div>
      {up ? (
        <Modal title="Quantities are already typed" sub={`${up.file} has quantities on ${up.n} ${up.n === 1 ? 'item line.' : 'item lines.'}`} onClose={() => setUp(null)}
          footer={<><Btn onClick={() => setUp(null)}>Cancel</Btn><span className="sp" /><Btn onClick={() => take(up, 'add')}>Add to what is typed</Btn><Btn kind="pri" onClick={() => take(up, 'replace')}>Replace what is typed</Btn></>}>
          <p style={{ margin: 0 }}>Replace clears this screen and takes only the sheet’s quantities. Add keeps what you typed and adds the sheet’s quantities to the same lines.</p>
        </Modal>
      ) : null}
      {confirm ? (
        <Modal title={`Send with ${overRows.length} ${overRows.length === 1 ? 'line' : 'lines'} past the estimate?`} onClose={() => setConfirm(false)}
          footer={<><span className="sp" /><Btn onClick={() => setConfirm(false)}>Go back and change it</Btn><Btn kind="pri" onClick={() => { setConfirm(false); save(true); }}>Send for approval</Btn></>}>
          <p style={{ margin: 0 }}>The BOQ will read “Amendment due” until Planning records an amendment. Whoever approves this PRN sees the overrun.</p>
        </Modal>
      ) : null}
    </>
  );
}
