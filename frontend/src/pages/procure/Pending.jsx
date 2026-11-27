import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHead } from '../../App';
import { useApi, Loading, ErrorNote, useToast, SearchSelect, Modal } from '../../components/ui';
import { Btn, Card, Chips, DateRange, Tiles, Empty, Sheet, Tag } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { D, inr, num } from '../../lib/fmt';
import { openDoc } from '../../components/DocPanel';
import { pendingFiles, saveFile } from '../../lib/reportFiles';

/**
 * Pending with suppliers (28 Nov 2026): what approved orders still wait
 * for, to follow up each supplier.
 *
 *   By item    every item pending: ordered, received, pending, on how many
 *              orders, how old; click one for where it is pending — each
 *              order, PRN and site
 *   By order   each order with something pending, oldest first: supplier,
 *              due and how late, its items and the sites waiting on them
 *
 * Filters: supplier, site, location, order, item, period (order date).
 * Download asks Summary (the items) or Detailed (the items, then every
 * order in turn), as PDF or Excel.
 */
const F = ['s', 'site', 'b', 'po', 'item', 'from', 'to'];
const late = (n) => (n > 0 ? [`${n} ${n === 1 ? 'day' : 'days'} late`, 'stopped'] : null);

export default function Pending() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const f = Object.fromEntries(F.map((k) => [k, sp.get(k) || '']));
  const set = (o) => { const n = new URLSearchParams(sp); for (const [k, v] of Object.entries(o)) { if (v) n.set(k, v); else n.delete(k); } setSp(n, { replace: true }); };
  const qs = new URLSearchParams(Object.entries({ supplierId: f.s, siteId: f.site, branchId: f.b, poId: f.po, itemId: f.item, from: f.from, to: f.to }).filter(([, v]) => v)).toString();
  const r = useApi(`/supplier-pending${qs ? `?${qs}` : ''}`, [qs]);
  const [item, setItem] = useState(null);
  const [dl, setDl] = useState(false);
  const view = sp.get('view') === 'orders' ? 'orders' : 'items';
  const head = (act) => <PageHead title="Pending with suppliers" sub="What approved orders still wait for — by item and by order, with the sites waiting — to follow up each supplier." actions={act} />;
  if (r.error) return <>{head()}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head()}<div className="page-body"><Loading what="what is pending" /></div></>;
  const d = r.data; const o = d.options;
  const pick = (key, label, list, all, w = 220) => (
    <SearchSelect width={w} value={f[key]} ariaLabel={label} placeholder={`${label}: all`} empty={`No ${label.toLowerCase()} by that name`}
      options={[{ value: '', label: all }].concat(list.map(([v, l]) => ({ value: String(v), label: l })))} onChange={(v) => set({ [key]: String(v || '') })} />
  );
  const named = (key, list) => (f[key] ? (list.find(([v]) => String(v) === f[key]) || [])[1] : null);
  const shownAs = [named('s', o.suppliers) && `Supplier: ${named('s', o.suppliers)}`, named('site', o.sites) && `Site: ${named('site', o.sites)}`,
    named('b', o.branches) && `Location: ${named('b', o.branches)}`, named('po', o.pos) && `Order: ${named('po', o.pos)}`, named('item', o.items) && `Item: ${named('item', o.items)}`,
    f.from || f.to ? `Ordered: ${f.from ? D(f.from) : 'start'} to ${f.to ? D(f.to) : 'today'}` : null].filter(Boolean);
  const nf = shownAs.length;

  const download = async (kind, fmt) => {
    setDl(false);
    try {
      const name = `Pending with suppliers - ${kind === 'detailed' ? 'detailed' : 'summary'}${named('s', o.suppliers) ? ` - ${named('s', o.suppliers)}` : ''}`.replace(/[\\/:*?"<>|]/g, '-');
      const res = await saveFile(`${name}.${fmt === 'pdf' ? 'pdf' : 'xlsx'}`, pendingFiles(d, { kind, fmt, filters: shownAs }));
      if (res === 'saved') toast('Downloaded.');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };

  return (
    <>
      {head(<Btn icon="download" onClick={() => setDl(true)}>Download</Btn>)}
      <div className="page-body">
        <div className="gap fbar sp-f">
          <span className="lbl">Show</span>
          <DateRange from={f.from} to={f.to} set={(a, b) => set({ from: a, to: b })} />
          {pick('s', 'Supplier', o.suppliers, 'All suppliers', 240)}
          {pick('site', 'Site', o.sites, 'All sites')}
          {o.branches.length > 1 ? pick('b', 'Location', o.branches, 'All locations', 170) : null}
          {pick('po', 'Order', o.pos, 'All orders', 180)}
          {pick('item', 'Item', o.items, 'All items', 240)}
          {nf ? <Btn kind="sm" onClick={() => set(Object.fromEntries(F.map((k) => [k, ''])))}>{`Clear ${nf} ${nf === 1 ? 'filter' : 'filters'}`}</Btn> : null}
        </div>
        <Tiles items={[{ label: 'Items pending', value: d.tiles.items }, { label: 'Orders waiting', value: d.tiles.orders }, { label: 'Suppliers to follow up', value: d.tiles.suppliers },
          { label: 'Orders late', value: d.tiles.late, tone: d.tiles.late ? 'stopped' : 'done' }, d.money ? { label: 'Pending value (before GST)', value: inr(d.tiles.value) } : null]} />
        <Chips items={[{ label: 'By item', n: d.items.length, on: view === 'items', go: () => set({ view: '' }) }, { label: 'By order', n: d.orders.length, on: view === 'orders', go: () => set({ view: 'orders' }) }]} />
        {view === 'items' ? (
          <Card flush foot="Click an item for where it is pending: each order, PRN and site.">
            <DataTable minw={920} empty="Nothing pending for these filters."
              cols={[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'o', label: 'Ordered', al: 'r' }, { k: 'r', label: 'Received', al: 'r' }, { k: 'p', label: 'Pending', al: 'r' },
                { k: 'n', label: 'Orders', al: 'r', nosum: true }, { k: 'sn', label: 'Suppliers', al: 'r', nosum: true }, { k: 'age', label: 'Oldest order', al: 'r', nosum: true }, { k: 'st', label: '', kind: 'tag' }]
                .concat(d.money ? [{ k: 'v', label: 'Value', al: 'r' }] : [])}
              rows={d.items.map((x) => ({ i: x.name, c: `${x.code} · ${x.uom}`, o: num(x.ordered), r: num(x.received), p: num(x.pending), pTone: 'warn', n: x.orders, sn: x.suppliers,
                age: `${x.oldestDays} ${x.oldestDays === 1 ? 'day' : 'days'}`, _s_age: x.oldestDays, st: late(x.lateDays) || ['Not due yet', 'info'],
                ...(d.money ? { v: inr(x.value), _s_v: x.value } : {}), _key: x.itemId, onClick: () => setItem(x) }))} />
          </Card>
        ) : d.orders.length ? d.orders.map((po) => (
          <Card key={po.id} flush className="sp-po"
            title={<button type="button" className="iv-po-no" onClick={() => openDoc(`/purchase-orders/${po.id}`)}>{po.docNo}</button>}
            sub={`${po.supplier.name} · ordered ${D(po.date, true)}${po.due ? ` · due ${D(po.due, true)}` : ''} · delivers to ${po.deliverTo}`}
            act={<span className="gap">{late(po.late) ? <Tag tone="stopped">{late(po.late)[0]}</Tag> : <Tag tone="info">Not due yet</Tag>}{d.money ? <b className="mono">{inr(po.value)}</b> : null}</span>}>
            <div className="tw"><table className="t erp sp-t"><thead><tr>
              <th>Item</th><th className="r">Ordered</th><th className="r">Received</th><th className="r">Pending</th><th>Sites waiting</th>
            </tr></thead><tbody>{po.items.map((x) => (
              <tr key={x.itemId}><td><b>{x.name}</b><small className="muted" style={{ display: 'block' }}>{`${x.code} · ${x.uom}`}</small></td>
                <td className="r mono">{num(x.ordered)}</td><td className="r mono">{x.received ? num(x.received) : '—'}</td><td className="r mono warn-t"><b>{num(x.pending)}</b></td>
                <td>{x.waiting.map((w, i) => (
                  <span key={i} className="sp-w">{w.prnId ? <button type="button" className="iv-po-no" onClick={() => openDoc(`/indents/${w.prnId}`)}>{w.prnNo}</button> : <span className="muted">for stock</span>}
                    {` · ${w.site} · `}<b className="mono">{num(w.qty)}</b></span>
                ))}</td></tr>
            ))}</tbody></table></div>
          </Card>
        )) : <Card><Empty title="Nothing pending">No approved order waits for anything with these filters.</Empty></Card>}
      </div>
      {item ? (
        <Sheet wide title={item.name} pre={<span className="tag">Where it is pending</span>} sub={`${num(item.pending)} ${item.uom} pending on ${item.orders} ${item.orders === 1 ? 'order' : 'orders'}`} onClose={() => setItem(null)}>
          <div className="tw"><table className="t erp"><thead><tr><th>Order</th><th>Supplier</th><th>Due</th><th>PRN</th><th>Site</th><th className="r">Pending</th></tr></thead>
            <tbody>{item.where.map((w, i) => (
              <tr key={i}><td><button type="button" className="iv-po-no" onClick={() => openDoc(`/purchase-orders/${w.po.id}`)}>{w.po.docNo}</button></td><td>{w.supplier}</td>
                <td>{w.due ? D(w.due, true) : '—'}</td>
                <td>{w.prnId ? <button type="button" className="iv-po-no" onClick={() => openDoc(`/indents/${w.prnId}`)}>{w.prnNo}</button> : <span className="muted">for stock</span>}</td>
                <td>{w.site}</td><td className="r mono"><b>{num(w.qty)}</b></td></tr>
            ))}</tbody></table></div>
        </Sheet>
      ) : null}
      {dl ? (
        <Modal title="Download" sub={shownAs.length ? `Showing: ${shownAs.join(' · ')}` : 'Everything pending'} onClose={() => setDl(false)}>
          <div className="sp-dl">
            {[['summary', 'Summary', 'The items pending: ordered, received, pending, orders, oldest.'],
              ['detailed', 'Detailed', 'The summary, then every order in turn: its items pending and the sites waiting on them.']].map(([k, t, s]) => (
              <div key={k} className="sp-dl-r"><div><b>{t}</b><small className="muted" style={{ display: 'block' }}>{s}</small></div>
                <Btn kind="sm" icon="download" onClick={() => download(k, 'pdf')}>PDF</Btn><Btn kind="sm" icon="download" onClick={() => download(k, 'xlsx')}>Excel</Btn></div>
            ))}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
