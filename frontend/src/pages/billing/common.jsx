/**
 * Shared parts of the billing screens (design/prototype: screens-supply.js,
 * billing): the bills table, the bar that splits a contract into billed and
 * indented-not-billed, and a bill's lines with the same columns as the
 * bill sheet. There is no ceiling: a line past the indent or the contract
 * is flagged, never refused.
 */
import { useNavigate } from 'react-router-dom';
import { Card, Banner } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { M, D, inr, num } from '../../lib/fmt';

export const bq = (n) => num(Math.round((Number(n) || 0) * 1000) / 1000);
export const raName = (b) => `RA-${b.ra}`;
/** What a quantity on this bill does to a line: over the indent, over the contract. */
export const billFlag = (l, q) => {
  const after = l.till + q;
  return after > l.contract + 0.0005 ? { k: 'contract', by: after - l.contract } : after > l.ind + 0.0005 ? { k: 'indent', by: after - l.ind } : null;
};

export const BILL_ST = (b) => ({
  DRAFT: ['Draft · not sent', 'neutral'],
  SUBMITTED: [`Waiting · ${(b.who || []).join(' or ') || 'approval'}`, 'info'],
  RAISED: ['Raised to the client', 'done'],
  RETURNED: ['Sent back', 'stopped'],
}[b.status] || [b.status, 'neutral']);

/** RA bills, one per row (design/prototype: SCR.BillTable). */
export function BillTable({ list, site }) {
  const nav = useNavigate();
  const rows = list.map((b) => ({ id: b.docNo, proj: b.site || site, date: D(b.date), val: M(b.value), _s_val: b.value, st: BILL_ST(b), _key: b.id, onClick: () => nav(`/billing/bills/${b.id}`) }));
  return <DataTable cols={[{ k: 'id', label: 'Bill', kind: 'code' }, { k: 'proj', label: 'Project' }, { k: 'date', label: 'Date' }, { k: 'val', label: 'Value', al: 'r' }, { k: 'st', label: 'State', kind: 'tag' }]} rows={rows} empty="No bills." minw={560} />;
}

/** The whole contract: dark is billed, light is indented but not billed yet. */
export const BillSplit = ({ x }) => {
  const c = x.contract || 1; const b = Math.min(100, (x.billed / c) * 100); const ind = Math.min(100, (x.indVal / c) * 100);
  return <span className="bl-bar" aria-hidden="true"><i className="bl-b" style={{ width: `${b}%` }} /><i className="bl-i" style={{ width: `${Math.max(0, ind - b)}%` }} /></span>;
};

/** A bill's lines with the bill sheet's columns, for the bill page and its approval. */
export function BillLines({ sheet, status }) {
  const ls = sheet.lines.filter((l) => l.cur > 0);
  const flags = ls.filter((l) => billFlag(l, l.cur));
  const prevName = sheet.prev ? raName(sheet.prev) : null;
  return (
    <>
      {flags.length && status !== 'RAISED' ? (
        <Banner tone="warn">{`${flags.length}${flags.length === 1 ? ' line is' : ' lines are'} billed past what is indented: ${flags.map((l) => { const f = billFlag(l, l.cur); return `line ${l.ln} by ${bq(f.by)} ${l.unit}${f.k === 'contract' ? ' (past the contract too)' : ''}`; }).join(', ')}.`}</Banner>
      ) : null}
      <Card title="Lines" sub={`Quantities in each line’s unit · billed till date is every bill raised before RA-${sheet.ra}`} flush>
        <DataTable tools={false} minw={820}
          cols={[{ k: 'd', label: 'Line', sub: 'u' }, { k: 'i', label: 'Indented till date', al: 'r' }, { k: 'pv', label: prevName ? `Previous · ${prevName}` : 'Previous bill', al: 'r' }, { k: 't', label: 'Billed till date', al: 'r' }, { k: 'q', label: 'This bill', al: 'r' }, { k: 'a', label: 'Amount', al: 'r' }]}
          rows={ls.map((l) => { const f = billFlag(l, l.cur); return { d: `${l.ln}. ${l.desc}`, u: `${l.unit} · ${inr(l.rate)} a ${l.unit}${f ? ` · ${bq(f.by)} past the ${f.k === 'contract' ? 'contract' : 'indent'}` : ''}`, i: bq(l.ind), pv: l.prev ? bq(l.prev) : '—', t: bq(l.till), q: bq(l.cur), qTone: f ? (f.k === 'contract' ? 'bad' : 'warn') : '', a: inr(l.cur * l.rate), _key: l.woLineId }; })} />
      </Card>
    </>
  );
}
