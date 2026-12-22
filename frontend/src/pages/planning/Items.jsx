import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, PageHead } from '../../App';
import { api, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Card, Banner, Field, Inp, Sel } from '../../components/proto';
import DataTable from '../../components/DataTable';
import Icon from '../../components/icons';

const SEES_RATE = ['Management', 'General Manager', 'Store', 'Procurement'];
const inr = (n) => `₹${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN')}`;

/**
 * The item master (design/prototype: SCR.Items): every item we stock and
 * buy, one code each. The whole master is one table that searches,
 * filters, sorts, groups and copies. Planning and the Store add items;
 * the store rate is shown only to the logins that see stock or purchase
 * values.
 */
export default function Items() {
  const { user } = useApp();
  const r = useApi('/items/all', []);
  const cats = useApi('/masters/categories', []);
  const [f, setF] = useState(null);
  const [mk, setMk] = useState(null);
  const money = SEES_RATE.includes(user.department);
  const can = canWrite('/items');
  const canMakes = canWrite('/items/1/makes');
  const byId = new Map((r.data || []).map((i) => [i.id, i]));
  const cols = [
    { k: 'c', label: 'Code', kind: 'code' }, { k: 'n', label: 'Item', sub: 'mk' }, { k: 'cat', label: 'Category' },
    { k: 'u', label: 'Unit' }, { k: 'ty', label: 'Type' }, { k: 'g', label: 'GST', al: 'r' }, { k: 'h', label: 'HSN' },
  ].concat(money ? [{ k: 'r', label: 'Store rate', al: 'r' }] : [])
    .concat(canMakes ? [{ k: 'ed', label: '', render: (x) => (
      <button type="button" className="mk-edit" title="Edit makes" aria-label={`Edit makes of ${x.c}`}
        onClick={(e) => { e.stopPropagation(); setMk(byId.get(x._key)); }}><Icon name="edit" size={15} />Makes</button>) }] : []);
  const rows = (r.data || []).map((i) => ({
    c: i.code, n: i.name, mk: i.makes.join(', '), cat: i.category?.name || '—', u: i.uom,
    ty: i.type === 'CONSUMABLE' ? 'Consumable' : 'Billable', g: `${Number(i.gstRate ?? 18)}%`, h: i.hsn || '—',
    r: inr(i.stdRate), _key: i.id,
  }));
  return (
    <>
      <PageHead back={{ to: '/', label: 'Home' }} title="Item master" sub="Every item we stock and buy." />
      <div className="page-body">
        {can
          ? <div><Btn kind="pri" icon="plus" onClick={() => setF(true)}>Add an item</Btn></div>
          : <Banner tone="info">Planning and the Store keep the item master. Ask them to add an item you need.</Banner>}
        {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the item master" /> : (
          <Card flush foot="One item, one code — the duplicate check lives here.">
            <DataTable cols={cols} rows={rows} minw={760} />
          </Card>
        )}
      </div>
      {mk ? <EditMakes item={mk} onClose={() => setMk(null)} onSaved={() => { setMk(null); r.reload(); }} /> : null}
      {f && cats.data ? <NewItem categories={cats.data} onClose={() => setF(null)} onSaved={() => { setF(null); r.reload(); }} /> : null}
    </>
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
