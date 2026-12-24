import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarTitle, useApp } from '../../App';
import { api } from '../../api';
import { useApi, useToast } from '../../components/ui';
import { Btn } from '../../components/proto';
import { Icon } from '../../components/icons';
import { num, todayIso } from '../../lib/fmt';

const clean = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Type to find a consumable. Nothing typed: what this site asks for most. */
function FindItem({ siteId, has, onPick }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null);
  const [at, setAt] = useState(0);
  const box = useRef(null); const inp = useRef(null);
  useEffect(() => {
    if (!open || !siteId) return undefined;
    let live = true;
    const t = setTimeout(() => {
      api.get(`/indents/consumables?siteId=${siteId}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`)
        .then((d) => { if (live) { setList(d); setAt(Math.max(0, d.findIndex((x) => !x.onBoq))); } }).catch(() => { if (live) setList([]); });
    }, q.trim() ? 180 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q, open, siteId]);
  useEffect(() => {
    const out = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, []);
  const pick = (x) => { if (!x || x.onBoq) return; setQ(''); setOpen(false); setList(null); onPick(x); };
  const key = (e) => {
    const n = list?.length || 0;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) { e.preventDefault(); setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(list?.[at]); }
    else if (e.key === 'Escape') setOpen(false);
  };
  const show = open && list && (list.length > 0 || q.trim());
  return (
    <div className="cp-find" ref={box}>
      <label className="hsrch"><Icon name="search" size={16} />
        <input id="cp-find" ref={inp} autoFocus autoComplete="off" role="combobox" aria-expanded={show ? 'true' : 'false'} aria-controls="cp-sug" aria-label="Search consumables"
          placeholder="Search consumables: tape, cable tie, screw" value={q} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={key} onChange={(e) => { setQ(e.target.value); setOpen(true); }} />
      </label>
      {show ? (
        <div className="cp-sug" id="cp-sug" role="listbox">
          {list.map((x, i) => (
            <button key={x.id} type="button" role="option" aria-selected={i === at ? 'true' : 'false'} className={i === at ? 'on' : ''} disabled={x.onBoq} onClick={() => pick(x)}>
              <span>{x.name}</span><small>{x.onBoq ? 'On the BOQ: raise as billable' : has(x.id) ? 'Added' : x.uom}</small></button>))}
          {!list.length ? <p>{`No consumable matches “${q.trim()}”`}</p> : null}
        </div>) : null}
    </div>
  );
}

/**
 * A consumables PRN (CPRN): items of the item master, a make where the item
 * has more than one, and a quantity. No BOQ and no estimate. Quantities only.
 * `prn`: the one being changed, by the site or by the project manager it waits on.
 */
export default function ConsumableForm({ prn, keep, onChange }) {
  const nav = useNavigate();
  const toast = useToast();
  const { allSites, siteId } = useApp();
  const sites = prn ? [prn.site] : (allSites || []);
  const [f, setF] = useState(() => keep?.con || {
    site: String(prn ? prn.site.id : (sites.find((s) => s.id === siteId) || sites[0])?.id || ''),
    need: prn?.neededBy ? String(prn.neededBy).slice(0, 10) : addDays(4),
    lines: (prn?.lines || []).map((l) => ({ id: l.item_id, code: l.item_code, name: l.item_name, uom: l.uom, makeId: l.make_id ? String(l.make_id) : '', qty: String(Number(l.qty)) })),
  });
  const [busy, setBusy] = useState(false);
  // another site picked in the top bar
  useEffect(() => { if (!prn && siteId && sites.some((s) => s.id === siteId)) setF((x) => (x.site === String(siteId) ? x : { ...x, site: String(siteId) })); }, [siteId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [aim, setAim] = useState(null);
  useEffect(() => { if (keep) keep.con = f; }, [f, keep]);
  useEffect(() => { if (!aim) return; const el = document.getElementById(`cp-q-${aim}`); el?.focus(); el?.select(); el?.scrollIntoView({ block: 'nearest' }); setAim(null); }, [aim]);
  // each item's makes, and what this site has and has asked for; asked again when the site changes
  const ids = f.lines.map((l) => l.id).sort((a, b) => a - b).join(',');
  const info = useApi(f.site && ids ? `/indents/consumables?siteId=${f.site}&ids=${ids}` : null, [f.site, ids]);
  const known = useRef(new Map());
  const [, tick] = useState(0);
  useEffect(() => { (info.data || []).forEach((x) => known.current.set(`${f.site}:${x.id}`, x)); tick((n) => n + 1); }, [info.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const of = (id) => known.current.get(`${f.site}:${id}`);
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const line = (id, o) => setF((x) => ({ ...x, lines: x.lines.map((l) => (l.id === id ? { ...l, ...o } : l)) }));
  const add = (x) => {
    known.current.set(`${f.site}:${x.id}`, x);
    if (!f.lines.some((l) => l.id === x.id)) set({ lines: f.lines.concat([{ id: x.id, code: x.code, name: x.name, uom: x.uom, qty: '', makeId: x.makes?.length === 1 ? String(x.makes[0].id) : '' }]) });
    setAim(x.id);
  };

  const byPm = !!(prn && prn.status === 'SUBMITTED' && prn.approval?.canApprove && prn.approval.waitingOn === 'PM');
  if (prn && !byPm && !['DRAFT', 'RETURNED'].includes(prn.status)) {
    return <div className="cp"><BarTitle title={prn.docNo} back={`/indents/${prn.id}`} /><p className="cp-alert">{`${prn.docNo} has been sent, so it cannot be changed here.`}</p></div>;
  }
  const noQty = f.lines.filter((l) => !(Number(l.qty) > 0)).length;
  const lacksMake = (l) => (of(l.id)?.makes?.length || 0) > 1 && !l.makeId;
  const noMake = f.lines.filter(lacksMake).length;
  const onBoq = f.lines.filter((l) => of(l.id)?.onBoq).length;
  const ok = f.lines.length > 0 && !noQty && !noMake && !onBoq && !!f.site && !!f.need;
  const save = async (send) => {
    setBusy(true);
    const lines = f.lines.map((l) => ({ itemId: l.id, qty: Number(l.qty), ...(l.makeId ? { makeId: Number(l.makeId) } : {}) }));
    try {
      let out;
      if (prn) {
        await api.put(`/indents/${prn.id}`, { neededBy: f.need, lines });
        out = { id: prn.id, docNo: prn.docNo };
        if (send) { const r = await api.post(`/indents/${prn.id}/${byPm ? 'decide' : 'submit'}`, byPm ? { action: 'APPROVED' } : {}); out.sentTo = r.sentTo; }
      } else {
        out = await api.post('/indents', { kind: 'CONSUMABLE', siteId: Number(f.site), indentDate: todayIso(), neededBy: f.need, lines, send });
        if (keep) delete keep.con;
      }
      toast(byPm ? `${out.docNo} ${send ? 'changed and approved.' : 'changed.'}` : send ? `${out.docNo} sent${out.sentTo ? ` to ${out.sentTo}` : ' for approval'}.` : `${out.docNo} saved as a draft.`, 'ok');
      nav(`/indents/${out.id}`);
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  const left = [noQty ? `${noQty} without a quantity` : '', noMake ? `${noMake} without a make` : '', onBoq ? `${onBoq} on the BOQ` : ''].filter(Boolean).join(' · ');
  return (
    <div className="cp">
      <BarTitle title={prn ? `Change ${prn.docNo}` : 'Raise a PRN'} back={prn ? () => nav(-1) : onChange} />
      {prn?.status === 'RETURNED' ? <p className="cp-alert bad"><b>Sent back: </b>{[...(prn.events || [])].reverse().find((e) => e.action === 'RETURNED')?.note || ''}</p> : null}
      <div className="cp-row">
        <span className="cp-type" style={prn ? { paddingRight: 14 } : null}>Consumable{prn ? null : <button type="button" onClick={onChange}>Change</button>}</span>
        <span className="sp" />
        {sites.length > 1 && String(siteId) !== f.site ? <label className="cp-lab">Site <select className="inp" value={f.site} onChange={(e) => set({ site: e.target.value })}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label> : null}
        <label className="cp-lab">Needed at site by <input className="inp" type="date" min={todayIso()} value={f.need} onChange={(e) => set({ need: e.target.value })} /></label>
      </div>
      <section className="cp-card cp-grow">
        <div className="cp-bar"><FindItem siteId={f.site} has={(id) => f.lines.some((l) => l.id === id)} onPick={add} /></div>
        <div className="cp-sc">
          {f.lines.length ? (
            <table className="lt cp-t">
              <thead><tr><th>Item code</th><th>Item</th><th>Make</th><th>Unit</th><th className="r">At site</th><th className="r">On order</th><th className="r">Qty needed</th><th aria-label="Remove" /></tr></thead>
              <tbody>{f.lines.map((l) => {
                const x = of(l.id); const makes = x?.makes || [];
                return (
                  <tr key={l.id}>
                    <td className="hs"><span className="code">{l.code}</span></td>
                    <td className="nmc"><span className="nm">{l.name}</span>{x?.onBoq ? <span className="err">On this site’s BOQ: raise it as billable</span> : null}</td>
                    <td data-l="Make">{makes.length > 1 ? (
                      <select className={`inp mk${Number(l.qty) > 0 && !l.makeId ? ' need' : ''}`} aria-label={`Make for ${l.name}`} value={l.makeId} onChange={(e) => line(l.id, { makeId: e.target.value })}>
                        <option value="">Choose make</option>{makes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                    ) : !makes.length || makes[0].name === 'GENERAL' ? 'General' : makes[0].name}</td>
                    <td data-l="Unit">{l.uom}</td>
                    <td className="r" data-l="At site">{x ? num(x.atSite) : '…'}</td>
                    <td className="r" data-l="On order">{x?.onOrder ? num(x.onOrder) : '—'}</td>
                    <td className="r" data-l="Qty needed"><input id={`cp-q-${l.id}`} className="inp num q" inputMode="decimal" placeholder="0" aria-label={`Quantity of ${l.name}`} value={l.qty}
                      onChange={(e) => line(l.id, { qty: clean(e.target.value) })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('cp-find')?.focus(); } }} /></td>
                    <td className="act"><button type="button" className="rm" aria-label={`Remove ${l.name}`} onClick={() => set({ lines: f.lines.filter((y) => y.id !== l.id) })}><Icon name="x" size={17} /></button></td>
                  </tr>);
              })}</tbody>
            </table>
          ) : <div className="cp-none"><Icon name="box" size={34} />No items added yet</div>}
        </div>
        <footer className="cp-foot">
          <span>{f.lines.length ? <><b>{f.lines.length}</b>{f.lines.length === 1 ? ' item' : ' items'}{left ? <span className="bad">{` · ${left}`}</span> : null}</> : null}</span>
          <span className="sp" />
          <Btn kind="sec" disabled={busy || !ok} onClick={() => save(false)}>{byPm ? 'Save changes' : 'Save as draft'}</Btn>
          <Btn kind="pri" disabled={busy || !ok} onClick={() => save(true)}>{byPm ? 'Save and approve' : 'Send for approval'}</Btn>
        </footer>
      </section>
    </div>
  );
}
