/**
 * Shared parts of the billing screens (design/prototype: screens-supply.js,
 * billing): the bills table and the bar that splits a contract into billed
 * and indented-not-billed. A bill itself is pages/RaBill.jsx.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Btn } from '../../components/proto';
import { RaView } from '../RaBill';
import DataTable from '../../components/DataTable';
import { M, D, num } from '../../lib/fmt';

export const bq = (n) => num(Math.round((Number(n) || 0) * 1000) / 1000);
export const raName = (b) => `RA-${b.ra}`;
export const BILL_ST = (b) => ({
  AT_SITE: ['With the site · preparing', 'neutral'],
  TO_REVIEW: ['From the site · to check', 'attention'],
  DRAFT: ['Draft · not sent', 'neutral'],
  SUBMITTED: [`Waiting · ${(b.who || []).join(' or ') || 'approval'}`, 'info'],
  RAISED: ['Raised to the client', 'done'],
  RETURNED: ['Sent back', 'stopped'],
}[b.status] || [b.status, 'neutral']);

/** RA bills, one per row (design/prototype: SCR.BillTable). */
export function BillTable({ list, site }) {
  const nav = useNavigate();
  const [view, setView] = useState(null);
  const rows = list.map((b) => ({ id: b.docNo, proj: b.site || site, date: D(b.date), val: M(b.value), _s_val: b.value, st: BILL_ST(b), _key: b.id, onClick: () => nav(`/rabills/${b.id}`) }));
  return (
    <>
      <DataTable cols={[{ k: 'id', label: 'Bill', kind: 'code' }, { k: 'proj', label: 'Project' }, { k: 'date', label: 'Date' }, { k: 'val', label: 'Value', al: 'r' }, { k: 'st', label: 'State', kind: 'tag' },
        { k: 'v', label: '', render: (x) => <Btn kind="sm" onClick={(e) => { e.stopPropagation(); setView(x._key); }}>View</Btn> }]} rows={rows} empty="No bills." minw={620} />
      {view ? <RaView id={view} onClose={() => setView(null)} /> : null}
    </>
  );
}

/** The whole contract: dark is billed, light is indented but not billed yet. */
export const BillSplit = ({ x }) => {
  const c = x.contract || 1; const b = Math.min(100, (x.billed / c) * 100); const ind = Math.min(100, (x.indVal / c) * 100);
  return <span className="bl-bar" aria-hidden="true"><i className="bl-b" style={{ width: `${b}%` }} /><i className="bl-i" style={{ width: `${Math.max(0, ind - b)}%` }} /></span>;
};
