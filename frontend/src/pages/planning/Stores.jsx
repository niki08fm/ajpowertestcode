import { useState } from 'react';
import { useApp, PageHead } from '../../App';
import { api, withBranch, canWrite } from '../../api';
import {
  useApi, Empty, Loading, ErrorNote, Modal, Field, useToast,
} from '../../components/ui';

/**
 * A store belongs to a branch, not to a project. No client, no work
 * order, no BOQ — which is exactly why it is not on the sites screen.
 */
export default function Stores() {
  const { branchId, branches, users, loadPlaces, allSites } = useApp();
  const toast = useToast();
  const { data, error, loading, reload } = useApi(
    withBranch('/sites/stores/list', branchId), [branchId]);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', keeperUserId: '', location: '', branchId: '' });
  // on every branch a new store still belongs to exactly one
  const target = branchId || (f.branchId ? Number(f.branchId) : null);

  const save = async () => {
    try {
      if (!target) { toast('Pick the branch this store belongs to', 'bad'); return; }
      await api.post('/sites/stores', {
        name: f.name.trim(), branchId: target,
        keeperUserId: f.keeperUserId ? Number(f.keeperUserId) : undefined,
        location: f.location || undefined,
      });
      toast('Store created', 'ok');
      loadPlaces?.();
      setOpen(false); setF({ name: '', keeperUserId: '', location: '', branchId: '' }); reload();
    } catch (e) { toast(e.message, 'bad'); }
  };

  return (
    <>
      <PageHead title="Stores" sub="Branch warehouses. Material lands here against a purchase order and moves out on a challan."
        actions={canWrite('/sites/stores') && <button className="btn pri" onClick={() => setOpen(true)}>New store</button>} />
      <div className="page-body">
        {error && <ErrorNote error={error} onRetry={reload} />}
        {loading && !data ? <Loading /> : (
          <div className="cards">
            {(data || []).map((s) => {
              const serves = (allSites || []).filter((x) => x.branch.id === s.branch.id).length;
              return (
                <div key={s.id} className="scard">
                  <div className="r1">
                    <span><b>{s.name}</b><span className="code" style={{ fontSize: 11, color: 'var(--muted)' }}>{s.code}</span></span>
                    <span className="pill-b">{s.branch.name}</span>
                  </div>
                  <div className="kv">
                    <span>Store keeper</span>
                    <span style={s.keeper ? undefined : { color: 'var(--st-attn)' }}>{s.keeper?.name || 'Not assigned'}</span>
                    <span>Location</span><span>{s.location || 'not recorded'}</span>
                    <span>Serves</span><span>{serves} site{serves === 1 ? '' : 's'} in {s.branch.name}</span>
                  </div>
                </div>
              );
            })}
            {!(data || []).length && (
              <Empty title="No stores in this branch yet">
                Most branches need one. A site can also receive directly if you prefer.
              </Empty>
            )}
          </div>
        )}
        <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
          A store belongs to a branch, not to a project: no client, no work order, no BOQ. That is why it
          is not on the Sites screen.
        </div>
      </div>

      {open && (
        <Modal title="New store" sub="A branch warehouse — no client, no work order" onClose={() => setOpen(false)}
          footer={<>
            <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn pri" onClick={save}>Create store</button>
          </>}>
          {!branchId && (
            <Field label="Branch" hint="You are viewing every branch, so say which one this store is in.">
              <select className="inp" value={f.branchId}
                onChange={(e) => setF((x) => ({ ...x, branchId: e.target.value }))}>
                <option value="">— choose the branch —</option>
                {(branches || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Store name">
            <input className="inp" autoFocus value={f.name} placeholder="e.g. Central Store — Hyderabad"
              onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Storekeeper">
            <select className="inp" value={f.keeperUserId} onChange={(e) => setF({ ...f, keeperUserId: e.target.value })}>
              <option value="">— not assigned —</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name} — {u.department}</option>)}
            </select>
          </Field>
          <Field label="Location" hint="Appears on challans.">
            <input className="inp" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
          </Field>
        </Modal>
      )}
    </>
  );
}
