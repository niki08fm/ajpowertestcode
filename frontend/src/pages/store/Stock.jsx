import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Btn, Card, Chips, Tag, Tiles, Empty, DateRange, Avatar } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { D, M, num } from '../../lib/fmt';
import { useStoreQs, MarkLoss, q, daysSince } from './common';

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
  const [view, setView0] = useState(() => { try { return localStorage.getItem('ajp.stockview') || 'cards'; } catch { return 'cards'; } });
  const [find, setFind] = useState('');
  const [cat, setCat] = useState('All');
  const [flt, setFlt] = useState(params.get('flt') || 'all');
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Stock" sub="What the store holds: on the shelf, set aside for PRNs, under review and free. Click an item for everything about it." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the stock" /></div></>;
  const setView = (v) => { setView0(v); try { localStorage.setItem('ajp.stockview', v); } catch { /* only a convenience */ } };
  const rows = r.data.rows; const money = r.data.money;
  const cats = [...new Set(rows.map((x) => x.cat).filter(Boolean))].sort();
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = rows.filter((x) => (cat === 'All' || x.cat === cat) && TEST[flt](x) && words.every((w) => `${x.code} ${x.name} ${x.make || ''}`.toLowerCase().includes(w)))
    .sort((a, b) => (b.on > 0) - (a.on > 0) || (a.st.k === 'short' ? -1 : 0) - (b.st.k === 'short' ? -1 : 0) || String(a.name).localeCompare(String(b.name)));
  const chip = (k, l) => ({ label: l, n: rows.filter(TEST[k]).length, on: flt === k, go: () => setFlt(k) });
  return (
    <>
      {head}
      <div className="page-body">
        <div className="st-tools">
          <label className="tb-s" style={{ flex: '1 1 240px', maxWidth: '420px' }}><Icon name="search" /><input type="search" value={find} placeholder="Find an item, code or make" aria-label="Find an item" onChange={(e) => setFind(e.target.value)} /></label>
          <select className={`inp tb-f ${cat !== 'All' ? 'set' : ''}`} aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="All">Category: all</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <span className="sp" style={{ flex: 1 }} />
          <span className="seg" role="group" aria-label="View"><button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button><button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button></span>
          {access?.role === 'Store' ? <Btn kind="sm" icon="chart" onClick={() => nav('/report-center/storesum')}>Stock movement</Btn> : null}
        </div>
        <Chips items={[chip('all', 'All'), chip('short', 'Short'), chip('aside', 'Set aside for PRNs'), chip('review', 'Under review'), chip('free', 'Free'), chip('empty', 'Nothing on the shelf')]} />
        {view === 'cards' ? (
          <div className="icards">
            {list.map((x) => (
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
            {!list.length ? <Empty title="No item matches" /> : null}
          </div>
        ) : (
          <Card flush foot="Free = on the shelf − set aside for PRNs − under review. After orders = free + on order − what open PRNs still need.">
            <DataTable minw={1040} filters={[]} rows={list.map((x) => ({ i: x.name, code: x.code, on: q(x.on, x.uom), _s_on: x.on, aside: q(x.aside, x.uom), rev: x.rev > 0.0005 ? q(x.rev, x.uom) : '—', revTone: x.rev > 0.0005 ? 'bad' : '',
              free: q(Math.max(0, x.free), x.uom), freeTone: x.free > 0 ? 'good' : '', need: q(x.need, x.uom), order: q(x.order, x.uom), after: `${x.after > 0 ? '+' : ''}${q(x.after, x.uom)}`, afterTone: x.after < 0 ? 'bad' : '',
              st: [x.st.label, x.st.tone], val: money ? M(x.value) : '', _key: x.itemId, onClick: () => nav(`/stock/${x.itemId}`) }))}
              cols={[{ k: 'i', label: 'Item', sub: 'code' }, { k: 'on', label: 'On the shelf', al: 'r' }, { k: 'aside', label: 'Set aside', al: 'r' }, { k: 'rev', label: 'Under review', al: 'r' }, { k: 'free', label: 'Free', al: 'r' },
                { k: 'need', label: 'PRNs need', al: 'r' }, { k: 'order', label: 'On order', al: 'r' }, { k: 'after', label: 'After orders', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }].concat(money ? [{ k: 'val', label: 'Value', al: 'r' }] : [])} />
          </Card>
        )}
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
          {access?.role === 'Store' ? <><Btn icon="cart" onClick={() => nav(`/store/requests?item=${d.item.id}`)}>Request from Procurement</Btn><Btn kind="bad" icon="alert" onClick={() => setMark(true)}>Mark damaged or missing</Btn></> : null}</div>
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
