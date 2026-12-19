import { useState } from 'react';
import { api, qty, canWrite } from '../../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../../components/ui';
import { Icon } from '../../../components/icons';
import { printGrn } from '../../Grns';
import { D } from '../../../lib/fmt';
import { Timeline } from './Track';
import '../../../storeApp.css';

/*
 * One goods receipt on a phone, as a sheet from the foot of the screen:
 * what came in, the supplier's challan number (added here if it was left
 * blank at the gate), and the papers for the driver.
 */
export const timeOf = (ts) => (ts ? new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');

export default function GrnSheet({ id, onClose, onChanged }) {
  const toast = useToast();
  const r = useApi(`/grns/${id}`, [id]);
  const [dc, setDc] = useState(null); // the number being typed
  const [busy, setBusy] = useState(false);
  const g = r.data;
  const paper = async () => {
    try {
      const { grnPdf } = await import('../../../lib/docFiles');
      const { saveFile } = await import('../../../lib/reportFiles');
      const res = await saveFile(`Goods receipt note ${g.doc_no.replace(/\//g, '-')}.pdf`, grnPdf(g));
      if (res === 'saved') toast(`${g.doc_no} downloaded.`, 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  const saveDc = async () => {
    if (!dc?.trim()) return;
    setBusy(true);
    try { const x = await api.post(`/grns/${id}/invoice`, { invoiceNo: dc.trim() }); toast(x.message || 'Saved', 'ok'); setDc(null); r.reload(); onChanged?.(); } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  return (
    <div className="sa-sheet-bg" role="presentation" onClick={onClose}>
      <section className="sa-sheet" role="dialog" aria-modal="true" aria-label="Goods receipt" onClick={(e) => e.stopPropagation()}>
        <span className="grip" aria-hidden="true" />
        {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !g ? <Loading what="the goods receipt" /> : (
          <>
            <header className="sh-hd">
              <span className="ic ok"><Icon name="check" size={18} /></span>
              <span className="t"><b>{g.supplier_name}</b><small>{`${g.doc_no} · ${g.po_no}`}</small></span>
              <button type="button" className="x" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
            </header>
            <div className="sh-facts">
              <span><small>Received</small><b>{`${D(g.receipt_date)}${g.created_at ? ` · ${timeOf(g.created_at)}` : ''}`}</b></span>
              <span><small>By</small><b>{g.received_by_name || '—'}</b></span>
            </div>
            <div className={`sh-dc${g.supplier_dc ? '' : ' miss'}`}>
              {dc !== null ? (
                <>
                  <input className="inp code" autoFocus autoCapitalize="characters" spellCheck={false} value={dc} onChange={(e) => setDc(e.target.value)} placeholder="Supplier's challan / invoice no." aria-label="Supplier's challan or invoice number" />
                  <button type="button" className="sk-ibtn pri" disabled={busy || !dc.trim()} onClick={saveDc}>Save</button>
                </>
              ) : (
                <>
                  <span><small>Supplier&apos;s challan</small><b>{g.supplier_dc || 'Not entered'}</b></span>
                  {canWrite(`/grns/${id}/invoice`) ? <button type="button" className="lnk" onClick={() => setDc(g.supplier_dc || '')}>{g.supplier_dc ? 'Change' : 'Add'}</button> : null}
                </>
              )}
            </div>
            <h4 className="sh-h">{`${g.lines.length} ${g.lines.length === 1 ? 'item' : 'items'} received`}</h4>
            <div className="sh-lines">{g.lines.map((l) => (
              <div key={l.grn_line_id} className="ln">
                <span className="t"><small>{l.item_code}{l.make_name ? ` · ${l.make_name}` : ''}</small><b>{l.item_name}</b></span>
                <span className="q"><b>{qty(l.qty)}</b><small>{l.uom}</small></span>
              </div>
            ))}</div>
            {g.note ? <p className="sh-note">{g.note}</p> : null}
            <div className="sh-acts">
              <button type="button" className="sk-ibtn" onClick={() => printGrn(g)}><Icon name="print" size={16} />Print for driver</button>
              <button type="button" className="sk-ibtn pri" onClick={paper}><Icon name="download" size={16} />Download GRN</button>
            </div>
            <h4 className="sh-h">History</h4>
            <Timeline type="grn" id={id} />
          </>
        )}
      </section>
    </div>
  );
}
