import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qty } from '../api';
import { useApi, Loading, ErrorNote, useToast } from '../components/ui';
import { Icon } from '../components/icons';
import Success from '../components/Success';
import { TableCard, Track, Pill } from './store/kit';
import { printGrn } from './Grns';
import { D, todayIso, days } from '../lib/fmt';
import '../storeDash.css';

/*
 * Receive a supplier's delivery, on a screen of its own (19 Dec 2026):
 * the order at the top, the paper's details in one row, the items with
 * what arrived, and a bar at the foot that always shows what is being
 * received. Same rules as before: nothing over what is still owed, the
 * GRN is made on Receive, and the order stays open for anything short.
 *
 * Mounted at /grns/receive/:poId (a central store) and
 * /site/inbox/receive/:poId (a site an order delivers straight to).
 * ?at=<id> is where the person says they are standing.
 */

const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const dayWord = (d) => {
  if (!d) return '';
  const n = days(d, todayIso());
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : n > 1 ? `${D(d)} · ${n} days ago` : D(d);
};
const usePhone = () => {
  const q = '(max-width: 640px)';
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(q).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(q); if (!mq) return undefined;
    const on = () => setM(mq.matches); mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
};
const num = (v) => (v === '' || v == null ? 0 : Number(v));

export default function ReceivePo() {
  const { poId } = useParams();
  const [sp] = useSearchParams();
  const { pathname } = useLocation();
  const nav = useNavigate();
  const toast = useToast();
  const atSite = pathname.startsWith('/site/');
  const backTo = atSite ? '/site/inbox' : '/grns';
  const atSiteId = Number(sp.get('at')) || undefined;

  const { data, error, loading, reload } = useApi(`/purchase-orders/${poId}/pending`, [poId]);
  const [got, setGot] = useState({});
  const [head, setHead] = useState({ receiptDate: todayIso(), supplierDc: '', note: '' });
  const [find, setFind] = useState('');
  const phone = usePhone();
  const [view, setView] = useState('all'); // all | typed | open | bad
  const box = useRef(null);
  const bar = useRef(null);
  const [boxH, setBoxH] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const all = data?.lines || [];
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const isBad = (l) => num(got[l.po_line_id]) > Number(l.pending_qty) + 0.0005;
  const shown = useMemo(() => all
    .filter((l) => (view === 'typed' ? num(got[l.po_line_id]) > 0 : view === 'open' ? !(num(got[l.po_line_id]) > 0) : view === 'bad' ? isBad(l) : true))
    .filter((l) => !words.length || words.every((w) => `${l.item_code} ${l.item_name} ${l.make_name || ''}`.toLowerCase().includes(w))),
  [all, find, view, got]); // eslint-disable-line react-hooks/exhaustive-deps

  // the items scroll inside a box that takes what is left of the screen;
  // the order, the paper's details and the Receive bar never move
  useLayoutEffect(() => {
    const fit = () => {
      if (!box.current) return;
      const top = box.current.getBoundingClientRect().top + (document.scrollingElement?.scrollTop || 0);
      const below = (bar.current?.offsetHeight || 60) + 22;
      setBoxH(Math.max(300, Math.floor(window.innerHeight - top - below)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [data, done, all.length > 8]); // eslint-disable-line react-hooks/exhaustive-deps

  // Enter moves to the next item's box, so a challan can be typed down without the mouse
  const next = (e, id) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const at = shown.findIndex((l) => l.po_line_id === id);
    const to = shown[at + 1];
    // stops at the last item: a stray Enter must never press Receive
    if (to) document.getElementById(`rc-in-${to.po_line_id}`)?.focus();
  };
  const goTo = (id) => {
    setView('all'); setFind('');
    setTimeout(() => {
      const el = document.getElementById(`rc-in-${id}`);
      el?.closest('tr')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.focus();
    }, 30);
  };
  useEffect(() => { if (view === 'bad' && !all.some(isBad)) setView('all'); }, [got]); // eslint-disable-line react-hooks/exhaustive-deps

  const coming = all.filter((l) => num(got[l.po_line_id]) > 0);
  const over = all.filter((l) => num(got[l.po_line_id]) > Number(l.pending_qty) + 0.0005);
  const full = coming.filter((l) => Math.abs(num(got[l.po_line_id]) - Number(l.pending_qty)) < 0.0005);
  const typed = coming.length > 0;

  const set = (id, v) => setGot((x) => ({ ...x, [id]: v }));
  const step = (l, by) => {
    const now = num(got[l.po_line_id]);
    const next = Math.max(0, Math.min(Number(l.pending_qty), Math.round((now + by) * 1000) / 1000));
    set(l.po_line_id, next ? String(next) : '');
  };
  const leave = () => nav(backTo);

  const save = async () => {
    if (!coming.length) return toast('Type what actually came off the lorry', 'bad');
    if (over.length) return toast(`${over[0].item_code}: only ${qty(over[0].pending_qty)} is still owed`, 'bad');
    setBusy(true);
    try {
      const r = await api.post(`/purchase-orders/${poId}/receipts`, {
        receiptDate: head.receiptDate,
        atSiteId,
        supplierDc: head.supplierDc.trim() || undefined,
        note: head.note.trim() || undefined,
        lines: coming.map((l) => ({ poLineId: l.po_line_id, qty: num(got[l.po_line_id]) })),
      });
      toast(r.poState === 'RECEIVED'
        ? `${r.docNo} created — the purchase order is received in full`
        : `${r.docNo} created — ${qty(r.pendingQty)} still to receive on this order`, 'ok');
      setDone({ ...r, items: coming.length, total: coming.reduce((t, l) => t + num(got[l.po_line_id]), 0) });
      reload(); // the top shows the order as it stands now
      window.scrollTo?.(0, 0);
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
    return undefined;
  };

  if (error) return <div className="page-body sd"><ErrorNote error={error} onRetry={reload} /></div>;
  if (loading && !data) return <div className="page-body sd"><Loading what="the purchase order" /></div>;

  const ordered = Number(data.orderedQty) || 0;
  const inBefore = Number(data.receivedQty) || 0;
  const allIn = ordered > 0 && inBefore >= ordered - 0.0005;
  // never rounds up to 100% while anything is still owed
  const pc = allIn ? 100 : ordered ? Math.min(99, Math.floor((inBefore / ordered) * 100)) : 0;
  const due = data.dueOn ? days(todayIso(), data.dueOn) : null;

  const top = (
    <section className="rc-top">
      <span className="av">{initials(data.supplier)}</span>
      <div className="who">
        <b>{data.supplier}</b>
        <span>
          <span className="no">{data.docNo}</span>
          {data.orderedOn ? <> · ordered {D(data.orderedOn)}</> : null}
          {' · into '}{data.receivedAtName}
        </span>
      </div>
      <div className="due">
        <small>Due</small>
        {due == null ? <Pill>No date</Pill> : due < 0 ? <Pill tone="bad">{`${D(data.dueOn)} · ${-due}d late`}</Pill>
          : due === 0 ? <Pill tone="warn">Today</Pill> : <Pill>{D(data.dueOn)}</Pill>}
      </div>
      <div className="prog">
        <small>Received so far</small>
        <span className="rb"><span className="sd-bar"><i style={{ width: `${pc}%` }} className={pc < 100 ? 'part' : ''} /></span><b>{`${pc}%`}</b></span>
      </div>
      <Track steps={['Ordered', 'Part in', 'Received in full']} at={allIn ? 2 : inBefore > 0.0005 ? 1 : 0} />
    </section>
  );

  if (done) {
    const inFull = done.poState === 'RECEIVED';
    const grnPaper = async () => {
      try {
        const g = await api.get(`/grns/${done.id}`);
        const { grnPdf } = await import('../lib/docFiles');
        const { saveFile } = await import('../lib/reportFiles');
        const res = await saveFile(`Goods receipt note ${done.docNo.replace(/\//g, '-')}.pdf`, grnPdf(g));
        if (res === 'saved') toast(`${done.docNo} downloaded.`, 'ok');
      } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
    };
    const forDriver = async () => {
      try { printGrn(await api.get(`/grns/${done.id}`)); } catch (e) { toast(e.message, 'bad'); }
    };
    return (
      <div className="page-body sd rc">
        {top}
        <section className="rc-done">
          <Success title={`${done.docNo} created`}
            lead={inFull ? `${data.docNo} is received in full and the stock is on the shelf.`
              : `${qty(done.pendingQty)} is still to come on ${data.docNo}; the next delivery gets its own GRN.`}
            facts={[['Items received', String(done.items)], ['Quantity in', qty(done.total)],
              ["Supplier's challan", head.supplierDc.trim() || '—'], ['Still to come', inFull ? 'Nothing' : qty(done.pendingQty)]]}
            steps={['Ordered', 'Part in', 'Received in full']} at={inFull ? 3 : 1}
            actions={<>
              <button type="button" className="btn pri" onClick={forDriver}><Icon name="print" size={14} />Print the receipt for the driver</button>
              <button type="button" className="btn" onClick={grnPaper}><Icon name="down" size={14} />Download the GRN</button>
              {!atSite ? <button type="button" className="btn" onClick={() => nav(`/grns/${done.id}`)}>Open the GRN</button> : null}
              <button type="button" className="btn" onClick={leave}>Back to orders</button>
            </>} />
        </section>
      </div>
    );
  }

  if (!all.length) {
    return (
      <div className="page-body sd rc">
        {top}
        <section className="sk-card"><div className="sd-empty">
          Nothing is still owed on {data.docNo}: every item has been received.
          <div style={{ marginTop: 12 }}><button type="button" className="sk-ibtn" onClick={leave}><Icon name="arrowLeft" size={14} />Back to orders</button></div>
        </div></section>
      </div>
    );
  }

  const dueTag = due == null ? null : due < 0 ? <Pill tone="bad">{`Due ${D(data.dueOn)} · ${-due}d late`}</Pill>
    : due === 0 ? <Pill tone="warn">Due today</Pill> : <Pill>{`Due ${D(data.dueOn)}`}</Pill>;

  if (phone) {
    return (
      <PhoneReceive data={data} all={all} shown={shown} got={got} set={set} step={step}
        find={find} setFind={setFind} head={head} setHead={setHead} coming={coming} over={over}
        busy={busy} save={save} leave={leave} dueTag={dueTag}
        fillAll={() => setGot(Object.fromEntries(all.map((l) => [l.po_line_id, String(Number(l.pending_qty))])))} />
    );
  }

  return (
    <div className="page-body sd rc rc2">
      <section className="rc-head">
        <span className="av">{initials(data.supplier)}</span>
        <div className="who">
          <b title={data.supplier}>{data.supplier}</b>
          <span><span className="no">{data.docNo}</span>{dueTag}</span>
        </div>
        <label className="f"><span>Received on</span>
          <input className="inp" type="date" value={head.receiptDate} max={todayIso()}
            onChange={(e) => setHead((h) => ({ ...h, receiptDate: e.target.value }))} /></label>
        <label className="f"><span>Challan / invoice no.</span>
          <input className="inp code" spellCheck={false} autoComplete="off"
            value={head.supplierDc} onChange={(e) => setHead((h) => ({ ...h, supplierDc: e.target.value }))} /></label>
        <label className="f fill"><span>Note</span>
          <input className="inp" value={head.note} onChange={(e) => setHead((h) => ({ ...h, note: e.target.value }))} /></label>
      </section>

      <section className="sk-card rc-list">
        <header>
          <h3>Items <b className="cnt">{all.length}</b></h3>
          <span className="sp" />
          {all.length > 6 ? <label className="pk-search"><Icon name="search" size={16} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search item" aria-label="Search item" /></label> : null}
          {typed ? <button type="button" className="sk-ibtn" onClick={() => setGot({})}>Clear</button> : null}
          <button type="button" className="sk-ibtn" onClick={() => setGot(Object.fromEntries(all.map((l) => [l.po_line_id, String(Number(l.pending_qty))])))}>
            <Icon name="check" size={15} />Everything arrived</button>
        </header>
        <div className="rc-scroll" ref={box} style={boxH ? { maxHeight: boxH } : undefined}>
          {!shown.length ? <div className="sd-empty">No item matches.</div> : (
            <table className="sd-t rc-t">
              <thead><tr>
                <th>Item</th><th className="u">Unit</th><th className="r">Ordered</th>
                <th className="r">Still to come</th><th className="c">Arrived now</th><th />
              </tr></thead>
            <tbody>{shown.map((l) => {
              const v = got[l.po_line_id] ?? '';
              const n = num(v); const owed = Number(l.pending_qty);
              const bad = n > owed + 0.0005;
              const tag = bad ? <Pill tone="bad">{`Only ${qty(owed)} owed`}</Pill>
                : n > 0 && Math.abs(n - owed) < 0.0005 ? <Pill tone="ok">In full</Pill>
                  : n > 0 ? <Pill tone="warn">{`${qty(owed - n)} to come`}</Pill> : null;
              return (
                <tr key={l.po_line_id} className={bad ? 'bad' : n > 0 ? 'on' : ''}>
                  <td><span className="it"><span className="code">{l.item_code}</span><span className="nm" title={l.item_name}>{l.item_name}</span>{l.make_name ? <span className="mk">{l.make_name}</span> : null}</span></td>
                  <td className="u dim">{l.uom}</td>
                  <td className="r num dim hide-s">{qty(l.ordered_qty)}</td>
                  <td className="r num"><b>{qty(owed)}</b></td>
                  <td className="c">
                    <span className={`rc-step${bad ? ' bad' : ''}`}>
                      <button type="button" aria-label={`One less ${l.item_name}`} disabled={!n} onClick={() => step(l, -1)}>−</button>
                      <input id={`rc-in-${l.po_line_id}`} type="number" min="0" step="any" inputMode="decimal" placeholder="0" enterKeyHint="next"
                        aria-label={`Quantity of ${l.item_name} that arrived`} value={v} onKeyDown={(e) => next(e, l.po_line_id)}
                        onChange={(e) => set(l.po_line_id, e.target.value)} onFocus={(e) => e.target.select()} />
                      <button type="button" aria-label={`One more ${l.item_name}`} disabled={n >= owed} onClick={() => step(l, 1)}>+</button>
                    </span>
                  </td>
                  <td className="rc-st">{tag}</td>
                </tr>
              );
            })}</tbody>
            </table>
          )}
        </div>
        <footer className="rc-foot" ref={bar}>
          <b>{typed ? `${coming.length} of ${all.length} items arriving` : `0 of ${all.length} items`}</b>
          {over.length ? <button type="button" className="warn" onClick={() => goTo(over[0].po_line_id)}><Icon name="alert" size={14} />{`${over.length} over what is owed`}</button> : null}
          <span className="sp" />
          <button type="button" className="sk-ibtn" onClick={leave}>Cancel</button>
          <button type="button" className="sk-ibtn pri" disabled={busy || !typed || over.length > 0} onClick={save}>
            <Icon name="download" size={15} />{busy ? 'Saving…' : typed ? `Receive ${coming.length} ${coming.length === 1 ? 'item' : 'items'}` : 'Receive'}
          </button>
        </footer>
      </section>
    </div>
  );
}

/*
 * The same receipt on a phone, picker style (19 Dec 2026):
 *   1 Details  — date, the supplier's challan number, a note
 *   2 Count    — one item per screen: the quantity starts at what is still
 *                to come; OK takes it and the next item comes up, Not came
 *                skips it. After the last item, a review list; any row can
 *                be opened again, and Receive is pressed from there.
 */
function PhoneReceive({ data, all, got, set, head, setHead, coming, over, busy, save, leave, dueTag }) {
  const [stage, setStage] = useState('paper');   // paper | count | list
  const [i, setI] = useState(0);
  const [seen, setSeen] = useState(() => new Set());
  const [draft, setDraft] = useState('');
  const [find, setFind] = useState('');
  const cur = all[i];
  useEffect(() => {
    if (cur) setDraft(got[cur.po_line_id] ?? String(Number(cur.pending_qty)));
  }, [i, stage]); // eslint-disable-line react-hooks/exhaustive-deps
  const top0 = () => window.scrollTo?.(0, 0);

  const nSeen = all.filter((l) => seen.has(l.po_line_id)).length;
  const pc = all.length ? Math.round((nSeen / all.length) * 100) : 0;
  const advance = () => {
    let nx = all.findIndex((l, k) => k > i && !seen.has(l.po_line_id) && k !== i);
    if (nx < 0) nx = all.findIndex((l, k) => k !== i && !seen.has(l.po_line_id));
    if (nx >= 0) { setI(nx); top0(); } else { setStage('list'); top0(); }
  };
  const mark = (val) => {
    set(cur.po_line_id, val);
    setSeen((x) => new Set(x).add(cur.po_line_id));
    advance();
  };
  const restCame = () => {
    all.forEach((l) => { if (!seen.has(l.po_line_id)) set(l.po_line_id, String(Number(l.pending_qty))); });
    setSeen(new Set(all.map((l) => l.po_line_id)));
  };

  const steps = (
    <div className="rcm-steps" aria-label={`Step ${stage === 'paper' ? 1 : 2} of 2`}>
      <button type="button" className={stage === 'paper' ? 'on' : 'done'} onClick={() => setStage('paper')}><i>{stage === 'paper' ? '1' : <Icon name="check" size={12} />}</i>Details</button>
      <s />
      <button type="button" className={stage !== 'paper' ? 'on' : ''} onClick={() => setStage('count')}><i>2</i>Count items</button>
    </div>
  );

  /* ---------- step 1: the paper's details ---------- */
  if (stage === 'paper') {
    return (
      <div className="rcm">
        {steps}
        <section className="rcm-top still">
          <div className="who"><b>{data.supplier}</b><span><span className="no">{data.docNo}</span>{dueTag}</span></div>
          <div className="facts"><span><b>{all.length}</b> {all.length === 1 ? 'item' : 'items'} to come</span><span>into <b>{data.receivedAtName}</b></span></div>
        </section>
        <section className="rcm-form">
          <label className="f"><span>Received on <em>{dayWord(head.receiptDate)}</em></span><input className="inp" type="date" value={head.receiptDate} max={todayIso()}
            onChange={(e) => setHead((h) => ({ ...h, receiptDate: e.target.value }))} /></label>
          <label className="f"><span>Supplier&apos;s challan / invoice no.</span><input className="inp code" spellCheck={false} autoComplete="off" autoCapitalize="characters"
            value={head.supplierDc} onChange={(e) => setHead((h) => ({ ...h, supplierDc: e.target.value }))} /></label>
          <label className="f"><span>Note</span><textarea className="inp" rows={3} value={head.note}
            onChange={(e) => setHead((h) => ({ ...h, note: e.target.value }))} /></label>
        </section>
        <div className="rcm-foot">
          <button type="button" className="sk-ibtn" onClick={leave}>Cancel</button>
          <button type="button" className="sk-ibtn pri go" onClick={() => { setStage(nSeen === all.length && all.length ? 'list' : 'count'); top0(); }}>
            {nSeen ? 'Back to counting' : 'Start counting'}<Icon name="arrowRight" size={16} /></button>
        </div>
      </div>
    );
  }

  /* ---------- step 2, the review list ---------- */
  if (stage === 'list') {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = all.map((l, k) => ({ l, k })).filter(({ l }) => !words.length || words.every((w) => `${l.item_code} ${l.item_name}`.toLowerCase().includes(w)));
    const left = all.length - nSeen;
    return (
      <div className="rcm">
        <section className="rcm-bar">
          <button type="button" className="ib" aria-label="Back to counting" onClick={() => setStage('count')}><Icon name="arrowLeft" size={18} /></button>
          <div className="t"><b>{data.docNo}</b><small>{`${nSeen} of ${all.length} checked`}</small></div>
          <span className="sd-bar"><i style={{ width: `${pc}%` }} className={pc < 100 ? 'part' : ''} /></span>
        </section>
        <button type="button" className="rcm-paperline" onClick={() => setStage('paper')}>
          <span>Challan <b>{head.supplierDc.trim() || '—'}</b> · {dayWord(head.receiptDate)}</span><span className="ed">Edit</span>
        </button>
        <div className="rcm-tools">
          <label className="pk-search"><Icon name="search" size={16} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search item" aria-label="Search item" /></label>
          {left ? <button type="button" className="sk-ibtn" onClick={restCame}>{`Rest all came (${left})`}</button> : null}
        </div>
        <div className="rcm-rows">
          {!rows.length ? <div className="sd-empty">No item matches.</div> : rows.map(({ l, k }) => {
            const id = l.po_line_id; const n = num(got[id]); const owed = Number(l.pending_qty);
            const st = !seen.has(id) ? 'todo' : n <= 0 ? 'none' : Math.abs(n - owed) < 0.0005 ? 'full' : n > owed ? 'bad' : 'part';
            return (
              <button key={id} type="button" className={`rcm-row ${st}`} onClick={() => { setI(k); setStage('count'); top0(); }}>
                <span className="dot">{st === 'full' ? <Icon name="check" size={13} /> : st === 'none' ? <Icon name="x" size={13} /> : st === 'part' ? '½' : st === 'bad' ? '!' : ''}</span>
                <span className="nm"><small>{l.item_code}</small>{l.item_name}</span>
                <span className="q">{st === 'todo' ? <>{qty(owed)} <small>{l.uom}</small></> : st === 'none' ? <small>Not came</small>
                  : <><b>{qty(n)}</b><small>{` / ${qty(owed)} ${l.uom}`}</small></>}</span>
              </button>
            );
          })}
        </div>
        <div className="rcm-foot">
          {over.length ? <span className="warn"><Icon name="alert" size={14} />{`${over.length} over what is owed`}</span> : null}
          {left ? <button type="button" className="sk-ibtn" onClick={() => { advance(); setStage('count'); }}>{`Count ${left} left`}</button>
            : <button type="button" className="sk-ibtn" onClick={leave}>Cancel</button>}
          <button type="button" className="sk-ibtn pri go" disabled={busy || !coming.length || over.length > 0} onClick={save}>
            <Icon name="download" size={16} />{busy ? 'Saving…' : coming.length ? `Receive ${coming.length} ${coming.length === 1 ? 'item' : 'items'}` : 'Receive'}
          </button>
        </div>
      </div>
    );
  }

  /* ---------- step 2: one item at a time ---------- */
  const fw = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = fw.length ? all.map((l, k) => ({ l, k }))
    .filter(({ l }) => fw.every((w) => `${l.item_code} ${l.item_name} ${l.make_name || ''}`.toLowerCase().includes(w))).slice(0, 8) : [];
  const owed = Number(cur.pending_qty);
  const n = num(draft);
  const bad = n > owed + 0.0005;
  const nudge = (by) => {
    const v = Math.max(0, Math.min(owed, Math.round((n + by) * 1000) / 1000));
    setDraft(String(v));
  };
  return (
    <div className="rcm one">
      <section className="rcm-bar">
        <button type="button" className="ib" aria-label="Previous item" disabled={i === 0} onClick={() => { setI(i - 1); top0(); }}><Icon name="arrowLeft" size={18} /></button>
        <div className="t"><b>{`Item ${i + 1} of ${all.length}`}</b><small>{`${data.docNo} · ${nSeen} checked`}</small></div>
        <button type="button" className="ib" aria-label="All items" onClick={() => setStage('list')}><Icon name="list" size={18} /></button>
        <span className="sd-bar"><i style={{ width: `${pc}%` }} className={pc < 100 ? 'part' : ''} /></span>
      </section>

      <div className="rcm-jump">
        <label className="pk-search"><Icon name="search" size={16} />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search item to count" aria-label="Search item to count" />
          {find ? <button type="button" className="clr" aria-label="Clear search" onClick={() => setFind('')}><Icon name="x" size={14} /></button> : null}
        </label>
        {hits.length || find.trim() ? (
          <div className="hits" role="listbox">
            {!hits.length ? <div className="none">No item matches.</div> : hits.map(({ l, k }) => {
              const done2 = seen.has(l.po_line_id); const q = num(got[l.po_line_id]);
              return (
                <button key={l.po_line_id} type="button" role="option" aria-selected="false" onClick={() => { setI(k); setFind(''); top0(); }}>
                  <span className={`dot${done2 ? (q > 0 ? ' ok' : ' no') : ''}`}>{done2 ? <Icon name={q > 0 ? 'check' : 'x'} size={11} /> : null}</span>
                  <span className="nm"><small>{l.item_code}</small>{l.item_name}</span>
                  <span className="q">{done2 ? (q > 0 ? `${qty(q)} / ${qty(l.pending_qty)}` : 'Not came') : `${qty(l.pending_qty)} ${l.uom}`}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <section className={`rcm-item${bad ? ' bad' : ''}`}>
        <span className="code">{cur.item_code}{cur.make_name ? ` · ${cur.make_name}` : ''}</span>
        <h2>{cur.item_name}</h2>
        <div className="owe">
          <small>To come</small>
          <b>{qty(owed)}</b>
          <span>{cur.uom}</span>
          {Number(cur.received_qty) > 0 ? <em>{`${qty(cur.received_qty)} already in, of ${qty(cur.ordered_qty)} ordered`}</em> : null}
        </div>
        <div className="cnt">
          <small>Arrived now</small>
          <span className={`rc-step huge${bad ? ' bad' : ''}`}>
            <button type="button" aria-label="One less" disabled={!n} onClick={() => nudge(-1)}>−</button>
            <input type="number" min="0" step="any" inputMode="decimal" value={draft}
              aria-label={`Quantity of ${cur.item_name} that arrived`}
              onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} />
            <button type="button" aria-label="One more" disabled={n >= owed} onClick={() => nudge(1)}>+</button>
          </span>
          <span className={`say${bad ? ' bad' : n < owed ? ' part' : ''}`}>
            {bad ? `Only ${qty(owed)} is owed` : n >= owed ? 'In full' : n > 0 ? `${qty(owed - n)} still to come` : 'Nothing came'}
          </span>
        </div>
      </section>

      <div className="rcm-foot">
        <button type="button" className="sk-ibtn none" onClick={() => mark('')}>Not came</button>
        <button type="button" className="sk-ibtn pri go" disabled={bad} onClick={() => mark(n > 0 ? String(n) : '')}>
          <Icon name="check" size={16} />{n >= owed ? 'OK' : n > 0 ? `OK, ${qty(n)} came` : 'OK'}<Icon name="arrowRight" size={16} /></button>
      </div>
    </div>
  );
}
