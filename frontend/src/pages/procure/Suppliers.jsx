import { useState } from 'react';
import { PageHead } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Btn, Card } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { M } from '../../lib/fmt';
import { SupplierForm } from '../../components/SupplierForm';

/**
 * Suppliers (design/prototype: SCR.Suppliers, the supplier report): who
 * we buy from — approved orders, value, and how often each delivered on
 * time. A supplier is added or changed here.
 */
export default function ProcSuppliers() {
  const r = useApi('/procure/suppliers');
  const makes = useApi('/masters/makes');
  const [open, setOpen] = useState(null);
  const head = <PageHead title="Suppliers" sub="Who we buy from, and how they deliver." actions={<Btn kind="pri" icon="plus" onClick={() => setOpen('new')}>Add a supplier</Btn>} />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the suppliers" /></div></>;
  return (
    <>
      {head}
      <div className="page-body">
        <Card flush>
          <DataTable minw={620} empty="No supplier yet. Add the first one."
            cols={[{ k: 'sup', label: 'Supplier', sub: 'where' }, { k: 'n', label: 'Approved orders', al: 'r' }, { k: 'value', label: 'Value', al: 'r' }, { k: 'ontime', label: 'On time', kind: 'bar' },
              { k: 'late', label: 'Late', al: 'r' }, { k: 'open', label: 'Still open', al: 'r' },
              { k: 'x', label: '', render: (row) => <Btn kind="sm" onClick={(e) => { e.stopPropagation(); setOpen(row._id); }}>Edit</Btn> }]}
            rows={r.data.map((s) => ({ sup: s.name, where: [s.code, s.city, s.gstin ? `GSTIN ${s.gstin}` : '', `${s.terms} days credit`].filter(Boolean).join(' · '),
              n: s.n, _s_n: s.n, value: M(s.value), _s_value: s.value, ontime: s.n ? [s.ontime, `${s.n - s.late} of ${s.n} on time`] : [0, '—'],
              late: s.late || '—', lateTone: s.late ? 'bad' : '', open: s.open || '—', _id: s.id, _key: s.id }))} />
        </Card>
      </div>
      {open ? <SupplierForm id={open === 'new' ? null : open} makes={makes.data || []} onClose={() => setOpen(null)} onDone={() => { setOpen(null); r.reload(); }} /> : null}
    </>
  );
}
