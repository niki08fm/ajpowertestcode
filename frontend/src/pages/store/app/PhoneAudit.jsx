import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import { PhotoPick } from '../../../components/Photos';
import Success from '../../../components/Success';
import { D, num, todayIso, days } from '../../../lib/fmt';
import { useStoreQs, r3 } from '../common';
import TrackSheet from './Track';
import '../../../storeDash.css';
import '../../../storeApp.css';

/*
 * Stock audit on the store's phone, dark-store style (19 Dec 2026):
 *   - a short count for today (the items counted longest ago first),
 *     or any item added by search;
 *   - counted blind, one item per screen: the books are not shown;
 *   - a count that disagrees with the books is counted again, blind;
 *     only if it still disagrees is it short (damaged with a photo, or
 *     missing) or found extra;
 *   - Submit sends it as the computer audit does (PUT /audits/draft as it
 *     goes, POST /audits/submit at the end): the differences become one
 *     note for approval.
 */
const TODAY_N = 10;
const WHY = [['dmg', 'Damaged', 'Broken or unusable · photo'], ['mis', 'Missing', 'Not on the shelf']];

export default function PhoneAudit() {
  const qs = useStoreQs();
  const toast = useToast();
  const au = useApi(`/storeops/audits?${qs}`, [qs]);
  const st = useApi(`/storeops/stock?${qs}`, [qs]);
  const [stage, setStage] = useState('home'); // home | count | review | done
  const [list, setList] = useState([]);       // item ids in this count
  const [cnt, setCnt] = useState({});         // itemId → { c1, c2, why, photos, note }
  const [i, setI] = useState(0);
  const [recount, setRecount] = useState(false);
  const [draft, setDraft] = useState('');
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [trk, setTrk] = useState(null);
  const saveT = useRef(null);
  const store = au.data?.store;
  // counting has the screen to itself: the tab bar steps aside, as in receiving and packing
  useEffect(() => {
    const flow = stage !== 'home' && !done;
    document.body.classList.toggle('sa-flow', flow);
    return () => document.body.classList.remove('sa-flow');
  }, [stage, done]);

  const rows = st.data?.rows || [];
  const byId = useMemo(() => new Map(rows.map((r) => [r.itemId, r])), [rows]);
  const book = (id) => { const r = byId.get(id); return r ? Math.max(0, r3((Number(r.on) || 0) - (Number(r.rev) || 0))) : 0; };
  const lastCounted = useMemo(() => {
    const m = new Map();
    for (const a of au.data?.past || []) for (const l of a.lines || []) if (!m.has(l.itemId) || a.date > m.get(l.itemId)) m.set(l.itemId, a.date);
    return m;
  }, [au.data]);
  const suggest = useMemo(() => rows.filter((r) => Number(r.on) > 0.0005)
    .sort((a, b) => String(lastCounted.get(a.itemId) || '0').localeCompare(String(lastCounted.get(b.itemId) || '0')) || (Number(b.on) - Number(a.on)))
    .slice(0, TODAY_N).map((r) => r.itemId), [rows, lastCounted]);

  // a count left half way is picked up where it was
  useEffect(() => {
    const d = au.data?.draft;
    if (!d || list.length) return;
    const ids = Object.keys(d.lines || {}).map(Number);
    if (!ids.length) return;
    setList(ids);
    setCnt(Object.fromEntries(Object.entries(d.lines).map(([k, v]) => [k, { c1: v.counted ?? '', c2: v.recount ?? '', note: v.note || '', photos: v.photos || [],
      why: Number(v.damaged) > 0 ? 'dmg' : Number(v.missing) > 0 ? 'mis' : undefined }])));
  }, [au.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const final = (id) => { const v = cnt[id] || {}; return v.c2 !== undefined && v.c2 !== '' ? v.c2 : v.c1; };
  const counted = (id) => { const v = cnt[id] || {}; return v.c1 !== undefined && v.c1 !== ''; };
  const body = (ids = list) => ({
    storeId: store.id,
    lines: Object.fromEntries(ids.map((id) => {
      const v = cnt[id] || {}; const f = final(id) ?? ''; const gap = f === '' ? 0 : r3(book(id) - Number(f));
      return [String(id), { counted: f === undefined ? '' : String(f), damaged: gap > 0.0005 && v.why === 'dmg' ? String(gap) : '', missing: gap > 0.0005 && v.why === 'mis' ? String(gap) : '',
        note: v.note || '', photos: (v.photos || []).map(({ name, type, src }) => ({ name, type, src })) }];
    })),
  });
  const keep = (ids) => {
    clearTimeout(saveT.current);
    saveT.current = setTimeout(() => { if (store) api.put('/storeops/audits/draft', body(ids)).catch(() => {}); }, 600);
  };
  const setV = (id, o) => setCnt((x) => ({ ...x, [id]: { ...(x[id] || {}), ...o } }));
  const top0 = () => window.scrollTo?.(0, 0);

  if (au.error || st.error) return <div className="sa"><ErrorNote error={au.error || st.error} onRetry={() => { au.reload(); st.reload(); }} /></div>;
  if (!au.data || !st.data) return <div className="sa"><Loading what="the stock" /></div>;

  const nCounted = list.filter(counted).length;
  const diff = (id) => (counted(id) ? r3(Number(final(id)) - book(id)) : 0);
  const begin = (ids) => { setList(ids); setI(Math.max(0, ids.findIndex((id) => !counted(id)))); setRecount(false); setDraft(''); setStage('count'); keep(ids); top0(); };

  /* ---------- done ---------- */
  if (done) {
    return (
      <div className="sa">
        <Success title={`${done.docNo} submitted`}
          lead={done.note ? `The differences went for approval on ${done.note.docNo}.` : 'Every item matched the books.'}
          facts={[['Items counted', String(done.n)], ['Matched', String(done.ok)], ['Differences', String(done.n - done.ok)]]}
          actions={<div className="sa-done-acts"><button type="button" className="sk-ibtn pri" onClick={() => { setDone(null); setList([]); setCnt({}); setStage('home'); au.reload(); st.reload(); }}>Back to audit</button></div>} />
      </div>
    );
  }

  /* ---------- home: today's count, add an item, past counts ---------- */
  if (stage === 'home') {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits = words.length ? rows.filter((r) => words.every((w) => `${r.code} ${r.name} ${r.cat || ''}`.toLowerCase().includes(w))).slice(0, 8) : [];
    const going = list.length > 0;
    return (
      <div className="sa">
        <section className="sa-aud">
          <span className="ic"><Icon name="check" size={20} /></span>
          <div className="t">
            <b>{going ? 'Count in progress' : "Today's count"}</b>
            <small>{going ? `${nCounted} of ${list.length} items counted` : `${suggest.length} items · the ones counted longest ago first`}</small>
          </div>
          {going ? <span className="sd-bar"><i style={{ width: `${list.length ? Math.round((nCounted / list.length) * 100) : 0}%` }} className="part" /></span> : null}
          <button type="button" className="go" disabled={!going && !suggest.length} onClick={() => (going ? (nCounted === list.length ? (setStage('review'), top0()) : begin(list)) : begin(suggest))}>
            <Icon name="check" size={17} />{going ? (nCounted === list.length ? 'Check the differences' : 'Continue counting') : 'Start count'}<Icon name="arrowRight" size={16} /></button>
          {!going ? <p className="hint">You count what is on the shelf; the app does not show the books until you are done.</p> : null}
        </section>

        <h4 className="sa-day"><b>Count one item</b><span>any item, by search</span></h4>
        <div className="rcm-jump">
          <label className="pk-search sa-search"><Icon name="search" size={16} />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search item to count" aria-label="Search item to count" />
            {find ? <button type="button" className="clr" aria-label="Clear search" onClick={() => setFind('')}><Icon name="x" size={14} /></button> : null}</label>
          {words.length ? (
            <div className="hits" role="listbox">{!hits.length ? <div className="none">No item matches.</div> : hits.map((r) => (
              <button key={r.itemId} type="button" role="option" aria-selected="false" onClick={() => { setFind(''); const ids = list.includes(r.itemId) ? list : [...list, r.itemId]; setList(ids); setI(ids.indexOf(r.itemId)); setDraft(''); setRecount(false); setStage('count'); keep(ids); top0(); }}>
                <span className="dot" /><span className="nm"><small>{r.code}</small>{r.name}</span><span className="q">{r.uom}</span>
              </button>))}</div>
          ) : null}
        </div>

        <h4 className="sa-day sa-sep"><b>Past counts</b><span>{`${(au.data.past || []).length}`}</span></h4>
        {!(au.data.past || []).length ? <div className="sa-empty">No count has been submitted at this store yet.</div> : (
          <div className="sa-list">{au.data.past.map((a) => {
            const n = (a.lines || []).length; const off = (a.lines || []).filter((l) => l.damaged > 0.0005 || l.missing > 0.0005 || l.extra > 0.0005).length;
            return (
              <button key={a.id} type="button" className="sa-grn" onClick={() => setTrk(a)}>
                <span className={`ic ${off ? 'warn' : 'ok'}`}><Icon name={off ? 'alert' : 'check'} size={16} /></span>
                <span className="t"><b>{a.docNo}</b><small>{`${D(a.date)} · ${a.by || '—'} · ${n} ${n === 1 ? 'item' : 'items'}${a.noteNo ? ` · ${a.noteNo}` : ''}`}</small>
                  <span className="tags">{off ? <span className="tag miss">{`${off} ${off === 1 ? 'difference' : 'differences'}`}</span> : <span className="tag okk">All matched</span>}
                    {a.noteNo ? <span className={`tag nt ${a.noteTag?.[1] || ''}`}>{a.noteTag?.[0] || a.noteNo}</span> : null}</span></span>
                <span className="when">{days(a.date, todayIso()) === 0 ? 'Today' : D(a.date)}</span>
              </button>
            );
          })}</div>
        )}
        {trk ? <TrackSheet type="aud" id={trk.id} title={trk.docNo} sub={`${D(trk.date)} · ${trk.by || ''}`} onClose={() => setTrk(null)} /> : null}
      </div>
    );
  }

  /* ---------- review: what disagrees with the books ---------- */
  if (stage === 'review') {
    const off = list.filter((id) => counted(id) && Math.abs(diff(id)) > 0.0005);
    const needRecount = off.filter((id) => !(cnt[id]?.c2 !== undefined && cnt[id]?.c2 !== ''));
    const short = off.filter((id) => diff(id) < 0 && !needRecount.includes(id));
    const blocker = needRecount.length ? `Count ${needRecount.length} ${needRecount.length === 1 ? 'item' : 'items'} again`
      : short.some((id) => !cnt[id]?.why) ? 'Say why each short item is short'
        : short.some((id) => cnt[id]?.why === 'dmg' && !(cnt[id]?.photos || []).length) ? 'Add a photo of the damage' : '';
    const submit = async () => {
      setBusy(true);
      try {
        const ids = list.filter(counted);
        const res = await api.post('/storeops/audits/submit', body(ids));
        toast(res.note ? `${res.docNo} submitted · ${res.note.docNo} sent for approval` : `${res.docNo} submitted · everything matched`, 'ok');
        setDone({ ...res, n: ids.length, ok: ids.length - off.length }); top0();
      } catch (e) { toast(e.message, 'bad'); }
      setBusy(false);
    };
    return (
      <div className="rcm">
        <section className="rcm-bar">
          <button type="button" className="ib" aria-label="Back to counting" onClick={() => { setStage('count'); top0(); }}><Icon name="arrowLeft" size={18} /></button>
          <div className="t"><b>Check the count</b><small>{`${list.length - off.length} matched · ${off.length} ${off.length === 1 ? 'difference' : 'differences'}`}</small></div>
          <span className="sd-bar"><i style={{ width: '100%' }} className={off.length ? 'part' : ''} /></span>
        </section>
        {off.length ? <h4 className="sa-day"><b>Differs from the books</b><span>{off.length}</span></h4> : null}
        <div className="sa-diffs">{off.map((id) => {
          const r = byId.get(id); const d = diff(id); const v = cnt[id] || {}; const again = needRecount.includes(id);
          return (
            <section key={id} className={`sa-diff ${again ? 'again' : d < 0 ? 'short' : 'extra'}`}>
              <div className="hd"><span className="t"><small>{r?.code}</small><b>{r?.name}</b></span></div>
              <div className="nums">
                <span><small>Books</small><b>{num(book(id))}</b></span>
                <span><small>{v.c2 !== undefined && v.c2 !== '' ? 'Counted twice' : 'Counted'}</small><b>{num(final(id))}</b></span>
                <span className="d"><small>{d < 0 ? 'Short' : 'Extra'}</small><b>{`${d < 0 ? '−' : '+'}${num(Math.abs(d))}`}</b></span>
              </div>
              {again ? (
                <button type="button" className="sk-ibtn pri full" onClick={() => { setI(list.indexOf(id)); setRecount(true); setDraft(''); setStage('count'); top0(); }}>
                  <Icon name="history" size={16} />Count it again</button>
              ) : d < 0 ? (
                <div className="sa-why two">
                  {WHY.map(([k, l, sub]) => <button key={k} type="button" className={`${k}${v.why === k ? ' on' : ''}`} aria-pressed={v.why === k ? 'true' : 'false'} onClick={() => setV(id, { why: k })}><b>{l}</b><small>{sub}</small></button>)}
                  {v.why === 'dmg' ? <div className="ph"><span>Photo of the damage</span><PhotoPick value={v.photos || []} onChange={(ph) => setV(id, { photos: ph })} /></div> : null}
                  {v.why ? <input className="inp" placeholder="Note (optional)" value={v.note || ''} onChange={(e) => setV(id, { note: e.target.value })} /> : null}
                </div>
              ) : <p className="sa-extra">{`Found ${num(d)} ${r?.uom || ''} more than the books — it goes on the note as found extra.`}</p>}
            </section>
          );
        })}</div>
        <h4 className="sa-day"><b>Matched</b><span>{list.length - off.length}</span></h4>
        <div className="rcm-rows">{list.filter((id) => !off.includes(id)).map((id) => {
          const r = byId.get(id);
          return (
            <div key={id} className={`rcm-row ${counted(id) ? 'full' : 'todo'}`}>
              <span className="dot">{counted(id) ? <Icon name="check" size={13} /> : ''}</span>
              <span className="nm"><small>{r?.code}</small>{r?.name}</span>
              <span className="q">{counted(id) ? <><b>{num(final(id))}</b><small>{` ${r?.uom || ''}`}</small></> : <small>Not counted</small>}</span>
            </div>
          );
        })}</div>
        <div className="rcm-foot">
          {blocker ? <span className="warn">{blocker}</span> : null}
          <button type="button" className="sk-ibtn" onClick={() => { setStage('home'); top0(); }}>Later</button>
          <button type="button" className="sk-ibtn pri go" disabled={!!blocker || busy || !list.some(counted)} onClick={submit}>
            <Icon name="check" size={16} />{busy ? 'Submitting…' : 'Submit count'}</button>
        </div>
      </div>
    );
  }

  /* ---------- count: one item, blind ---------- */
  const id = list[i]; const r = byId.get(id);
  const n = draft === '' ? null : Number(draft);
  const ok = () => {
    if (n == null || n < 0) return;
    const ids = list;
    if (recount) setV(id, { c2: String(n) }); else setV(id, { c1: String(n), c2: '' });
    setDraft(''); setRecount(false);
    // the next item not yet counted; when all are, the review
    const nx = ids.findIndex((x, k) => k > i && !counted(x) && x !== id);
    const nx2 = nx >= 0 ? nx : ids.findIndex((x) => !counted(x) && x !== id);
    keep(ids);
    if (recount || nx2 < 0) { setStage('review'); top0(); } else { setI(nx2); top0(); }
  };
  const nudge = (by) => setDraft(String(Math.max(0, r3((n || 0) + by))));
  return (
    <div className="rcm one">
      <section className="rcm-bar">
        <button type="button" className="ib" aria-label="Back" onClick={() => { setStage(recount ? 'review' : 'home'); setRecount(false); top0(); }}><Icon name="arrowLeft" size={18} /></button>
        <div className="t"><b>{recount ? 'Count again' : `Item ${i + 1} of ${list.length}`}</b><small>{`${nCounted} counted · books hidden`}</small></div>
        <button type="button" className="ib" aria-label="Check the count" disabled={!nCounted} onClick={() => { setStage('review'); top0(); }}><Icon name="list" size={18} /></button>
        <span className="sd-bar"><i style={{ width: `${list.length ? Math.round((nCounted / list.length) * 100) : 0}%` }} className="part" /></span>
      </section>
      <section className={`rcm-item aud${recount ? ' again' : ''}`}>
        <span className="code">{`${r?.code || ''}${r?.cat ? ` · ${r.cat}` : ''}`}</span>
        <h2>{r?.name}</h2>
        {recount ? <div className="sa-notice"><Icon name="history" size={16} />Your first count did not match the books. Count it once more, carefully.</div> : null}
        <div className="cnt big">
          <small>How many on the shelf?</small>
          <span className="rc-step huge">
            <button type="button" aria-label="One less" disabled={!n} onClick={() => nudge(-1)}>−</button>
            <input type="number" min="0" step="any" inputMode="decimal" placeholder="0" value={draft} autoFocus
              aria-label={`Count of ${r?.name}`} onChange={(e) => setDraft(e.target.value)} />
            <button type="button" aria-label="One more" onClick={() => nudge(1)}>+</button>
          </span>
          <span className="say plain">{r?.uom}</span>
        </div>
      </section>
      <div className="rcm-foot">
        <button type="button" className="sk-ibtn none" onClick={() => setDraft('0')}>None here</button>
        <button type="button" className="sk-ibtn pri go" disabled={n == null || n < 0} onClick={ok}>
          <Icon name="check" size={16} />{n == null ? 'Type the count' : `Counted ${num(n)}`}<Icon name="arrowRight" size={16} /></button>
      </div>
    </div>
  );
}
