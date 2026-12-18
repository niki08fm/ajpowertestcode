import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Btn, Card, Tag, Empty, Banner, KV } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { D, num, todayIso } from '../../lib/fmt';
import { useStoreQs, plural, LOSS, q, DcPapers } from './common';
import { Tools, Band, Pill } from './kit';
import { Due } from './StoreHome';

const KEYS = { todo: ['ready', 'held', 'wait'], ready: ['ready'], wait: ['wait'], held: ['held'], road: ['road'] };
const dash = (v) => (v > 0.0005 ? num(v) : '—');
const lossTag = (n) => n.tag;

/**
 * PRNs to fulfil (design/prototype: SCR.Fulfil). What the store still has
 * to send — PRN by PRN, or item by item — against the stock on the
 * shelf. A PRN leaves once the site has received everything the store
 * sent; Reports keep it.
 */
export default function Fulfil() {
  const { access } = useApp();
  const nav = useNavigate();
  const qs = useStoreQs();
  const [tab, setTab] = useState('todo');
  const [find, setFind] = useState('');
  const [flt, setFlt] = useState([]);
  const r = useApi(`/storeops/queue?${qs}`, [qs]);
  const st = useApi(`/storeops/stock?${qs}`, [qs]);
  const isStore = access?.role === 'Store';
  const tools = <Tools tabs={[{ k: 'todo', label: 'To send', n: r.data ? r.data.prns.filter((o) => KEYS.todo.includes(o.key)).length : null }, { k: 'road', label: 'On the road', n: r.data ? r.data.prns.filter((o) => o.key === 'road').length : null }, { k: 'item', label: 'By item' }]}
    tab={tab} setTab={setTab} find={find} setFind={setFind} ph="Search PRN, site or item…" filters={FILTERS} flt={flt} setFlt={setFlt} />;
  const head = <PageHead title="PRNs to fulfil" sub="What the store still has to send, PRN by PRN, against the stock on the shelf" actions={tools} />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the PRNs" /></div></>;
  const all = r.data.prns; const live = all.filter((o) => o.key !== 'done'); const gone = all.length - live.length;
  const todo = live.filter((o) => KEYS.todo.includes(o.key)).map((o) => ({ o, s: stateOf(o) }));
  const road = live.filter((o) => o.key === 'road');
  const count = (k) => todo.filter((x) => x.s.k === k).length;
  const lines = todo.reduce((a, x) => a + x.o.lines.filter((l) => l.toSend > 0.0005).length, 0);
  const late = todo.filter((x) => x.o.late).length;
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (o) => `${o.prn.docNo} ${o.prn.site} ${o.lines.map((x) => `${x.code} ${x.name}`).join(' ')}`.toLowerCase();
  const dt = (o) => (o.prn.need ? Math.round((Date.parse(o.prn.need) - Date.parse(todayIso())) / 864e5) : null);
  const passes = (x) => !flt.length || flt.some((k) => (k === 'late' ? x.o.late : k === 'today' ? dt(x.o) === 0 : k === 'wait' ? ['wait', 'held', 'short'].includes(x.s.k) : x.s.k === k));
  const rows = (tab === 'road' ? road.map((o) => ({ o, s: stateOf(o) })) : todo)
    .filter((x) => words.every((w) => hay(x.o).includes(w)) && (tab === 'road' || passes(x)))
    .sort((a, b) => ((a.o.prn.need || '9') < (b.o.prn.need || '9') ? -1 : (a.o.prn.need || '9') > (b.o.prn.need || '9') ? 1 : a.o.prn.id - b.o.prn.id));
  const items = () => {
    const by = new Map();
    todo.filter((x) => words.every((w) => hay(x.o).includes(w))).map((x) => x.o).forEach((o) => o.lines.filter((x) => x.toSend > 0.0005).forEach((x) => {
      const a = by.get(x.itemId) || { x, prns: [], send: 0, ready: 0, held: 0, coming: 0, road: 0 };
      if (!a.prns.includes(o.prn.docNo)) a.prns.push(o.prn.docNo);
      a.send += x.toSend; a.ready += x.ready; a.held += x.held; a.coming += x.coming; a.road += x.road; by.set(x.itemId, a);
    }));
    const rows = st.data?.rows || [];
    return [...by.values()].map((a) => {
      const sr = rows.find((y) => y.itemId === a.x.itemId) || { on: a.x.on, free: 0 };
      const short = Math.round((a.send - a.ready - a.held - a.coming) * 1000) / 1000;
      const s = a.send < 0.0005 ? ['On the road', 'info'] : short > 0.0005 ? [`Short ${num(short)}`, 'stopped'] : a.coming > 0.0005 ? ['Waiting for supplier', 'info'] : a.held > 0.0005 ? ['Part held for review', 'stopped'] : ['Ready', 'done'];
      return { i: a.x.name, c: `${a.x.code} · ${a.x.uom}`, n: a.prns.length, prns: a.prns.slice(0, 3).join(', ') + (a.prns.length > 3 ? ' …' : ''),
        send: dash(a.send), _s_send: a.send, sendTone: a.send > 0.0005 ? 'warn' : '', ready: dash(a.ready), readyTone: a.ready > 0.0005 ? 'good' : '',
        on: num(sr.on), _s_on: sr.on, onTone: sr.on < a.send - a.coming - 0.0005 ? 'bad' : '', free: num(Math.max(0, sr.free)), held: dash(a.held), coming: dash(a.coming), road: dash(a.road),
        st: s, _key: a.x.itemId, onClick: () => nav(`/stock/${a.x.itemId}`) };
    }).sort((a, b) => b._s_send - a._s_send);
  };
  const band = (k) => ({ on: flt.length === 1 && flt[0] === k, go: () => { setTab('todo'); setFlt(flt.length === 1 && flt[0] === k ? [] : [k]); } });
  return (
    <>
      {head}
      <div className="page-body sd">
        <Band items={[
          { k: 'todo', label: 'To send', v: todo.length, unit: todo.length === 1 ? 'PRN' : 'PRNs', color: 'var(--brand)', sub: <>{`${lines} lines`}{late ? <> · <b className="bad">{`${late} late`}</b></> : null}</>, go: () => { setTab('todo'); setFlt([]); } },
          { k: 'ready', label: 'Ready to pack', v: count('ready'), unit: 'PRNs', color: 'var(--g)', sub: 'everything on the shelf', ...band('ready') },
          { k: 'part', label: 'Part ready', v: count('part'), unit: 'PRNs', color: 'var(--y)', sub: 'the rest is short or coming', ...band('part') },
          { k: 'wait', label: 'Waiting', v: count('wait') + count('held') + count('short'), unit: 'PRNs', color: 'oklch(0.50 0.15 255)', sub: 'supplier order, review or short', ...band('wait') },
          { k: 'road', label: 'On the road', v: road.length, unit: 'PRNs', color: 'oklch(0.55 0.04 240)', sub: 'sent, not yet signed at site', go: () => setTab('road') },
        ]} />
        {tab === 'item' ? (
          <section className="sd-pane">
            <DataTable minw={1040} rows={items()} empty="Nothing to send."
              cols={[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'n', label: 'PRNs', al: 'r', sub: 'prns' }, { k: 'send', label: 'To send', al: 'r' }, { k: 'ready', label: 'Ready now', al: 'r' }, { k: 'on', label: 'In store', al: 'r' },
                { k: 'free', label: 'Free', al: 'r' }, { k: 'held', label: 'Held', al: 'r' }, { k: 'coming', label: 'Coming in', al: 'r' }, { k: 'road', label: 'On the road', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }]} />
          </section>
        ) : rows.length ? (
          <section className="sd-pane">
            <table className="sd-t">
              <thead><tr><th>PRN</th><th>Site</th><th>Raised</th><th>Needed</th><th className="r">{tab === 'road' ? 'On the road' : 'Ready on shelf'}</th><th>Where it stands</th><th /></tr></thead>
              <tbody>{rows.map(({ o, s }) => {
                const ls = o.lines.filter((x) => (tab === 'road' ? x.road > 0.0005 : x.toSend > 0.0005));
                const rd = ls.filter((x) => x.ready >= x.toSend - 0.0005).length;
                return (
                  <tr key={o.prn.id} onClick={() => nav(`/store/fulfil/${o.prn.id}`)}>
                    <td className="no">{o.prn.docNo}</td>
                    <td>{o.prn.site}</td>
                    <td><span className="sub2">{`${o.prn.by || '—'} · ${D(o.prn.raised)}`}</span></td>
                    <td><Due need={o.prn.need} /></td>
                    <td className="r">{tab === 'road' ? <span className="num">{plural(ls.length, 'item')}</span>
                      : <span className="rb"><span className="sd-bar w"><i style={{ width: `${ls.length ? (rd / ls.length) * 100 : 0}%` }} className={rd < ls.length ? 'part' : ''} /></span><span className="num">{`${rd} of ${ls.length}`}</span></span>}</td>
                    <td><Pill tone={s.tone}>{s.label}</Pill></td>
                    <td className="r">{tab !== 'road' && isStore && o.lines.some((x) => x.ready > 0.0005)
                      ? <button type="button" className="lnk" onClick={(e) => { e.stopPropagation(); nav(`/store/dispatch/${o.prn.siteId}`); }}>{'Pack →'}</button>
                      : <span className="muted">View</span>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </section>
        ) : <Card><Empty title={words.length || flt.length ? 'Nothing matches' : tab === 'road' ? 'Nothing on the road' : 'Nothing to send'}>{words.length || flt.length ? 'Change the search or clear the filter.' : tab === 'road' ? 'Every challan the store sent has been received at site.' : 'When Procurement tells the store to send something, or orders it to the store for a PRN, it shows here.'}</Empty></Card>}
        <p className="sk-note">{gone ? `${gone}${gone === 1 ? ' PRN has' : ' PRNs have'} been delivered in full and left this list. ` : 'Click a PRN to see every item: asked, sent, to send, on the shelf and ready now. A PRN leaves this list once the site has signed for everything. '}
          <button type="button" className="lnk" onClick={() => nav('/challans')}>Challans sent</button></p>
      </div>
    </>
  );
}

const FILTERS = [{ k: 'late', label: 'Late' }, { k: 'today', label: 'Due today' }, { k: 'ready', label: 'Ready to pack' }, { k: 'part', label: 'Part ready' }, { k: 'wait', label: 'Waiting or short' }];

/** Where a PRN stands for the store, from its lines still to send. */
function stateOf(o) {
  const ls = o.lines.filter((x) => x.toSend > 0.0005);
  if (!ls.length) return { k: 'road', label: 'On the road', tone: 'info' };
  const full = ls.filter((x) => x.ready >= x.toSend - 0.0005).length;
  if (full === ls.length) return { k: 'ready', label: 'Ready to pack', tone: 'ok' };
  if (ls.some((x) => x.ready > 0.0005)) return { k: 'part', label: 'Part ready', tone: 'warn' };
  if (ls.some((x) => x.held > 0.0005)) return { k: 'held', label: 'Held for review', tone: 'bad' };
  if (ls.some((x) => x.coming > 0.0005)) return { k: 'wait', label: 'Waiting for supplier', tone: 'info' };
  return { k: 'short', label: 'Short in store', tone: 'bad' };
}

/** One PRN as the store sees it (design/prototype: SCR.FulfilPrn). */
export function FulfilPrn() {
  const { id } = useParams();
  const { access } = useApp();
  const nav = useNavigate();
  const qs = useStoreQs();
  const r = useApi(`/storeops/queue?${qs}`, [qs]);
  const dcs = useApi(`/indents/${id}`, [id]);
  const losses = useApi(`/storeops/losses?indentId=${id}`, [id]);
  const o = r.data?.prns.find((x) => String(x.prn.id) === String(id));
  const docNo = o?.prn.docNo || dcs.data?.doc_no || dcs.data?.docNo || 'PRN';
  const head = <PageHead back={{ to: '/store/fulfil', label: 'PRNs to fulfil' }} title={docNo} sub="As the store sees it: asked, sent till date, still to send, the stock on the shelf and what is ready now — item by item." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the PRN" /></div></>;
  const ls = o ? o.lines : []; const st = o ? o.st : ['Not the store’s', 'neutral'];
  const tot = (k) => ls.reduce((a, x) => a + x[k], 0);
  const challans = dcs.data?.challans || [];
  const cols = [{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Asked', al: 'r' }]
    .concat(ls.some((x) => Math.abs(x.qty + x.coming - x.asked) > 0.0005) ? [{ k: 'fs', label: 'From the store', al: 'r' }] : [])
    .concat([{ k: 's', label: 'Sent till date', al: 'r' }, { k: 'ts', label: 'To send', al: 'r' }, { k: 'on', label: 'In store', al: 'r' }, { k: 'rd', label: 'Ready now', al: 'r' }])
    .concat(tot('held') > 0.0005 ? [{ k: 'h', label: 'Held', al: 'r' }] : []).concat(tot('coming') > 0.0005 ? [{ k: 'cm', label: 'Coming in', al: 'r' }] : [])
    .concat(tot('road') > 0.0005 ? [{ k: 'rw', label: 'On the road', al: 'r' }] : []).concat([{ k: 'st', label: 'Status', kind: 'tag' }]);
  return (
    <>
      {head}
      <div className="page-body">
        <div className="gap"><Tag tone={st[1]}>{st[0]}</Tag><span style={{ flex: 1 }} />
          <Btn icon="eye" onClick={() => nav(`/indents/${id}`)}>Open the PRN</Btn>
          {o && o.lines.some((x) => x.ready > 0.0005) && access?.role === 'Store' ? <Btn kind="pri" icon="truck" onClick={() => nav(`/store/dispatch/${o.prn.siteId}`)}>{`Pack for ${o.prn.site}`}</Btn> : null}
        </div>
        {o && o.key === 'done' ? <Banner tone="ok">{`Delivered — everything the store had to send on ${o.prn.docNo} has reached ${o.prn.site}. It no longer shows under PRNs to fulfil.`}</Banner> : null}
        {o ? <KV items={[['Site', o.prn.site], ['Raised', D(o.prn.raised), o.prn.by], ['Needed by', D(o.prn.need, true), o.late ? 'late' : ''],
          ['To send', `${ls.filter((x) => x.toSend > 0.0005).length} of ${plural(ls.length, 'item')}`, tot('ready') > 0.0005 ? `${ls.filter((x) => x.ready > 0.0005).length} ready now` : '']]} /> : null}
        <Card title="What to send, item by item" sub="To send is what the store still owes this PRN. In store is on the shelf now; ready now is set aside for this PRN and not held for review." flush>
          <DataTable tools={false} minw={900} cols={cols} empty="The store has nothing to send on this PRN."
            rows={ls.map((x) => {
              const low = x.toSend > 0.0005 && x.on < x.toSend - x.coming - 0.0005;
              return { i: x.name, c: `${x.code} · ${x.uom}`, q: num(x.asked), fs: x.qty + x.coming > 0.0005 ? num(x.qty + x.coming) : '—', s: dash(x.sent),
                ts: dash(x.toSend), tsTone: x.toSend > 0.0005 ? 'warn' : '', on: num(x.on), onTone: low ? 'bad' : '', rd: dash(x.ready), rdTone: x.ready > 0.0005 ? 'good' : '',
                h: dash(x.held), hTone: x.held > 0.0005 ? 'bad' : '', cm: dash(x.coming), rw: dash(x.road), st: x.state, _key: x.itemId, onClick: () => nav(`/stock/${x.itemId}`) };
            })} />
        </Card>
        <Card title="Challans from the store" flush>
          <DataTable tools={false} minw={700} empty="Nothing sent from the store for this PRN yet."
            rows={challans.map((c) => ({ id: c.doc_no, lines: c.line_count ? plural(Number(c.line_count), 'line') : '', from: c.from_name || '—', to: c.to_name || '—', date: D(c.dc_date),
              st: c.status === 'ACKNOWLEDGED' ? ['Received in full', 'done'] : c.status === 'PART_ACK' ? ['Part received', 'stopped'] : c.status === 'DRAFT' ? ['Draft', 'neutral'] : ['On the road', 'info'],
              sign: c.last_ack ? `${c.last_ack.split('|')[0]} · ${D(c.last_ack.split('|')[1])}` : '—',
              x: c.id, _key: c.id, onClick: () => nav(`/challans/${c.id}`) }))}
            cols={[{ k: 'id', label: 'Challan', kind: 'code', sub: 'lines' }, { k: 'from', label: 'From' }, { k: 'to', label: 'To' }, { k: 'date', label: 'Sent' }, { k: 'st', label: 'State', kind: 'tag' }, { k: 'sign', label: 'Last received by' },
              { k: 'x', label: '', render: (row) => <DcPapers id={row.x} /> }]} />
        </Card>
        {(losses.data || []).length ? (
          <Card title="Damage and missing on this PRN" flush>
            <DataTable tools={false} rows={losses.data.map((d) => ({ id: d.docNo, w: d.lines.filter((l) => String(l.indentId) === String(id)).map((l) => `${LOSS[l.kind]} ${q(l.qty, l.uom)} ${l.name}`).join(', '),
              st: lossTag(d), _key: d.id, onClick: () => nav(`/store/losses/${d.id}`) }))}
              cols={[{ k: 'id', label: 'Note', kind: 'code' }, { k: 'w', label: 'What' }, { k: 'st', label: 'Status', kind: 'tag' }]} />
          </Card>
        ) : null}
      </div>
    </>
  );
}
