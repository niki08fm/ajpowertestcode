import { lineNeedsSaving, linePayload } from './boqSubmission';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { AmendSheet, BoqHistory } from './BoqAmend';
import { NewItem } from './Items';
import { api, qty, qtyRa, canWrite, plural } from '../../api';
import {
  useApi, Card, Loading, ErrorNote, Modal, Field, ItemPicker, useToast, Banner, Code,
  Status, useDialog, Clamp,
} from '../../components/ui';
import { Icon } from '../../components/icons';
import DataTable from '../../components/DataTable';
import { DocMenu } from '../store/common';
import { boqDocs } from '../../lib/planDocs';

/** A BOQ row's state, one word: the same words the Sites screen uses. */
const kOf = (b) => (b.state === 'AMENDMENT_DUE' ? 'AMEND'
  : b.status === 'LOCKED' ? 'LOCKED'
    : b.status === 'SUBMITTED' ? 'SUBMITTED'
      : b.approval_status === 'RETURNED' ? 'RETURNED' : 'DRAFT');

/** A BOQ's status in words, and a line under it saying where it is. */
function boqWords(b) {
  const k = kOf(b);
  if (k === 'AMEND') {
    return { k, tone: 'attention', label: `Amendment due · ${Number(b.worst_over_pct ?? b.worstOverPct).toFixed(1)}% over`, hint: 'A PRN went past the estimate' };
  }
  if (k === 'LOCKED') return { k, tone: 'done', label: 'Approved · locked', hint: 'PRNs are measured against it' };
  if (k === 'SUBMITTED') {
    return {
      k, tone: 'info', label: 'Awaiting approval',
      hint: Number(b.approval_level) === 2 ? 'With Management · level 2 of 2'
        : `With ${b.gm_name || 'the GM'} (GM) · level 1 of 2`,
    };
  }
  if (k === 'RETURNED') return { k, tone: 'stopped', label: 'Sent back', hint: `By ${b.returned_by || 'an approver'} · change it and send it again` };
  return { k, tone: 'neutral', label: 'Draft', hint: 'Being prepared; not sent for approval' };
}



/* ===================================================================
   The list: BOQs, and the work orders still waiting for one.
   =================================================================== */
export function BoqList() {
  const { board } = useApp();
  const toast = useToast();
  // the board holds every BOQ with where it is with its approvers
  const data = board.boqsLoaded ? { boqs: board.boqs, awaitingPreparation: board.waiting } : null;
  const loading = !board.boqsLoaded;
  const reload = board.reload;
  // the sheet opens over the list rather than taking you somewhere
  // else, so you never lose your place; other screens link straight
  // to one with ?open= or ?amend=
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState(() => Number(params.get('open')) || null);
  const [amendId, setAmendId] = useState(() => Number(params.get('amend')) || null);
  const [historyId, setHistoryId] = useState(null);
  const [filter, setFilter] = useState(null);
  useEffect(() => {
    const o = Number(params.get('open')) || null;
    const a = Number(params.get('amend')) || null;
    if (o) setOpenId(o);
    if (a) setAmendId(a);
    if (o || a) setParams({}, { replace: true });
  }, [params, setParams]);

  const start = async (workOrderId) => {
    try {
      const r = await api.post('/boq/prepare', { workOrderId });
      setOpenId(r.boqId);
    } catch (e) { toast(e.message, 'bad'); }
  };

  const waiting = data?.awaitingPreparation || [];
  const all = (data?.boqs || []).map((b) => ({ b, w: boqWords(b) }));
  const rows = all.filter((r) => !filter || r.w.k === filter);

  const ST = { DRAFT: ['Draft', 'kind'], RETURNED: ['Sent back', 'bad'], SUBMITTED: ['With approval', 'info'], LOCKED: ['Approved', 'ok'], AMEND: ['Amendment due', 'bad'] };
  const chipKeys = ['SUBMITTED', 'LOCKED', 'AMEND', 'DRAFT', 'RETURNED'].filter((k) => all.some((r) => r.w.k === k));
  const tableRows = rows.map(({ b, w }) => ({
    _key: b.id,
    no: b.doc_no,
    site: b.site_name, br: b.branch_name,
    st: w.k === 'AMEND' ? [`Amendment due · ${b.over_line_count} ${Number(b.over_line_count) === 1 ? 'item' : 'items'}`, 'bad'] : ST[w.k],
    stSub: w.k === 'SUBMITTED' ? w.hint : w.k === 'RETURNED' ? (b.returned_note ? `“${b.returned_note}”` : w.hint) : '',
    ready: [b.wo_line_count ? Math.round((b.prepared_count / b.wo_line_count) * 100) : 0, `${b.prepared_count} of ${b.wo_line_count}`],
    past: w.k === 'DRAFT' || w.k === 'RETURNED' ? 'set when sent'
      : b.over_allow ? (Number(b.over_pct) ? `Warn, up to ${Number(b.over_pct)}% over the estimate` : 'Warn, no ceiling') : 'Hard stop at the estimate',
    last: b.last_change ? new Date(b.last_change).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—',
    _s_last: b.last_change,
    onClick: () => (w.k === 'AMEND' && canWrite(`/boq/${b.id}/amendments`) ? setAmendId(b.id) : setOpenId(b.id)),
  }));

  return (
    <>
      <PageHead back={{ to: '/', label: 'Home' }} title="BOQs"
        sub="Estimates for each project and where each one is in approval." />
      <div className="page-body">
        {board.error && <ErrorNote error={board.error} onRetry={reload} />}
        {loading && !data && !board.error ? <Loading what="BOQs" /> : (
          <>
            {waiting.length > 0 && (
              <Card title="Work orders waiting for a BOQ" sub="No PRN can be raised against these yet." className="flush">
                <div className="mlist">
                  {waiting.map((w) => (
                    <div key={w.work_order_id} className="mi">
                      <span className="m"><b>{w.site_name} · <Code>{w.client_wo_no || w.doc_no}</Code></b>
                        <small>{plural(w.line_count || 0, 'work-order line')}{w.client_name ? ` · ${w.client_name}` : ''}</small></span>
                      <span className="r">
                        {canWrite('/boq/prepare')
                          ? <button className="btn sm pri" onClick={() => start(w.work_order_id)}>Prepare</button>
                          : <span className="tag warn">Prepare</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            <div className="chiprow" role="group" aria-label="Show BOQs by state">
              {[[null, 'All', all.length]].concat(chipKeys.map((k) => [k, ST[k][0], all.filter((r) => r.w.k === k).length])).map(([k, label, n]) => (
                <button key={label} type="button" className={`chip ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                  {label}<span className="n">{n}</span>
                </button>
              ))}
            </div>

            <Card className="flush">
              <DataTable minw={860} rows={tableRows}
                empty={all.length ? 'No BOQ in this state.' : 'No BOQ prepared yet. Load a work order on a site, then prepare its BOQ here.'}
                cols={[
                  { k: 'no', label: 'BOQ', kind: 'code' },
                  { k: 'site', label: 'Site', sub: 'br' },
                  { k: 'st', label: 'State', kind: 'tag', sub: 'stSub' },
                  { k: 'ready', label: 'Lines ready', kind: 'bar' },
                  { k: 'past', label: 'Past the estimate' },
                  { k: 'last', label: 'Last change' },
                ]} />
            </Card>
          </>
        )}
      </div>

      {openId && (
        <BoqSheet boqId={openId} onClose={() => { setOpenId(null); reload(); }}
          onHistory={() => setHistoryId(openId)}
          onAmend={() => { setOpenId(null); setAmendId(openId); }} />
      )}
      {amendId && (
        <AmendSheet boqId={amendId} onClose={() => setAmendId(null)} onDone={reload} />
      )}
      {historyId && (
        <BoqHistory boqId={historyId} onClose={() => setHistoryId(null)} />
      )}
    </>
  );
}


/* ===================================================================
   The builder — the sheet this whole application is built around.

     Sl No | Item Code | Description | Unit | Item Qty | BOQ Qty | Est Qty | Make

   A work order line sits on a tinted row; the items it is made of are
   listed beneath it as 1a, 1b, 1c. BOQ Qty is
   calculated and never typed. Est Qty is typed once on the parent and
   the children follow it until one is overridden.
   =================================================================== */
const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export function BoqSheet({ boqId, onClose, onHistory, onAmend }) {
  const id = boqId;
  const toast = useToast();
  const ask = useDialog();
  const { data, error, loading, reload } = useApi(`/boq/${id}`);

  /* Work order lines come onto the sheet one at a time, the way the
     prototype settled on: you finish a line, then bring the next one
     down. `shown` is which ones are on the sheet; `edit` holds what is
     typed into them until it is saved. */
  const [shown, setShown] = useState(null);
  const [edit, setEdit] = useState({});
  const [saving, setSaving] = useState({});
  const [submitOpen, setSubmitOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [askStore, setAskStore] = useState(null);
  const [addItem, setAddItem] = useState(null);   // the line a new master item is for
  // how far past the estimate a PRN may go: 'stop', a percentage, or
  // 'none' for no ceiling. Asked when the BOQ is sent, where it cannot
  // be forgotten, and no ceiling unless Planning chooses one.
  const [policy, setPolicy] = useState(null);

  const blank = () => ({ item: null, makes: [], itemQty: '1', est: '', estManual: false });

  /* On open, everything already prepared is on the sheet. Nothing is
     folded away — if it is on the BOQ, you can see it. */
  useEffect(() => {
    if (!data || policy !== null) return;
    const p = data.policy || {};
    // a draft that has never been sent has no policy yet, only the
    // column's default; one sent back keeps what was chosen last time
    const sentBefore = data.status !== 'DRAFT' || data.approval?.status === 'RETURNED';
    if (!sentBefore) return setPolicy('none');
    setPolicy(!p.overAllow ? 'stop' : Number(p.overPct) ? Number(p.overPct) : 'none');
  }, [data, policy]);

  useEffect(() => {
    if (!data || shown !== null) return;
    const done = data.woLines.filter((w) => w.items.length).map((w) => w.wo_line_id);
    const start = done.length ? done : (data.woLines[0] ? [data.woLines[0].wo_line_id] : []);
    setShown(start);
    const seed = {};
    for (const w of data.woLines) {
      if (!start.includes(w.wo_line_id)) continue;
      seed[w.wo_line_id] = {
        // an RA line has no quantity to start the estimate from
        estQty: Number(w.est_qty) > 0 ? String(w.est_qty) : Number(w.qty) > 0 ? String(w.qty) : '',
        items: w.items.length
          ? w.items.map((i) => ({
            item: { id: i.item_id, code: i.item_code, name: i.item_name, uom: i.uom, makeList: i.make_options || [] },
            makes: (i.makes || []).map((m) => m.id), itemQty: String(i.item_qty),
            est: String(i.est_qty), estManual: !!i.est_manual,
          }))
          : [blank()],
      };
    }
    setEdit(seed);
  }, [data, shown]);

  /* Autosave. Every change — typing, picking an item or a make,
     removing a row — is saved a moment after it stops, one line at a
     time and in order. A line that is not complete yet (no item, no
     estimate) waits; a save that fails is retried, and Save does it now. */
  const editRef = useRef(edit); editRef.current = edit;
  const dataRef = useRef(data); dataRef.current = data;
  const shownRef = useRef(shown); shownRef.current = shown;
  const reloadRef = useRef(reload); reloadRef.current = reload;
  const sentRef = useRef({});    // line -> the body the server last took
  const queueRef = useRef({});   // line -> its saves, chained
  const [save, setSave] = useState({ status: 'idle' });   // idle | saving | saved | waiting | failed
  const sheetOpen = !!data && data.status !== 'LOCKED' && data.status !== 'SUBMITTED'
    && canWrite(`/boq/${id}/submit`);

  /** Lines on the sheet whose typing the server does not have yet. */
  const dirtyLines = () => (shownRef.current || []).map((lid) => {
    const w = dataRef.current?.woLines.find((x) => x.wo_line_id === lid);
    const ed = editRef.current[lid];
    if (!w || !ed) return null;
    const p = linePayload(w, ed);
    // once a line is sent, what was sent is the truth until the sheet reloads
    const sent = sentRef.current[lid];
    if (sent !== undefined) return p.body && JSON.stringify(p.body) === sent ? null : { lid, w, p };
    return lineNeedsSaving(w, ed) ? { lid, w, p } : null;
  }).filter(Boolean);

  /** Send one line, after whatever is already being sent for it. */
  const sendLine = (lid) => {
    const go = async () => {
      const w = dataRef.current?.woLines.find((x) => x.wo_line_id === lid);
      const p = linePayload(w, editRef.current[lid]);
      if (!p.body) return { missing: p.missing };
      const key = JSON.stringify(p.body);
      if (sentRef.current[lid] === key) return { ok: true };
      setSaving((x) => ({ ...x, [lid]: true }));
      try {
        await api.put(`/boq/${id}/wo-line/${lid}`, p.body);
        sentRef.current[lid] = key;
        return { ok: true, sent: true };
      } catch (e) {
        return { error: `Line ${w.sno}: ${e.message}` };
      } finally {
        setSaving((x) => ({ ...x, [lid]: false }));
      }
    };
    const next = (queueRef.current[lid] || Promise.resolve()).then(go, go);
    queueRef.current[lid] = next;
    return next;
  };

  /** Save every changed line. Resolves true when nothing is left unsaved. */
  const saveAll = async ({ quiet }) => {
    const todo = dirtyLines();
    if (!todo.length) {
      if (!quiet) toast('Everything is saved', 'ok');
      return true;
    }
    setSave({ status: 'saving' });
    const results = await Promise.all(todo.map((t) => sendLine(t.lid)));
    if (results.some((r) => r.sent)) reloadRef.current();
    const failed = results.find((r) => r.error);
    const missing = results.find((r) => r.missing);
    const at = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (failed) {
      setSave({ status: 'failed', message: failed.error });
      if (!quiet) toast(`Not saved — ${failed.error}`, 'bad');
      return false;
    }
    if (missing) {
      setSave({ status: 'waiting', message: missing.missing, at });
      if (!quiet) toast(`${missing.missing} before it can be saved`, 'bad');
      return false;
    }
    setSave({ status: 'saved', at });
    if (!quiet) toast('All changes saved', 'ok');
    return true;
  };
  const saveAllRef = useRef(saveAll); saveAllRef.current = saveAll;

  // a moment after the typing stops
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const t = setTimeout(() => saveAllRef.current({ quiet: true }), 800);
    return () => clearTimeout(t);
  }, [edit, sheetOpen]);

  // a failed save tries again by itself
  useEffect(() => {
    if (save.status !== 'failed') return undefined;
    const t = setTimeout(() => saveAllRef.current({ quiet: true }), 10000);
    return () => clearTimeout(t);
  }, [save]);

  // leaving the page with changes unsaved asks first
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const warn = (e) => { if (dirtyLines().length) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetOpen]);

  if (loading && !data) return <Modal full title="BOQ" onClose={onClose}><Loading what="the BOQ" /></Modal>;
  if (error) {
    return (
      <Modal full title="BOQ" onClose={onClose}>
        <div className="pad"><ErrorNote error={error} onRetry={reload} /></div>
      </Modal>
    );
  }

  // with its approvers it is as closed as locked: changing a line under
  // an approval means the thing approved is not the thing you have
  const locked = data.status === 'LOCKED' || data.status === 'SUBMITTED';
  const onSheet = (shown || []);
  const pending = data.woLines.filter((w) => !onSheet.includes(w.wo_line_id));
  const patch = (lid, fn) => setEdit((d) => ({ ...d, [lid]: fn(d[lid]) }));
  const childEst = (row, ed) => (row.estManual
    ? row.est
    : String(ed.estQty).trim() === '' ? ''
      : round3((Number(row.itemQty) || 0) * (Number(ed.estQty) || 0)));

  // leaving a field saves at once rather than waiting for the pause
  const flush = () => { saveAll({ quiet: true }); };

  /** Close, but not over unsaved work without saying so. */
  const close = async () => {
    if (sheetOpen && dirtyLines().length && !(await saveAll({ quiet: true }))) {
      const ok = await ask({
        title: 'Some changes are not saved',
        consequence: save.message || 'A line is not complete or did not save. Closing loses what was typed on it.',
        confirm: 'Close anyway', tone: 'bad',
      });
      if (ok === null) return;
    }
    onClose();
  };

  /** Bring the next work order line down, saving the current one first. */
  const addNext = async () => {
    const next = pending[0];
    if (!next) return;
    await saveAll({ quiet: true });
    setShown((x) => [...x, next.wo_line_id]);
    setEdit((d) => ({ ...d, [next.wo_line_id]: { estQty: Number(next.qty) > 0 ? String(next.qty) : '', items: [blank()] } }));
  };

  const dropLine = async (w) => {
    if (edit[w.wo_line_id]?.items.some((r) => r.item)) {
      const ok = await ask({
        title: `Take line ${w.sno} off the BOQ?`,
        consequence: 'The items typed against it are removed. You can add the line back later.',
        confirm: 'Take it off', tone: 'bad',
      });
      if (ok === null) return;
    }
    delete sentRef.current[w.wo_line_id];   // the server no longer has it
    setShown((x) => x.filter((v) => v !== w.wo_line_id));
    setEdit((d) => { const n = { ...d }; delete n[w.wo_line_id]; return n; });
    if (w.items.length) api.del(`/boq/${id}/wo-line/${w.wo_line_id}`).then(reload).catch(() => {});
  };

  // a locked BOQ is closed: an item comes off it only through an amendment
  const mayRemove = false;
  const removeItem = async (i) => {
    const ok = await ask({
      title: `Remove ${i.item_name} from line ${i.sno}?`,
      consequence: 'It comes off the BOQ. No PRN has been raised against it.',
      confirm: 'Remove it', tone: 'bad',
    });
    if (ok === null) return;
    try {
      await api.del(`/boq/${id}/line/${i.boq_line_id}`);
      toast(`${i.sno} removed`, 'ok');
      reload();
    } catch (e) { toast(e.message, 'bad'); }
  };

  const submit = async () => {
    if (sending) return;
    setSending(true);
    try {
      if (!(await saveAll({ quiet: false }))) return;
      const allow = policy !== 'stop';
      const r = await api.post(`/boq/${id}/submit`, {
        overAllow: allow, overPct: typeof policy === 'number' ? policy : 0,
      });
      setSubmitOpen(false);
      reload();
      toast(r.message || `${r.docNo} sent for approval — it locks once the GM and Management both approve`, 'ok');
    } catch (e) { toast(e.message, 'bad'); }
    finally { setSending(false); }
  };

  const allDone = data.remaining === 0 && pending.length === 0;

  const itemLines = data.woLines.reduce((a, w) => a + w.items.length, 0);
  const returned = !locked && data.approval?.status === 'RETURNED'
    ? [...(data.approval.events || [])].reverse().find((e) => e.action === 'RETURNED') : null;
  const k = data.state === 'AMENDMENT_DUE' ? 'AMEND' : data.status === 'LOCKED' ? 'LOCKED'
    : data.status === 'SUBMITTED' ? 'SUBMITTED' : returned ? 'RETURNED' : 'DRAFT';
  const words = boqWords({
    state: data.state, status: data.status, worstOverPct: data.worstOverPct,
    approval_status: data.approval?.status, approval_level: data.approval?.level,
    gm_name: data.approval?.steps?.[0]?.who?.[0], returned_by: returned?.by,
  });
  const editable = !locked && canWrite(`/boq/${id}/submit`);
  const POLICIES = [['stop', 'Hard stop'], [10, 'Up to 10% over'], [15, 'Up to 15%'],
    [25, 'Up to 25%'], [50, 'Up to 50%'], ['none', 'No ceiling']];
  const policyPicker = (
    <>
      <div className="fchips">
        {POLICIES.map(([v, label]) => (
          <button key={label} type="button" className="fchip sm" aria-pressed={policy === v}
            disabled={!editable} onClick={() => setPolicy(v)}>{label}</button>
        ))}
      </div>
      <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 10 }}>
        {policy === 'stop' ? 'The site cannot put a single unit past the estimate on a PRN. RA lines take nothing.'
          : policy === 'none' ? 'Any quantity is allowed. Anything past the estimate is flagged, and the BOQ reads Amendment due until a variation is recorded.'
            : `A PRN can go up to ${policy}% past the estimate, with a warning. Anything past it flags the BOQ as Amendment due until a variation is recorded.`}
      </div>
    </>
  );

  return (
    <>
      <Modal
        full
        title={locked ? data.docNo : `Prepare ${data.docNo}`}
        sub={`${data.site.name} · ${data.client || ''} · against work order ${data.workOrder.clientWoNo || data.workOrder.docNo}`}
        onClose={close}
        footer={!editable ? <><DocMenu kind="" label="Download the BOQ" items={boqDocs(data, toast)} /><span className="sp" /><button type="button" className="btn" onClick={close}>Close</button></> : undefined}
        actions={(
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {editable && (() => {
              const dirty = dirtyLines().length > 0;
              const busy = save.status === 'saving' || Object.values(saving).some(Boolean);
              const [dot, text] = busy ? ['var(--muted)', 'Saving…']
                : save.status === 'failed' ? ['var(--bad)', `Not saved — ${save.message}. Retrying; or click Save`]
                  : dirty && save.status === 'waiting' ? ['var(--st-attn)', `${save.message} — not saved yet`]
                    : dirty ? ['var(--st-attn)', 'Unsaved changes']
                      : save.at ? ['var(--g)', `All changes saved ${save.at}`] : ['var(--g)', 'Autosave on'];
              return (
                <>
                  <span className="code" role="status" aria-live="polite"
                    style={{ fontSize: 11, color: save.status === 'failed' ? 'var(--bad)' : 'var(--muted)', display: 'inline-flex', gap: 6, alignItems: 'center', maxWidth: 380 }}>
                    <i style={{ width: 6, height: 6, borderRadius: '50%', background: dot, flex: 'none' }} />{text}
                  </span>
                  <button className={`btn${save.status === 'failed' || dirty ? ' pri' : ''}`} disabled={busy}
                    title="Save every change on the sheet now" onClick={() => saveAll({ quiet: false })}>
                    {busy ? 'Saving…' : 'Save'}
                  </button>
                </>
              );
            })()}
            <Status tone={words.tone} label={words.label} hint={words.hint} lg />
            {onHistory && <button className="btn" onClick={onHistory}>History</button>}
            {k !== 'DRAFT' && k !== 'RETURNED' && k !== 'SUBMITTED' && onAmend && canWrite(`/boq/${id}/amendments`) && (
              <button className="btn" style={{ borderColor: 'var(--ink)' }} onClick={onAmend}>
                {data.openAmendment ? (data.openAmendment.status === 'RETURNED' ? `${data.openAmendment.docNo} · sent back` : `${data.openAmendment.docNo} · with approvers`) : 'Amend work order'}
              </button>
            )}
          </span>
        )}
      >
        <div className="vstack" style={{ padding: '4px 24px 24px' }}>
          <p className="sumline">
            <span><b>{data.prepared}</b> of {data.ofLines} work order lines prepared{data.remaining ? <>, <b className="warn">{data.remaining}</b> still to prepare</> : null}</span>
            <span className="muted">{itemLines} item {itemLines === 1 ? 'line' : 'lines'}</span>
          </p>

          {returned && (
            <Banner kind="bad">
              <b>Sent back by {returned.by || 'the approver'}.</b> Change it and send it again; approval
              starts again at level 1.
              {returned.note && <div style={{ marginTop: 4 }}>“{returned.note}”</div>}
            </Banner>
          )}

          {policy !== null && !editable && (
            <Card className="pad" >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginBottom: 10 }}>
                <h3 style={{ fontSize: 17 }}>Can the site ask for more than the estimate on a PRN?</h3>
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Agreed when it was sent for approval</span>
              </div>
              {policyPicker}
            </Card>
          )}

          <Card title="BOQ (bill of quantities)"
            sub="Item qty is how many go into one unit of the work-order line — BOQ qty follows from it. The estimate is yours to type; the items follow it unless you type one of theirs. Pick the makes in order of preference: the first is Preference 1." flush>
            <div className="tw">
              <table className="bq">
                <thead>
                  <tr>
                    <th style={{ width: 62 }}>Sl no</th>
                    <th style={{ width: 110 }}>Item code</th>
                    <th style={{ minWidth: 300 }}>Description</th>
                    <th style={{ width: 84 }}>Unit</th>
                    <th className="r" style={{ width: 88 }}>Item qty</th>
                    <th className="r" style={{ width: 92 }}>BOQ qty</th>
                    <th className="r" style={{ width: 96 }}>Estimate</th>
                    <th style={{ width: 140 }}>Make</th>
                    <th style={{ width: 44 }} />
                  </tr>
                </thead>
                <tbody>
                  {onSheet.map((lid) => {
                    const w = data.woLines.find((x) => x.wo_line_id === lid);
                    if (!w) return null;
                    const ed = edit[lid];
                    if (locked) {
                      return (
                        <Fragment key={lid}>
                          <tr className="wo-row">
                            <td className="sn"><b>{w.sno}</b></td><td />
                            <td className="clamp-td"><Clamp bold text={w.description} /><small>{w.added_by ? `Work order line · added by ${w.added_by}` : 'Work order line'}</small></td>
                            <td>{w.uom}</td><td />
                            <td className="r mono"><b>{qtyRa(w.qty)}</b></td>
                            <td className="r mono">{qtyRa(w.est_qty, Number(w.qty) === 0)}</td>
                            <td /><td />
                          </tr>
                          {w.items.map((i) => (
                            <tr key={i.boq_line_id} className="kid">
                              <td>{i.sno}</td>
                              <td><Code>{i.item_code}</Code></td>
                              <td>{i.item_name}</td><td>{i.uom}</td>
                              <td className="r mono">{qty(i.item_qty)}</td>
                              <td className="r mono">{qtyRa(i.boq_qty)}</td>
                              <td className="r mono">
                                {qtyRa(i.est_qty, Number(i.boq_qty) === 0)}
                                {Number(i.var_qty) > 0 && (
                                  <small>+{qty(i.var_qty)} variation</small>
                                )}
                              </td>
                              <td><MakeList makes={i.makes} /></td>
                              <td className="r" style={{ whiteSpace: 'nowrap' }}>
                                {Number(i.over_qty) > 0 && <Status tone="attention" icon="alert" label={`${qty(i.over_qty)} over`} />}
                                {mayRemove && (
                                  <button className="btn sm ghost" aria-label={`Remove ${i.item_name}`}
                                    title={i.prn_count ? `${plural(i.prn_count, 'PRN')} raised against it — it stays` : 'Remove this item from the BOQ'}
                                    disabled={i.prn_count > 0} onClick={() => removeItem(i)}><Icon name="x" size={14} /></button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </Fragment>
                      );
                    }
                    if (!ed) return null;
                    const ra = Number(w.qty) === 0;
                    const ready = ed.items.some((r) => r.item) && (ra || Number(ed.estQty) > 0);
                    return (
                      <Fragment key={lid}>
                        <tr className="wo-row">
                          <td className="sn"><b>{w.sno}</b></td>
                          <td />
                          <td className="clamp-td">
                            <Clamp bold text={w.description} />
                            <small>
                              Work order line ·{' '}
                              {ready
                                ? <span>{plural(ed.items.filter((r) => r.item).length, 'item')}</span>
                                : <span style={{ color: 'var(--st-attn)', fontWeight: 600 }}>Needs an item</span>}
                              {saving[lid] && <span style={{ color: 'var(--muted)' }}> · saving…</span>}
                            </small>
                          </td>
                          <td>{w.uom}</td>
                          <td />
                          <td className="r mono"><b>{qtyRa(w.qty)}</b></td>
                          <td>
                            <input className="inp rt" type="number" min="0" step="any" value={ed.estQty} inputMode="decimal"
                              aria-label={`Estimate for work order line ${w.sno}`} placeholder={ra ? 'RA' : undefined}
                              title={ra
                                ? 'RA, rate only: no estimate is needed. One typed here only counts if the BOQ is a hard stop'
                                : 'Typed by hand; the items below follow it'}
                              onBlur={flush}
                              onChange={(e) => patch(lid, (x) => ({ ...x, estQty: e.target.value }))} />
                          </td>
                          <td />
                          <td className="r">
                            <button className="btn sm ghost" aria-label={`Take line ${w.sno} off the BOQ`} title="Take this line off the BOQ"
                              onClick={() => dropLine(w)}><Icon name="x" size={14} /></button>
                          </td>
                        </tr>

                        {ed.items.map((row, j) => (
                          <tr key={`${lid}-${j}`} className="kid">
                            <td>{w.sno}{String.fromCharCode(97 + j)}</td>
                            <td>
                              {row.item?.code ? <Code>{row.item.code}</Code> : <span style={{ color: 'var(--faint)' }}>—</span>}
                            </td>
                            <td>
                              <ItemPicker value={row.item}
                                placeholder="Type any part of the code or name…"
                                autoFocus={j === ed.items.length - 1 && !row.item}
                                onPick={(it) => patch(lid, (x) => ({
                                  ...x, items: x.items.map((r, n) => (n === j ? { ...r, item: it, makes: [] } : r)),
                                }))} />
                            </td>
                            <td>{row.item?.uom || <span style={{ color: 'var(--faint)' }}>—</span>}</td>
                            <td>
                              <input className="inp rt" type="number" min="0" step="any" value={row.itemQty} inputMode="decimal"
                                aria-label="Item qty per unit of the work order line"
                                title="How many go into one unit of the work order line" onBlur={flush}
                                onChange={(e) => patch(lid, (x) => ({
                                  ...x, items: x.items.map((r, n) => (n === j ? { ...r, itemQty: e.target.value } : r)),
                                }))} />
                            </td>
                            <td className="r mono calc">
                              {qtyRa(round3((Number(row.itemQty) || 0) * (Number(w.qty) || 0)), ra)}
                            </td>
                            <td>
                              <input className="inp rt" type="number" min="0" step="any" value={childEst(row, ed)} inputMode="decimal"
                                aria-label="Estimate for this item" placeholder={ra ? 'RA' : undefined}
                                onBlur={flush}
                                onChange={(e) => patch(lid, (x) => ({
                                  ...x,
                                  items: x.items.map((r, n) => (n === j
                                    ? { ...r, est: e.target.value, estManual: true } : r)),
                                }))} />
                            </td>
                            <td>
                              <MakePrefs options={row.item?.makeList || []} value={row.makes}
                                onChange={(v) => patch(lid, (x) => ({
                                  ...x, items: x.items.map((r, n) => (n === j ? { ...r, makes: v } : r)),
                                }))} />
                            </td>
                            <td className="r">
                              <button className="btn sm ghost" aria-label="Remove this item" title="Remove this item"
                                onClick={() => patch(lid, (x) => ({
                                  ...x,
                                  items: x.items.length > 1 ? x.items.filter((_, n) => n !== j) : [blank()],
                                }))}><Icon name="x" size={14} /></button>
                            </td>
                          </tr>
                        ))}

                        <tr>
                          <td colSpan={9} style={{ paddingLeft: 26 }}>
                            <button className="btn sm" onClick={() => patch(lid, (x) => ({
                              ...x, items: [...x.items, blank()],
                            }))}>
                              <Icon name="plus" size={14} />Add item to line {w.sno}
                            </button>{' '}
                            {canWrite('/items') ? (
                              <button className="btn sm ghost" onClick={() => setAddItem(w)}>
                                Item not in the master? Add it
                              </button>
                            ) : (
                              <button className="btn sm ghost" onClick={() => setAskStore(w)}>
                                Item not in the master? Ask Store
                              </button>
                            )}
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {editable && (
              <div className="pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap', borderTop: '1px solid var(--line-2)' }}>
                {pending.length ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <button className="btn pri" onClick={addNext}>+ Add the next work order line</button>
                    <span style={{ color: 'var(--muted)', fontSize: 13 }}>
                      Next: <Clamp bold className="clamp-in" text={pending[0].description} /> · {plural(pending.length, 'line')} left to add
                    </span>
                  </div>
                ) : <Status tone="done" label="Every work order line is on the BOQ" />}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ fontSize: 13, color: allDone ? 'var(--g)' : 'var(--muted)' }}>
                    {allDone ? 'Ready to send for approval' : 'Prepare every work order line first'}
                  </span>
                  <button className="btn dark" disabled={!allDone} onClick={() => setSubmitOpen(true)}>
                    {returned ? 'Send again' : 'Send for approval'}
                  </button>
                </div>
              </div>
            )}
          </Card>
        </div>
      </Modal>

      {addItem && (
        <AddToMaster
          onClose={() => setAddItem(null)}
          onSaved={async (saved) => {
            const lid = addItem.wo_line_id;
            setAddItem(null);
            try {
              // the new item goes on the line: into an empty row, or a new one
              const it = await api.get(`/items/${saved.id}`);
              patch(lid, (x) => {
                const at = x.items.findIndex((r) => !r.item);
                const row = { ...blank(), item: it };
                return { ...x, items: at >= 0 ? x.items.map((r, n) => (n === at ? row : r)) : [...x.items, row] };
              });
            } catch (e) { toast(e.message, 'bad'); }
          }} />
      )}

      {askStore && (
        <Modal title="Item missing from the master"
          sub={`Work order line ${askStore.sno}`} onClose={() => setAskStore(null)}
          footer={<button className="btn pri" onClick={() => setAskStore(null)}>Close</button>}>
          <Banner kind="info">
            Only Store adds items to the item master, so the same thing cannot go in twice under two
            spellings. Send them the description below and they will create it with a code.
          </Banner>
          <Field label="The scope this line covers">
            <textarea className="inp" rows={3} readOnly value={askStore.description} />
          </Field>
        </Modal>
      )}

      {submitOpen && (
        <Modal
          title="Send the BOQ for approval"
          sub={`${data.site.name} · ${plural(data.ofLines, 'work order line')}`}
          onClose={() => setSubmitOpen(false)}
          footer={<>
            <button className="btn" onClick={() => setSubmitOpen(false)}>Go back</button>
            <button className="btn pri" disabled={sending} onClick={submit}>{sending ? 'Sending…' : 'Send for approval'}</button>
          </>}
        >
          <p className="consequence">
            It goes to the site's GM, then Management. It locks once both approve. After that, every
            PRN from this site is measured against the estimate on each BOQ line.
          </p>
          <h3 style={{ fontSize: 15, margin: '14px 0 8px' }}>Can the site ask for more than the estimate on a PRN?</h3>
          {policyPicker}
        </Modal>
      )}
    </>
  );
}

export default BoqList;

/**
 * Makes in order of preference. The first picked is Preference 1, then 2,
 * 3 … Two or more and the PRN asks the site which; one is that make. None
 * picked ("Any make") and the PRN offers the item master's makes.
 */
export function MakePrefs({ options, value, onChange }) {
  const name = (id) => options.find((o) => o.id === Number(id))?.name || 'Make';
  const left = options.filter((o) => !value.includes(o.id));
  return (
    <div className="mkp">
      {value.map((id, n) => (
        <span key={id} className="mkp-c" title={`Preference ${n + 1}`}>
          <b>{n + 1}</b>{name(id)}
          <button type="button" aria-label={`Remove ${name(id)}`} onClick={() => onChange(value.filter((x) => x !== id))}>×</button>
        </span>
      ))}
      {options.length ? (
        left.length ? (
          <select className="inp" value="" aria-label={value.length ? `Add preference ${value.length + 1}` : 'Choose preference 1'}
            onChange={(e) => e.target.value && onChange(value.concat([Number(e.target.value)]))}>
            <option value="">{value.length ? `+ Preference ${value.length + 1}` : 'Any make'}</option>
            {left.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        ) : null
      ) : <span className="muted" style={{ fontSize: '12.5px' }}>{value.length ? '' : 'Any make'}</span>}
    </div>
  );
}
export function MakeList({ makes }) {
  if (!makes || !makes.length) return <span className="muted">Any</span>;
  return <span className="mkp">{makes.map((m) => <span key={m.id} className="mkp-c ro" title={`Preference ${m.pref}`}><b>{m.pref}</b>{m.name}</span>)}</span>;
}

/** The master's add form, opened from the BOQ sheet. */
function AddToMaster({ onClose, onSaved }) {
  const { data: cats } = useApi('/masters/categories');
  if (!cats) return <Modal title="Add an item to the master" onClose={onClose}><Loading what="the categories" /></Modal>;
  return <NewItem categories={cats} onClose={onClose} onSaved={onSaved} />;
}
