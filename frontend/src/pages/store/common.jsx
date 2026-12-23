import { useState } from 'react';
import { useApp } from '../../App';
import { api } from '../../api';
import { useApi, Modal, useToast } from '../../components/ui';
import { Btn, Field, Inp, Sel, Area, Tag, Avatar } from '../../components/proto';
import { PhotoPick, PhotoStrip } from '../../components/Photos';
import { num, D } from '../../lib/fmt';

/** Shared by the store's screens (design/prototype: screens-store.js). */
export const LOSS = { DAMAGED: 'Damaged', MISSING: 'Missing', EXTRA: 'Found extra' };
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const q = (v, uom) => `${num(v)}${uom ? ` ${uom}` : ''}`;
export const itemsText = (ls) => ls.slice(0, 2).join(', ') + (ls.length > 2 ? ` + ${ls.length - 2} more` : '');
export const ageText = (d) => {
  if (!d) return '';
  const n = Math.round((Date.now() - new Date(`${d}T00:00:00`).getTime()) / 864e5);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
};
export const daysSince = (d) => (d ? Math.max(0, Math.round((Date.now() - new Date(`${d}T00:00:00`).getTime()) / 864e5)) : 0);
export const clean = (v) => String(v).replace(/[^0-9.]/g, '');
export const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

/** The store this screen works on, as a query string. */
export function useStoreQs() {
  const { storeId, branchId } = useApp();
  return storeId ? `storeId=${storeId}` : branchId ? `branchId=${branchId}` : '';
}

/** Report damaged or missing stock (design/prototype: SCR.MarkLoss). */
export function MarkLoss({ item, onClose, onSaved }) {
  const toast = useToast();
  const { storeId } = useApp();
  const qs = useStoreQs();
  const st = useApi(`/storeops/stock?${qs}`, [qs]);
  const [f, setF] = useState({ item: item ? String(item) : '', kind: 'DAMAGED', qty: '', photos: [], note: '' });
  const [busy, setBusy] = useState(false);
  const set = (o) => setF({ ...f, ...o });
  const rows = (st.data?.rows || []).filter((r) => r.on > 0.0005);
  const row = rows.find((r) => String(r.itemId) === f.item);
  const room = row ? Math.max(0, r3(row.on - row.rev)) : 0;
  const n = Number(f.qty) || 0;
  const why = !f.item ? 'Pick the item' : !(n > 0) ? 'Type how much' : n > room + 0.0005 ? `Only ${q(room, row?.uom)} can be reported`
    : f.kind === 'DAMAGED' && !f.photos.length ? 'Add a photo of the damage' : '';
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post('/storeops/losses', { storeId: storeId || st.data?.store?.id, source: 'DIRECT',
        lines: [{ itemId: Number(f.item), kind: f.kind, qty: n, note: f.note.trim() || undefined, photos: f.photos.map(({ name, type, src }) => ({ name, type, src })) }] });
      toast(`${r.docNo} sent to Procurement. ${q(n, row?.uom)} is under review until Management approves it.`, 'ok');
      onSaved?.(r); onClose();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <Modal wide title="Report damaged or missing stock" sub="Nothing comes off the books until Procurement has checked it and Management has approved it" onClose={onClose}
      footer={<>{why ? <small className="muted">{why}</small> : null}<span className="sp" /><Btn onClick={onClose}>Cancel</Btn><Btn kind="pri" disabled={!!why || busy} onClick={save}>Send for approval</Btn></>}>
      <div className="form">
        <Field label="Item"><Sel blank="Pick the item" value={f.item} onChange={(v) => set({ item: v })} options={rows.map((r) => [String(r.itemId), `${r.name} · ${q(r.on, r.uom)}`])} /></Field>
        <Field label="What happened"><Sel value={f.kind} onChange={(v) => set({ kind: v })} options={[['DAMAGED', 'Damaged'], ['MISSING', 'Missing']]} /></Field>
        <Field label={`How much${row ? ` · in ${row.uom}` : ''}`} hint={row ? `${q(room, row.uom)} on the shelf and not already under review` : ''}><Inp num value={f.qty} onChange={(v) => set({ qty: clean(v) })} /></Field>
      </div>
      {f.kind === 'DAMAGED'
        ? <div className="ph-field"><span className="lbl">Photo of the damage<b className="req">Required</b></span><PhotoPick value={f.photos} onChange={(v) => set({ photos: v })} /></div>
        : <p className="muted" style={{ margin: '0 0 12px' }}>Missing needs no photo — say where it was looked for.</p>}
      <Field label="Note"><Area value={f.note} onChange={(v) => set({ note: v })} /></Field>
    </Modal>
  );
}

/** The lines of a note, with their photos (design/prototype: SCR.LossLines). */
export function LossLines({ doc }) {
  return (
    <div className="loss-lines">
      {doc.lines.map((l) => (
        <div key={l.id} className={`loss-line ${l.kind.toLowerCase()}`}>
          <div className="ll-top"><Avatar code={l.code} size={38} /><span className="t"><b>{l.name}</b><small>{l.code}{l.prn ? ` · set aside for ${l.prn}` : ''}</small></span>
            <Tag tone={l.kind === 'DAMAGED' ? 'stopped' : l.kind === 'MISSING' ? 'attention' : 'done'}>{`${LOSS[l.kind]} · ${q(l.qty, l.uom)}`}</Tag></div>
          {l.note ? <p className="ll-note">“{l.note}”</p> : null}
          {(l.photos || []).length ? <PhotoStrip list={l.photos} title={doc.docNo} /> : l.kind === 'DAMAGED' ? <small className="muted">No photo</small> : null}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ challans and their papers */
/** A small download menu (design/prototype: SCR.DocMenu). items: [label, fn][] */
export function DocMenu({ label = 'Documents', kind = 'sm', icon = 'down', items }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="dl-wrap">
      <Btn kind={kind} icon={icon} onClick={(e) => { e?.stopPropagation?.(); setOpen(!open); }}>{label}</Btn>
      {open ? (
        <div className="dl-menu" role="menu">
          {items.map((it) => <button key={it[0]} type="button" role="menuitem" onClick={(e) => { e.stopPropagation(); setOpen(false); it[1](); }}>{it[0]}</button>)}
        </div>
      ) : null}
    </span>
  );
}

/** A challan's slip, status report and acknowledgement slips, fetched when asked for. */
export function useDcPapers(id) {
  const toast = useToast();
  const [c, setC] = useState(null);
  const load = async () => c || api.get(`/challans/${id}`).then((x) => { setC(x); return x; });
  const save = async (name, make) => {
    try {
      const { saveFile } = await import('../../lib/reportFiles');
      const docs = await import('../../lib/docFiles');
      const x = await load();
      const r = await saveFile(`${name(x).replace(/[\\/:*?"<>|]/g, '-')}.pdf`, make(docs, x));
      if (r === 'saved') toast(`${name(x)} downloaded.`, 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  /** The papers there are; `acks` when the challan is already at hand. */
  const items = (acks = c?.acks || []) => [['Delivery challan · driver’s copy', () => save((x) => `Delivery challan ${x.doc_no}`, (m, x) => m.dcSlipPdf(x))],
    ['Delivery status · what was received', () => save((x) => `DC status ${x.doc_no}`, (m, x) => m.dcStatusPdf(x))],
    ...acks.map((a, i) => [`Site receipt ${i + 1}${a.ack_date ? ` · ${D(a.ack_date)}` : ''}`, () => save((x) => `Challan acknowledgement ${x.doc_no}-A${i + 1}`, (m, x) => m.dcAckPdf(x, i))])];
  return { items, warm: () => { if (!c) load().catch(() => {}); } };
}

export function DcPapers({ id, label = 'Papers', kind }) {
  const { items, warm } = useDcPapers(id);
  return <span onMouseEnter={warm} onPointerDown={warm}><DocMenu label={label} kind={kind} items={items()} /></span>;
}
