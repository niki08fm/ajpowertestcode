import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Card, Tag, Empty, Field, Inp, Sel, Avatar } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { PhotoPick } from '../../components/Photos';
import { Icon } from '../../components/icons';
import Success from '../../components/Success';
import { D, num, todayIso } from '../../lib/fmt';
import { useStoreQs, plural, q, clean, r3, DcPapers } from './common';
import { bySite } from './StoreHome';
import '../../storeDash.css';

const STEPS = [['pick', 'Choose PRNs'], ['pack', 'Pack items'], ['send', 'Check & dispatch']];
const WHY = { dmg: 'Damaged', mis: 'Missing', later: 'Send later', split: 'Split' };

/** Every PRN line with something ready, soonest needed first. */
const readyLines = (prns) => prns.flatMap((o) => o.lines.filter((x) => x.ready > 0.0005).map((x) => ({ ...x, prn: o.prn })))
  .sort((a, b) => ((a.prn.need || '9') < (b.prn.need || '9') ? -1 : (a.prn.need || '9') > (b.prn.need || '9') ? 1 : a.prn.id - b.prn.id || String(a.name).localeCompare(String(b.name))));

const AV = [['oklch(0.94 0.04 185)', 'var(--brand-ink)'], ['oklch(0.94 0.04 255)', 'oklch(0.50 0.15 255)'], ['oklch(0.94 0.05 75)', 'var(--st-attn)'], ['oklch(0.94 0.04 320)', 'oklch(0.45 0.12 320)']];
const initials = (s) => String(s).split(/[\s·,-]+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const daysTo = (d) => Math.round((Date.parse(d) - Date.parse(todayIso())) / 864e5);
const FILTERS = [['late', 'Late'], ['today', 'Due today'], ['all', 'Everything ready'], ['wait', 'Waiting for stock']];
const FunnelIcon = () => <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V20l-4-2v-4.5z" /></svg>;
const STEPS4 = ['Approved', 'Ready', 'On the road', 'Received'];

/** A PRN on its way: Approved → Ready → On the road → Received. The store has no "packed" state, so there is no such step. */
function PrnDots({ o }) {
  const at = o.key === 'ready' ? 1 : 0;
  const now = o.key === 'ready' ? 'n' : 'w';
  return (
    <div className="pk-dots" aria-label={o.st[0]}>{STEPS4.map((x, i) => (
      <span key={x} style={{ display: 'contents' }}><i className={i < at ? 'd' : i === at ? now : ''} title={x} />{i < STEPS4.length - 1 ? <s className={i < at ? 'd' : ''} /> : null}</span>))}
    </div>
  );
}

/**
 * Pack & dispatch: every site with something still to send, as a small
 * card — its PRNs, how much is ready, and one Pack button. The details
 * (where each item stands, each PRN's progress, the last challan) open
 * under View more. Search and a filter on top; the three packing steps
 * follow on the next screen.
 */
export default function Pack() {
  const nav = useNavigate();
  const qs = useStoreQs();
  const r = useApi(`/storeops/queue?${qs}`, [qs]);
  const storeId = r.data?.store?.id;
  const dcs = useApi(storeId ? `/challans?fromSiteId=${storeId}&state=ALL` : null, [storeId]);
  const [find, setFind] = useState('');
  const [flt, setFlt] = useState([]);
  const [fOpen, setFOpen] = useState(false);
  const [open, setOpen] = useState(null);
  const fRef = useRef(null);
  // the filter closes on Escape or a click anywhere else
  useEffect(() => {
    if (!fOpen) return undefined;
    const off = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : fRef.current && !fRef.current.contains(e.target)) setFOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', off);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', off); };
  }, [fOpen]);
  const head = <PageHead title="Pack & dispatch" sub="What is ready to go out, site by site · one challan per site"
    actions={(
      <div className="pk-tools">
        <label className="pk-search"><Icon name="search" size={16} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search site, PRN or item…" aria-label="Search site, PRN or item" /></label>
        <span style={{ position: 'relative' }} ref={fRef}>
          <button type="button" className={`pk-fbtn${flt.length ? ' on' : ''}`} aria-expanded={fOpen ? 'true' : 'false'} onClick={() => setFOpen(!fOpen)}><FunnelIcon />Filter{flt.length ? <span className="n">{flt.length}</span> : null}</button>
          {fOpen ? (
            <div className="pk-fpanel" role="dialog" aria-label="Filter sites">
              <h4>Show sites<button type="button" className="lnk" onClick={() => setFlt([])}>Clear all</button></h4>
              <div><div className="lab">Status</div><div className="pk-chips">{FILTERS.map(([k, l]) => {
                const on = flt.includes(k);
                return <button key={k} type="button" className={`pk-chip${on ? ' on' : ''}`} aria-pressed={on ? 'true' : 'false'} onClick={() => setFlt(on ? flt.filter((x) => x !== k) : [...flt, k])}>{l}</button>;
              })}</div></div>
              <Btn kind="pri" onClick={() => setFOpen(false)}>Done</Btn>
            </div>
          ) : null}
        </span>
      </div>
    )} />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="what is ready" /></div></>;
  const last = new Map();
  (dcs.data || []).filter((d) => d.state !== 'DRAFT' && d.state !== 'CANCELLED').forEach((d) => { if (!last.has(d.to_site_id)) last.set(d.to_site_id, d); });
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const all = bySite(r.data.prns);
  const keep = (s) => {
    const dt = s.need ? daysTo(s.need) : null;
    const test = { late: dt != null && dt < 0, today: dt === 0, all: s.items > 0 && s.ready === s.items, wait: s.ready === 0 };
    if (flt.length && !flt.some((k) => test[k])) return false;
    if (!words.length) return true;
    const hay = `${s.site} ${s.prns.map((o) => `${o.prn.docNo} ${o.lines.map((x) => `${x.code} ${x.name}`).join(' ')}`).join(' ')}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const sites = all.filter(keep);
  const lastText = (d) => (!d ? 'First delivery to this site' : `${d.doc_no} · ${d.state === 'IN_TRANSIT' ? `on the road${Number(d.days_out) ? ` · ${d.days_out} ${Number(d.days_out) === 1 ? 'day' : 'days'}` : ''}` : d.state === 'PART_ACK' ? 'signed, part received' : `received ${D(d.dc_date)}`}`);
  return (
    <>
      {head}
      <div className="page-body sd">
        {sites.length ? (
          <div className="pk-board">{sites.map((s, i) => {
            const dt = s.need ? daysTo(s.need) : null;
            const strip = dt == null ? 'var(--line)' : dt < 0 ? 'var(--red)' : dt === 0 ? 'var(--y)' : dt <= 3 ? 'oklch(0.50 0.15 255)' : dt <= 7 ? 'var(--g)' : 'var(--faint)';
            const isOpen = open === s.id;
            const c = AV[i % AV.length];
            const counts = [['Ready to pack', s.ready, 'var(--g)'], ['Only part on the shelf', s.part, 'var(--brand)'], ['Coming from a supplier', s.po, 'oklch(0.50 0.15 255)'], ['Not in stock', s.none, 'var(--red)']];
            return (
              <article key={s.id} className={`pk-card${isOpen ? ' open' : ''}`}>
                <div className="strip" style={{ background: strip }} />
                <div className="h"><span className="pk-av" style={{ background: c[0], color: c[1] }}>{initials(s.site)}</span>
                  <span><b title={s.site}>{s.site}</b><small>{`${s.prns.length} ${s.prns.length === 1 ? 'PRN' : 'PRNs'} · `}{dt == null ? 'no needed-by date' : dt < 0 ? <span className="late">{`${-dt} ${dt === -1 ? 'day' : 'days'} late`}</span> : dt === 0 ? <span className="today">due today</span> : `needed in ${dt} ${dt === 1 ? 'day' : 'days'}`}</small></span></div>
                <div className="prns">{s.prns.map((o) => <span key={o.prn.id}>{o.prn.docNo.replace(/^(C?PRN)\/\d{2}-\d{2}\//, '$1/')}</span>)}</div>
                <div className="rd"><div className="l"><b>{s.ready}<small>{` of ${s.items} ${s.items === 1 ? 'item' : 'items'} ready`}</small></b><span>{`${s.items ? Math.round((s.ready / s.items) * 100) : 0}%`}</span></div>
                  <span className="sd-bar"><i style={{ width: `${s.items ? (s.ready / s.items) * 100 : 0}%` }} className={s.ready < s.items ? 'part' : ''} /></span></div>
                <div className="ft">
                  <button type="button" className="pk-more" aria-expanded={isOpen ? 'true' : 'false'} onClick={() => setOpen(isOpen ? null : s.id)}>{isOpen ? 'View less' : 'View more'}<Icon name="chevronDown" size={14} /></button>
                  <button type="button" className="pk-go" disabled={!s.ready && !s.part} onClick={() => nav(`/store/dispatch/${s.id}`)}><Icon name="box" size={15} />Pack</button>
                </div>
                {isOpen ? (
                  <div className="pk-ex">
                    <div className="cnt">{counts.map(([l, n, col]) => <div key={l} className={n ? '' : 'z'}><i style={{ background: n ? col : 'var(--line)' }} /><span>{l}</span><b>{n}</b></div>)}</div>
                    <div className="ptl">{s.prns.map((o) => (
                      <div key={o.prn.id} className="pk-pr"><div className="a"><b>{o.prn.docNo}</b><span>{o.prn.need ? `needed ${D(o.prn.need)}` : 'no date'}</span></div>
                        <PrnDots o={o} /><small className={o.key === 'ready' ? '' : 'w'}>{o.st[0]}</small></div>))}</div>
                    <div className="pk-last"><Icon name="truck" size={15} /><span>{`Last: ${lastText(last.get(s.id))}`}</span></div>
                  </div>
                ) : null}
              </article>
            );
          })}</div>
        ) : all.length ? <Card><Empty title="No site matches">Change the search or clear the filter.</Empty></Card>
          : <Card><Empty title="Nothing to send">When Procurement tells the store to send something, or an order for a PRN arrives, the site shows here.</Empty></Card>}
      </div>
    </>
  );
}

/** Pack for one site, in three steps. Nothing is saved until Dispatch (design/prototype: SCR.PackTo). */
export function PackTo() {
  const { siteId } = useParams();
  const qs = useStoreQs();
  const r = useApi(`/storeops/queue?${qs}`, [qs]);
  if (r.error) return <><PageHead back={{ to: '/store/dispatch', label: 'Pack & dispatch' }} title="Pack" /><div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <><PageHead back={{ to: '/store/dispatch', label: 'Pack & dispatch' }} title="Pack" /><div className="page-body"><Loading what="what is ready" /></div></>;
  return <PackForm key={siteId} siteId={Number(siteId)} store={r.data.store} lines={readyLines(r.data.prns).filter((x) => x.prn.siteId === Number(siteId))} />;
}

function PackForm({ siteId, store, lines }) {
  const nav = useNavigate();
  const toast = useToast();
  const { access } = useApp();
  const prns = lines.map((x) => x.prn).filter((p, i, a) => a.findIndex((y) => y.id === p.id) === i);
  const site = prns[0]?.site || 'the site';
  const [sel, setSel] = useState(() => Object.fromEntries(prns.map((p) => [p.id, true])));
  const [step, setStep] = useState('pick');
  const [pk, setPk0] = useState({});
  const [veh, setVeh] = useState({ vehicle: '', driver: '', mode: 'OWN', transporter: '' });
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const head = <PageHead back={{ to: '/store/dispatch', label: 'Pack & dispatch' }} title={`Pack for ${site}`} sub="Three steps: choose the PRNs, pack each item, then check and dispatch — on one challan to this site." />;
  if (done) {
    return (
      <>
        {head}
        <div className="page-body">
          <Success title={done.dc ? `${done.dc.docNo} is on its way to ${site}` : 'Shortfall reported'}
            lead={done.dc ? 'The site signs for it when it arrives. Download the challan papers for the driver.' : 'Nothing went out on a challan.'}
            facts={[...(done.dc ? [['Challan', done.dc.docNo], ['Items', done.dc.lines], ['Vehicle', done.dc.vehicle || '—']] : []), ...(done.dm ? [['Damage & missing', done.dm.docNo]] : [])]}
            steps={done.dc ? ['Packed', 'On the road', 'Received at site'] : null} at={1}
            actions={<>
              {done.dc ? <DcPapers id={done.dc.id} kind="pri" label="Download the challan" /> : null}
              {done.dc ? <Btn icon="receipt" onClick={() => nav(`/challans/${done.dc.id}`)}>Open the challan</Btn> : null}
              {done.dm ? <Btn icon="alert" onClick={() => nav(`/store/losses/${done.dm.id}`)}>{`Open ${done.dm.docNo}`}</Btn> : null}
              <Btn icon="truck" onClick={() => nav('/store/dispatch')}>Pack for another site</Btn>
            </>} />
        </div>
      </>
    );
  }
  if (!lines.length) return <>{head}<div className="page-body"><Card><Empty title={`Nothing is ready for ${site}`}>Everything set aside for this site has gone out, or is held for review.</Empty></Card></div></>;
  const key = (x) => `${x.prn.id}:${x.itemId}`;
  const picked = lines.filter((x) => sel[x.prn.id]); const nPrn = prns.filter((p) => sel[p.id]).length;
  const setPk = (k, o) => setPk0({ ...pk, [k]: { ...(pk[k] || {}), ...o } });
  const go = (s) => { setStep(s); try { window.scrollTo(0, 0); } catch { /* ignore */ } };
  const stateOf = (x) => {
    const v = pk[key(x)] || {}; const qn = v.qty === undefined ? x.ready : Number(v.qty) || 0; const gap = r3(x.ready - qn); const over = qn > x.ready + 0.0005; const why = v.why || '';
    let dmg = 0; let mis = 0; let later = 0;
    if (gap > 0.0005) { if (why === 'dmg') dmg = gap; else if (why === 'mis') mis = gap; else if (why === 'later') later = gap; else if (why === 'split') { dmg = Number(v.dmg) || 0; mis = Number(v.mis) || 0; later = Number(v.later) || 0; } }
    const adds = Math.abs(dmg + mis + later - gap) < 0.0005; const photo = dmg < 0.0005 || (v.photos || []).length > 0;
    return { v, q: qn, gap: gap > 0.0005 ? gap : 0, over, packed: !!v.done, dmg, mis, later, reason: gap < 0.0005 ? 'ok' : !why ? 'none' : !adds ? 'split' : !photo ? 'photo' : 'ok' };
  };
  const states = picked.map(stateOf); const stOf = (x) => states[picked.indexOf(x)];
  const nPacked = states.filter((s) => s.packed && !s.over).length; const overN = states.filter((s) => s.over).length;
  const shortL = picked.filter((x, i) => states[i].gap > 0.0005); const going = picked.filter((x, i) => states[i].q > 0.0005);
  const count = (k) => states.filter((s) => s.reason === k).length; const lossN = states.filter((s) => s.dmg > 0.0005 || s.mis > 0.0005).length;
  const blocker = count('none') ? `Choose a reason for ${plural(count('none'), 'item')}` : count('split') ? 'The split must add up to what is short' : count('photo') ? 'Add a photo of the damage'
    : going.length && !veh.vehicle.trim() ? 'Enter the vehicle number' : !going.length && !lossN ? 'Nothing is going out — every short item waits for the next trip' : '';
  const send = async () => {
    if (access?.role !== 'Store') { toast('Only the store packs and dispatches', 'bad'); return; }
    setBusy(true);
    try {
      let dc = null; let dm = null;
      if (going.length) {
        const res = await api.post('/challans', { fromSiteId: store.id, toSiteId: siteId, dcDate: todayIso(), vehicleNo: veh.vehicle.trim(), driver: veh.driver.trim() || undefined,
          transportMode: veh.mode, transporter: veh.mode === 'HIRED' ? veh.transporter.trim() || undefined : undefined, dispatch: true,
          lines: going.map((x) => ({ indentId: x.prn.id, itemId: x.itemId, qty: stOf(x).q })) });
        dc = { id: res.id, docNo: res.docNo, lines: going.length, vehicle: veh.vehicle.trim() };
      }
      const loss = picked.flatMap((x) => { const s = stOf(x); const base = { itemId: x.itemId, indentId: x.prn.id, note: s.v.note || undefined };
        return [s.dmg > 0.0005 ? { ...base, kind: 'DAMAGED', qty: s.dmg, photos: (s.v.photos || []).map(({ name, type, src }) => ({ name, type, src })) } : null,
          s.mis > 0.0005 ? { ...base, kind: 'MISSING', qty: s.mis, photos: [] } : null].filter(Boolean); });
      if (loss.length) dm = await api.post('/storeops/pack-shortfall', { storeId: store.id, refNo: dc?.docNo, lines: loss });
      toast(`${dc ? `${dc.docNo} dispatched to ${site}.` : ''}${dm ? ` ${dm.docNo} sent to Procurement.` : ''}`, 'ok');
      setDone({ dc, dm });
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const at = STEPS.findIndex((x) => x[0] === step);
  const t = todayIso();
  const tip = (n, title, sub) => <div className="dp-tip"><span className="n">{n}</span><span><b>{title}</b>{sub ? <span>{sub}</span> : null}</span></div>;
  const restOf = (x) => { const rest = r3(x.toSend - x.ready); return rest > 0.0005 ? `Not on this trip: ${q(rest, x.uom)} more, ${x.held > 0.0005 ? 'held for review' : x.coming > 0.0005 ? 'coming from the supplier' : 'waiting for stock'}.` : ''; };
  const chip = (s) => (s.reason === 'ok' ? <Tag tone="done">{`✓ ${WHY[s.v.why]}`}</Tag> : <Tag tone="attention">{s.reason === 'none' ? 'Reason needed' : s.reason === 'split' ? 'Split must add up' : 'Photo needed'}</Tag>);
  return (
    <>
      {head}
      <div className="page-body">
        <div className="pk-steps" role="list" aria-label="Steps">{STEPS.map((x, i) => {
          const on = i === at; const past = i < at;
          return <button key={x[0]} type="button" role="listitem" className={`pk-step${on ? ' on' : past ? ' past' : ''}`} disabled={!past} aria-current={on ? 'step' : undefined}
            title={past ? `Go back to ${x[1].toLowerCase()}` : undefined} onClick={() => { if (past) go(x[0]); }}><span>{past ? '✓' : i + 1}</span>{x[1]}</button>;
        })}</div>

        {step === 'pick' ? (
          <>
            {tip(1, 'Tick the PRNs going on this vehicle', `Everything you tick goes on one challan to ${site}. Leave a PRN unticked to send it on a later trip.`)}
            {prns.length > 1 ? <div className="gap dp-links"><button type="button" className="btn link" onClick={() => setSel(Object.fromEntries(prns.map((p) => [p.id, true])))}>Tick all</button><button type="button" className="btn link" onClick={() => setSel({})}>Clear</button></div> : null}
            <div className="pk-prns">{prns.map((p) => {
              const mine = lines.filter((x) => x.prn.id === p.id); const on = !!sel[p.id]; const late = p.need && p.need < t;
              return (
                <label key={p.id} className={`pk-prn${on ? ' on' : ''}`}>
                  <input type="checkbox" checked={on} aria-label={`Send ${p.docNo}`} onChange={() => setSel({ ...sel, [p.id]: !on })} />
                  <span className="t"><span className="dp-prn-h"><b>{p.docNo}</b><Tag tone={late ? 'stopped' : 'neutral'}>{`${late ? 'late · ' : ''}needed ${D(p.need)}`}</Tag></span><small>{`Raised ${D(p.raised)} by ${p.by || '—'}`}</small>
                    <span className="dp-prn-l">{mine.map((x) => <span key={x.itemId}><b>{q(x.ready, x.uom)}</b>{x.name}</span>)}</span></span>
                </label>
              );
            })}</div>
            <div className="pk-bar"><span>{nPrn ? `${plural(nPrn, 'PRN')} · ${picked.length}${picked.length === 1 ? ' item to pack' : ' items to pack'}` : 'Tick at least one PRN'}</span><span className="sp" />
              <Btn onClick={() => nav(-1)}>Cancel</Btn><Btn kind="pri" disabled={!picked.length} onClick={() => go('pack')}>Next: pack items</Btn></div>
          </>
        ) : null}

        {step === 'pack' ? (
          <>
            {tip(2, 'Count each item into the vehicle, then tick it', 'The number starts at everything ready. Sending less? Lower it — you will say why on the next step.')}
            <div className="pk-prog"><div className="bar"><i style={{ width: `${picked.length ? (nPacked / picked.length) * 100 : 0}%` }} /></div><span><b>{nPacked}</b>{` of ${picked.length} packed`}</span>
              <Btn kind="sm" icon="check" onClick={() => setPk0({ ...pk, ...Object.fromEntries(picked.map((x) => [key(x), { ...(pk[key(x)] || {}), done: true }])) })}>Tick all as packed</Btn></div>
            {prns.filter((p) => sel[p.id]).map((p) => {
              const mine = picked.filter((x) => x.prn.id === p.id); const late = p.need && p.need < t;
              return (
                <section key={p.id} className="dp-group">
                  <header className="dp-gh"><b>{p.docNo}</b><span className="muted">{`${late ? 'late · ' : ''}needed ${D(p.need)}`}</span><span className="sp" /><span className="muted">{plural(mine.length, 'item')}</span></header>
                  {mine.map((x) => {
                    const s = stOf(x); const k = key(x); const qv = s.v.qty === undefined ? String(x.ready) : s.v.qty; const rest = restOf(x); const setQ = (val) => setPk(k, { qty: val });
                    return (
                      <div key={k} className={`dp-row${s.packed && !s.over ? ' done' : ''}${s.over ? ' bad' : ''}`}>
                        <span className="dp-item"><Avatar code={x.code} size={40} /><span><b>{x.name}</b><small>{`${x.code} · ${x.uom}`}</small></span></span>
                        <span className="dp-ready"><small>Ready</small><b>{num(x.ready)}</b></span>
                        <span className="dp-send"><small>Sending</small><span className="stepper">
                          <button type="button" aria-label={`One less ${x.name}`} onClick={() => setQ(String(Math.max(0, r3((Number(qv) || 0) - 1))))}>−</button>
                          <input inputMode="decimal" aria-label={`Sending of ${x.name} for ${x.prn.docNo}`} value={qv} onChange={(e) => setQ(clean(e.target.value))} />
                          <button type="button" aria-label={`One more ${x.name}`} onClick={() => setQ(String(Math.min(x.ready, r3((Number(qv) || 0) + 1))))}>+</button></span></span>
                        <button type="button" className={`dp-tick${s.packed ? ' on' : ''}`} aria-pressed={s.packed ? 'true' : 'false'} aria-label={`Packed: ${x.name} for ${x.prn.docNo}`} onClick={() => setPk(k, { done: !s.packed })}>
                          <span className="box" aria-hidden="true">{s.packed ? '✓' : ''}</span>{s.packed ? 'Packed' : 'Tick when packed'}</button>
                        {s.over ? <div className="dp-hint bad">{`Only ${q(x.ready, x.uom)} is ready for ${x.prn.docNo}.`}</div>
                          : s.gap > 0.0005 ? <div className="dp-hint warn">{`Sending ${q(s.gap, x.uom)} less than ready — you will say why on the next step.`}</div> : null}
                        {rest ? <div className="dp-note">{rest}</div> : null}
                      </div>
                    );
                  })}
                </section>
              );
            })}
            <div className="pk-bar"><Btn onClick={() => go('pick')}>Back</Btn><span className="sp" />
              <span className={overN ? 'warn-t' : 'muted'}>{overN ? `Lower the number on ${plural(overN, 'item')}` : nPacked < picked.length ? `${picked.length - nPacked}${picked.length - nPacked === 1 ? ' item still to tick' : ' items still to tick'}` : 'Every item packed'}</span>
              <Btn kind="pri" disabled={overN > 0 || nPacked < picked.length} onClick={() => go('send')}>Next: check & dispatch</Btn></div>
          </>
        ) : null}

        {step === 'send' ? (
          <>
            {tip(3, shortL.length ? `Say why ${shortL.length === 1 ? 'one item is' : `${shortL.length} items are`} short, then check and dispatch` : 'Check the challan, enter the vehicle and dispatch',
              shortL.length ? 'Damaged and missing go to Procurement to check, then Management to approve. Send later keeps it ready for the next vehicle.' : 'Everything you packed goes in full.')}
            {shortL.length ? (
              <Card title="Sending less — why?" sub="One reason for each item. Some of each? Choose Split." flush>
                {shortL.map((x) => {
                  const s = stOf(x); const k = key(x); const v = s.v;
                  const opt = (id, sub, dot) => <button type="button" className={`dp-opt${v.why === id ? ' on' : ''}`} aria-pressed={v.why === id ? 'true' : 'false'} onClick={() => setPk(k, { why: id })}><b><i style={{ background: dot }} />{WHY[id]}</b><small>{sub}</small></button>;
                  return (
                    <div key={k} className="dp-why">
                      <div className="dp-why-h"><Avatar code={x.code} size={36} /><span className="t"><b>{x.name}</b><small>{`${x.prn.docNo} · sending ${q(s.q, x.uom)} of ${q(x.ready, x.uom)} ready`}</small></span><span className="dp-gap">{`${q(s.gap, x.uom)} short`}</span>{chip(s)}</div>
                      <div className="dp-opts">{opt('dmg', 'Broken or unusable. Add a photo.', 'var(--red)')}{opt('mis', 'Not found on the shelf.', 'var(--y)')}{opt('later', 'Goes on the next vehicle. Stays ready.', 'var(--c1)')}{opt('split', 'Some of each — type the numbers.', 'var(--faint)')}</div>
                      {v.why === 'split' ? (
                        <div className="dp-split">{[['dmg', 'Damaged'], ['mis', 'Missing'], ['later', 'Send later']].map((f) => (
                          <label key={f[0]}><span>{f[1]}</span><input className="inp num" inputMode="decimal" placeholder="0" value={v[f[0]] || ''} aria-label={`${f[1]} of ${x.name}`} onChange={(e) => setPk(k, { [f[0]]: clean(e.target.value) })} /></label>
                        ))}<small className={s.reason === 'split' ? 'warn-t' : 'muted'}>{`Must add up to ${q(s.gap, x.uom)}`}</small></div>
                      ) : null}
                      {s.dmg > 0.0005 ? <div className="ph-field"><span className="lbl">Photo of the damage<b className="req">Required</b></span><PhotoPick value={v.photos || []} onChange={(ph) => setPk(k, { photos: ph })} /></div> : null}
                      {v.why ? <input className="inp" placeholder="Note (optional) · e.g. carton crushed in the rack" aria-label={`Note on ${x.name}`} value={v.note || ''} onChange={(e) => setPk(k, { note: e.target.value })} /> : null}
                    </div>
                  );
                })}
              </Card>
            ) : null}
            <Card title={going.length ? `Challan to ${site}` : 'Nothing is going out'} sub={going.length ? `${plural(going.length, 'item')} · ${plural(nPrn, 'PRN')} · one challan` : 'Every item is short. Only the damage / missing note will be sent.'} flush>
              {going.length ? <DataTable tools={false} rows={going.map((x) => ({ prn: x.prn.docNo, i: x.name, c: x.code, q: q(stOf(x).q, x.uom), _key: key(x) }))}
                cols={[{ k: 'prn', label: 'PRN', kind: 'code' }, { k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Sending', al: 'r' }]} /> : null}
            </Card>
            {going.length ? (
              <Card title="Vehicle">
                <div className="form">
                  <Field label="Vehicle number"><Inp value={veh.vehicle} placeholder="e.g. TS09 UB 4471" onChange={(v) => setVeh({ ...veh, vehicle: v.toUpperCase() })} /></Field>
                  <Field label="Driver · optional"><Inp value={veh.driver} onChange={(v) => setVeh({ ...veh, driver: v })} /></Field>
                  <Field label="Transport"><Sel value={veh.mode} onChange={(v) => setVeh({ ...veh, mode: v })} options={[['OWN', 'Own vehicle'], ['HIRED', 'Hired']]} /></Field>
                  {veh.mode === 'HIRED' ? <Field label="Transporter"><Inp value={veh.transporter} onChange={(v) => setVeh({ ...veh, transporter: v })} /></Field> : null}
                </div>
              </Card>
            ) : null}
            <div className="pk-bar"><Btn onClick={() => go('pack')}>Back</Btn><span className="sp" />
              <span className={blocker ? 'warn-t' : 'good-t'}>{blocker || (going.length ? 'Ready to dispatch' : 'Ready to send the note')}</span>
              <Btn kind="pri" icon="truck" disabled={!!blocker || busy} onClick={send}>{going.length ? 'Dispatch challan' : 'Send the note'}</Btn></div>
          </>
        ) : null}
      </div>
    </>
  );
}
