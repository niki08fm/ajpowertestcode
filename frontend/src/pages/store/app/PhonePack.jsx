import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../../../App';
import { api } from '../../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import { PhotoPick } from '../../../components/Photos';
import Success from '../../../components/Success';
import { D, num, todayIso } from '../../../lib/fmt';
import { useStoreQs, q, r3, DcPapers } from '../common';
import '../../../storeDash.css';
import '../../../storeApp.css';

/*
 * Packing for one site on the store's phone, picker style (19 Dec 2026):
 *   1 PRNs     — tick the PRNs going on this vehicle (all ticked)
 *   2 Pick     — one item per screen: the quantity starts at what is ready;
 *                Packed takes it; sending less asks why (damaged with a
 *                photo, missing, next trip) before it moves on
 *   3 Dispatch — the vehicle, then one challan to the site; damaged and
 *                missing go to Procurement on a note, as on the computer
 * The same two calls as Pack.jsx: POST /challans, POST /storeops/pack-shortfall.
 */
const WHY = [['dmg', 'Damaged', 'Broken or unusable · photo'], ['mis', 'Missing', 'Not on the shelf'], ['later', 'Next trip', 'Stays ready for the next vehicle']];

export default function PhonePack() {
  const { siteId } = useParams();
  const qs = useStoreQs();
  const r = useApi(`/storeops/queue?${qs}`, [qs]);
  if (r.error) return <div className="sa"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data) return <div className="sa"><Loading what="what is ready" /></div>;
  const lines = (r.data.prns || []).filter((o) => o.prn.siteId === Number(siteId))
    .flatMap((o) => o.lines.filter((x) => x.ready > 0.0005).map((x) => ({ ...x, prn: o.prn })));
  return <Flow key={siteId} siteId={Number(siteId)} store={r.data.store} lines={lines} />;
}

function Flow({ siteId, store, lines }) {
  const nav = useNavigate();
  const toast = useToast();
  const { access } = useApp();
  const prns = lines.map((x) => x.prn).filter((p, i, a) => a.findIndex((y) => y.id === p.id) === i);
  const site = prns[0]?.site || 'the site';
  const [stage, setStage] = useState('prns'); // prns | pick | list | send | done
  const [sel, setSel] = useState(() => Object.fromEntries(prns.map((p) => [p.id, true])));
  const [pk, setPk0] = useState({}); // key → { qty, why, photos, note, done }
  const [i, setI] = useState(0);
  const [draft, setDraft] = useState('');
  const [find, setFind] = useState('');
  const [veh, setVeh] = useState({ vehicle: '', driver: '', mode: 'OWN', transporter: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const key = (x) => `${x.prn.id}:${x.itemId}`;
  const picked = lines.filter((x) => sel[x.prn.id]);
  const cur = picked[i];
  const top0 = () => window.scrollTo?.(0, 0);
  const setPk = (k, o) => setPk0((p) => ({ ...p, [k]: { ...(p[k] || {}), ...o } }));
  useEffect(() => { if (cur) setDraft(pk[key(cur)]?.qty ?? String(r3(cur.ready))); }, [i, stage]); // eslint-disable-line react-hooks/exhaustive-deps

  const stOf = (x) => {
    const v = pk[key(x)] || {}; const qn = v.qty === undefined ? x.ready : Number(v.qty) || 0;
    const gap = r3(x.ready - qn) > 0.0005 ? r3(x.ready - qn) : 0;
    return { v, q: qn, gap, dmg: v.why === 'dmg' ? gap : 0, mis: v.why === 'mis' ? gap : 0, later: v.why === 'later' ? gap : 0, done: !!v.done };
  };
  const nDone = picked.filter((x) => stOf(x).done).length;
  const pc = picked.length ? Math.round((nDone / picked.length) * 100) : 0;
  const advance = () => {
    let nx = picked.findIndex((x, k) => k > i && !stOf(x).done);
    if (nx < 0) nx = picked.findIndex((x, k) => k !== i && !stOf(x).done);
    if (nx >= 0) { setI(nx); top0(); } else { setStage('list'); top0(); }
  };

  /* ---------- done ---------- */
  if (done) {
    return (
      <div className="sa">
        <Success title={done.dc ? `${done.dc.docNo} is on its way` : 'Shortfall reported'}
          lead={done.dc ? `To ${site}. The site signs for it when it arrives.` : 'Nothing went out on a challan.'}
          facts={[...(done.dc ? [['Challan', done.dc.docNo], ['Items', String(done.dc.lines)], ['Vehicle', done.dc.vehicle || '—']] : []), ...(done.dm ? [['Damage & missing', done.dm.docNo]] : [])]}
          steps={done.dc ? ['Packed', 'On the road', 'Received at site'] : null} at={1}
          actions={<div className="sa-done-acts">
            {done.dc ? <DcPapers id={done.dc.id} kind="pri" label="Download the challan" /> : null}
            <button type="button" className="sk-ibtn" onClick={() => nav('/store/dispatch')}><Icon name="truck" size={16} />Pack for another site</button>
          </div>} />
      </div>
    );
  }
  if (!lines.length) return <div className="sa"><div className="sa-empty">{`Nothing is ready for ${site}.`}</div></div>;

  /* ---------- step 1: which PRNs go on this vehicle ---------- */
  if (stage === 'prns') {
    const t = todayIso();
    return (
      <div className="rcm">
        <Steps at={0} />
        <section className="rcm-top still">
          <div className="who"><b>{site}</b><span>{`${prns.length} ${prns.length === 1 ? 'PRN' : 'PRNs'} with items ready · one challan`}</span></div>
        </section>
        <div className="sa-prns">{prns.map((p) => {
          const mine = lines.filter((x) => x.prn.id === p.id); const on = !!sel[p.id]; const late = p.need && p.need < t;
          return (
            <label key={p.id} className={`sa-prn${on ? ' on' : ''}`}>
              <input type="checkbox" checked={on} onChange={() => setSel({ ...sel, [p.id]: !on })} aria-label={`Send ${p.docNo}`} />
              <span className="box" aria-hidden="true">{on ? <Icon name="check" size={14} /> : null}</span>
              <span className="t"><b>{p.docNo}</b><small className={late ? 'bad' : ''}>{`${late ? 'Late · ' : ''}needed ${D(p.need)} · by ${p.by || '—'}`}</small>
                <span className="its">{mine.map((x) => `${num(x.ready)} ${x.uom} ${x.name}`).join(' · ')}</span></span>
            </label>
          );
        })}</div>
        <div className="rcm-foot">
          <button type="button" className="sk-ibtn" onClick={() => nav('/store/dispatch')}>Cancel</button>
          <button type="button" className="sk-ibtn pri go" disabled={!picked.length} onClick={() => { setI(0); setStage('pick'); top0(); }}>
            {picked.length ? `Start picking · ${picked.length} ${picked.length === 1 ? 'item' : 'items'}` : 'Tick a PRN'}<Icon name="arrowRight" size={16} /></button>
        </div>
      </div>
    );
  }

  /* ---------- step 2, the list of what has been picked ---------- */
  if (stage === 'list') {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = picked.map((x, k) => ({ x, k })).filter(({ x }) => !words.length || words.every((w) => `${x.code} ${x.name} ${x.prn.docNo}`.toLowerCase().includes(w)));
    const left = picked.length - nDone;
    return (
      <div className="rcm">
        <section className="rcm-bar">
          <button type="button" className="ib" aria-label="Back to picking" onClick={() => setStage('pick')}><Icon name="arrowLeft" size={18} /></button>
          <div className="t"><b>{site}</b><small>{`${nDone} of ${picked.length} picked`}</small></div>
          <span className="sd-bar"><i style={{ width: `${pc}%` }} className={pc < 100 ? 'part' : ''} /></span>
        </section>
        <div className="rcm-tools">
          <label className="pk-search"><Icon name="search" size={16} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search item" aria-label="Search item" /></label>
        </div>
        <div className="rcm-rows">{rows.map(({ x, k }) => {
          const s = stOf(x);
          const st = !s.done ? 'todo' : s.gap ? (s.q > 0.0005 ? 'part' : 'none') : 'full';
          const why = s.gap ? WHY.find((w) => w[0] === s.v.why)?.[1] : '';
          return (
            <button key={key(x)} type="button" className={`rcm-row ${st}`} onClick={() => { setI(k); setStage('pick'); top0(); }}>
              <span className="dot">{st === 'full' ? <Icon name="check" size={13} /> : st === 'none' ? <Icon name="x" size={13} /> : st === 'part' ? '½' : ''}</span>
              <span className="nm"><small>{`${x.prn.docNo.replace(/^PRN\/\d\d-\d\d\//, 'PRN ')} · ${x.code}`}</small>{x.name}</span>
              <span className="q">{st === 'todo' ? <>{num(x.ready)} <small>{x.uom}</small></> : <><b>{num(s.q)}</b><small>{` / ${num(x.ready)} ${x.uom}`}</small>{why ? <em className={`why ${s.v.why}`}>{why}</em> : null}</>}</span>
            </button>
          );
        })}</div>
        <div className="rcm-foot">
          {left ? <button type="button" className="sk-ibtn" onClick={() => { advance(); setStage('pick'); }}>{`Pick ${left} left`}</button> : null}
          <button type="button" className="sk-ibtn pri go" disabled={left > 0} onClick={() => { setStage('send'); top0(); }}>
            {left ? `${left} still to pick` : 'Next: vehicle'}<Icon name="arrowRight" size={16} /></button>
        </div>
      </div>
    );
  }

  /* ---------- step 3: vehicle and dispatch ---------- */
  if (stage === 'send') {
    const going = picked.filter((x) => stOf(x).q > 0.0005);
    const dmgN = picked.filter((x) => stOf(x).dmg > 0.0005).length; const misN = picked.filter((x) => stOf(x).mis > 0.0005).length;
    const laterN = picked.filter((x) => stOf(x).later > 0.0005).length;
    const blocker = going.length && !veh.vehicle.trim() ? 'Enter the vehicle number' : !going.length && !(dmgN + misN) ? 'Nothing is going out' : '';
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
        setDone({ dc, dm }); top0();
      } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
    };
    return (
      <div className="rcm">
        <Steps at={2} />
        <section className="rcm-top still">
          <div className="who"><b>{`Challan to ${site}`}</b><span>{going.length ? `${going.length} ${going.length === 1 ? 'item' : 'items'} · ${new Set(going.map((x) => x.prn.id)).size} PRN` : 'Nothing goes out on a challan'}</span></div>
          <div className="sa-sum">
            <span className="ok"><b>{going.length}</b><small>going</small></span>
            <span className={dmgN ? 'bad' : ''}><b>{dmgN}</b><small>damaged</small></span>
            <span className={misN ? 'warn' : ''}><b>{misN}</b><small>missing</small></span>
            <span><b>{laterN}</b><small>next trip</small></span>
          </div>
        </section>
        {going.length ? (
          <section className="rcm-form">
            <label className="f"><span>Vehicle number</span><input className="inp code" autoCapitalize="characters" placeholder="e.g. TS09 UB 4471" value={veh.vehicle} onChange={(e) => setVeh({ ...veh, vehicle: e.target.value.toUpperCase() })} /></label>
            <label className="f"><span>Driver <em>optional</em></span><input className="inp" value={veh.driver} onChange={(e) => setVeh({ ...veh, driver: e.target.value })} /></label>
            <div className="f"><span>Transport</span>
              <div className="sa-seg">{[['OWN', 'Own vehicle'], ['HIRED', 'Hired']].map(([k, l]) => <button key={k} type="button" className={veh.mode === k ? 'on' : ''} onClick={() => setVeh({ ...veh, mode: k })}>{l}</button>)}</div></div>
            {veh.mode === 'HIRED' ? <label className="f"><span>Transporter</span><input className="inp" value={veh.transporter} onChange={(e) => setVeh({ ...veh, transporter: e.target.value })} /></label> : null}
          </section>
        ) : null}
        {dmgN + misN ? <div className="sa-notice"><Icon name="alert" size={16} />{`${dmgN + misN} ${dmgN + misN === 1 ? 'item goes' : 'items go'} to Procurement as damaged / missing.`}</div> : null}
        <div className="rcm-foot">
          {blocker ? <span className="warn">{blocker}</span> : null}
          <button type="button" className="sk-ibtn" onClick={() => setStage('list')}>Back</button>
          <button type="button" className="sk-ibtn pri go" disabled={!!blocker || busy} onClick={send}>
            <Icon name="truck" size={16} />{busy ? 'Sending…' : going.length ? 'Dispatch' : 'Send the note'}</button>
        </div>
      </div>
    );
  }

  /* ---------- step 2: one item at a time ---------- */
  const ready = Number(cur.ready); const n = Number(draft) || 0;
  const bad = n > ready + 0.0005; const gap = !bad && n < ready - 0.0005 ? r3(ready - n) : 0;
  const v = pk[key(cur)] || {};
  const needPhoto = gap && v.why === 'dmg' && !(v.photos || []).length;
  const canOk = !bad && (!gap || (v.why && !needPhoto));
  const nudge = (by) => setDraft(String(Math.max(0, Math.min(ready, r3(n + by)))));
  const fw = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = fw.length ? picked.map((x, k) => ({ x, k })).filter(({ x }) => fw.every((w) => `${x.code} ${x.name}`.toLowerCase().includes(w))).slice(0, 8) : [];
  const ok = () => { setPk(key(cur), { qty: String(n), done: true, ...(gap ? {} : { why: undefined }) }); advance(); };
  return (
    <div className="rcm one">
      <section className="rcm-bar">
        <button type="button" className="ib" aria-label="Previous item" disabled={i === 0} onClick={() => { setI(i - 1); top0(); }}><Icon name="arrowLeft" size={18} /></button>
        <div className="t"><b>{`Item ${i + 1} of ${picked.length}`}</b><small>{`${site} · ${nDone} picked`}</small></div>
        <button type="button" className="ib" aria-label="All items" onClick={() => setStage('list')}><Icon name="list" size={18} /></button>
        <span className="sd-bar"><i style={{ width: `${pc}%` }} className={pc < 100 ? 'part' : ''} /></span>
      </section>
      <div className="rcm-jump">
        <label className="pk-search"><Icon name="search" size={16} />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search item to pick" aria-label="Search item to pick" />
          {find ? <button type="button" className="clr" aria-label="Clear search" onClick={() => setFind('')}><Icon name="x" size={14} /></button> : null}
        </label>
        {fw.length ? (
          <div className="hits" role="listbox">{!hits.length ? <div className="none">No item matches.</div> : hits.map(({ x, k }) => (
            <button key={key(x)} type="button" role="option" aria-selected="false" onClick={() => { setI(k); setFind(''); top0(); }}>
              <span className={`dot${stOf(x).done ? ' ok' : ''}`}>{stOf(x).done ? <Icon name="check" size={11} /> : null}</span>
              <span className="nm"><small>{x.code}</small>{x.name}</span><span className="q">{`${num(x.ready)} ${x.uom}`}</span>
            </button>))}</div>
        ) : null}
      </div>
      <section className={`rcm-item${bad ? ' bad' : ''}`}>
        <span className="code">{`${cur.prn.docNo} · ${cur.code}`}</span>
        <h2>{cur.name}</h2>
        <div className="owe"><small>Ready to send</small><b>{num(ready)}</b><span>{cur.uom}</span>
          {cur.toSend - cur.ready > 0.0005 ? <em>{`${q(r3(cur.toSend - cur.ready), cur.uom)} more not ready yet`}</em> : null}</div>
        <div className="cnt">
          <small>Packing</small>
          <span className={`rc-step huge${bad ? ' bad' : ''}`}>
            <button type="button" aria-label="One less" disabled={!n} onClick={() => nudge(-1)}>−</button>
            <input type="number" min="0" step="any" inputMode="decimal" value={draft} aria-label={`Packing of ${cur.name}`}
              onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} />
            <button type="button" aria-label="One more" disabled={n >= ready} onClick={() => nudge(1)}>+</button>
          </span>
          <span className="sa-quick">
            <button type="button" onClick={() => setDraft(String(Math.max(0, r3(n - 10))))}>−10</button>
            <button type="button" onClick={() => setDraft(String(Math.min(ready, r3(n + 10))))}>+10</button>
            <button type="button" onClick={() => setDraft(String(ready))}>{`All ${num(ready)}`}</button>
          </span>
          <span className={`say${bad ? ' bad' : gap ? ' part' : ''}`}>{bad ? `Only ${num(ready)} is ready` : gap ? `${num(gap)} short — why?` : 'All of it'}</span>
        </div>
        {gap ? (
          <div className="sa-why">
            {WHY.map(([k, l, sub]) => (
              <button key={k} type="button" className={`${k}${v.why === k ? ' on' : ''}`} aria-pressed={v.why === k ? 'true' : 'false'} onClick={() => setPk(key(cur), { why: k })}>
                <b>{l}</b><small>{sub}</small></button>
            ))}
            {v.why === 'dmg' ? <div className="ph"><span>Photo of the damage</span><PhotoPick value={v.photos || []} onChange={(ph) => setPk(key(cur), { photos: ph })} /></div> : null}
            {v.why ? <input className="inp" placeholder="Note (optional)" value={v.note || ''} onChange={(e) => setPk(key(cur), { note: e.target.value })} /> : null}
          </div>
        ) : null}
      </section>
      <div className="rcm-foot">
        <button type="button" className="sk-ibtn none" onClick={() => { setDraft('0'); }}>None</button>
        <button type="button" className="sk-ibtn pri go" disabled={!canOk} onClick={ok}>
          <Icon name="check" size={16} />{bad ? 'Too many' : gap ? (!v.why ? 'Choose why' : needPhoto ? 'Add a photo' : `Packed ${num(n)}`) : 'Packed'}<Icon name="arrowRight" size={16} /></button>
      </div>
    </div>
  );
}

function Steps({ at }) {
  return (
    <div className="rcm-steps sa-3" aria-label={`Step ${at + 1} of 3`}>
      {['PRNs', 'Pick', 'Dispatch'].map((l, k) => (
        <span key={l} style={{ display: 'contents' }}>
          <span className={`st3 ${k === at ? 'on' : k < at ? 'done' : ''}`}><i>{k < at ? <Icon name="check" size={12} /> : k + 1}</i>{l}</span>
          {k < 2 ? <s /> : null}
        </span>
      ))}
    </div>
  );
}
