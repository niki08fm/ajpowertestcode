import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Btn, Card, Chips, Tag, Tiles, Empty, DateRange, Avatar } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { D, M, num } from '../../lib/fmt';
import { useStoreQs, MarkLoss, q, daysSince } from './common';
import { Tools, Kpis, Pager, Pill } from './kit';

const TEST = { all: () => true, short: (r) => r.st.k === 'short', aside: (r) => r.aside > 0.0005, review: (r) => r.rev > 0.0005, free: (r) => r.free > 0.0005, empty: (r) => r.on < 0.0005 };

/**
 * Stock (design/prototype: StoreStock): what the store holds — on the
 * shelf, set aside for PRNs, under review and free — as cards or a table.
 */
export default function StoreStock() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { access } = useApp();
  const qs = useStoreQs();
  const r = useApi(`/storeops/stock?${qs}`, [qs]);
  const [view, setView0] = useState(() => { try { return localStorage.getItem('ajp.stockview2') || 'table'; } catch { return 'cards'; } });
  const [find, setFind] = useState('');
  const [cat, setCat] = useState('All');
  const [flt, setFlt] = useState(params.get('flt') || 'all');
  const [page, setPage] = useState(1);
  const head = <PageHead title="Stock" sub="What the store holds, and how much of it is free to send" />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the stock" /></div></>;
  const setView = (v) => { setView0(v); try { localStorage.setItem('ajp.stockview2', v); } catch { /* only a convenience */ } };
  const rows = r.data.rows; const money = r.data.money;
  const cats = [...new Set(rows.map((x) => x.cat).filter(Boolean))].sort();
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = rows.filter((x) => (cat === 'All' || x.cat === cat) && TEST[flt](x) && words.every((w) => `${x.code} ${x.name} ${x.make || ''}`.toLowerCase().includes(w)))
    .sort((a, b) => (b.on > 0) - (a.on > 0) || (a.st.k === 'short' ? -1 : 0) - (b.st.k === 'short' ? -1 : 0) || String(a.name).localeCompare(String(b.name)));
  const chip = (k, l) => ({ k, label: l, n: rows.filter(TEST[k]).length });
  const per = 20; const pages = Math.max(1, Math.ceil(list.length / per)); const at = Math.min(page, pages);
  const shelf = rows.filter((x) => x.on > 0.0005).length;
  const pick = (k) => () => { setFlt(flt === k ? 'all' : k); setPage(1); };
  return (
    <>
      {head}
      <div className="page-body">
        <Kpis items={[
          { k: 'on', label: 'Items on the shelf', v: shelf, sub: `of ${rows.length} the store keeps`, on: flt === 'all', go: pick('all') },
          { k: 'aside', label: 'Set aside for PRNs', v: rows.filter(TEST.aside).length, sub: 'waiting to be packed', on: flt === 'aside', go: pick('aside') },
          { k: 'review', label: 'Under review', v: rows.filter(TEST.review).length, sub: 'damage or missing, not yet decided', tone: rows.some(TEST.review) ? 'warn' : '', on: flt === 'review', go: pick('review') },
          { k: 'short', label: 'Short', v: rows.filter(TEST.short).length, sub: 'free stock below what PRNs need', tone: rows.some(TEST.short) ? 'bad' : '', on: flt === 'short', go: pick('short') },
        ]} />
        <section className="sv-panel">
          <Tools tabs={[chip('all', 'All'), chip('short', 'Short'), chip('aside', 'Set aside'), chip('review', 'Under review'), chip('free', 'Free'), chip('empty', 'Nothing on the shelf')]}
            tab={flt} setTab={(k) => { setFlt(k); setPage(1); }} find={find} setFind={(v) => { setFind(v); setPage(1); }} ph="Item, code or make" count={list.length}
            popN={cat !== 'All' ? 1 : 0} onClear={() => setCat('All')}
            popExtra={<div><label htmlFor="sv-cat">Category</label><select id="sv-cat" className="sv-in" value={cat} onChange={(e) => { setCat(e.target.value); setPage(1); }}><option value="All">All categories</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>}
            extra={<>
              <span className="sv-seg" role="group" aria-label="View"><button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button><button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button></span>
              {access?.role === 'Store' ? <button type="button" className="sv-ibtn" title="Stock movement report" aria-label="Stock movement report" onClick={() => nav('/report-center/storesum')}><Icon name="chart" size={17} /></button> : null}
            </>} />
          {!list.length ? <div className="sv-empty">No item matches. Change the search or clear the filter.</div> : view === 'cards' ? (
            <div className="icards" style={{ padding: 16 }}>
              {list.slice((at - 1) * per, at * per).map((x) => (
                <button key={x.itemId} type="button" className={`icard${x.st.k === 'short' ? ' short' : ''}`} onClick={() => nav(`/stock/${x.itemId}`)}>
                  <span className="ic-top"><Avatar code={x.code} cat={x.cat} /><Tag tone={x.st.tone}>{x.st.label}</Tag></span>
                  <b className="ic-n">{x.name}</b><small className="muted">{x.code}{x.make ? ` · ${x.make}` : ''}</small>
                  <span className="ic-q"><b>{num(x.on)}</b><small>{`${x.uom} on the shelf`}</small></span>
                  <span className="ic-meter" title="Set aside · under review · free">{x.on > 0 ? (
                    <><i className="as" style={{ width: `${Math.min(100, (x.aside / x.on) * 100)}%` }} /><i className="rv" style={{ width: `${Math.min(100, (x.rev / x.on) * 100)}%` }} /><i className="fr" style={{ width: `${Math.max(0, (x.free / x.on) * 100)}%` }} /></>
                  ) : null}</span>
                  <span className="ic-legend"><span><i className="as" />{`aside ${num(x.aside)}`}</span>{x.rev > 0.0005 ? <span><i className="rv" />{`review ${num(x.rev)}`}</span> : null}<span><i className="fr" />{`free ${num(Math.max(0, x.free))}`}</span></span>
                  {x.order > 0.0005 ? <small className="ic-in">{`+${num(x.order)} ${x.uom} coming`}</small> : null}
                </button>
              ))}
            </div>
          ) : (
            <div className="sv-tw">
              <table className="sv-t sv-stack">
                <thead><tr><th>Item</th><th className="r">On the shelf</th><th>Free of the shelf</th><th className="r">Set aside</th><th className="r">PRNs need</th><th className="r">On order</th><th>Status</th>{money ? <th className="r">Value</th> : null}</tr></thead>
                <tbody>{list.slice((at - 1) * per, at * per).map((x) => (
                  <tr key={x.itemId} data-go="1" onClick={() => nav(`/stock/${x.itemId}`)}>
                    <td data-l="Item" style={{ whiteSpace: 'normal', minWidth: 240 }}><b style={{ fontWeight: 500 }}>{x.name}</b><span className="sub">{`${x.code}${x.make ? ` · ${x.make}` : ''}${x.cat ? ` · ${x.cat}` : ''}`}</span></td>
                    <td data-l="On the shelf" className="r num">{q(x.on, x.uom)}</td>
                    <td data-l="Free"><span className="sv-qty" style={{ justifyContent: 'flex-start' }}><span className="sv-bar"><i className={x.rev > 0.0005 ? 'y' : ''} style={{ width: `${x.on > 0 ? Math.max(0, Math.min(100, (x.free / x.on) * 100)) : 0}%` }} /></span><span>{num(Math.max(0, x.free))}</span></span></td>
                    <td data-l="Set aside" className="r num dim">{x.aside > 0.0005 ? num(x.aside) : '—'}</td>
                    <td data-l="PRNs need" className="r num dim">{x.need > 0.0005 ? num(x.need) : '—'}</td>
                    <td data-l="On order" className="r num dim">{x.order > 0.0005 ? num(x.order) : '—'}</td>
                    <td data-l="Status"><Pill tone={x.st.tone === 'stopped' ? 'bad' : x.st.tone === 'done' ? 'ok' : x.st.tone === 'attention' ? 'warn' : 'n'}>{x.st.label}</Pill></td>
                    {money ? <td data-l="Value" className="r num">{M(x.value)}</td> : null}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {list.length ? <footer className="sv-tfoot"><Pager total={list.length} page={at} setPage={setPage} per={per} /></footer> : null}
        </section>
        <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Free is what is on the shelf, less what is set aside for PRNs and what is under review. Click an item for its movement.</p>
      </div>
    </>
  );
}

const KIND = { GRN: 'Received from supplier', DC_OUT: 'Sent on a challan', DC_IN: 'Received on a challan', ADJUST: 'Damage / missing / extra', OPENING: 'Opening stock', ISSUE: 'Issued', RETURN: 'Taken back' };

/** One item, for the store (design/prototype: StoreStockItem). */
export function StoreStockItem() {
  const { itemId } = useParams();
  const { access } = useApp();
  const nav = useNavigate();
  const qs = useStoreQs();
  const [per, setPer] = useState({ from: '', to: '' });
  const [mark, setMark] = useState(false);
  const r = useApi(`/storeops/stock/${itemId}?${qs}${per.from ? `&from=${per.from}` : ''}${per.to ? `&to=${per.to}` : ''}`, [itemId, qs, per.from, per.to]);
  const d = r.data;
  const head = <PageHead back={{ to: '/stock', label: 'Stock' }} title={d ? d.item.name : 'Item'} sub={d ? `${d.item.code} · in ${d.item.uom}` : ''} />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!d) return <>{head}<div className="page-body"><Loading what="the item" /></div></>;
  const u = (v) => q(v, d.item.uom); const x = d.row; const t = new Date().toISOString().slice(0, 10);
  const Row = ({ title, sub, tag, go }) => <button type="button" className="srow" onClick={go}><span className="t"><b>{title}</b><small>{sub}</small></span><Tag tone={tag[1]}>{tag[0]}</Tag></button>;
  const max = Math.max(1, ...d.where.map((w) => w.qty));
  return (
    <>
      {head}
      <div className="page-body">
        <div className="si-head"><Avatar code={d.item.code} cat={d.item.category} size={48} /><span className="t"><small className="muted">Category</small><b style={{ fontSize: '15px' }}>{d.item.category || '—'}</b></span><Tag tone={x.st.tone}>{x.st.label}</Tag>
          <span style={{ flex: 1 }} />
          {access?.role === 'Store' ? <><Btn icon="cart" onClick={() => nav(`/store/requests?item=${d.item.id}`)}>Add to the request cart</Btn><Btn kind="bad" icon="alert" onClick={() => setMark(true)}>Mark damaged or missing</Btn></> : null}</div>
        <Tiles items={[{ label: 'On the shelf', value: u(x.on) }, { label: 'Set aside for PRNs', value: u(x.aside) }, { label: 'Under review', value: u(x.rev), tone: x.rev > 0.0005 ? 'stopped' : '', sub: 'damage / missing waiting for approval' },
          { label: 'Free', value: u(Math.max(0, x.free)), tone: x.free > 0.0005 ? 'done' : '' }, { label: 'Coming in', value: u(x.order), sub: x.pending ? `${u(x.pending)} more waiting approval` : 'on approved orders' }]} />
        <div className="home-2">
          <div className="card"><div className="card-h"><div><h3>Coming in</h3><p>Orders delivering this item to the store</p></div></div>
            <div className="slist">
              {d.incoming.map((o) => { const late = o.status === 'APPROVED' && o.expected && o.expected < t;
                return <Row key={`po${o.poId}`} go={() => nav(`/purchase-orders/${o.poId}`)} title={`${o.docNo} · ${o.supplier}`} sub={`${u(o.left)} still to come${o.got ? ` · ${u(o.got)} received` : ''}`}
                  tag={o.status === 'SUBMITTED' ? ['Order waiting approval', 'neutral'] : late ? [`${daysSince(o.expected)} days late`, 'stopped'] : o.got ? ['Part received', 'attention'] : [`Due ${D(o.expected)}`, 'info']} />; })}
              {d.grns.map((g) => <Row key={`g${g.id}`} go={() => nav(`/grns/${g.id}`)} title={`${g.docNo} · ${g.supplier}`} sub={`${u(g.qty)} received`} tag={[`Received ${D(g.date)}`, 'done']} />)}
              {!d.incoming.length && !d.grns.length ? <div className="empty" style={{ textAlign: 'left' }}>Nothing on order for the store.</div> : null}
            </div></div>
          <div className="card"><div className="card-h"><div><h3>Going out</h3><p>PRNs waiting for it, and challans on the road</p></div></div>
            <div className="slist">
              {d.outs.map((o) => <Row key={`p${o.prn.id}`} go={() => nav(`/store/fulfil/${o.prn.id}`)} title={`${o.prn.docNo} · ${o.prn.site}`} sub={`${u(o.toSend)} to send${o.ready ? ` · ${u(o.ready)} ready now` : ''} · needed ${D(o.prn.need)}`} tag={o.state} />)}
              {d.dcs.map((c) => <Row key={`d${c.id}`} go={() => nav(`/challans/${c.id}`)} title={`${c.docNo} · ${c.to}`} sub={`${u(c.left)} not yet received`} tag={c.status === 'PART_ACK' ? ['Part received', 'stopped'] : ['On the road', 'info']} />)}
              {!d.outs.length && !d.dcs.length ? <div className="empty" style={{ textAlign: 'left' }}>Nothing waiting to go out.</div> : null}
            </div></div>
        </div>
        <Card title="Movement" sub="Every receipt, dispatch and adjustment at the store, oldest first, with the running balance" flush
          act={<div className="gap"><DateRange from={per.from} to={per.to} set={(a, b) => setPer({ from: a, to: b })} /><Btn kind="sm" icon="chart" onClick={() => nav(`/report-center/storeledger?item=${d.item.id}${per.from ? `&from=${per.from}` : ''}${per.to ? `&to=${per.to}` : ''}`)}>As a report</Btn></div>}>
          <Tiles items={[{ label: 'Opening', value: u(d.ledger.open) }, { label: 'In', value: u(d.ledger.in), tone: 'done' }, { label: 'Out', value: u(d.ledger.out) }, { label: 'Closing', value: u(d.ledger.close) }]} />
          <DataTable tools={false} empty="No movement in this period."
            rows={d.ledger.rows.map((m) => ({ date: D(m.date, true), doc: m.doc || '—', w: [KIND[m.kind] || m.kind, m.in ? 'done' : 'info'], in: m.in ? num(m.in) : '', out: m.out ? num(m.out) : '', bal: num(m.bal), by: m.by || '—', _key: m.id,
              onClick: m.refType === 'DC' ? () => nav(`/challans/${m.refId}`) : m.refType === 'GRN' ? () => nav(`/grns/${m.refId}`) : m.refType === 'DMG' ? () => nav(`/store/losses/${m.refId}`) : undefined }))}
            cols={[{ k: 'date', label: 'Date' }, { k: 'doc', label: 'Document', kind: 'code' }, { k: 'w', label: 'What', kind: 'tag' }, { k: 'in', label: 'In', al: 'r' }, { k: 'out', label: 'Out', al: 'r' }, { k: 'bal', label: 'Balance', al: 'r' }, { k: 'by', label: 'By' }]} />
        </Card>
        <Card title="Where it is now" sub={`Central store and every site, in ${d.item.uom}`} flush>
          <div>{d.where.map((w) => (
            <div key={w.id} className="brow"><span><b>{w.name}</b></span><span className="stack"><i className="s1" style={{ width: `${Math.max(0, Math.min(100, (w.qty / max) * 100))}%` }} title={u(w.qty)} /></span><span className="r"><span>{u(w.qty)}</span></span></div>
          ))}</div>
        </Card>
      </div>
      {mark ? <MarkLoss item={d.item.id} onClose={() => setMark(false)} onSaved={r.reload} /> : null}
    </>
  );
}
