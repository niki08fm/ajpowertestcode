import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { api, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Field, Inp, Sel } from '../../components/proto';
import { useListFilter, ListCard, HeadSearch } from '../../components/ListCard';

/**
 * Clients (Planning prototype, 25 Dec 2026): one list with a search in the
 * head and one Filter-and-sort. A row opens the client in the middle of the
 * screen, where Planning edits its details. The branch can change only
 * until the client has its first site; the server refuses it after.
 */
export default function Clients() {
  const { branches, branchId, board } = useApp();
  const r = useApi('/masters/clients', []);
  const [f, setF] = useState(() => (new URLSearchParams(window.location.search).has('new') ? { name: '', branch: String(branchId || branches[0]?.id || ''), gstin: '', contact: '', phone: '', address: '' } : null));
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const plan = canWrite('/masters/clients');
  const br = branchId || null;
  const sitesOf = (cid) => (board.sites || []).filter((s) => String(s.client?.id) === String(cid));
  const rows = useMemo(() => (r.data || []).filter((c) => !br || c.branch_id === br), [r.data, br]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const { list, bar } = useListFilter(rows, [
    { id: 'br', label: 'Branch', get: (c) => c.branch_name },
    { id: 'has', label: 'Sites', get: (c) => (Number(c.site_count) ? 'With sites' : 'No site yet'), opts: ['With sites', 'No site yet'] },
    { id: 'gst', label: 'GSTIN', get: (c) => (c.gstin ? 'Has GSTIN' : 'No GSTIN yet'), opts: ['Has GSTIN', 'No GSTIN yet'] },
  ], [
    ['name', 'Name A to Z', (a, b) => a.name.localeCompare(b.name)],
    ['sites', 'Most sites first', (a, b) => Number(b.site_count) - Number(a.site_count)],
    ['live', 'Most live sites first', (a, b) => Number(b.active_site_count) - Number(a.active_site_count)],
  ], words.length ? (c) => { const h = `${c.name} ${c.gstin || ''} ${c.contact_name || ''} ${c.contact_phone || ''} ${c.address || ''}`.toLowerCase(); return words.every((w) => h.includes(w)); } : null);
  const client = open ? (r.data || []).find((c) => c.id === open) : null;
  return (
    <>
      <PageHead title="Clients" sub={r.data ? `${rows.length} client${rows.length === 1 ? '' : 's'}` : ''}
        actions={<>
          <HeadSearch value={q} onChange={setQ} placeholder="Search client, GSTIN or contact…" />
          {plan ? <Btn kind="pri" icon="plus" onClick={() => setF({ name: '', branch: String(br || branches[0]?.id || ''), gstin: '', contact: '', phone: '', address: '' })}>Add a client</Btn> : null}
        </>} />
      <div className="page-body">
        {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the clients" /> : (
          <ListCard bar={bar} list={list} head={[{ label: 'Client', w: '34%' }, { label: 'GSTIN', w: '18%' }, { label: 'Who to speak to', w: '20%' }, { label: 'Branch', w: '16%' }, { label: 'Sites', r: 1, w: '12%' }]}
            row={(c) => (
              <tr key={c.id} className="go" tabIndex={0} onClick={() => setOpen(c.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(c.id)}>
                <td><span className="nm">{c.name}</span>{c.address ? <span className="sub">{c.address}</span> : null}</td>
                <td>{c.gstin ? <span className="code">{c.gstin}</span> : <span className="sub">—</span>}</td>
                <td>{c.contact_name || '—'}{c.contact_phone ? <span className="sub">{c.contact_phone}</span> : null}</td>
                <td>{c.branch_name}</td>
                <td className="r">{Number(c.site_count)}{Number(c.active_site_count) ? <span className="sub">{`${c.active_site_count} live`}</span> : null}</td>
              </tr>)} />
        )}
      </div>
      {client ? <ClientView c={client} sites={sitesOf(client.id)} branches={branches} canEdit={plan} onClose={() => setOpen(null)} onSaved={() => r.reload()} /> : null}
      {f ? <ClientModal f={f} set={setF} branches={branches} onDone={() => r.reload()} /> : null}
    </>
  );
}

/** One client, in the middle of the screen: details, its sites, and Edit details for Planning. */
function ClientView({ c, sites, branches, canEdit, onClose, onSaved }) {
  const toast = useToast();
  const nav = useNavigate();
  const [ed, setEd] = useState(null);
  const [busy, setBusy] = useState(false);
  const used = Number(c.site_count) > 0;
  const set = (o) => setEd((x) => ({ ...x, ...o }));
  const gstOk = !ed || !ed.gstin || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(ed.gstin);
  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/masters/clients/${c.id}`, {
        name: ed.name.trim(), ...(used ? {} : { branchId: Number(ed.branch) }), gstin: ed.gstin, contactName: ed.contact.trim(),
        contactPhone: ed.phone.trim(), address: ed.address.trim(),
      });
      toast(`${ed.name.trim()} saved.`, 'ok'); setEd(null); onSaved();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  return (
    <Modal title={ed ? `Edit ${c.name}` : c.name} sub={ed ? (used ? 'The branch stays, because the client has sites.' : '') : `${c.branch_name} · ${c.gstin || 'no GSTIN yet'}`} onClose={onClose}
      footer={ed ? <><span className="sp" /><Btn onClick={() => setEd(null)}>Cancel</Btn>
        <Btn kind="pri" disabled={busy || ed.name.trim().length < 2 || !gstOk} onClick={save}>Save changes</Btn></>
        : canEdit ? <><span className="sp" /><Btn kind="sec" icon="edit" onClick={() => setEd({ name: c.name, branch: String(c.branch_id), gstin: c.gstin || '', contact: c.contact_name || '', phone: c.contact_phone || '', address: c.address || '' })}>Edit details</Btn></> : null}>
      {ed ? (
        <div className="rv-form">
          <div className="full"><Field label="Client name"><Inp value={ed.name} onChange={(v) => set({ name: v })} /></Field></div>
          <Field label="Branch">{used ? <Inp value={c.branch_name} onChange={() => {}} /> : <Sel value={ed.branch} onChange={(v) => set({ branch: v })} options={branches.map((b) => [String(b.id), b.name])} />}</Field>
          <Field label="GSTIN" hint={gstOk ? '' : '15 characters, like 36AABCA1234M1Z5'}><Inp value={ed.gstin} onChange={(v) => set({ gstin: v.toUpperCase().replace(/\s/g, '').slice(0, 15) })} /></Field>
          <Field label="Who to speak to"><Inp value={ed.contact} onChange={(v) => set({ contact: v })} /></Field>
          <Field label="Their number"><Inp value={ed.phone} onChange={(v) => set({ phone: v })} /></Field>
          <div className="full"><Field label="Address"><Inp value={ed.address} onChange={(v) => set({ address: v })} /></Field></div>
        </div>
      ) : (
        <div className="rv">
          <div className="rv-grid">
            <div><small>Branch</small><b>{c.branch_name}</b></div>
            <div><small>GSTIN</small><b className="code">{c.gstin || '—'}</b></div>
            <div><small>Who to speak to</small><b>{c.contact_name || '—'}</b></div>
            <div><small>Their number</small><b>{c.contact_phone || '—'}</b></div>
            <div style={{ gridColumn: '1 / -1' }}><small>Address</small><b>{c.address || '—'}</b></div>
          </div>
          <div className="rv-sec"><b>{`Sites (${sites.length || Number(c.site_count)})`}</b>
            {sites.length ? <div className="rv-mk">{sites.map((s) => (
              <div key={s.id} style={{ cursor: 'pointer' }} onClick={() => { onClose(); nav(`/sites/${s.id}`); }}>
                <span>{s.name}</span><span className="sp" /><span className="sub" style={{ color: 'var(--muted)', fontSize: 13 }}>{s.workOrder?.clientWoNo || s.workOrder?.docNo || ''}</span></div>))}</div>
              : <p style={{ color: 'var(--muted)', margin: 0 }}>No site yet.</p>}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Add a client: one branch; a duplicate name is refused by the server. */
export function ClientModal({ f, set, branches, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const up = (o) => set({ ...f, ...o });
  const save = async () => {
    setBusy(true);
    try {
      const out = await api.post('/masters/clients', {
        name: f.name.trim(), branchId: Number(f.branch), gstin: f.gstin || undefined,
        contactName: f.contact || undefined, contactPhone: f.phone || undefined, address: f.address || undefined,
      });
      toast(`${f.name.trim()} added.`, 'ok');
      set(null); onDone?.(out);
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  return (
    <Modal title="Add a client" sub="One client belongs to one branch. A duplicate name is refused." onClose={() => set(null)}
      footer={<>
        <span className="sp" />
        <Btn onClick={() => set(null)}>Cancel</Btn>
        <Btn kind="pri" disabled={busy || f.name.trim().length < 2} onClick={save}>Add client</Btn>
      </>}>
      <div className="form">
        <Field label="Client name"><Inp value={f.name} onChange={(v) => up({ name: v })} /></Field>
        <Field label="Branch"><Sel value={f.branch} onChange={(v) => up({ branch: v })} options={branches.map((b) => [String(b.id), b.name])} /></Field>
        <Field label="GSTIN"><Inp value={f.gstin} onChange={(v) => up({ gstin: v.toUpperCase() })} /></Field>
        <Field label="Who to speak to"><Inp value={f.contact} onChange={(v) => up({ contact: v })} /></Field>
        <Field label="Their number"><Inp value={f.phone} onChange={(v) => up({ phone: v })} /></Field>
        <Field label="Address"><Inp value={f.address} onChange={(v) => up({ address: v })} /></Field>
      </div>
    </Modal>
  );
}
