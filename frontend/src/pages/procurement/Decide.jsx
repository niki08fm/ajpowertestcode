import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { api, qty, dmy, withBranch, canWrite, plural } from '../../api';
import { useApi, Card, Empty, Loading, ErrorNote, Code, useToast } from '../../components/ui';
import { PrnLink } from '../../components/StorePrn';

/**
 * PRNs to decide: Procurement's daily review.
 *
 * For every approved PRN item still undecided, send it from the central
 * store's free stock (an instruction the Store must fulfil, and final),
 * or buy it (the buying sheet, as before). Free stock is what is on the
 * shelf less what earlier instructions already hold, so the same stock
 * can never be promised twice.
 */
export default function Decide() {
  const { branchId } = useApp();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [send, setSend] = useState({});
  const [busy, setBusy] = useState(false);
  const path = withBranch(`/procurement/decide${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`, branchId);
  const { data, error, loading, reload } = useApi(path, [path]);
  const may = canWrite('/procurement/instructions');

  const rows = data?.rows || [];
  const key = (r) => `${r.indent_id}:${r.item_id}`;
  const prns = useMemo(() => {
    const by = new Map();
    for (const r of rows) {
      const p = by.get(r.indent_id) || { ...r, items: [] };
      p.items.push(r);
      by.set(r.indent_id, p);
    }
    return [...by.values()];
  }, [rows]);

  const stockOf = (r) => data?.stock?.[r.branch_id]?.items?.[r.item_id] || { shelf: 0, held: 0, free: 0 };
  const storeOf = (r) => data?.stock?.[r.branch_id]?.store;
  const typedFor = (r) => rows.filter((x) => x.item_id === r.item_id && x.branch_id === r.branch_id)
    .reduce((t, x) => t + (Number(send[key(x)]) || 0), 0);
  // the most this row can take: its own still-to-decide, and whatever
  // free stock the other rows on the page have not already taken
  const room = (r) => Math.max(0, Math.min(Number(r.to_decide_qty),
    stockOf(r).free - (typedFor(r) - (Number(send[key(r)]) || 0))));
  const lines = rows.filter((r) => Number(send[key(r)]) > 0)
    .map((r) => ({ indentId: r.indent_id, itemId: r.item_id, qty: Number(send[key(r)]) }));
  const bad = rows.find((r) => Number(send[key(r)]) > room(r) + 0.0005);

  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post('/procurement/instructions', { lines });
      toast(`${plural(r.made.length, 'item')} sent to ${r.store.name}. It is the Store's to dispatch now.`, 'ok');
      setSend({});
      reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };

  return (
    <>
      <PageHead title="PRNs to decide"
        sub="For each item: send it from the store's free stock, or buy it. What is sent from the store becomes the Store's to dispatch, and cannot be taken back."
        actions={may && (
          <button className="btn pri" disabled={busy || !lines.length || !!bad} onClick={save}>
            {lines.length ? `Send ${plural(lines.length, 'item')} from store` : 'Send from store'}
          </button>
        )} />
      <div className="page-body">
        {error && <ErrorNote error={error} onRetry={reload} />}
        <div className="searchbar">
          <input className="inp" type="search" placeholder="PRN, site or item" value={q}
            onChange={(e) => setQ(e.target.value)} />
          {data && <span className="n">{plural(prns.length, 'PRN')} to decide</span>}
        </div>
        {bad && (
          <div className="banner bad">
            <b>{bad.item_name}</b>: more than the free stock or the PRN's still-to-decide is typed.
          </div>
        )}
        {loading && !data ? <Loading what="PRNs" /> : !prns.length ? (
          <Card><Empty icon="check" title="Nothing to decide">
            Every approved PRN item is either sent from the store or on a purchase order.
          </Empty></Card>
        ) : prns.map((p) => (
          <Card key={p.indent_id}
            title={<><PrnLink id={p.indent_id}><Code>{p.doc_no}</Code></PrnLink> · {p.site_name}</>}
            sub={`${p.needed_by ? `Needed by ${dmy(p.needed_by)}` : 'No needed-by date'} · raised ${dmy(p.indent_date)}`
              + (storeOf(p) ? ` · free stock is ${storeOf(p).name}'s` : ' · this branch has no store')}
            actions={may && (
              <Link className="btn sm" to={`/procurement?prns=${p.indent_id}`}>Buy the rest</Link>
            )}>
            <div className="tw">
              <table style={{ minWidth: 820 }}>
                <thead>
                  <tr>
                    <th>Item</th><th className="rt">Asked for</th><th className="rt">Sent from store</th>
                    <th className="rt">On PO</th><th className="rt">Still to decide</th>
                    <th className="rt">Store free</th><th className="rt" style={{ width: 170 }}>Send from store</th>
                  </tr>
                </thead>
                <tbody>
                  {p.items.map((r) => {
                    const free = stockOf(r).free;
                    const max = room(r);
                    return (
                      <tr key={key(r)}>
                        <td>{r.item_name}<small><Code>{r.item_code}</Code> · {r.uom}{r.make_name ? ` · ${r.make_name}` : ''}</small></td>
                        <td className="rt mono">{qty(r.indented_qty)}</td>
                        <td className="rt mono">{Number(r.from_stock_qty) ? qty(r.from_stock_qty) : '—'}</td>
                        <td className="rt mono">{Number(r.committed_qty) ? qty(r.committed_qty) : '—'}</td>
                        <td className="rt mono"><b>{qty(r.to_decide_qty)}</b></td>
                        <td className="rt mono" style={{ color: free > 0 ? undefined : 'var(--faint)' }}>
                          {free > 0 ? qty(free) : 'None'}
                        </td>
                        <td className="rt">
                          {may && free > 0 ? (
                            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                              <input className="inp rt" type="number" min="0" step="any" inputMode="decimal"
                                style={{ width: 90 }} placeholder="0" value={send[key(r)] ?? ''}
                                aria-label={`Send ${r.item_name} from store for ${r.doc_no}`}
                                onChange={(e) => setSend((s) => ({ ...s, [key(r)]: e.target.value }))} />
                              <button type="button" className="btn sm ghost" disabled={max <= 0}
                                onClick={() => setSend((s) => ({ ...s, [key(r)]: String(Math.round(max * 1000) / 1000) }))}>
                                All {qty(max)}
                              </button>
                            </span>
                          ) : <span style={{ color: 'var(--faint)' }}>Buy</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
