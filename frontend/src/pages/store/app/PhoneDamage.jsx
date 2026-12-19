import { useEffect, useState } from 'react';
import { api, canWrite } from '../../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import { PhotoPick } from '../../../components/Photos';
import Success from '../../../components/Success';
import { D, num } from '../../../lib/fmt';
import { useStoreQs } from '../common';
import PhoneFilter from './PhoneFilter';
import TrackSheet from './Track';
import '../../../storeDash.css';
import '../../../storeApp.css';

/*
 * Damage & missing on the store's phone (19 Dec 2026): the store's notes,
 * where each stands (with Procurement, with Management, approved, refused),
 * and Report damage — one or more items, each damaged (with a photo) or
 * missing, sent as one note (POST /storeops/losses, as on the computer).
 */
const stOf = (n) => (n.status === 'APPROVED' ? 'done' : n.status === 'REFUSED' ? 'refused' : n.level === 1 ? 'proc' : 'mgmt');
const KINDS = { DAMAGED: 'damaged', MISSING: 'missing', EXTRA: 'found extra' };

export default function PhoneDamage() {
  const qs = useStoreQs();
  const r = useApi(`/storeops/losses?${qs}`, [qs]);
  const [find, setFind] = useState('');
  const [flt, setFlt] = useState('all');
  const [open, setOpen] = useState(null);
  const [report, setReport] = useState(false);
  if (report) return <Report onClose={(sent) => { setReport(false); if (sent) r.reload(); }} />;
  if (r.error) return <div className="sa"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <div className="sa"><Loading what="the damage notes" /></div>;
  const notes = r.data;
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = notes.filter((n) => flt === 'all' || stOf(n) === flt)
    .filter((n) => !words.length || words.every((w) => `${n.docNo} ${n.refNo || ''} ${n.sourceText || ''} ${n.lines.map((l) => `${l.code} ${l.name}`).join(' ')}`.toLowerCase().includes(w)));
  const cnt = (k) => notes.filter((n) => stOf(n) === k).length;

  return (
    <div className="sa">
      <button type="button" className="sa-report" onClick={() => setReport(true)} disabled={!canWrite('/storeops/losses')}>
        <span className="ic"><Icon name="plus" size={20} /></span>
        <span className="t"><b>Report damage or missing</b><small>Items, quantity, a photo of the damage</small></span>
        <Icon name="arrowRight" size={16} />
      </button>
      <PhoneFilter find={find} setFind={setFind} ph="Search note, item or challan" value={flt} onChange={setFlt} title="Show notes"
        options={[{ k: 'all', label: 'All', n: notes.length }, { k: 'proc', label: 'With Procurement', n: cnt('proc'), tone: 'warn' },
          { k: 'mgmt', label: 'With Management', n: cnt('mgmt') }, { k: 'done', label: 'Approved', n: cnt('done'), tone: 'ok' },
          { k: 'refused', label: 'Refused', n: cnt('refused'), tone: 'bad' }]} />
      {!shown.length ? <div className="sa-empty">{words.length || flt !== 'all' ? 'Nothing matches.' : 'No damage or missing reported at this store.'}</div> : (
        <div className="sa-cards">{shown.map((n) => {
          const k = stOf(n);
          const sum = Object.entries(n.lines.reduce((m, l) => ({ ...m, [l.kind]: (m[l.kind] || 0) + 1 }), {})).map(([kd, c]) => `${c} ${KINDS[kd]}`).join(' · ');
          return (
            <button key={n.id} type="button" className={`sa-order dmg ${k}`} onClick={() => setOpen(n)}>
              <header><span className={`stt ${k}`}><i />{n.tag?.[0]}</span><span className="po">{n.docNo}</span></header>
              <b className="sup">{n.lines.length === 1 ? n.lines[0].name : `${n.lines.length} items`}</b>
              <span className="left">{`${sum} · ${n.sourceText || 'Reported'}`}</span>
              <span className="left">{`${D(n.date)} · ${n.by || '—'}`}</span>
            </button>
          );
        })}</div>
      )}
      {open ? (
        <TrackSheet type="dmg" id={open.id} title={open.docNo} sub={open.tag?.[0]} onClose={() => setOpen(null)}>
          <div className="sh-lines">{open.lines.map((l) => (
            <div key={l.id} className="ln">
              <span className="t"><small>{`${l.code}${l.prn ? ` · ${l.prn}` : ''}`}</small><b>{l.name}</b>
                <em className={`kd ${l.kind}`}>{`${KINDS[l.kind]}${l.photoCount ? ` · ${l.photoCount} photo${l.photoCount > 1 ? 's' : ''}` : ''}`}</em></span>
              <span className="q"><b>{num(l.qty)}</b><small>{l.uom}</small></span>
            </div>
          ))}</div>
          {open.decideNote ? <p className="sh-note">{open.decideNote}</p> : null}
        </TrackSheet>
      ) : null}
    </div>
  );
}

/* ---------- report: pick items, say how many and what happened, send ---------- */
function Report({ onClose }) {
  const qs = useStoreQs();
  const toast = useToast();
  const st = useApi(`/storeops/stock?${qs}`, [qs]);
  const [lines, setLines] = useState([]); // { itemId, code, name, uom, kind, qty, photos, note }
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  useEffect(() => { document.body.classList.add('sa-flow'); return () => document.body.classList.remove('sa-flow'); }, []);
  const set = (k, o) => setLines((ls) => ls.map((l, i) => (i === k ? { ...l, ...o } : l)));
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = st.data?.rows || [];
  const hits = words.length ? rows.filter((r) => words.every((w) => `${r.code} ${r.name}`.toLowerCase().includes(w))).slice(0, 8) : [];
  const blocker = !lines.length ? 'Add an item' : lines.some((l) => !(Number(l.qty) > 0)) ? 'Type how many for each item'
    : lines.some((l) => l.kind === 'DAMAGED' && !l.photos.length) ? 'Add a photo of each damaged item' : '';
  const send = async () => {
    setBusy(true);
    try {
      const res = await api.post('/storeops/losses', { storeId: st.data.store.id, lines: lines.map((l) => ({ itemId: l.itemId, kind: l.kind, qty: Number(l.qty),
        note: l.note || undefined, photos: l.photos.map(({ name, type, src }) => ({ name, type, src })) })) });
      toast(`${res.docNo} sent to Procurement`, 'ok'); setSent(res);
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  if (sent) {
    return (
      <div className="sa">
        <Success title={`${sent.docNo} sent`} lead="Procurement checks it first, then Management approves; the stock changes only then."
          facts={[['Items', String(lines.length)]]} steps={['Reported', 'Procurement checks', 'Management approves']} at={1}
          actions={<div className="sa-done-acts"><button type="button" className="sk-ibtn pri" onClick={() => onClose(true)}>Back to damage notes</button></div>} />
      </div>
    );
  }
  if (st.error) return <div className="sa"><ErrorNote error={st.error} onRetry={st.reload} /></div>;
  if (!st.data) return <div className="sa"><Loading what="the stock" /></div>;
  return (
    <div className="rcm">
      <section className="rcm-bar">
        <button type="button" className="ib" aria-label="Back" onClick={() => onClose(false)}><Icon name="arrowLeft" size={18} /></button>
        <div className="t"><b>Report damage or missing</b><small>{`${lines.length} ${lines.length === 1 ? 'item' : 'items'} on this note`}</small></div>
        <span />
      </section>
      <div className="rcm-jump">
        <label className="pk-search sa-search"><Icon name="search" size={16} />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search item to add" aria-label="Search item to add" />
          {find ? <button type="button" className="clr" aria-label="Clear search" onClick={() => setFind('')}><Icon name="x" size={14} /></button> : null}</label>
        {words.length ? (
          <div className="hits" role="listbox">{!hits.length ? <div className="none">No item matches.</div> : hits.map((r) => (
            <button key={r.itemId} type="button" role="option" aria-selected="false" onClick={() => {
              setFind(''); if (!lines.some((l) => l.itemId === r.itemId)) setLines([...lines, { itemId: r.itemId, code: r.code, name: r.name, uom: r.uom, kind: 'DAMAGED', qty: '', photos: [], note: '' }]);
            }}>
              <span className="dot" /><span className="nm"><small>{r.code}</small>{r.name}</span><span className="q">{`${num(r.on)} ${r.uom}`}</span>
            </button>))}</div>
        ) : null}
      </div>
      {!lines.length ? <div className="sa-empty">Search an item above to add it to this note.</div> : lines.map((l, k) => (
        <section key={l.itemId} className="sa-rep">
          <header><span className="t"><small>{l.code}</small><b>{l.name}</b></span>
            <button type="button" className="x" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((_, i) => i !== k))}><Icon name="x" size={16} /></button></header>
          <div className="sa-seg">{[['DAMAGED', 'Damaged'], ['MISSING', 'Missing']].map(([kd, lb]) => (
            <button key={kd} type="button" className={l.kind === kd ? 'on' : ''} onClick={() => set(k, { kind: kd })}>{lb}</button>))}</div>
          <label className="f"><span>{`How many (${l.uom})`}</span>
            <input className="inp" type="number" min="0" step="any" inputMode="decimal" value={l.qty} onChange={(e) => set(k, { qty: e.target.value })} /></label>
          {l.kind === 'DAMAGED' ? <div className="ph"><span>Photo of the damage</span><PhotoPick value={l.photos} onChange={(ph) => set(k, { photos: ph })} /></div> : null}
          <input className="inp" placeholder="Note (optional)" value={l.note} onChange={(e) => set(k, { note: e.target.value })} />
        </section>
      ))}
      <div className="rcm-foot">
        {blocker && lines.length ? <span className="warn">{blocker}</span> : null}
        <button type="button" className="sk-ibtn" onClick={() => onClose(false)}>Cancel</button>
        <button type="button" className="sk-ibtn pri go" disabled={!!blocker || busy} onClick={send}>
          <Icon name="alert" size={16} />{busy ? 'Sending…' : 'Send to Procurement'}</button>
      </div>
    </div>
  );
}
