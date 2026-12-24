import { useState } from 'react';
import { useApp, PageHead } from '../../App';
import { api, withBranch, canWrite } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Field, Inp, Sel } from '../../components/proto';
import Icon from '../../components/icons';
import { CH, CH_MUTED } from '../../components/Charts';
import { personName } from '../../components/ListCard';

/**
 * Stores (Planning prototype, 25 Dec 2026): one card per branch warehouse,
 * with its branch, store keeper and how many items it holds. A card opens
 * the store in the middle of the screen, where Planning edits its name,
 * branch, location and store keeper. A store belongs to a branch, not to a
 * project: no client, no work order, no BOQ.
 */
export default function Stores() {
  const { branchId, branches, users, loadPlaces } = useApp();
  const r = useApi(withBranch('/sites/stores/list', branchId), [branchId]);
  const [f, setF] = useState(() => (new URLSearchParams(window.location.search).has('new') ? { name: '', branch: String(branchId || branches[0]?.id || ''), location: '', keeper: '' } : null));
  const [open, setOpen] = useState(null);
  const plan = canWrite('/sites/stores');
  const keepers = users.filter((u) => u.department === 'Store');
  const store = open ? (r.data || []).find((s) => s.id === open) : null;
  const done = () => { loadPlaces?.(); r.reload(); };
  return (
    <>
      <PageHead title="Stores" sub={r.data ? `${r.data.length} store${r.data.length === 1 ? '' : 's'} keeping ${r.data.reduce((a, x) => a + (x.stockLines || 0), 0).toLocaleString('en-IN')} items for ${new Set(r.data.flatMap((x) => (x.sites || []).map((y) => y.id))).size} sites` : ''}
        actions={plan ? <Btn kind="pri" icon="plus" onClick={() => setF({ name: '', branch: String(branchId || branches[0]?.id || ''), location: '', keeper: '' })}>New store</Btn> : null} />
      <div className="page-body">
        {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the stores" /> : !r.data.length
          ? <p style={{ color: 'var(--muted)' }}>No stores in this branch yet.</p> : (
            <div className="stc-grid">{r.data.map((s) => <StoreCard key={s.id} s={s} onOpen={() => setOpen(s.id)} />)}</div>
          )}
      </div>
      {store ? <StoreView s={store} branches={branches} keepers={keepers} canEdit={plan} onClose={() => setOpen(null)} onSaved={done} /> : null}
      {f ? <NewStore f={f} setF={setF} branches={branches} keepers={keepers} onSaved={done} /> : null}
    </>
  );
}

const initials = (n) => (n || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** A store's card: what it keeps, by category, the sites it serves and its keeper. */
function StoreCard({ s, onOpen }) {
  const cats = s.byCategory || [];
  const tot = cats.reduce((a, c) => a + c.n, 0) || 1;
  const top = cats.slice(0, 5);
  const rest = cats.slice(5).reduce((a, c) => a + c.n, 0);
  const parts = top.map((c, i) => ({ ...c, color: CH[i] })).concat(rest ? [{ name: 'Other', n: rest, color: CH_MUTED }] : []);
  const live = (s.sites || []).filter((x) => x.live).length;
  return (
    <div className="stc" role="button" tabIndex={0} onClick={onOpen} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
      <div className="stc-h"><span className="stc-i"><Icon name="warehouse" size={20} /></span>
        <div><b>{s.name}</b><small>{s.location || s.branch?.name || ''}</small></div>
        <span className="stc-ed" aria-hidden="true"><Icon name="edit" size={15} /></span></div>
      <div className="stc-st">
        <div><b>{(s.stockLines || 0).toLocaleString('en-IN')}</b><small>items kept</small></div>
        <div><b>{live}</b><small>live sites served</small></div>
        <div><b>{s.prnsToSend || 0}</b><small>PRNs to send</small></div>
      </div>
      <div className="stc-sec"><span>Stock by category</span>
        {cats.length ? <>
          <div className="stc-bar">{parts.map((p) => <i key={p.name} style={{ flex: p.n, background: p.color }} title={`${p.name}: ${Math.round((p.n / tot) * 100)}%`} />)}</div>
          <div className="stc-leg">{parts.map((p) => <span key={p.name}><i style={{ background: p.color }} />{`${p.name} ${Math.round((p.n / tot) * 100)}%`}</span>)}</div>
        </> : <small className="muted">Nothing in stock yet.</small>}
      </div>
      <div className="stc-sec"><span>Sites it serves</span>
        {(s.sites || []).length ? <div className="stc-chips">{s.sites.map((x) => <span key={x.id} className={x.live ? 'live' : ''}><i />{x.name}</span>)}</div>
          : <small className="muted">No site yet.</small>}
      </div>
      <div className="stc-kp"><span className="stc-av">{s.keeper ? initials(personName(s.keeper)) : '—'}</span>
        <div title={s.keeper?.name || ''}><b>{s.keeper ? personName(s.keeper) : 'No store keeper yet'}</b><small>Storekeeper</small></div></div>
    </div>
  );
}

/** One store, in the middle of the screen: details, and Edit details for Planning. */
function StoreView({ s, branches, keepers, canEdit, onClose, onSaved }) {
  const toast = useToast();
  const [ed, setEd] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (o) => setEd((x) => ({ ...x, ...o }));
  const held = Number(s.stockLines) > 0;
  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/sites/stores/${s.id}`, {
        name: ed.name.trim(), ...(held ? {} : { branchId: Number(ed.branch) }),
        keeperUserId: ed.keeper ? Number(ed.keeper) : null, location: ed.location.trim(),
      });
      toast(`${ed.name.trim()} saved.`, 'ok'); setEd(null); onSaved();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  return (
    <Modal title={ed ? `Edit ${s.name}` : s.name} sub={ed ? (held ? 'The branch stays, because the store holds stock.' : '') : `${s.code} · ${s.branch?.name || ''}`} onClose={onClose}
      footer={ed ? <><span className="sp" /><Btn onClick={() => setEd(null)}>Cancel</Btn>
        <Btn kind="pri" disabled={busy || ed.name.trim().length < 3} onClick={save}>Save changes</Btn></>
        : canEdit ? <><span className="sp" /><Btn kind="sec" icon="edit" onClick={() => setEd({ name: s.name, branch: String(s.branch?.id || ''), keeper: s.keeper ? String(s.keeper.id) : '', location: s.location || '' })}>Edit details</Btn></> : null}>
      {ed ? (
        <div className="rv-form">
          <div className="full"><Field label="Store name"><Inp value={ed.name} onChange={(v) => set({ name: v })} /></Field></div>
          <Field label="Branch">{held ? <Inp value={s.branch?.name || ''} onChange={() => {}} /> : <Sel value={ed.branch} onChange={(v) => set({ branch: v })} options={branches.map((b) => [String(b.id), b.name])} />}</Field>
          <Field label="Store keeper"><Sel blank="Not set" value={ed.keeper} onChange={(v) => set({ keeper: v })} options={keepers.map((u) => [String(u.id), u.name])} /></Field>
          <div className="full"><Field label="Location"><Inp value={ed.location} onChange={(v) => set({ location: v })} /></Field></div>
        </div>
      ) : (
        <div className="rv"><div className="rv-grid">
          <div><small>Code</small><b className="code">{s.code}</b></div>
          <div><small>Branch</small><b>{s.branch?.name || '—'}</b></div>
          <div><small>Store keeper</small><b>{s.keeper ? s.keeper.name : 'Not set'}</b></div>
          <div><small>Items held</small><b>{held ? Number(s.stockLines).toLocaleString('en-IN') : 'Empty'}</b></div>
          <div style={{ gridColumn: '1 / -1' }}><small>Location</small><b>{s.location || '—'}</b></div>
        </div></div>
      )}
    </Modal>
  );
}

/** A new branch warehouse. */
function NewStore({ f, setF, branches, keepers, onSaved }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const set = (o) => setF({ ...f, ...o });
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/sites/stores', {
        name: f.name.trim(), branchId: Number(f.branch), location: f.location || undefined,
        keeperUserId: f.keeper ? Number(f.keeper) : undefined,
      });
      toast(`${f.name.trim()} added.`, 'ok');
      setF(null); onSaved();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  return (
    <Modal title="New store" onClose={() => setF(null)}
      footer={<><span className="sp" /><Btn onClick={() => setF(null)}>Cancel</Btn>
        <Btn kind="pri" disabled={busy || f.name.trim().length < 3 || !f.branch} onClick={save}>Add the store</Btn></>}>
      <div className="rv-form">
        <div className="full"><Field label="Store name"><Inp value={f.name} onChange={(v) => set({ name: v })} placeholder="e.g. Central Store, Pune" /></Field></div>
        <Field label="Branch"><Sel value={f.branch} onChange={(v) => set({ branch: v })} options={branches.map((b) => [String(b.id), b.name])} /></Field>
        <Field label="Store keeper"><Sel blank="Not yet" value={f.keeper} onChange={(v) => set({ keeper: v })} options={keepers.map((u) => [String(u.id), u.name])} /></Field>
        <div className="full"><Field label="Location"><Inp value={f.location} onChange={(v) => set({ location: v })} /></Field></div>
      </div>
    </Modal>
  );
}
