import { useEffect, useState } from 'react';
import { useApp, PageHead } from '../../App';
import { api, canWrite, money as inr } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Card, Banner, Field, Inp, Sel } from '../../components/proto';
import DataTable from '../../components/DataTable';

const SEES_RATE = ['Management', 'General Manager', 'Store', 'Procurement'];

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
  const money = SEES_RATE.includes(user.department);
  const can = canWrite('/items');
  // HSN is shown once the master carries it; a column of dashes says nothing
  const anyHsn = (r.data || []).some((i) => i.hsn);
  const cols = [
    { k: 'c', label: 'Code', kind: 'code', nw: true }, { k: 'n', label: 'Item', sub: 'mk' }, { k: 'cat', label: 'Category' },
    { k: 'u', label: 'Unit' }, { k: 'ty', label: 'Type' }, { k: 'g', label: 'GST', al: 'r' },
  ].concat(anyHsn ? [{ k: 'h', label: 'HSN', kind: 'code' }] : [], money ? [{ k: 'r', label: 'Store rate', al: 'r', nw: true }] : []);
  const rows = (r.data || []).map((i) => ({
    c: i.code, n: i.name, mk: i.makes.join(', '), cat: i.category?.name || '—', u: i.uom,
    ty: i.type === 'CONSUMABLE' ? 'Consumable' : 'Billable', g: `${Number(i.gstRate ?? 18)}%`, h: i.hsn || '—',
    r: inr(i.stdRate), _key: i.id,
  }));
  return (
    <>
      <PageHead title="Item master" sub="Every item we stock and buy." />
      <div className="page-body">
        {can
          ? <div><Btn kind="pri" icon="plus" onClick={() => setF(true)}>Add an item</Btn></div>
          : <Banner tone="info">Planning and the Store keep the item master. Ask them to add an item you need.</Banner>}
        {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the item master" /> : (
          <Card flush foot="One item, one code. A name already in the master is refused when an item is added.">
            <DataTable cols={cols} rows={rows} minw={760} />
          </Card>
        )}
      </div>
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
        <Field label="Makes" hint="Separate with commas"><Inp value={f.makes} onChange={(v) => set({ makes: v })} placeholder="e.g. Hex, Comet" /></Field>
        {money ? <Field label="Store rate (₹)"><Inp num value={f.rate} onChange={(v) => set({ rate: v.replace(/[^\d.]/g, '') })} /></Field> : null}
      </div>
      {sim.length ? (
        <Banner tone="warn"><b>It may already be in the master.</b> {`These look like the same thing written differently: ${sim.map((i) => `${i.code} — ${i.name}`).join('; ')}. The same name exactly is refused.`}</Banner>
      ) : null}
    </Modal>
  );
}
