import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../App';
import { api, canWrite } from '../api';
import { useApi, Loading, ErrorNote, useToast, Modal, SearchSelect } from '../components/ui';
import { Btn, Card, Banner, Chips, Field, Inp, Empty, Tag, DocTop, MoreTabs } from '../components/proto';
import DataTable from '../components/DataTable';
import { D, num, todayIso } from '../lib/fmt';

/**
 * Site reconciliation and stock audit (REC). Billing raises one after a
 * bill; the site counts every item; a difference, with its reason, goes to
 * the PM, the GM and Management, who sign item by item. Accepted at the top,
 * it is written off; sent back, the site counts it again.
 *
 *   /billing/recons        Billing: the list, and Start a reconciliation
 *   /billing/recons/new    Billing: the books for a site, then send it to be counted
 *   /site/audit            the site: the count it has been asked for
 *   /recons/:id            anyone: the document, and the signing for whoever holds items
 */
const N = (v) => Number(v) || 0;
const q = (v, u) => (v == null ? '—' : `${num(v)}${u ? ` ${u}` : ''}`);
const rs = (v) => (v == null ? '—' : `${v < 0 ? '−' : ''}₹${Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
/** How a settled item ended: agreed with the books, or accepted by Management; and whether the site stock was set to the count. */
/** an over-consumption needs a written explanation of at least this many characters */
const EXPLAIN = 15;
const off0 = (v) => v != null && Math.abs(v) > 0.0005;
const isClean = (l) => !off0(l.overUse) && !off0(l.missing);
const doneTag = (l) => (isClean(l) ? ['Agrees', 'done']
  : [off0(l.adjusted) ? 'Accepted · written off' : 'Accepted', 'done']);
/** a check's result: blank when it agrees, signed when it does not */
const gap = (v) => (v == null ? '—' : off0(v) ? signed(v) : '—');
const signed = (v) => (v == null ? '—' : Math.abs(v) < 0.0005 ? '0' : `${v > 0 ? '+' : '−'}${num(Math.abs(v))}`);
export const REASONS = [['MISSING', 'Missing'], ['DAMAGED', 'Damaged'], ['USED_NOT_BILLED', 'Used, not billed yet'], ['OVER_ISSUED', 'Consumed more than the work needed'], ['WRONG_ENTRY', 'Wrong entry in the system'], ['EXCESS', 'More than the system shows'], ['OTHER', 'Other']];
const REASON = Object.fromEntries(REASONS);
const STAGE = { COUNT: ['To count at site', 'neutral'], PM: ['With the PM', 'info'], GM: ['With the GM', 'info'], MGMT: ['With Management', 'info'], DONE: ['Done', 'done'] };
const ACT = { RAISED: 'Raised by Billing', SUBMITTED: 'Count handed in', PM_OK: 'Passed by the PM', GM_OK: 'Passed by the GM', ACCEPTED: 'Accepted · written off', SENT_BACK: 'Sent back to count again', CLOSED: 'Closed', CANCELLED: 'Cancelled' };
const stageOf = (r) => (r.status !== 'OPEN' ? [r.status === 'CLOSED' ? 'Closed' : 'Cancelled', r.status === 'CLOSED' ? 'done' : 'neutral']
  : r.counts.count ? [r.round > 1 ? `Round ${r.round} · counting at site` : 'Counting at site', 'neutral']
    : r.counts.pm ? ['With the PM', 'info'] : r.counts.gm ? ['With the GM', 'info'] : r.counts.mgmt ? ['With Management', 'info'] : ['Settling', 'neutral']);

/* --------------------------------------------------------- Billing list */
export function ReconList() {
  const nav = useNavigate();
  const r = useApi('/recons');
  const head = <PageHead title="Reconciliations" sub="After a bill: the books against a physical count of every item at the site. Differences go to the PM, the GM and Management."
    actions={canWrite('/recons') ? <Btn kind="pri" icon="plus" onClick={() => nav('/billing/recons/new')}>Start a reconciliation</Btn> : null} />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the reconciliations" /></div></>;
  return (
    <>
      {head}
      <div className="page-body">
        <Card flush>
          <DataTable minw={900} empty="No reconciliation yet. Start one for a site after its RA bill."
            cols={[{ k: 'd', label: 'Reconciliation', kind: 'code', sub: 'dt', w: 150 }, { k: 's', label: 'Site', sub: 'b' }, { k: 'n', label: 'Items', al: 'r' },
              { k: 'df', label: 'Differences', al: 'r' }, { k: 'dn', label: 'Settled', al: 'r' }, { k: 'due', label: 'Count by' }, { k: 'st', label: 'Where it is', kind: 'tag' }]}
            rows={r.data.rows.map((x) => ({ d: x.docNo, dt: D(x.raisedOn, true), s: x.site.name, b: `after ${x.bill}`, n: x.items, df: x.differences, dn: `${x.counts.done} of ${x.items}`,
              due: x.dueOn ? D(x.dueOn, true) : '—', st: stageOf(x), _key: x.id, onClick: () => nav(`/recons/${x.id}`) }))} />
        </Card>
      </div>
    </>
  );
}

/* ------------------------------------------- Billing starts one for a site */
export function ReconNew() {
  const nav = useNavigate();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const site = sp.get('site') || '';
  const p = useApi(`/recons/preview${site ? `?siteId=${site}` : ''}`, [site]);
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const head = <PageHead back={{ to: '/billing/recons', label: 'Reconciliations' }} title="Start a reconciliation"
    sub="The books for every item at the site, from what came in, went out and was billed. The site then counts every item, matching or not." />;
  if (p.error) return <>{head}<div className="page-body"><ErrorNote error={p.error} onRetry={p.reload} /></div></>;
  if (!p.data) return <>{head}<div className="page-body"><Loading what="the sites" /></div></>;
  const s = p.data.sites.find((x) => String(x.id) === site);
  const ls = p.data.lines || [];
  const differ = ls.filter((l) => !l.booksAgree).length;
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.post('/recons', { siteId: Number(site), dueOn: due || null, note: note.trim() || undefined });
      toast(r.message, 'ok'); nav(`/recons/${r.id}`, { replace: true });
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  return (
    <>
      {head}
      <div className="page-body">
        <Card>
          <div className="form" style={{ gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,.7fr) minmax(0,1.6fr)' }}>
            <Field label="Site · only sites with a raised RA bill">
              <SearchSelect value={site} ariaLabel="Site" placeholder="Choose the site — type to search" empty="No site with a raised bill by that name"
                options={p.data.sites.map((x) => ({ value: String(x.id), label: x.name, sub: x.openId ? 'a reconciliation is open' : `last bill ${D(x.lastBill, true)}` }))}
                onChange={(v) => setSp(v ? { site: String(v) } : {}, { replace: true })} />
            </Field>
            <Field label="Count by · optional"><Inp type="date" value={due} min={todayIso()} onChange={setDue} /></Field>
            <Field label="Note for the site · optional"><Inp value={note} onChange={setNote} placeholder="e.g. final reconciliation before handover" /></Field>
          </div>
        </Card>
        {!p.data.sites.length ? <Card><Empty title="No site has a raised RA bill">A reconciliation follows a bill.</Empty></Card> : null}
        {s?.openId ? <Banner tone="warn">{`${s.name} already has a reconciliation open.`} <button type="button" className="btn link" onClick={() => nav(`/recons/${s.openId}`)}>Open it →</button></Banner> : null}
        {s && !s.openId ? (
          <>
            <div className="rp-sum"><span><small>Items</small><b>{ls.length}</b></span><span><small>Books and system differ</small><b>{differ}</b></span>
              <span><small>Last bill</small><b>{p.data.bill?.docNo || '—'}</b></span></div>
            <Card flush title={`The books at ${s.name}`} sub="Should be at site = received + from other sites − to other sites − back to store − used as per billing. Items where that differs from the system come first.">
              <BooksTable lines={ls} />
            </Card>
            <div className="gap ask-foot">
              <span className="muted">{`${ls.length} items go to ${s.name} to count physically`}</span><span style={{ flex: 1 }} />
              <Btn onClick={() => nav('/billing/recons')}>Cancel</Btn>
              <Btn kind="pri" disabled={busy || !ls.length} onClick={go}>Send to the site to count</Btn>
            </div>
          </>
        ) : !s && p.data.sites.length ? <Card><Empty title="Choose the site">Its books are worked out item by item.</Empty></Card> : null}
      </div>
    </>
  );
}

function BooksTable({ lines, dense = true }) {
  return (
    <DataTable tools={lines.length > 8} dense={dense} minw={1080}
      cols={[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'rc', label: 'Received', al: 'r' }, { k: 'fs', label: 'From sites', al: 'r' }, { k: 'ts', label: 'To sites', al: 'r' },
        { k: 'st', label: 'To store', al: 'r' }, { k: 'bu', label: 'Used per bill', al: 'r' }, { k: 'sb', label: 'Should be at site', al: 'r' }, { k: 'sy', label: 'In the system', al: 'r' },
        { k: 'ag', label: 'Books', kind: 'tag' }]}
      rows={lines.map((l) => ({ i: l.item.name, c: `${l.item.code} · ${l.uom}`, rc: num(l.received), fs: l.fromSites ? num(l.fromSites) : '—', ts: l.toSites ? num(l.toSites) : '—',
        st: l.toStore ? num(l.toStore) : '—', bu: l.billedUse ? num(l.billedUse) : '—', sb: num(l.shouldBe), sy: num(l.system), ag: l.booksAgree ? ['Agree', 'done'] : ['Differ', 'neutral'],
        sbTone: l.booksAgree ? '' : 'warn', _key: l.id || l.item.id }))} />
  );
}

/* ---------------------------------------------------- the site counts */
export function SiteAudit() {
  const { siteId } = useApp();
  const nav = useNavigate();
  const list = useApi(siteId ? `/recons?siteId=${siteId}` : null, [siteId]);
  const head = <PageHead title="Stock audit" sub="When Billing asks for one, count every item on the site and type what is physically there." />;
  if (!siteId) return <>{head}<div className="page-body"><Banner tone="info">Pick a site at the top.</Banner></div></>;
  if (list.error) return <>{head}<div className="page-body"><ErrorNote error={list.error} onRetry={list.reload} /></div></>;
  if (!list.data) return <>{head}<div className="page-body"><Loading what="the stock audits" /></div></>;
  const open = list.data.rows.find((x) => x.status === 'OPEN');
  if (open) return <ReconDoc id={open.id} back={null} onChange={list.reload} />;
  return (
    <>
      {head}
      <div className="page-body">
        <Card><Empty title="No stock audit asked for">Billing asks for one after a bill. It shows here, and in the bell.</Empty></Card>
        {list.data.rows.length ? (
          <Card flush title="Earlier stock audits">
            <DataTable tools={false} dense rows={list.data.rows.map((x) => ({ d: x.docNo, dt: D(x.raisedOn, true), n: x.items, df: x.differences, st: stageOf(x), _key: x.id, onClick: () => nav(`/recons/${x.id}`) }))}
              cols={[{ k: 'd', label: 'Reconciliation', kind: 'code', sub: 'dt' }, { k: 'n', label: 'Items', al: 'r' }, { k: 'df', label: 'Differences', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }]} />
          </Card>
        ) : null}
      </div>
    </>
  );
}

/* ----------------------------------------------------- one reconciliation */
export function ReconPage() {
  const { id } = useParams();
  return <ReconDoc id={id} back={{ to: -1, label: 'Back' }} />;
}

function ReconDoc({ id, back, onChange }) {
  const toast = useToast();
  const nav = useNavigate();
  const r = useApi(`/recons/${id}`, [id]);
  const [cnt, setCnt] = useState({});      // lineId -> { counted, reason, note } while the site types
  const [dec, setDec] = useState({});      // lineId -> { ok, note } while an approver signs
  const [show, setShow] = useState(null);
  const [busy, setBusy] = useState(false);
  const [cancel, setCancel] = useState(false);
  const d = r.data;
  const lines = useMemo(() => d?.lines || [], [d]);
  if (r.error) return <><PageHead back={back} title="Reconciliation" /><div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!d) return <><PageHead back={back} title="…" /><div className="page-body"><Loading what="the reconciliation" /></div></>;

  const counting = d.can.count;
  const signing = d.can.decide[0] || null;        // the stage this login signs now
  const mode = counting ? 'count' : signing ? 'sign' : 'view';
  const view = show || (mode === 'count' ? 'COUNT' : mode === 'sign' ? signing : 'ALL');
  const st = stageOf(d);
  const reload = () => { r.reload(); onChange?.(); };

  // the count, as typed
  const val = (l) => cnt[l.id] || { counted: l.counted == null ? '' : String(l.counted), reason: l.reason || '', note: l.reasonNote || '' };
  const setVal = (l, o) => setCnt((c) => ({ ...c, [l.id]: { ...val(l), ...o } }));
  const toCount = lines.filter((l) => l.stage === 'COUNT');
  const payload = () => toCount.map((l) => { const v = val(l); return { lineId: l.id, counted: v.counted === '' ? null : Number(v.counted), reason: v.reason || null, note: v.note || null }; });
  const typed = toCount.filter((l) => val(l).counted !== '').length;
  const saveCount = async (submit) => {
    setBusy(true);
    try {
      const res = submit ? await api.post(`/recons/${d.id}/submit`, { lines: payload() }) : await api.put(`/recons/${d.id}/count`, { lines: payload() });
      toast(res.message, 'ok'); setCnt({}); reload();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };

  // the signing, as chosen
  const mine = signing ? lines.filter((l) => l.stage === signing) : [];
  const choice = (l) => dec[l.id] || { ok: true, note: '' };
  const sign = async () => {
    const ls = mine.map((l) => ({ lineId: l.id, ok: choice(l).ok, note: choice(l).note || null }));
    setBusy(true);
    try { const res = await api.post(`/recons/${d.id}/decide`, { stage: signing, lines: ls }); toast(res.message, 'ok'); setDec({}); reload(); }
    catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const doCancel = async () => {
    setBusy(true);
    try { const res = await api.post(`/recons/${d.id}/cancel`, {}); toast(res.message, 'ok'); setCancel(false); reload(); }
    catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };

  const steps = [
    { label: 'Raised', sub: `${d.raisedBy || 'Billing'} · ${D(d.raisedOn)}`, cls: 'done' },
    { label: 'Counted', sub: d.counts.count ? `${d.counts.items - d.counts.count} of ${d.counts.items}` : 'every item', cls: d.counts.count ? 'now' : 'done' },
    (d.pm || d.counts.pm) && { label: 'PM', sub: d.counts.pm ? `${d.counts.pm} to check` : '', cls: d.counts.pm ? 'now' : d.counts.count ? '' : 'done' },
    (d.gm || d.counts.gm) && { label: 'GM', sub: d.counts.gm ? `${d.counts.gm} to sign` : '', cls: d.counts.gm ? 'now' : d.counts.count || d.counts.pm ? '' : 'done' },
    { label: 'Management', sub: d.counts.mgmt ? `${d.counts.mgmt} to sign` : '', cls: d.counts.mgmt ? 'now' : d.status === 'CLOSED' ? 'done' : '' },
    { label: 'Closed', sub: d.status === 'CLOSED' ? D(String(d.closedAt).slice(0, 10)) : '', cls: d.status === 'CLOSED' ? 'done' : '' },
  ].filter(Boolean);
  const chips = [['ALL', 'All items', lines.length], ['COUNT', 'To count', d.counts.count], ['PM', 'With the PM', d.counts.pm], ['GM', 'With the GM', d.counts.gm],
    ['MGMT', 'With Management', d.counts.mgmt], ['DONE', 'Done', d.counts.done]].filter(([k, , n]) => k === 'ALL' || n);
  const rowsOf = lines.filter((l) => view === 'ALL' || l.stage === view);

  // the table changes with what this login is doing
  let table;
  if (mode === 'count' && view === 'COUNT') {
    table = (
      <div className="tw"><table className="t erp ask-t rc-t"><thead><tr>
        <th>Item</th><th className="r">Books</th><th className="r">System</th><th className="r" style={{ width: '100px' }}>Counted</th>
        <th className="r" title="Books − system: issued more than billing used">Over bill</th><th className="r" title="System − counted: not there, not recorded">Missing</th>
        <th style={{ width: '180px' }}>Reason</th><th style={{ minWidth: '260px' }}>Explanation</th>
      </tr></thead><tbody>
        {rowsOf.map((l) => {
          const v = val(l); const counted = v.counted === '' ? null : Number(v.counted);
          const missing = counted == null ? null : Math.round((l.system - counted) * 1000) / 1000;
          const off = counted != null && (off0(l.overUse) || off0(missing));
          return (
            <tr key={l.id} className={v.counted !== '' ? 'on' : ''}>
              <td><b>{l.item.name}</b><small className="muted" style={{ display: 'block' }}>{`${l.item.code} · ${l.uom}`}{l.round > 1 ? ` · round ${l.round}` : ''}</small>
                {l.backNote ? <small className="rc-back">{`Sent back: “${l.backNote}”`}</small> : null}</td>
              <td className="r mono">{num(l.shouldBe)}<small className="muted" style={{ display: 'block' }}>{l.shouldBe < 0 ? `billed ${num(-l.shouldBe)} more than came` : `came ${num(l.brought)}${l.billedUse ? ` · used ${num(l.billedUse)}` : ''}`}</small></td>
              <td className="r mono">{num(l.system)}</td>
              <td className="r"><input className="inp num" inputMode="decimal" placeholder="count" aria-label={`Counted ${l.item.name}`} value={v.counted}
                onChange={(e) => setVal(l, { counted: e.target.value.replace(/[^0-9.]/g, '') })} /></td>
              <td className={`r mono${off0(l.overUse) ? ' rc-off' : ''}`}>{gap(l.overUse)}</td>
              <td className={`r mono${off0(missing) ? ' rc-off' : ''}`}>{gap(missing)}</td>
              <td>{off ? (
                <select className={`inp${v.reason ? '' : ' bad'}`} aria-label={`Reason for ${l.item.name}`} value={v.reason} onChange={(e) => setVal(l, { reason: e.target.value })}>
                  <option value="">Reason…</option>{REASONS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>) : <span className="muted">{counted == null ? '' : 'Agrees'}</span>}</td>
              <td>{off ? (l.overUse > 0.0005
                ? <input className={`inp${v.note.trim().length >= EXPLAIN ? '' : ' bad'}`} placeholder={`Why ${num(l.overUse)} more was issued (required)`}
                    aria-label={`Why more ${l.item.name} was issued`} value={v.note} onChange={(e) => setVal(l, { note: e.target.value })} />
                : <input className="inp" placeholder="What happened (optional)" value={v.note} onChange={(e) => setVal(l, { note: e.target.value })} />) : null}</td>
            </tr>
          );
        })}
      </tbody></table></div>
    );
  } else if (mode === 'sign' && view === signing) {
    table = (
      <div className="tw"><table className="t erp rc-t"><thead><tr>
        <th>Item</th><th className="r">Books</th><th className="r">System</th><th className="r">Counted</th><th className="r">Over bill</th><th className="r">Missing</th>{d.money ? <th className="r">Value</th> : null}<th>Reason</th><th style={{ width: '190px', minWidth: '190px' }}>Decision</th>
      </tr></thead><tbody>
        {rowsOf.map((l) => {
          const c = choice(l);
          return (
            <tr key={l.id}>
              <td><b>{l.item.name}</b><small className="muted" style={{ display: 'block' }}>{`${l.item.code} · counted by ${l.countedBy || '—'}${l.round > 1 ? ` · round ${l.round}` : ''}`}</small></td>
              <td className="r mono">{num(l.shouldBe)}</td><td className="r mono">{num(l.system)}</td><td className="r mono">{num(l.counted)}</td>
              <td className={`r mono${off0(l.overUse) ? ' rc-off' : ''}`}>{gap(l.overUse)}</td><td className={`r mono${off0(l.missing) ? ' rc-off' : ''}`}>{gap(l.missing)}</td>
              {d.money ? <td className="r mono">{rs(l.value)}</td> : null}
              <td style={{ maxWidth: '210px' }}>{REASON[l.reason] || '—'}{l.reasonNote ? <small className="muted" style={{ display: 'block' }}>{`“${l.reasonNote}”`}</small> : null}</td>
              <td>
                <div className="seg rc-seg" role="group" aria-label={`Decision on ${l.item.name}`}>
                  <button type="button" className={c.ok ? 'on' : ''} onClick={() => setDec((x) => ({ ...x, [l.id]: { ...c, ok: true } }))}>Accept</button>
                  <button type="button" className={!c.ok ? 'on bad' : ''} onClick={() => setDec((x) => ({ ...x, [l.id]: { ...c, ok: false } }))}>Send back</button>
                </div>
                {!c.ok ? <input className={`inp${c.note ? '' : ' bad'}`} style={{ marginTop: '6px' }} placeholder="Why — the site reads this" value={c.note}
                  onChange={(e) => setDec((x) => ({ ...x, [l.id]: { ...c, note: e.target.value } }))} /> : null}
              </td>
            </tr>
          );
        })}
      </tbody></table></div>
    );
  } else {
    table = (
      <DataTable tools={rowsOf.length > 8} dense
        cols={[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'sb', label: 'Books', al: 'r' }, { k: 'sy', label: 'System', al: 'r' }, { k: 'ct', label: 'Counted', al: 'r' },
          { k: 'ou', label: 'Over bill', al: 'r', nosum: true }, { k: 'ms', label: 'Missing', al: 'r', nosum: true }].concat(d.money ? [{ k: 'v', label: 'Value', al: 'r', nosum: true, w: 120 }] : [])
          .concat([{ k: 'rs', label: 'Reason', sub: 'rn' }, { k: 'st', label: 'Where it is', kind: 'tag' }])}
        rows={rowsOf.map((l) => ({ i: l.item.name, c: `${l.item.code} · ${l.uom}${l.round > 1 ? ` · round ${l.round}` : ''}`, sb: num(l.shouldBe), sbTone: l.booksAgree ? '' : 'warn', sy: num(l.system),
          ct: l.counted == null ? '—' : num(l.counted), ou: gap(l.overUse), ouTone: off0(l.overUse) ? 'bad' : '', ms: gap(l.missing), msTone: off0(l.missing) ? 'bad' : '',
          v: off0(l.diff) ? rs(l.value) : '—', rs: REASON[l.reason] || (l.counted != null && isClean(l) ? 'Agrees' : '—'),
          rn: l.reasonNote ? `“${l.reasonNote}”` : '', st: l.stage === 'DONE' ? doneTag(l) : STAGE[l.stage], _key: l.id }))} />
    );
  }

  return (
    <>
      <PageHead back={back || undefined} pre={<span className="tag">Stock audit</span>} title={d.docNo}
        sub={`${d.site.name} · after ${d.bill.docNo}${d.dueOn ? ` · count by ${D(d.dueOn, true)}` : ''}`}
        actions={d.can.cancel ? <Btn kind="bad" onClick={() => setCancel(true)}>Cancel</Btn> : null} />
      <div className="page-body">
        <div className="gap"><Tag tone={st[1]}>{st[0]}</Tag>{d.round > 1 ? <span className="muted">{`Round ${d.round}`}</span> : null}</div>
        <DocTop items={[['Site', d.site.name], ['After bill', d.bill.docNo, D(d.bill.date, true)], ['Raised by', d.raisedBy || '—', D(d.raisedOn)],
          ['Items', `${d.counts.items}`, `${d.counts.done} settled`], ['Differences', `${d.counts.differences}`], ['PM · GM', `${d.pm || 'None'} · ${d.gm || 'None'}`]]} steps={steps} />
        {mode === 'count' ? <Banner tone="info">{`Count every item physically and type what is there. Books = received − billed − sent to other sites − back to store + received from other sites. Consumed over bill = books − system; Missing = system − counted. Anything that does not agree needs a reason, and anything consumed over the bill needs a clear written explanation; it goes to the ${d.pm ? 'project manager' : 'GM'}, then up to Management.`}</Banner> : null}
        {mode === 'sign' ? <Banner tone="info">{`${mine.length} ${mine.length === 1 ? 'difference waits' : 'differences wait'} for you. Accept passes an item on${signing === 'MGMT' ? ' and writes it off' : ''}; Send back returns it to the site to count again.`}</Banner> : null}
        {d.note ? <Banner tone="info">{`Billing: “${d.note}”`}</Banner> : null}
        <Chips items={chips.map(([k, label, n]) => ({ label, n, on: view === k, go: () => setShow(k) }))} />
        <Card flush>{rowsOf.length ? table : <Empty title="Nothing here" />}</Card>
        {mode === 'count' && view === 'COUNT' ? (
          <div className="gap ask-foot">
            <span className="muted">{`${typed} of ${toCount.length} counted`}</span><span style={{ flex: 1 }} />
            <Btn disabled={busy} onClick={() => saveCount(false)}>Save count</Btn>
            <Btn kind="pri" disabled={busy || typed < toCount.length} onClick={() => saveCount(true)}>Hand in the count</Btn>
          </div>
        ) : null}
        {mode === 'sign' && view === signing ? (
          <div className="gap ask-foot">
            <span className="muted">{`${mine.filter((l) => choice(l).ok).length} to accept · ${mine.filter((l) => !choice(l).ok).length} to send back`}</span><span style={{ flex: 1 }} />
            <Btn kind="pri" disabled={busy || mine.some((l) => !choice(l).ok && !choice(l).note)} onClick={sign}>{signing === 'MGMT' ? 'Sign · write off what is accepted' : 'Sign'}</Btn>
          </div>
        ) : null}
        <MoreTabs tabs={[
          { k: 'books', label: 'The books', body: <BooksTable lines={lines} /> },
          { k: 'h', label: 'History', n: d.events.length, body: (
            <ol className="ti-h">{d.events.map((e, i) => (
              <li key={i}><b>{ACT[e.action] || e.action}</b><span className="muted">{` · ${e.by || '—'} · ${D(String(e.at).slice(0, 10))}${e.items ? ` · ${e.items} ${e.items === 1 ? 'item' : 'items'}` : ''}${e.round > 1 ? ` · round ${e.round}` : ''}`}</span>
                {e.note ? <small>{`“${e.note}”`}</small> : null}</li>
            ))}</ol>
          ) },
        ]} />
      </div>
      {cancel ? (
        <Modal title={`Cancel ${d.docNo}`} sub="Nothing on it has been written off" onClose={() => setCancel(false)}
          footer={<><span className="sp" /><Btn onClick={() => setCancel(false)}>Keep it</Btn><Btn kind="bad" disabled={busy} onClick={doCancel}>Cancel it</Btn></>}>
          <p style={{ margin: 0 }}>{`${d.site.name} will no longer be asked to count.`}</p>
        </Modal>
      ) : null}
    </>
  );
}
