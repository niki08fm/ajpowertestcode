import { lineNeedsSaving, linePayload } from './boqSubmission';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import DocFrame, { DocFind, DocIcon, findMatch } from '../../components/DocFrame';
import { AmendSheet, BoqHistory } from './BoqAmend';
import { NewItem } from './Items';
import { api, qty, qtyRa, canWrite, plural, dmy } from '../../api';
import { Ring, CH, CH_MUTED } from '../../components/Charts';
import { Btn } from '../../components/proto';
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
    : b.approval_status === 'RETURNED' ? 'RETURNED' : 'DRAFT');

/** A BOQ's status in words, and a line under it saying where it is. */
function boqWords(b) {
  const k = kOf(b);
  if (k === 'AMEND') {
    return { k, tone: 'attention', label: `Amendment due · ${Number(b.worst_over_pct ?? b.worstOverPct).toFixed(1)}% over`, hint: 'A PRN went past the estimate' };
  }
  if (k === 'LOCKED') return { k, tone: 'done', label: 'Locked', hint: 'PRNs are measured against it' };
  if (k === 'RETURNED') return { k, tone: 'stopped', label: 'Sent back', hint: `By ${b.returned_by || 'an approver'} · change it and lock it` };
  return { k, tone: 'neutral', label: 'Draft', hint: 'Being prepared; not locked yet' };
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

  const ST = { DRAFT: ['Draft', 'kind'], RETURNED: ['Sent back', 'bad'], LOCKED: ['Locked', 'ok'], AMEND: ['Amendment due', 'bad'] };
  const chipKeys = ['LOCKED', 'AMEND', 'DRAFT', 'RETURNED'].filter((k) => all.some((r) => r.w.k === k));
  const tableRows = rows.map(({ b, w }) => ({
    _key: b.id,
    no: b.doc_no,
    site: b.site_name, br: b.branch_name,
    st: w.k === 'AMEND' ? [`Amendment due · ${b.over_line_count} ${Number(b.over_line_count) === 1 ? 'item' : 'items'}`, 'bad'] : ST[w.k],
    stSub: w.k === 'RETURNED' ? (b.returned_note ? `“${b.returned_note}”` : w.hint) : '',
    ready: [b.wo_line_count ? Math.round((b.prepared_count / b.wo_line_count) * 100) : 0, `${b.prepared_count} of ${b.wo_line_count}`],
    past: w.k === 'DRAFT' || w.k === 'RETURNED' ? 'set when locked'
      : b.over_allow ? (Number(b.over_pct) ? `Warn, up to ${Number(b.over_pct)}% over the estimate` : 'Warn, no ceiling') : 'Hard stop at the estimate',
    last: b.last_change ? new Date(b.last_change).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—',
    _s_last: b.last_change,
    onClick: () => (w.k === 'AMEND' && canWrite(`/boq/${b.id}/amendments`) ? setAmendId(b.id) : setOpenId(b.id)),
  }));

  return (
    <>
      <PageHead back={{ to: '/', label: 'Home' }} title="BOQs"
        sub="Estimates for each project and where each one stands." />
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
/** The BOQ as a page inside the app, or as a full pop-up where a page has no room for it. */
const Frame = ({ page, title, sub, onClose, actions, children }) => (page
  ? <div className="page-body bq-page">{children}</div>
  : <Modal full title={title} sub={sub} onClose={onClose} actions={actions}><div style={{ padding: '4px 24px 24px' }}>{children}</div></Modal>);

const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export function BoqSheet({ boqId, onClose, onHistory, onAmend, onLocked, page, backLabel }) {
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
  const [sendNote, setSendNote] = useState('');
  const [q, setQ] = useState('');        // find a line or item (full-window view)
  const [fold, setFold] = useState(false);  // work order lines only

  const blank = () => ({ item: null, makes: [], itemQty: '1', est: '', estManual: false });

  /* On open, everything already prepared is on the sheet. Nothing is
     folded away — if it is on the BOQ, you can see it. */
  useEffect(() => {
    if (!data || policy !== null) return;
    const p = data.policy || {};
    // a draft that was never sent has no policy yet, only the column's
    // default; one that was sent before keeps what was chosen then
    const sentBefore = data.status !== 'DRAFT' || Boolean(data.submittedAt);
    if (!sentBefore) return setPolicy('none');
    setPolicy(!p.overAllow ? 'stop' : Number(p.overPct) ? Number(p.overPct) : 'none');
  }, [data, policy]);

  useEffect(() => {
    if (!data || shown !== null) return;
    // every work order line is on the sheet, the prepared ones with their items (prototype #boq)
    const start = data.woLines.map((w) => w.wo_line_id);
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
          : [],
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
  const sheetOpen = !!data && data.status !== 'LOCKED'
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

  if (loading && !data) {
    return page ? <DocFrame back={onClose} backLabel={backLabel || 'Back'} code="BOQ"><div className="df-none"><Loading what="the BOQ" /></div></DocFrame>
      : <Modal full title="BOQ" onClose={onClose}><Loading what="the BOQ" /></Modal>;
  }
  if (error) {
    return page ? <DocFrame back={onClose} backLabel={backLabel || 'Back'} code="BOQ"><div style={{ padding: 24 }}><ErrorNote error={error} onRetry={reload} /></div></DocFrame>
      : (
        <Modal full title="BOQ" onClose={onClose}>
          <div className="pad"><ErrorNote error={error} onRetry={reload} /></div>
        </Modal>
      );
  }

  // with its approvers it is as closed as locked: changing a line under
  // an approval means the thing approved is not the thing you have
  const locked = data.status === 'LOCKED';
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

  const dropLine = async (w) => {
    if (edit[w.wo_line_id]?.items.some((r) => r.item)) {
      const ok = await ask({
        title: `Clear line ${w.sno}?`,
        consequence: 'The items typed against it are removed. The line stays, to prepare again.',
        confirm: 'Clear it', tone: 'bad',
      });
      if (ok === null) return;
    }
    delete sentRef.current[w.wo_line_id];   // the server no longer has it
    // the line stays on the sheet, empty, to prepare again
    setEdit((d) => ({ ...d, [w.wo_line_id]: { estQty: Number(w.qty) > 0 ? String(w.qty) : '', items: [blank()] } }));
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
      if (!(await saveAll({ quiet: true }))) { toast(save.message || 'A line did not save. Check the sheet and try again.', 'bad'); return; }
      const allow = policy !== 'stop';
      const r = await api.post(`/boq/${id}/submit`, {
        overAllow: allow, overPct: typeof policy === 'number' ? policy : 0,
        ...(sendNote.trim() ? { note: sendNote.trim() } : {}),
      });
      setSubmitOpen(false);
      toast(r.message || `${r.docNo} is locked`, 'ok');
      if (onLocked) onLocked(r); else reload();
    } catch (e) { toast(e.message, 'bad'); }
    finally { setSending(false); }
  };

  const allDone = data.remaining === 0 && pending.length === 0;

  const itemLines = data.woLines.reduce((a, w) => a + w.items.length, 0);
  const returned = !locked && data.approval?.status === 'RETURNED'
    ? [...(data.approval.events || [])].reverse().find((e) => e.action === 'RETURNED') : null;
  const k = data.state === 'AMENDMENT_DUE' ? 'AMEND' : data.status === 'LOCKED' ? 'LOCKED'
    : returned ? 'RETURNED' : 'DRAFT';
  const words = boqWords({
    state: data.state, status: data.status, worstOverPct: data.worstOverPct,
    approval_status: data.approval?.status, approval_level: data.approval?.level,
    returned_by: returned?.by,
  });
  const editable = !locked && canWrite(`/boq/${id}/submit`);
  const POLICIES = [['stop', 'Hard stop'], [10, 'Up to 10% over'], [15, 'Up to 15%'],
    [25, 'Up to 25%'], [50, 'Up to 50%'], ['none', 'No ceiling']];
  const policyPicker = (
    <>
      <div className="bq-pol">
        {POLICIES.map(([v, label]) => (
          <button key={label} type="button" className={`bq-polc${policy === v ? ' on' : ''}`} aria-pressed={policy === v}
            disabled={!editable} onClick={() => setPolicy(v)}>{label}</button>
        ))}
      </div>
      <div style={{ fontSize: 13.5, color: 'var(--muted)', marginTop: 10, lineHeight: 1.5 }}>
        {policy === 'stop' ? 'The site cannot put a single unit past the estimate on a PRN. RA lines take nothing.'
          : policy === 'none' ? 'Any quantity is allowed. Anything past the estimate is flagged, and the BOQ reads Amendment due until a variation is recorded.'
            : `A PRN can go up to ${policy}% past the estimate, with a warning. Anything past it flags the BOQ as Amendment due until a variation is recorded.`}
      </div>
    </>
  );

  const dirtyNow = editable ? dirtyLines().length > 0 : false;
  const busyNow = save.status === 'saving' || Object.values(saving).some(Boolean);
  const saveState = !editable ? null : busyNow ? ['saving', 'Saving…']
    : save.status === 'failed' ? ['bad', 'Not saved']
      : dirtyNow ? ['attn', save.status === 'waiting' ? 'Not saved yet' : 'Unsaved changes'] : ['ok', 'Saved'];
  const saveTip = save.status === 'failed' ? `${save.message}. Retrying; click Save to try now` : save.status === 'waiting' ? save.message : save.at ? `All changes saved ${save.at}` : 'Saved as you type';
  const polLabel = !policy || policy === 'none' ? 'No ceiling' : policy === 'stop' ? 'Hard stop' : `Up to ${policy}%`;
  const pct = data.ofLines ? Math.round((data.prepared / data.ofLines) * 100) : 0;
  const amendBtn = k !== 'DRAFT' && k !== 'RETURNED' && onAmend && canWrite(`/boq/${id}/amendments`)
    ? <Btn kind={k === 'AMEND' && !data.openAmendment ? 'pri' : 'sec'} icon="edit" onClick={onAmend}>{data.openAmendment ? (data.openAmendment.status === 'RETURNED' ? `${data.openAmendment.docNo} · sent back` : `${data.openAmendment.docNo} · with approvers`) : 'Amend work order'}</Btn> : null;
  const headActs = (
    <>
      {saveState ? (
        <span className={`bq-save ${saveState[0]}`} role="status" aria-live="polite" title={saveTip}>
          <Icon name={saveState[0] === 'ok' ? 'check' : saveState[0] === 'bad' ? 'alert' : 'clock'} size={14} />{saveState[1]}
        </span>
      ) : null}
      {editable && (save.status === 'failed' || (dirtyNow && save.status !== 'waiting')) ? <Btn kind="sec" disabled={busyNow} onClick={() => saveAll({ quiet: false })}>Save</Btn> : null}
      {onHistory ? <Btn kind="sec" icon="history" onClick={onHistory}>History</Btn> : null}
      {amendBtn}
      <span className="ib-more"><DocMenu kind="" label="" icon="down" items={boqDocs(data, toast)} /></span>
    </>
  );
  const titleTxt = locked ? data.docNo : `Prepare ${data.docNo}`;
  const subTxt = `${data.site.name} · ${data.client || ''} · ${data.workOrder.clientWoNo || data.workOrder.docNo}`;
  const badge = k === 'DRAFT' ? <span className="tag kind h1-tag">{`Draft · ${data.prepared} of ${data.ofLines}`}</span> : <Status tone={words.tone} label={words.label} hint={words.hint} />;

  /* the full-window view (prototype, 27 Dec 2026): details behind the info icon, find, fold */
  const lineFound = (w, lid) => !q || findMatch(q, w.sno, w.description,
    ...(w.items || []).map((i) => `${i.item_code} ${i.item_name}`),
    ...((edit[lid]?.items) || []).map((r) => `${r.item?.code || ''} ${r.item?.name || ''}`));
  const docActs = (
    <>
      {saveState ? (
        <span className={`bq-save ${saveState[0]}`} role="status" aria-live="polite" title={saveTip}>
          <Icon name={saveState[0] === 'ok' ? 'check' : saveState[0] === 'bad' ? 'alert' : 'clock'} size={14} />{saveState[1]}
        </span>
      ) : null}
      {editable && (save.status === 'failed' || (dirtyNow && save.status !== 'waiting')) ? <Btn kind="sec" disabled={busyNow} onClick={() => saveAll({ quiet: false })}>Save</Btn> : null}
      <DocFind value={q} onChange={setQ} />
      <DocIcon icon={fold ? 'chevronDown' : 'list'} label={fold ? 'Show the items' : 'Work order lines only'} on={fold} onClick={() => setFold(!fold)} />
      {onHistory ? <DocIcon icon="history" label="History" onClick={onHistory} /> : null}
      <span className="ib-more"><DocMenu kind="" label="" icon="download" items={boqDocs(data, toast)} /></span>
    </>
  );
  const docInfo = (
    <>
      <div><small>Work order</small><b>{data.workOrder.clientWoNo || data.workOrder.docNo}</b></div>
      {data.client ? <div><small>Client</small><b>{data.client}</b></div> : null}
      <div><small>Lines prepared</small><b>{`${pct}%`}</b></div>
      <div><small>Past the estimate</small><b>{locked || returned ? polLabel : 'Chosen when you lock'}</b></div>
      <div className="df-how"><Icon name="info" size={15} />Item qty is how many go into one unit of the work order line; BOQ qty follows from it. The estimate is yours to type and the items follow it unless you type one of theirs. Makes go in order of preference.</div>
    </>
  );
  const docBanner = returned ? (
    <div className="bq-note"><Icon name="alert" size={16} /><span><b>{`Sent back by ${returned.by || 'the approver'}${returned.at ? ` on ${dmy(returned.at)}` : ''}.`}</b>{returned.note ? <i>{` “${returned.note}”`}</i> : ' Change it and lock it.'}</span></div>
  ) : k === 'AMEND' ? (
    <div className="bq-note"><Icon name="alert" size={16} /><span><b>Amendment due.</b> PRNs went past the estimate. Change it through a work order amendment.</span></div>
  ) : null;
  const docFoot = editable ? (
    <>
      {canWrite('/items')
        ? <button type="button" className="bq-link" onClick={() => setAddItem(data.woLines.find((w) => w.wo_line_id === onSheet[onSheet.length - 1]) || data.woLines[0])}><Icon name="plus" size={14} />New item in the master</button>
        : <button type="button" className="bq-link" onClick={() => setAskStore(data.woLines[0])}><Icon name="plus" size={14} />Item not in the master? Ask Store</button>}
      <span className="sp" />
      {data.ofLines - data.prepared > 0 ? <span className="muted">{`${plural(data.ofLines - data.prepared, 'line')} left to prepare`}</span> : null}
      <Btn kind="sec" onClick={close}>Close</Btn>
      <Btn kind="pri" icon="lock" disabled={!allDone} title={allDone ? '' : 'Prepare every work order line first'} onClick={() => setSubmitOpen(true)}>Lock BOQ</Btn>
    </>
  ) : (
    <>
      <span className="muted">{k === 'AMEND' ? 'Locked. Lines past the estimate change through a work order amendment.' : 'Locked. Changes go through a work order amendment.'}</span>
      <span className="sp" />
      <Btn kind="sec" onClick={close}>Close</Btn>
      {amendBtn}
    </>
  );
  const tableEl = (
              <table className={`bq${fold ? ' fold' : ''}`}>
                <thead>
                  <tr>
                    <th style={{ width: 52 }}>Sl</th>
                    <th style={{ width: 100 }}>Item code</th>
                    <th style={{ minWidth: 300 }}>Description</th>
                    <th style={{ width: 80 }}>Unit</th>
                    <th className={locked ? 'r' : 'c'} style={{ width: 120 }}>Item qty</th>
                    <th className="r" style={{ width: 96 }}>BOQ qty</th>
                    <th className="r" style={{ width: 110 }}>Estimate</th>
                    <th style={{ width: 180 }}>Makes</th>
                    <th style={{ width: 44 }} />
                  </tr>
                </thead>
                <tbody>
                  {onSheet.map((lid) => {
                    const w = data.woLines.find((x) => x.wo_line_id === lid);
                    if (!w || !lineFound(w, lid)) return null;
                    const ed = edit[lid];
                    if (locked) {
                      return (
                        <Fragment key={lid}>
                          <tr className="wo-row">
                            <td className="sn"><b>{w.sno}</b></td><td />
                            <td className="clamp-td"><Clamp bold text={w.description} /><small>{`Work order: ${qtyRa(w.qty)} ${w.uom} · ${plural(w.items.length, 'item')}`}</small></td>
                            <td>{w.uom}</td>
                            <td />
                            <td className="r mono"><b>{qtyRa(w.qty)}</b></td>
                            <td className="r mono"><b>{qtyRa(w.est_qty, Number(w.qty) === 0)}</b></td>
                            <td /><td />
                          </tr>
                          {w.items.map((i) => (
                            <tr key={i.boq_line_id} className="kid">
                              <td>{i.sno}</td>
                              <td><Code>{i.item_code}</Code></td>
                              <td>{i.item_name}</td><td>{i.uom}</td>
                              <td className="r mono">{qty(i.item_qty)}</td>
                              <td className="r mono">{qtyRa(i.boq_qty)}</td>
                              <td className="r mono">{qtyRa(i.est_qty, Number(i.boq_qty) === 0)}
                                {Number(i.var_qty) > 0 ? <small>{`+${qty(i.var_qty)} amended`}</small> : null}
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
                              {`Work order: ${qtyRa(w.qty)} ${w.uom} · `}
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
                            <button className="btn sm ghost" aria-label={`Clear line ${w.sno}`} title="Clear this line"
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
                                autoFocus={!!row.fresh && !row.item}
                                onPick={(it) => patch(lid, (x) => ({
                                  ...x, items: x.items.map((r, n) => (n === j ? { ...r, item: it, makes: [] } : r)),
                                }))} />
                            </td>
                            <td>{row.item?.uom || <span style={{ color: 'var(--faint)' }}>—</span>}</td>
                            <td className="c">
                              <Stepper value={row.itemQty} label="Item qty per unit of the work order line" onBlur={flush}
                                onChange={(v) => patch(lid, (x) => ({
                                  ...x, items: x.items.map((r, n) => (n === j ? { ...r, itemQty: v } : r)),
                                }))} />
                            </td>
                            <td className="r mono calc">
                              {qtyRa(round3((Number(row.itemQty) || 0) * (Number(w.qty) || 0)), ra)}
                            </td>
                            <td>
                              <input className="inp rt" type="number" min="0" step="any" value={childEst(row, ed)} inputMode="decimal"
                                aria-label="Estimate for this item" placeholder={ra ? 'RA' : undefined}
                                title="Follows the line's estimate unless you type one" onBlur={flush}
                                onChange={(e) => patch(lid, (x) => ({
                                  ...x, items: x.items.map((r, n) => (n === j ? { ...r, est: e.target.value, estManual: true } : r)),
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
                                  items: x.items.filter((_, n) => n !== j),
                                }))}><Icon name="x" size={14} /></button>
                            </td>
                          </tr>
                        ))}

                        <tr className="add-row">
                          <td colSpan={2} />
                          <td colSpan={8} className="bq-addrow">
                            <button type="button" className="bq-add" onClick={() => patch(lid, (x) => ({
                              ...x, items: [...x.items, { ...blank(), fresh: true }],
                            }))}>
                              <Icon name="plus" size={14} />Add an item: type its code or name
                            </button>{' '}
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
  );
  const footEl = (
    <>
            {editable ? (canWrite('/items')
              ? <button type="button" className="bq-link" onClick={() => setAddItem(data.woLines.find((w) => w.wo_line_id === onSheet[onSheet.length - 1]) || data.woLines[0])}><Icon name="plus" size={14} />New item in the master</button>
              : <button type="button" className="bq-link" onClick={() => setAskStore(data.woLines[0])}><Icon name="plus" size={14} />Item not in the master? Ask Store</button>) : null}
            <span className="sp" />
            {editable && data.ofLines - data.prepared > 0 ? <span className="bq-left">{`${plural(data.ofLines - data.prepared, 'line')} left to prepare`}</span> : null}
            <Btn kind="sec" onClick={close}>Close</Btn>
            {editable ? <Btn kind="pri" icon="lock" disabled={!allDone} title={allDone ? '' : 'Prepare every work order line first'} onClick={() => setSubmitOpen(true)}>Lock BOQ</Btn> : null}
    </>
  );
  const modals = (
    <>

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
          title="Lock this BOQ"
          sub={`${data.docNo} · ${data.site.name}`}
          onClose={() => setSubmitOpen(false)}
          footer={<>
            <span className="sp" />
            <Btn kind="sec" onClick={() => setSubmitOpen(false)}>Cancel</Btn>
            <Btn kind="pri" icon="lock" disabled={sending} onClick={submit}>{sending ? 'Locking…' : 'Lock BOQ'}</Btn>
          </>}
        >
          <div className="rv-grid" style={{ marginBottom: 16 }}>
            <div><small>Lines</small><b>{plural(data.ofLines, 'work order line')}</b><small>{plural(itemLines, 'item line')}</small></div>
            <div><small>Once locked</small><b>The site can raise PRNs</b><small>changes need a work order amendment</small></div>
          </div>
          <span className="fl-l" style={{ fontWeight: 600, color: 'var(--ink)' }}>How far past the estimate a PRN may go</span>
          {policyPicker}
          <label className="field" style={{ marginTop: 14 }}><span>Note (optional)</span>
            <textarea className="inp" rows={3} maxLength={500} value={sendNote} onChange={(e) => setSendNote(e.target.value)} placeholder="e.g. Changed the earthing electrodes to 3 m" />
          </label>
        </Modal>
      )}
    </>
  );
  if (page) {
    const shownN = onSheet.filter((lid) => { const w = data.woLines.find((x) => x.wo_line_id === lid); return w && lineFound(w, lid); }).length;
    return (
      <DocFrame back={close} backLabel={backLabel || data.site.name} code={data.docNo}
        tags={<>{badge}{editable ? <span className="tag df-pct">{`${pct}% prepared`}</span> : null}</>}
        sub={`${data.site.name}${data.client ? ` · ${data.client}` : ''}`} progress={editable ? pct : null}
        actions={docActs} info={docInfo} banner={docBanner} foot={docFoot}>
        {tableEl}
        {q && !shownN ? <div className="df-none">No line or item matches.</div> : null}
        {modals}
      </DocFrame>
    );
  }
  return (
    <>
      <Frame page={page} title={titleTxt} sub={subTxt} onClose={close} actions={<span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{badge}{headActs}</span>}>
        <section className="bq-card">
          <div className="bq-sum">
            <Ring parts={[{ v: data.prepared, color: CH[0], name: 'Prepared' }, { v: Math.max(0, data.ofLines - data.prepared), color: CH_MUTED, name: 'To prepare' }]} big={`${pct}%`} small="" size={52} w={5} />
            <div><small>Lines prepared</small><b>{`${data.prepared} of ${data.ofLines}`}</b></div>
            <div><small>Item lines</small><b>{itemLines}</b>{editable && data.ofLines - data.prepared > 0 ? <em className="bq-need">{`${plural(data.ofLines - data.prepared, 'line')} need${data.ofLines - data.prepared === 1 ? 's' : ''} an item`}</em> : null}</div>
            <div><small>Past the estimate</small><b>{locked || returned ? polLabel : 'Chosen when you lock'}</b></div>
            <span className="bq-info" title="Item qty is how many go into one unit of the work order line; BOQ qty follows from it. The estimate is yours to type and the items follow it unless you type one of theirs. Makes go in order of preference."><Icon name="info" size={17} /></span>
          </div>
          {returned ? (
            <div className="bq-note"><Icon name="alert" size={16} /><span><b>{`Sent back by ${returned.by || 'the approver'}${returned.at ? ` on ${dmy(returned.at)}` : ''}.`}</b>{returned.note ? <i>{` “${returned.note}”`}</i> : ' Change it and lock it.'}</span></div>
          ) : null}
          <div className="bq-scroll">{tableEl}</div>
          <footer className="bq-foot">{footEl}</footer>
        </section>
      </Frame>
      {modals}
    </>
  );
}

export default BoqList;

/**
 * Makes in order of preference. The first picked is Preference 1, then 2,
 * 3 … Two or more and the PRN asks the site which; one is that make. None
 * picked ("Any make") and the PRN offers the item master's makes.
 */
/** − 1 + : item qty, a step of one either way, typed when it is not a whole number. */
export function Stepper({ value, onChange, onBlur, label }) {
  const n = Number(value) || 0;
  const step = (d) => onChange(String(Math.max(0, Math.round((n + d) * 1000) / 1000)));
  return (
    <span className="bq-step">
      <button type="button" aria-label="One less" disabled={n <= 0} onClick={() => step(-1)}>−</button>
      <input inputMode="decimal" value={value} aria-label={label} onBlur={onBlur} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))} />
      <button type="button" aria-label="One more" onClick={() => step(1)}>+</button>
    </span>
  );
}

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
export function AddToMaster({ onClose, onSaved }) {
  const { data: cats } = useApi('/masters/categories');
  if (!cats) return <Modal title="Add an item to the master" onClose={onClose}><Loading what="the categories" /></Modal>;
  return <NewItem categories={cats} onClose={onClose} onSaved={onSaved} />;
}
