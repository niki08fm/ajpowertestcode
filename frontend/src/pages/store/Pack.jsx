import { useState } from 'react';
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

const HOW = [['Choose the PRNs', 'Tick what goes on this vehicle. One challan per site.'], ['Pack each item', 'Count it into the vehicle and tick it. Sending less? Lower the number.'], ['Check and dispatch', 'Say why anything is short, enter the vehicle, send.']];
const HowStrip = () => <div className="dp-how">{HOW.map((h, i) => <div key={i}><i>{i + 1}</i><span><b>{h[0]}</b>{h[1]}</span></div>)}</div>;
const STEPS = [['pick', 'Choose PRNs'], ['pack', 'Pack items'], ['send', 'Check & dispatch']];
const WHY = { dmg: 'Damaged', mis: 'Missing', later: 'Send later', split: 'Split' };

/** Every PRN line with something ready, soonest needed first. */
const readyLines = (prns) => prns.flatMap((o) => o.lines.filter((x) => x.ready > 0.0005).map((x) => ({ ...x, prn: o.prn })))
  .sort((a, b) => ((a.prn.need || '9') < (b.prn.need || '9') ? -1 : (a.prn.need || '9') > (b.prn.need || '9') ? 1 : a.prn.id - b.prn.id || String(a.name).localeCompare(String(b.name))));

/**
 * Pack & dispatch (design/prototype: SCR.Pack). What is ready to go out,
 * site by site. Pick a site to pack its PRNs onto one challan.
 */
export default function Pack() {
  const nav = useNavigate();
  const qs = useStoreQs();
  const r = useApi(`/storeops/queue?${qs}`, [qs]);
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Pack & dispatch" sub="What is ready to go out, site by site. Pick a site to pack its PRNs onto one challan." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="what is ready" /></div></>;
  const t = todayIso();
  const by = new Map();
  readyLines(r.data.prns).forEach((x) => {
    const o = by.get(x.prn.siteId) || { id: x.prn.siteId, site: x.prn.site, prns: new Set(), ls: [], need: x.prn.need };
    o.prns.add(x.prn.id); o.ls.push(x); if (x.prn.need && (!o.need || x.prn.need < o.need)) o.need = x.prn.need; by.set(x.prn.siteId, o);
  });
  const sites = [...by.values()].sort((a, b) => ((a.need || '9') < (b.need || '9') ? -1 : 1));
  return (
    <>
      {head}
      <div className="page-body">
        <HowStrip />
        {sites.length ? (
          <div className="dp-sites">{sites.map((o) => {
            const late = o.need && o.need < t; const more = o.ls.length - 6;
            return (
              <article key={o.id} className={`dp-site${late ? ' late' : ''}`}>
                <header className="dp-site-h"><span className="ic"><Icon name="truck" size={22} /></span>
                  <span className="t"><b>{o.site}</b><small>{`${plural(o.prns.size, 'PRN')} · ${o.ls.length}${o.ls.length === 1 ? ' item ready to go' : ' items ready to go'}`}</small></span>
                  <Tag tone={late ? 'stopped' : 'neutral'}>{`${late ? 'late · ' : ''}needed ${D(o.need)}`}</Tag></header>
                <div className="dp-site-l">{o.ls.slice(0, 6).map((x) => <div key={`${x.prn.id}:${x.itemId}`}><span className="code">{x.prn.docNo}</span><b className="q">{q(x.ready, x.uom)}</b><span>{x.name}</span></div>)}
                  {more > 0 ? <div className="more">{`+ ${more} more`}</div> : null}</div>
                <footer className="dp-site-f"><Btn kind="pri" icon="truck" onClick={() => nav(`/store/dispatch/${o.id}`)}>{`Pack for ${o.site}`}</Btn></footer>
              </article>
            );
          })}</div>
        ) : <Card><Empty title="Nothing is ready to pack">When Procurement tells the store to send something, or an order for a PRN arrives, it shows here — site by site.</Empty></Card>}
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
