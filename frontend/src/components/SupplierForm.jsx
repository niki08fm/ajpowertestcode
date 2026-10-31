import { useState } from 'react';
import { api } from '../api';
import { useApi, Loading, Banner, Field, Modal, useToast } from '../components/ui';

/**
 * Adding or changing a supplier: the same duplicate guard as the item
 * master — one company with two ledgers is how you stop knowing what you
 * owe whom. Opened from Procurement's Suppliers.
 */
export function SupplierForm({ id, makes, onClose, onDone }) {
  const toast = useToast();
  const { data, loading } = useApi(id ? `/suppliers/${id}` : null, [id]);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);

  const form = f || (data ? {
    name: data.name, gstin: data.gstin || '', address: data.address || '',
    contactName: data.contact_name || '', contactPhone: data.contact_phone || '',
    email: data.email || '', termsDays: String(data.terms_days),
    makes: (data.makeList || []).map((m) => m.id),
  } : {
    name: '', gstin: '', address: '', contactName: '', contactPhone: '',
    email: '', termsDays: '30', makes: [],
  });

  const set = (k) => (e) => setF({ ...form, [k]: e.target.value });

  const save = async () => {
    if (form.name.trim().length < 2) return toast('Give the supplier a name', 'bad');
    if (form.gstin && form.gstin.length !== 15) return toast('A GSTIN is 15 characters', 'bad');
    setBusy(true);
    try {
      const body = {
        name: form.name.trim(),
        gstin: form.gstin || undefined,
        address: form.address || undefined,
        contactName: form.contactName || undefined,
        contactPhone: form.contactPhone || undefined,
        email: form.email || undefined,
        termsDays: Number(form.termsDays) || 30,
        makes: form.makes,
      };
      if (id) await api.patch(`/suppliers/${id}`, body);
      else await api.post('/suppliers', body);
      onDone();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
    return undefined;
  };

  if (id && loading) return <Modal title="Supplier" onClose={onClose}><Loading /></Modal>;

  return (
    <Modal wide title={id ? `Edit ${data.code}` : 'Add a supplier'}
      onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn pri" disabled={busy} onClick={save}>
          {id ? 'Save' : 'Add'}
        </button>
      </>}>
      {!id && (
        <Banner kind="info" icon="◆">
          Checked against every supplier already on the list, ignoring case and punctuation — so the
          same company cannot end up with two ledgers.
        </Banner>
      )}
      <Field label="Name">
        <input className="inp" value={form.name} onChange={set('name')}
          placeholder="e.g. Polycab Distributors" />
      </Field>
      <div className="row2">
        <Field label="GSTIN"><input className="inp mono" value={form.gstin} onChange={set('gstin')}
          maxLength={15} placeholder="15 characters" /></Field>
        <Field label="Payment terms" hint="Days. Shown on the order.">
          <input className="inp" type="number" min="0" value={form.termsDays}
            onChange={set('termsDays')} /></Field>
      </div>
      <div className="row2">
        <Field label="Contact"><input className="inp" value={form.contactName}
          onChange={set('contactName')} /></Field>
        <Field label="Phone"><input className="inp" value={form.contactPhone}
          onChange={set('contactPhone')} /></Field>
      </div>
      <Field label="Email"><input className="inp" value={form.email} onChange={set('email')} /></Field>
      <Field label="Address">
        <textarea className="inp" rows={2} value={form.address} onChange={set('address')} />
      </Field>
      <Field label="Makes they carry"
        hint="So a comparison offers the right people rather than the whole list.">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {makes.map((m) => {
            const on = form.makes.includes(m.id);
            return (
              <button key={m.id} type="button" className={`btn sm ${on ? 'pri' : ''}`}
                onClick={() => setF({
                  ...form,
                  makes: on ? form.makes.filter((x) => x !== m.id) : [...form.makes, m.id],
                })}>
                {m.name}
              </button>
            );
          })}
        </div>
      </Field>
    </Modal>
  );
}
