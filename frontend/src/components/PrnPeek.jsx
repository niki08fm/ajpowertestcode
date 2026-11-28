import { Fragment, useMemo, useState } from 'react';
import { qty, dmy, plural } from '../api';
import { useApi, Loading, ErrorNote, Modal, Stat, Code, Status, Clamp } from './ui';
import { prnStage } from '../vocab';

/**
 * A PRN in a small window, for reference: its items, or the whole BOQ with
 * this PRN's quantities marked — opened from the BOQ amendment sheet.
 */

// the stages come from the one vocabulary, so a PRN reads the same here
// as on its own page and in the store
export const StageTag = ({ stage, extra }) => {
  const st = prnStage(stage);
  return <Status is={{ ...st, label: extra ? `${st.label} · ${extra}` : st.label }} />;
};

export function PrnPeek({ id, onClose }) {
  const { data, error, loading } = useApi(`/indents/${id}`, [id]);
  const [view, setView] = useState('items');
  // the whole BOQ, only when asked for
  const boq = useApi(view === 'boq' && data?.boqId ? `/indents/boq/${data.boqId}/lines` : null,
    [view, data?.boqId]);

  // one row per item, with the BOQ lines it was asked on (1a-15, 2a-5)
  const items = useMemo(() => {
    const by = new Map();
    const flow = Object.fromEntries((data?.flow || []).map((f) => [`${f.item_id}-${f.make_id || ''}`, f]));
    for (const l of data?.lines || []) {
      const k = `${l.item_id}-${l.make_id || ''}`;
      const it = by.get(k) || {
        key: k, code: l.item_code, name: l.item_name, make: l.make_name, uom: l.uom, qty: 0, on: [], f: flow[k] || {},
      };
      it.qty += Number(l.qty) || 0;
      it.on.push(`${l.sno}-${qty(l.qty)}`);
      by.set(k, it);
    }
    return [...by.values()].sort((x, y) => x.name.localeCompare(y.name));
  }, [data]);

  // the full BOQ as work-order headings with their lines under them
  const asked = useMemo(() => Object.fromEntries((data?.lines || []).map((l) => [l.boq_line_id, Number(l.qty)])), [data]);
  const groups = useMemo(() => {
    const rows = Array.isArray(boq.data) ? boq.data : (boq.data?.lines || []);
    const by = new Map();
    for (const l of rows) {
      const g = by.get(l.wo_sno) || { sno: l.wo_sno, description: l.wo_description, lines: [] };
      g.lines.push(l);
      by.set(l.wo_sno, g);
    }
    return [...by.values()].sort((a, b) => Number(a.sno) - Number(b.sno));
  }, [boq.data]);

  const ap = data?.approval;
  const sent = !!data?.pipeline && data.status !== 'DRAFT';
  const total = (data?.lines || []).reduce((t, l) => t + Number(l.qty || 0), 0);
  return (
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Modal wide title={data ? `${data.docNo} — as raised by the site` : 'PRN'}
        sub="For reference — what the site asked for, and where it sits in the BOQ"
        onClose={onClose}
        actions={data && (
          <div className="seg" role="group" aria-label="How to show the PRN">
            <button type="button" aria-pressed={view === 'items'} onClick={() => setView('items')}>Items</button>
            <button type="button" aria-pressed={view === 'boq'} onClick={() => setView('boq')}>Full BOQ</button>
          </div>
        )}
        footer={<button className="btn pri" onClick={onClose}>Close</button>}>
        {error && <ErrorNote error={error} />}
        {loading && !data ? <Loading what="the PRN" /> : data && (
          <>
            <div className="stats" style={{ marginBottom: 16 }}>
              <Stat n={data.site.name} label="site" />
              <Stat n={data.boqDocNo} label="BOQ" />
              <Stat n={data.raisedBy || '—'} label={`raised on ${dmy(data.indentDate)}`} />
              <Stat n={data.neededBy ? dmy(data.neededBy) : '—'} label="needed by" />
              {ap && <Stat n={`${ap.approvedCount} of ${ap.steps.length}`}
                label={ap.status === 'APPROVED' ? 'approved' : 'approvals so far'} />}
              {sent && data.status === 'APPROVED' && (
                <div><StageTag stage={data.pipeline.stage} /><div className="l" style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>material</div></div>
              )}
            </div>

            {view === 'items' ? (
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 110 }}>Item code</th><th>Item</th><th style={{ width: 62 }}>Unit</th>
                      <th className="rt" style={{ width: 90 }}>Asked</th>
                      <th title="BOQ line - quantity asked on it">BOQ lines</th>
                      {sent && <th className="rt" style={{ width: 110 }}>Received at site</th>}
                      {sent && <th className="rt" style={{ width: 110 }}>Pending</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it) => (
                      <tr key={it.key}>
                        <td style={{ whiteSpace: 'nowrap' }}><Code>{it.code}</Code></td>
                        <td>{it.name}{it.make && <small>{it.make}</small>}</td>
                        <td>{it.uom}</td>
                        <td className="rt mono"><b>{qty(it.qty)}</b></td>
                        <td className="mono" style={{ color: 'var(--muted)' }}>{it.on.join(', ')}</td>
                        {sent && <td className="rt mono">{Number(it.f.at_site_qty) ? <b>{qty(it.f.at_site_qty)}</b> : '—'}</td>}
                        {sent && (
                          <td className="rt mono">
                            {Number(it.f.to_deliver_qty) > 0
                              ? <b style={{ color: 'var(--st-stop)' }}>{qty(it.f.to_deliver_qty)}</b>
                              : <Status tone="done" label="Delivered" />}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th colSpan={3} style={{ textAlign: 'left' }}>{plural(items.length, 'item')}</th>
                      <th className="rt mono">{qty(total)}</th>
                      <th />
                      {sent && <th className="rt mono">{qty(data.pipeline?.at_site_qty)}</th>}
                      {sent && <th className="rt mono">{qty(data.pipeline?.to_deliver_qty)}</th>}
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : boq.loading && !boq.data ? <Loading what="the BOQ" /> : boq.error ? <ErrorNote error={boq.error} /> : (
              <div className="tw">
                <table className="osheet">
                  <thead>
                    <tr>
                      <th style={{ width: 64 }}>Sl no</th><th>Description</th><th style={{ width: 62 }}>Unit</th>
                      <th className="rt" style={{ width: 86 }}>BOQ qty</th>
                      <th className="rt" style={{ width: 104 }} title="On every PRN sent so far, this one included">Indented till date</th>
                      <th className="rt" style={{ width: 90 }}>Asked now</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => (
                      <Fragment key={g.sno}>
                        <tr className="wo-row">
                          <td className="sn">{g.sno}</td>
                          <td colSpan={5} className="clamp-td"><Clamp bold text={g.description} /></td>
                        </tr>
                        {g.lines.map((l) => {
                          const now = asked[l.boq_line_id];
                          return (
                            <tr key={l.boq_line_id} className="kid"
                              style={now ? { background: 'var(--brand-soft)' } : undefined}>
                              <td>{l.sno}</td>
                              <td>{l.item_name}<small><Code>{l.item_code}</Code>{l.make_name ? ` · ${l.make_name}` : ''}</small></td>
                              <td>{l.uom}</td>
                              <td className="rt mono">{qty(l.effective_est)}</td>
                              <td className="rt mono">{Number(l.committed_qty) ? qty(l.committed_qty) : '—'}</td>
                              <td className="rt mono">{now ? <b>{qty(now)}</b> : <span style={{ color: 'var(--faint)' }}>—</span>}</td>
                            </tr>
                          );
                        })}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}
