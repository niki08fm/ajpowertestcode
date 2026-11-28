import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote, Modal, Clamp } from '../../components/ui';
import { Card, Chips, Empty, Banner } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { D, num } from '../../lib/fmt';

/** The four stages and what each is a share of (design/prototype: SCR.Progress). */
const ST = [['ind', 'Indented', 'of the estimate', 'var(--c2)'], ['rx', 'Received at site', 'of indented', 'var(--c3)'], ['cons', 'Consumed', 'of received', 'var(--c4)'], ['billed', 'Billed', 'of indented', 'var(--brand)']];
const BASE = { ind: 'est', rx: 'ind', cons: 'rx', billed: 'ind' };
const cell = (a, b) => { const n = b > 0 ? Math.round((a / b) * 100) : 0; return { n, txt: b > 0 ? `${n}%` : '—' }; };
const APPROVAL = { SUBMITTED: ['With approval', 'info'], APPROVED: ['Approved', 'done'], RETURNED: ['Sent back', 'stopped'], REJECTED: ['Refused', 'stopped'], CANCELLED: ['Cancelled', 'neutral'] };

/**
 * Progress (design/prototype: SCR.Progress). For the project manager:
 * each work order line in percent — indented of the estimate, received
 * of indented, consumed of received, billed of indented — and the
 * documents behind any stage of any line. Percentages, not money.
 */
export default function Progress() {
  const { siteId: sid0, setSite, allSites, access } = useApp();
  // the GM and Management pick the site here: Progress sits in their own menu, not in a site's
  const siteId = sid0 && allSites.some((s) => s.id === sid0) ? sid0 : access?.overseer ? allSites[0]?.id : sid0;
  const [find, setFind] = useState('');
  const [open, setOpen] = useState(null);
  const r = useApi(siteId ? `/progress/site/${siteId}/flow` : null, [siteId]);
  const pick = access?.overseer && allSites.length > 1 ? (
    <select className="inp tb-f set" aria-label="Site" value={siteId || ''} onChange={(e) => setSite(Number(e.target.value))}>
      {allSites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  ) : null;
  const head = <PageHead back={access?.overseer ? null : { to: '/', label: 'Home' }} title="Progress" actions={pick}
    sub={access?.overseer ? 'How far each site has got, in percent: indented, received, consumed and billed — overall and line by line.' : 'Each work order line, from what was indented to what was billed. Click a stage on a line for the documents behind it.'} />;
  if (!siteId) return <>{head}<div className="page-body"><Banner tone="info">Pick a site at the top to see its progress.</Banner></div></>;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="progress" /></div></>;
  if (!r.data.ready) return <>{head}<div className="page-body"><Card><Empty title="Nothing to show yet">Progress starts once the site&apos;s BOQ is approved and locked.</Empty></Card></div></>;
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = r.data.rows.filter((x) => words.every((w) => `${x.ln} ${x.desc}`.toLowerCase().includes(w)));
  return (
    <>
      {head}
      <div className="page-body">
        <div className="flow" role="list" aria-label="Progress" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          {ST.map((s) => {
            const p = r.data.totals[s[0]];
            return (
              <div key={s[0]} className="fl" role="listitem">
                <span className="t"><i style={{ background: s[3] }} />{s[1]}</span>
                <span className="p">{p == null ? '—' : `${p}%`}<small>{s[2]}</small></span>
                <span className="s" />
                <span className="bar"><i style={{ width: `${Math.min(100, p || 0)}%`, background: s[3] }} /></span>
              </div>
            );
          })}
        </div>
        <Card title="Line by line" sub="Each work order line, in percent. Click a stage on a line for the documents behind it." flush
          act={<input className="inp" style={{ width: '220px' }} value={find} placeholder="Find a line" aria-label="Find a line" onChange={(e) => setFind(e.target.value)} />}>
          <div className="tw"><table className="bq prog" style={{ minWidth: '900px' }}>
            <thead><tr><th style={{ width: '58px' }}>Sl no</th><th>Work order line</th>
              {ST.map((s) => <th key={s[0]} style={{ width: '150px' }}>{s[1]}<small className="muted" style={{ display: 'block', fontWeight: 400 }}>{s[2]}</small></th>)}</tr></thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.woLineId}>
                  <td className="sn"><b>{x.ln}</b></td>
                  <td className="clamp-td"><Clamp text={x.desc} />{x.over ? <small className="warn-t">past the estimate</small> : null}</td>
                  {ST.map((s) => {
                    const c = cell(x[s[0]], x[BASE[s[0]]]);
                    return (
                      <td key={s[0]}>
                        <button type="button" className="pcell" aria-label={`${s[1]} on line ${x.ln}: ${c.txt}`} onClick={() => setOpen({ row: x, k: s[0] })}>
                          <span className="bar"><i style={{ width: `${Math.min(100, c.n)}%`, background: s[3] }} /></span><b>{c.txt}</b>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
              {!rows.length ? <tr><td colSpan="6" className="muted" style={{ padding: '18px' }}>No line matches.</td></tr> : null}
            </tbody>
          </table></div>
        </Card>
      </div>
      {open ? <StageModal siteId={siteId} row={open.row} k={open.k} set={(k) => setOpen({ ...open, k })} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function StageModal({ siteId, row, k, set, onClose }) {
  const nav = useNavigate();
  const r = useApi(`/progress/site/${siteId}/flow/${row.woLineId}/${k}`, [row.woLineId, k]);
  const st = ST.find((s) => s[0] === k);
  const unit = row.item?.uom || '';
  const go = (to) => { onClose(); nav(to); };
  let table = null;
  if (r.data) {
    const docs = r.data.docs;
    if (k === 'ind') {
      table = <DataTable tools={false} empty="No PRN has asked for this line yet."
        rows={docs.map((d, i) => ({ id: d.doc_no, d: D(d.indent_date), it: d.item_name, q: `${num(d.qty)} ${d.uom}`, by: d.by_name || '—', st: APPROVAL[d.status] || [d.status, 'neutral'], _key: `${d.id}-${i}`, onClick: () => go(`/indents/${d.id}`) }))}
        cols={[{ k: 'id', label: 'PRN', kind: 'code', sub: 'd' }, { k: 'it', label: 'Item' }, { k: 'q', label: 'Asked for', al: 'r' }, { k: 'by', label: 'Raised by' }, { k: 'st', label: 'Approval', kind: 'tag' }]} />;
    } else if (k === 'rx') {
      table = <DataTable tools={false} empty="Nothing of this has been received at the site yet."
        rows={docs.map((d) => ({ d: D(d.moved_on), doc: d.ref_no || '—', n: d.from_name || '—', q: `${num(d.qty)} ${unit}`, by: d.by_name || '—', _key: d.id }))}
        cols={[{ k: 'd', label: 'Received on' }, { k: 'doc', label: 'Document', kind: 'code' }, { k: 'n', label: 'From' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'by', label: 'Received by' }]} />;
    } else if (k === 'cons') {
      table = <DataTable tools={false} empty="Nothing of this has been issued from the site store yet."
        rows={docs.map((d, i) => ({ d: D(d.event_date), id: d.doc_no, k: d.source === 'ISSUE' ? ['Issued', 'info'] : ['Taken back', 'done'], w: d.person || '—', q: `${Number(d.qty) < 0 ? '−' : ''}${num(Math.abs(Number(d.qty)))} ${unit}`, by: d.by_name || '—', _key: `${d.source}${d.doc_id}-${i}` }))}
        cols={[{ k: 'd', label: 'Date' }, { k: 'id', label: 'Slip', kind: 'code' }, { k: 'k', label: 'What', kind: 'tag' }, { k: 'w', label: 'Person' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'by', label: 'Store keeper' }]} />;
    } else {
      table = <DataTable tools={false} empty="This line has not been billed yet."
        rows={docs.map((d) => ({ id: d.doc_no, d: d.bill_date ? D(d.bill_date) : '—', q: `${num(d.qty)} ${row.uom || ''}`, st: d.status === 'RAISED' ? ['Raised', 'done'] : d.status === 'SUBMITTED' ? ['With approval · not counted yet', 'attention'] : ['Draft · not counted yet', 'neutral'], _key: d.id }))}
        cols={[{ k: 'id', label: 'RA bill', kind: 'code' }, { k: 'd', label: 'Date' }, { k: 'q', label: 'Billed on it', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }]} />;
    }
  }
  return (
    <Modal wide title={`Line ${row.ln} · ${st[1]}`} sub={`${row.desc}${row.item ? ` · ${row.item.name}` : ''}`} onClose={onClose}>
      <Chips items={ST.map((s) => ({ label: `${s[1]} · ${cell(row[s[0]], row[BASE[s[0]]]).txt}`, on: s[0] === k, go: () => set(s[0]) }))} />
      <p className="muted" style={{ margin: '8px 0 12px', fontSize: '12.5px' }}>
        {k !== 'ind' ? `Followed through ${row.item?.name || 'the line’s main item'}, the line's main item — the same item the percentages use.` : 'Every PRN that asked for this line, item by item.'}
      </p>
      {r.error ? <ErrorNote error={r.error} onRetry={r.reload} /> : !r.data ? <Loading what="the documents" /> : table}
    </Modal>
  );
}
