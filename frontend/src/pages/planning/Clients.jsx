import { useState } from 'react';
import { useApp, PageHead } from '../../App';
import { api, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Card, Field, Inp, Sel } from '../../components/proto';
import DataTable from '../../components/DataTable';

/**
 * Clients (design/prototype: SCR.Clients). Who gives us work orders, in
 * the branch picked at the top. A client's branch can be corrected from
 * its row (Change) until it has its first site; the server refuses it after.
 */
export default function Clients() {
  const { branches, branchId, board } = useApp();
  const toast = useToast();
  const r = useApi('/masters/clients', []);
  const [f, setF] = useState(null);
  const [moving, setMoving] = useState(null);   // the client whose branch is being changed
  const plan = canWrite('/masters/clients');
  const br = branchId || null;
  const brName = branches.find((b) => b.id === br)?.name;
  const sitesOf = (cid) => (board.sites || []).filter((s) => String(s.client?.id) === String(cid)).map((s) => s.name);

  const move = async (c, to) => {
    try { await api.patch(`/masters/clients/${c.id}`, { branchId: Number(to) }); toast(`${c.name} moved to ${branches.find((b) => b.id === Number(to))?.name}.`, 'ok'); setMoving(null); r.reload(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  const rows = (r.data || []).filter((c) => !br || c.branch_id === br).map((c) => {
    const names = sitesOf(c.id);
    return {
      n: c.name, who: [c.contact_name, c.contact_phone].filter(Boolean).join(', '), _b: c.branch_id, _bn: c.branch_name,
      _used: Number(c.site_count) > 0, p: names.join(', ') || (Number(c.site_count) ? `${c.site_count} site${Number(c.site_count) === 1 ? '' : 's'}` : 'No site yet'),
      g: c.gstin || '—', a: c.address || '—', _key: c.id, _c: c,
    };
  });

  return (
    <>
      <PageHead title="Clients" sub="The companies that give us work orders."
        actions={plan ? <Btn kind="pri" icon="plus" onClick={() => setF({ name: '', branch: String(br || branches[0]?.id || ''), gstin: '', contact: '', phone: '', address: '' })}>Add a client</Btn> : null} />
      <div className="page-body">
        {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the clients" /> : (
          <Card flush foot={`One client belongs to one branch${br ? ` (showing ${brName}; choose All branches at the top to see every client)` : ''}. The branch can be changed until the client has its first site.`}>
            <DataTable minw={760} rows={rows} cols={[
              { k: 'n', label: 'Client', sub: 'who' },
              { k: 'b', label: 'Branch', render: (x) => (moving === x._key
                ? <select className="inp tb-f" value={x._b} aria-label={`Branch of ${x.n}`} autoFocus
                  onChange={(e) => move(x._c, e.target.value)} onBlur={() => setMoving(null)}>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                : <span className="cell-act">{x._bn}{plan && !x._used && (
                  <button type="button" className="btn link" aria-label={`Change the branch of ${x.n}`} onClick={(e) => { e.stopPropagation(); setMoving(x._key); }}>Change</button>
                )}</span>) },
              { k: 'p', label: 'Sites' }, { k: 'g', label: 'GSTIN', kind: 'code' }, { k: 'a', label: 'Address' },
            ]} />
          </Card>
        )}
      </div>
      {f ? <ClientModal f={f} set={setF} branches={branches} onDone={() => r.reload()} /> : null}
    </>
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
