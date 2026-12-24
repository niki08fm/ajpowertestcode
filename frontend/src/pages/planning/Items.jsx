import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, PageHead } from '../../App';
import { api, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Card, Banner, Field, Inp, Sel } from '../../components/proto';
import { useListFilter, ListCard, HeadSearch } from '../../components/ListCard';
import Icon from '../../components/icons';

const SEES_RATE = ['Management', 'General Manager', 'Store', 'Procurement', 'Planning'];
const inr = (n) => `₹${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN')}`;

/**
 * The item master (Planning prototype, 25 Dec 2026): one list with a search
 * in the head and one Filter-and-sort (category, type, make, unit, GST). A
 * row opens the item in the middle of the screen: its details, edited in
 * place by Planning and the Store, and its makes, added or taken off there.
 * The store rate shows only to the logins that see stock or purchase values.
 */
export default function Items() {
  const { user } = useApp();
  const r = useApi('/items/all', []);
  const cats = useApi('/masters/categories', []);
  const [f, setF] = useState(() => new URLSearchParams(window.location.search).has('new') || null);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const money = SEES_RATE.includes(user.department);
  const can = canWrite('/items');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const { list, bar } = useListFilter(r.data, [
    { id: 'cat', label: 'Category', get: (i) => i.category?.name },
    { id: 'type', label: 'Type', get: (i) => (i.type === 'CONSUMABLE' ? 'Consumable' : 'Billable') },
    { id: 'make', label: 'Make', get: (i) => (i.makes.length ? i.makes : ['GENERAL']) },
    { id: 'uom', label: 'Unit', get: (i) => i.uom },
    { id: 'gst', label: 'GST', get: (i) => Number(i.gstRate ?? 18), fmt: (v) => `${v}%` },
  ], [
    ['code', 'Code', (a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })],
    ['name', 'Name A to Z', (a, b) => a.name.localeCompare(b.name)],
    ...(money ? [['rhi', 'Store rate, high to low', (a, b) => Number(b.stdRate) - Number(a.stdRate)],
      ['rlo', 'Store rate, low to high', (a, b) => Number(a.stdRate) - Number(b.stdRate)]] : []),
    ['mk', 'Most makes first', (a, b) => b.makes.length - a.makes.length],
  ], words.length ? (i) => { const h = `${i.code} ${i.name} ${i.makes.join(' ')} ${i.hsn || ''}`.toLowerCase(); return words.every((w) => h.includes(w)); } : null);
  const item = open ? (r.data || []).find((i) => i.id === open) : null;
  return (
    <>
      <PageHead title="Item master" sub={r.data ? `${r.data.length.toLocaleString('en-IN')} items` : ''}
        actions={<>
          <HeadSearch value={q} onChange={setQ} placeholder="Search code, name, make or HSN…" />
          {r.data ? <Btn kind="sec" icon="download" onClick={() => exportItems(list, money)}>Export</Btn> : null}
          {can ? <Btn kind="pri" icon="plus" onClick={() => setF(true)}>Add an item</Btn> : null}
        </>} />
      <div className="page-body">
        {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the item master" /> : (
          <ListCard bar={bar} list={list} head={[{ label: 'Code', w: '12%' }, { label: 'Item', w: money ? '40%' : '48%' }, { label: 'Unit', w: '10%' }, { label: 'Category', w: '18%' }, { label: 'GST', r: 1, w: '10%' }].concat(money ? [{ label: 'Store rate', r: 1, w: '10%' }] : [])}
            row={(i) => (
              <tr key={i.id} className="go" tabIndex={0} onClick={() => setOpen(i.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(i.id)}>
                <td><span className="code">{i.code}</span></td>
                <td><span className="nm">{i.name}</span><span className="sub">{i.makes.length ? i.makes.join(', ') : 'Any make'}</span></td>
                <td>{i.uom}</td><td>{i.category?.name || '—'}</td><td className="r">{`${Number(i.gstRate ?? 18)}%`}</td>
                {money ? <td className="r">{inr(i.stdRate)}</td> : null}
              </tr>)} />
        )}
      </div>
      {item ? <ItemView item={item} categories={cats.data || []} money={money} onClose={() => setOpen(null)} onSaved={() => r.reload()} /> : null}
      {f && cats.data ? <NewItem categories={cats.data} onClose={() => setF(null)} onSaved={() => { setF(null); r.reload(); }} /> : null}
    </>
  );
}

/** The items on screen, filtered and sorted as shown, as a file the spreadsheet opens. */
function exportItems(list, money) {
  const cell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['Code', 'Item', 'Makes', 'Unit', 'Category', 'HSN', 'GST %'].concat(money ? ['Store rate'] : []);
  const rows = list.map((i) => [i.code, i.name, i.makes.join(' / '), i.uom, i.category?.name || '', i.hsn || '', Number(i.gstRate ?? 18)].concat(money ? [i.stdRate || 0] : []));
  const blob = new Blob([[head, ...rows].map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'Item master.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** One item, in the middle of the screen: its details (edited in place) and its makes. */
function ItemView({ item, categories, money, onClose, onSaved }) {
  const toast = useToast();
  const { data: uoms } = useApi('/masters/uoms', []);
  const all = useApi('/masters/makes', []);
  const canEdit = canWrite(`/items/${item.id}`);
  const canMakes = canWrite(`/items/${item.id}/makes`);
  const [ed, setEd] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mq, setMq] = useState('');
  const [at, setAt] = useState(0);
  const set = (o) => setEd((x) => ({ ...x, ...o }));
  const key = (m) => m.toLowerCase().replace(/[^a-z0-9]/g, '');
  const makes = item.makes.length ? item.makes : ['GENERAL'];
  const sug = useMemo(() => {
    const k = key(mq);
    if (!k) return [];
    const found = (all.data || []).filter((m) => key(m.name).includes(k) && !makes.some((x) => key(x) === key(m.name))).slice(0, 6).map((m) => m.name);
    return (all.data || []).some((m) => key(m.name) === k) || makes.some((x) => key(x) === k) ? found : [...found, mq.trim()];
  }, [mq, all.data, item.makes]); // eslint-disable-line react-hooks/exhaustive-deps
  const putMakes = async (next) => {
    setBusy(true);
    try { const out = await api.put(`/items/${item.id}/makes`, { makes: next }); toast(`${item.code}: ${out.makes.join(', ')}`, 'ok'); setMq(''); onSaved(); }
    catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  const addMake = (n) => { const m = n.replace(/\s+/g, ' ').trim(); if (!/[A-Za-z0-9]/.test(m)) return; putMakes([...makes.filter((x) => x !== 'GENERAL'), m]); };
  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/items/${item.id}`, {
        name: ed.name.trim(), categoryId: Number(ed.cat), uomId: Number(ed.unit), type: ed.type,
        gstRate: Number(ed.gst || 18), hsn: ed.hsn.trim() || undefined, ...(money && ed.rate !== '' ? { stdRate: Number(ed.rate) } : {}),
      });
      toast(`${item.code} saved.`, 'ok'); setEd(null); onSaved();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  const startEdit = () => setEd({ name: item.name, cat: String(item.category?.id || ''), unit: String(item.uomId || ''), type: item.type, gst: String(Number(item.gstRate ?? 18)), hsn: item.hsn || '', rate: item.stdRate == null ? '' : String(Number(item.stdRate)) });
  const used = useApi(`/items/${item.id}/usage`, [item.id]);
  return (
    <Modal title={ed ? 'Edit item' : item.name} sub={ed ? `${item.code} · ${item.name}` : <><span className="code">{item.code}</span>{` · ${item.category?.name || ''}`}</>} onClose={onClose}
      footer={ed ? <><span className="sp" /><Btn kind="sec" onClick={() => setEd(null)}>Cancel</Btn>
        <Btn kind="pri" disabled={busy || ed.name.trim().length < 3} onClick={save}>Save</Btn></>
        : <>{canEdit ? <Btn kind="sec" icon="edit" onClick={startEdit}>Edit item</Btn> : null}<span className="sp" /><Btn kind="sec" onClick={onClose}>Close</Btn></>}>
      {ed ? (
        <div className="rv-form">
          <div className="full"><Field label="Item name"><Inp value={ed.name} onChange={(v) => set({ name: v })} /></Field></div>
          <Field label="Category"><Sel value={ed.cat} onChange={(v) => set({ cat: v })} options={categories.map((c) => [String(c.id), c.name])} /></Field>
          <Field label="Unit"><Sel value={ed.unit} onChange={(v) => set({ unit: v })} options={(uoms || []).map((u) => [String(u.id), u.code])} /></Field>
          <Field label="Type"><Sel value={ed.type} onChange={(v) => set({ type: v })} options={[['BILLABLE', 'Supply'], ['CONSUMABLE', 'Consumable']]} /></Field>
          <Field label="GST %"><Inp num value={ed.gst} onChange={(v) => set({ gst: v.replace(/[^\d.]/g, '') })} /></Field>
          <Field label="HSN"><Inp value={ed.hsn} onChange={(v) => set({ hsn: v })} /></Field>
          {money ? <Field label="Store rate (₹)"><Inp num value={ed.rate} onChange={(v) => set({ rate: v.replace(/[^\d.]/g, '') })} /></Field> : null}
        </div>
      ) : (
        <>
          <div className="dv-grid three">
            <div><small>Unit</small><b>{item.uom}</b></div>
            <div><small>Type</small><b>{item.type === 'CONSUMABLE' ? 'Consumable' : 'Supply'}</b></div>
            {money ? <div><small>Store rate</small><b>{inr(item.stdRate)}</b></div> : <div><small>Category</small><b>{item.category?.name || '—'}</b></div>}
            <div><small>HSN</small><b>{item.hsn || '—'}</b></div>
            <div><small>GST</small><b>{`${Number(item.gstRate ?? 18)}%`}</b></div>
            <div><small>In BOQs</small><b>{used.data ? used.data.length : '…'}</b></div>
          </div>
          <div className="dv-mkbox"><div className="dv-sect">Makes</div>
            <div className="dv-mkrows">{makes.map((m, n) => (
              <div key={m} className="dv-mkr"><span className="no">{n + 1}</span><b>{m}</b><span className="sp" />
                {canMakes && n > 0 && m !== 'GENERAL' ? <button type="button" className="dv-ib" aria-label={`Move ${m} up`} title="Move up" disabled={busy} onClick={() => { const x = [...makes]; [x[n - 1], x[n]] = [x[n], x[n - 1]]; putMakes(x.filter((y) => y !== 'GENERAL')); }}><Icon name="arrowUp" size={14} /></button> : null}
                {canMakes && m !== 'GENERAL' ? <button type="button" className="dv-ib" aria-label={`Remove ${m}`} title="Remove" disabled={busy} onClick={() => putMakes(makes.filter((x) => x !== m))}><Icon name="trash" size={14} /></button> : null}
              </div>))}</div>
            {canMakes ? (
              <div className="dv-inrow">
                <input className="inp" value={mq} placeholder="New make" aria-label="New make" onChange={(e) => { setMq(e.target.value); setAt(0); }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((x) => Math.min(x + 1, sug.length - 1)); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((x) => Math.max(x - 1, 0)); }
                    else if (e.key === 'Enter' && sug[at]) { e.preventDefault(); addMake(sug[at]); }
                    else if (e.key === 'Escape') setMq('');
                  }} />
                <Btn kind="pri" icon="plus" disabled={busy || !mq.trim()} onClick={() => addMake(sug[at] || mq)}>Add make</Btn>
                {sug.length ? <div className="rv-sug" role="listbox">{sug.map((m, n) => (
                  <button key={m} type="button" role="option" aria-selected={n === at} className={n === at ? 'on' : ''} onMouseEnter={() => setAt(n)} onClick={() => addMake(m)}>
                    {(all.data || []).some((x) => key(x.name) === key(m)) ? m : `Add “${m}” as a new make`}</button>))}</div> : null}
              </div>) : null}
          </div>
          {used.data?.length ? <div><div className="dv-sect">Used in</div><div className="dv-chips">{used.data.map((u) => (
            <a key={u.siteId} className="dv-chip" href={`/sites/${u.siteId}`}>{u.siteName}</a>))}</div></div> : null}
        </>
      )}
    </Modal>
  );
}

/**
 * Add an item to the master (design/prototype: ItemModal). The code is
 * allocated from the category; nobody types one. As the name is typed,
 * items that look like the same thing are shown; the same name exactly
 * is refused by the server.
 */
export function NewItem({ categories, onClose, onSaved }) {
  const toast = useToast();
  const { user } = useApp();
  const { data: uoms } = useApi('/masters/uoms', []);
  const money = SEES_RATE.includes(user.department);
  const [f, setF] = useState({ cat: String(categories[0]?.id || ''), name: '', unit: '', type: 'BILLABLE', gst: '18', hsn: '', makes: '', rate: '' });
  const [sim, setSim] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = (o) => setF((x) => ({ ...x, ...o }));
  useEffect(() => { if (uoms && !f.unit) set({ unit: String((uoms.find((u) => u.code === 'nos') || uoms[0])?.id || '') }); }, [uoms]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const q = f.name.trim();
    if (q.length < 3) { setSim([]); return undefined; }
    const t = setTimeout(() => {
      api.get(`/items/search?q=${encodeURIComponent(q.split(/\s+/).slice(0, 3).join(' '))}&limit=5`).then(setSim).catch(() => setSim([]));
    }, 300);
    return () => clearTimeout(t);
  }, [f.name]);
  const save = async () => {
    setBusy(true);
    try {
      const out = await api.post('/items', {
        name: f.name.trim(), categoryId: Number(f.cat), uomId: Number(f.unit), type: f.type,
        gstRate: Number(f.gst || 18), hsn: f.hsn.trim() || undefined,
        makes: f.makes.split(',').map((m) => m.trim()).filter(Boolean),
        ...(money && f.rate ? { stdRate: Number(f.rate) } : {}),
      });
      toast(`${out.code} added to the item master.${out.warning ? ' Check the look-alikes.' : ''}`, out.warning ? 'warn' : 'ok');
      onSaved(out);
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  const code = (c) => `${c.name} · ${c.code}-0000`;
  return (
    <Modal title="Add an item to the master" sub="The code is allocated from the category — nobody types one" onClose={onClose}
      footer={<>
        <span className="sp" />
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn kind="pri" disabled={busy || f.name.trim().length < 3 || !f.cat || !f.unit} onClick={save}>Add the item</Btn>
      </>}>
      <div className="form">
        <Field label="Category"><Sel value={f.cat} onChange={(v) => set({ cat: v })} options={categories.map((c) => [String(c.id), code(c)])} /></Field>
        <Field label="Item name"><Inp value={f.name} onChange={(v) => set({ name: v })} placeholder="e.g. Cable tie 300 mm" /></Field>
        <Field label="Unit"><Sel value={f.unit} onChange={(v) => set({ unit: v })} options={(uoms || []).map((u) => [String(u.id), u.code])} /></Field>
        <Field label="Type"><Sel value={f.type} onChange={(v) => set({ type: v })} options={[['BILLABLE', 'Billable — billed to the client'], ['CONSUMABLE', 'Consumable — used up on site']]} /></Field>
        <Field label="GST %"><Inp num value={f.gst} onChange={(v) => set({ gst: v.replace(/[^\d.]/g, '') })} /></Field>
        <Field label="HSN"><Inp value={f.hsn} onChange={(v) => set({ hsn: v })} /></Field>
        <Field label="Makes" hint="Separate with commas. Leave empty and it is GENERAL"><Inp value={f.makes} onChange={(v) => set({ makes: v })} placeholder="e.g. Hex, Comet" /></Field>
        {money ? <Field label="Store rate (₹)"><Inp num value={f.rate} onChange={(v) => set({ rate: v.replace(/[^\d.]/g, '') })} /></Field> : null}
      </div>
      {sim.length ? (
        <Banner tone="warn"><b>It may already be in the master.</b> {`These look like the same thing written differently: ${sim.map((i) => `${i.code} — ${i.name}`).join('; ')}. The same name exactly is refused.`}</Banner>
      ) : null}
    </Modal>
  );
}

/**
 * The makes an item comes in: one chip each, ✕ takes one off, and typing
 * adds one, offering the makes already in the master first so the same
 * make is not written two ways. An item with no make left is GENERAL.
 * A store indent for an item with more than one make asks which.
 */
export function EditMakes({ item, onClose, onSaved }) {
  const toast = useToast();
  const all = useApi('/masters/makes', []);
  const [list, setList] = useState(item.makes.length ? item.makes : ['GENERAL']);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const inp = useRef(null);
  // POLY CAB, Polycab and poly-cab are one make: compare letters and digits only (the server does too)
  const key = (m) => m.toLowerCase().replace(/[^a-z0-9]/g, '');
  const onItem = (m) => list.find((x) => key(x) === key(m));
  const t = q.replace(/\s+/g, ' ').trim();
  const k = key(t);
  const exact = k ? (all.data || []).find((m) => key(m.name) === k) : null;
  const here = k ? onItem(t) : null;
  const opts = useMemo(() => {
    if (!k || here) return [];
    const found = (all.data || []).filter((m) => key(m.name).includes(k) && !onItem(m.name))
      .sort((a, b) => (key(a.name) === k ? -1 : key(b.name) === k ? 1 : key(a.name).indexOf(k) - key(b.name).indexOf(k)))
      .slice(0, 6).map((m) => ({ name: m.name, old: true }));
    return exact ? found : [...found, { name: t, old: false }];
  }, [k, here, exact, all.data, list]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setAt(0), [k]);
  const add = (name) => {
    const n = name.replace(/\s+/g, ' ').trim();
    if (!/[A-Za-z0-9]/.test(n) || onItem(n)) { setQ(''); return; }
    // a real make takes the place of GENERAL
    setList((x) => [...x.filter((m) => !(m === 'GENERAL' && n !== 'GENERAL')), n]);
    setQ(''); inp.current?.focus();
  };
  const keys = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(a + 1, opts.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter' && opts[at]) { e.preventDefault(); add(opts[at].name); }
  };
  const drop = (m) => setList((x) => x.filter((y) => y !== m));
  const before = (item.makes.length ? item.makes : ['GENERAL']).map((m) => m.toLowerCase()).sort().join('|');
  const after = (list.length ? list : ['GENERAL']).map((m) => m.toLowerCase()).sort().join('|');
  const save = async () => {
    setBusy(true);
    try {
      const out = await api.put(`/items/${item.id}/makes`, { makes: list });
      toast(`${item.code}: ${out.makes.join(', ')}`, 'ok');
      onSaved(out);
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  return (
    <Modal title="Makes" sub={`${item.code} · ${item.name}`} onClose={onClose}
      footer={<>
        <span className="sp" />
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn kind="pri" disabled={busy || before === after} onClick={save}>Save makes</Btn>
      </>}>
      <div className="mk-box">
        <div className="mk-chips" aria-label="Makes of this item">
          {list.length ? list.map((m) => (
            <span key={m} className={`mk-chip${m === 'GENERAL' ? ' gen' : ''}`}>{m}
              <button type="button" aria-label={`Take ${m} off`} onClick={() => drop(m)}><Icon name="x" size={13} /></button>
            </span>)) : <span className="mk-none">No make — it will be GENERAL</span>}
        </div>
        <div className="mk-add">
          <Icon name="plus" size={16} />
          <input ref={inp} value={q} autoFocus placeholder="Add a make — type its name" aria-label="Add a make"
            role="combobox" aria-expanded={opts.length ? 'true' : 'false'} onChange={(e) => setQ(e.target.value)} onKeyDown={keys} />
        </div>
        {here ? <div className="mk-here">{`Already on this item as ${here}.`}</div> : opts.length ? (
          <div className="mk-offers" role="listbox">
            {opts.map((o, n) => (
              <button key={o.name} type="button" role="option" aria-selected={n === at ? 'true' : 'false'} className={`${o.old ? '' : 'new'}${n === at ? ' on' : ''}`}
                onMouseEnter={() => setAt(n)} onClick={() => add(o.name)}>
                {o.old ? o.name : <><Icon name="plus" size={14} />{`Add “${o.name}” as a new make`}</>}
                {o.old ? <small>{key(o.name) === k ? 'same make, in the master' : 'in the master'}</small> : null}
                {n === at ? <kbd>Enter</kbd> : null}
              </button>))}
          </div>
        ) : null}
        <p className="mk-note">{list.length > 1
          ? 'With more than one make, a store indent for this item asks which make.'
          : 'With one make, a store indent for this item takes it without asking.'} Taking a make off changes nothing already ordered or in stock.</p>
      </div>
    </Modal>
  );
}
