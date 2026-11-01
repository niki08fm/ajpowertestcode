import { useState } from 'react';
import { useApp, PageHead } from '../../App';
import { api, withBranch, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Card, Field, Inp, Sel } from '../../components/proto';
import DataTable from '../../components/DataTable';

/**
 * Stores (design/prototype: SCR.Stores): the branch warehouses, who keeps
 * each one and how many items it holds. A store belongs to a branch, not
 * to a project: no client, no work order, no BOQ.
 */
export default function Stores() {
  const { branchId, branches, users, loadPlaces } = useApp();
  const toast = useToast();
  const r = useApi(withBranch('/sites/stores/list', branchId), [branchId]);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const plan = canWrite('/sites/stores');
  const set = (o) => setF({ ...f, ...o });
  const keepers = users.filter((u) => u.department === 'Store');

  const save = async () => {
    setBusy(true);
    try {
      await api.post('/sites/stores', {
        name: f.name.trim(), branchId: Number(f.branch), location: f.location || undefined,
        keeperUserId: f.keeper ? Number(f.keeper) : undefined,
      });
      toast(`${f.name.trim()} added.`, 'ok');
      loadPlaces?.(); setF(null); r.reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  const rows = (r.data || []).map((s) => ({
    n: s.name, l: s.location || '', b: s.branch?.name || '—',
    k: s.keeper ? s.keeper.name : 'No keeper yet', kTone: s.keeper ? '' : 'warn',
    st: s.stockLines ? `${s.stockLines} item lines` : 'empty', _key: s.id,
  }));

  return (
    <>
      <PageHead back={{ to: '/', label: 'Home' }} title="Stores" sub="The central store and the site stores." />
      <div className="page-body">
        {plan ? <div><Btn kind="pri" icon="plus" onClick={() => setF({ name: '', branch: String(branchId || branches[0]?.id || ''), location: '', keeper: '' })}>New store</Btn></div> : null}
        {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the stores" /> : (
          <Card flush foot="Branch warehouses. Material lands here against a purchase order and moves out on a challan.">
            <DataTable rows={rows} empty="No stores in this branch yet." cols={[
              { k: 'n', label: 'Store', sub: 'l' }, { k: 'b', label: 'Branch' }, { k: 'k', label: 'Storekeeper' }, { k: 'st', label: 'Stock', al: 'r' }]} />
          </Card>
        )}
      </div>
      {f ? (
        <Modal title="New store" sub="A branch warehouse — no client, no work order" onClose={() => setF(null)}
          footer={<>
            <span className="sp" />
            <Btn onClick={() => setF(null)}>Cancel</Btn>
            <Btn kind="pri" disabled={busy || f.name.trim().length < 3 || !f.branch} onClick={save}>Add the store</Btn>
          </>}>
          <div className="form">
            <Field label="Store name"><Inp value={f.name} onChange={(v) => set({ name: v })} placeholder="e.g. Central Store — Pune" /></Field>
            <Field label="Branch"><Sel value={f.branch} onChange={(v) => set({ branch: v })} options={branches.map((b) => [String(b.id), b.name])} /></Field>
            <Field label="Location"><Inp value={f.location} onChange={(v) => set({ location: v })} /></Field>
            <Field label="Storekeeper"><Sel blank="Not yet" value={f.keeper} onChange={(v) => set({ keeper: v })} options={keepers.map((u) => [String(u.id), u.name])} /></Field>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
