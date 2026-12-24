import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BarTitle } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Icon } from '../../components/icons';
import PrnForm from './PrnForm';
import ConsumableForm from './ConsumableForm';
import '../../prn.css';

/**
 * Raise a PRN: first what it is for. Billable is asked against the BOQ
 * (PrnForm); consumables come from the item master (ConsumableForm). The
 * choice can be changed at any time, and what was typed on either side stays.
 */
export default function RaisePrn() {
  const nav = useNavigate();
  const [kind, setKind] = useState(null);
  const keep = useRef({});
  if (kind === 'BILLABLE') return <PrnForm keep={keep.current} onChange={() => setKind(null)} />;
  if (kind === 'CONSUMABLE') return <ConsumableForm keep={keep.current} onChange={() => setKind(null)} />;
  const pick = (k, icon, name, sub) => (
    <button type="button" className="cp-kind" onClick={() => setKind(k)}><span className="cp-ic"><Icon name={icon} size={22} /></span><span><b>{name}</b><small>{sub}</small></span></button>
  );
  return (
    <div className="cp">
      <BarTitle title="Raise a PRN" back={() => nav('/indents')} />
      <div className="cp-ask"><h2>What is this PRN for?</h2>
        <div className="cp-two">
          {pick('BILLABLE', 'clipboard', 'Billable', 'Cables, switches, trays and other items on the site’s BOQ')}
          {pick('CONSUMABLE', 'box', 'Consumable', 'Tape, cable ties, screws and other items used up on site')}
        </div>
      </div>
    </div>
  );
}

/** Change a PRN: the form of its own kind. */
export function EditPrn() {
  const { id } = useParams();
  const r = useApi(`/indents/${id}`, [id]);
  if (r.error) return <div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div>;
  if (!r.data || String(r.data.id) !== String(id)) return <Loading what="the PRN" />;
  return r.data.kind === 'CONSUMABLE' ? <ConsumableForm key={id} prn={r.data} /> : <PrnForm key={id} />;
}
