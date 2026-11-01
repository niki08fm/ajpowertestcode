import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Btn, Card, Chips, Tag, Empty, Banner, KV, useFold, FoldHead, Avatar } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { D, num } from '../../lib/fmt';
import { useStoreQs, plural, LOSS, q, DcPapers } from './common';

const KEYS = { todo: ['ready', 'held', 'wait'], ready: ['ready'], wait: ['wait'], held: ['held'], road: ['road'] };
const ORDER = { ready: 0, held: 1, wait: 2, road: 3 };
const dash = (v) => (v > 0.0005 ? num(v) : '—');
const Cell = ({ label, v, cls }) => <span data-l={label} className={cls || ''}>{v}</span>;
const lossTag = (n) => n.tag;
// where a PRN stands at the store, as the card's steps: the queue's own states, nothing new
const STEPS = ['Asked', 'Ready to pack', 'On the road', 'At site'];
const STEP_AT = { wait: 0, held: 0, ready: 1, road: 2, done: 4 };
const Steps = ({ at }) => (
  <div className="wsteps fp-steps" aria-label={`Where it stands: ${STEPS[Math.min(at, 3)]}`}>
    {STEPS.map((l, n) => <div key={l} className={`s ${n < at ? 'done' : n === at ? 'now' : ''}`}><span className="d" />{l}</div>)}
  </div>
);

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
  const [view, setView0] = useState(() => { try { return localStorage.getItem('ajp.fulfilview') || 'prn'; } catch { return 'prn'; } });
  const fold = useFold(find);
  const r = useApi(`/storeops/queue?${qs}`, [qs]);
  const st = useApi(`/storeops/stock?${qs}`, [qs]);
  const isStore = access?.role === 'Store';
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="PRNs to fulfil" sub="What the store still has to send — PRN by PRN, or item by item — against the stock on the shelf. A PRN leaves once the site has received it." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the PRNs" /></div></>;
  const setView = (v) => { setView0(v); try { localStorage.setItem('ajp.fulfilview', v); } catch { /* only a convenience */ } };
  const all = r.data.prns; const live = all.filter((o) => o.key !== 'done'); const gone = all.length - live.length;
  const n = { todo: 0, ready: 0, held: 0, wait: 0, road: 0 };
  live.forEach((o) => { n[o.key] += 1; if (o.key !== 'road') n.todo += 1; });
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (o) => `${o.prn.docNo} ${o.prn.site} ${o.lines.map((x) => `${x.code} ${x.name}`).join(' ')}`.toLowerCase();
  const list = live.filter((o) => KEYS[tab].includes(o.key) && words.every((w) => hay(o).includes(w)))
    .sort((a, b) => ORDER[a.key] - ORDER[b.key] || ((a.prn.need || '9') < (b.prn.need || '9') ? -1 : (a.prn.need || '9') > (b.prn.need || '9') ? 1 : a.prn.id - b.prn.id));
  const chip = (k, l) => ({ label: l, n: n[k], on: tab === k, go: () => setTab(k) });
  const roadTab = tab === 'road';
  const linesOf = (o) => o.lines.filter((x) => (roadTab ? x.road > 0.0005 : x.toSend > 0.0005));
  const ctl = (id) => `fl-${id}`;
  const card = (o) => {
    const sentAll = o.lines.filter((x) => x.toSend < 0.0005).length; const shown = linesOf(o);
    const rest = o.lines.filter((x) => !shown.includes(x));
    const rRoad = rest.filter((x) => x.road > 0.0005).length; const rSend = rest.filter((x) => x.toSend > 0.0005).length; const rDone = rest.length - rRoad - rSend;
    const nI = (k) => `${k}${k === 1 ? ' item ' : ' items '}`;
    const restText = [rSend ? `${nI(rSend)}still to send` : '', rRoad ? `${nI(rRoad)}on the road` : '', rDone ? `${nI(rDone)}delivered` : ''].filter(Boolean).join(' · ');
    const op = fold.is(o.prn.id);
    const toSendN = o.lines.filter((x) => x.toSend > 0.0005).length; const readyN = o.lines.filter((x) => x.ready > 0.0005).length; const roadN = o.lines.filter((x) => x.road > 0.0005).length;
    return (
      <article key={o.prn.id} className={`fp-card${o.late ? ' late' : ''}${op ? ' open' : ''}`}>
        <header className="fp-h">
          <FoldHead open={op} ctl={ctl(o.prn.id)} id={o.prn.docNo} site={o.prn.site} onClick={() => fold.flip(o.prn.id)}
            count={roadTab ? `${plural(roadN, 'item')} on the road` : `${plural(toSendN, 'item')} to send${readyN ? ` · ${readyN} ready now` : ''}`} />
          <Tag tone={o.st[1]}>{o.st[0]}</Tag>
          <Tag tone={o.late ? 'stopped' : 'neutral'}>{`${o.late ? 'late · ' : ''}needed ${D(o.prn.need)}`}</Tag>
          <span className="sp" />
          {o.lines.some((x) => x.ready > 0.0005) && isStore ? <Btn kind="sm pri" icon="truck" onClick={() => nav(`/store/dispatch/${o.prn.siteId}`)}>Pack</Btn> : null}
          <Btn kind="sm" onClick={() => nav(`/store/fulfil/${o.prn.id}`)}>View</Btn>
        </header>
        <div className="fp-sub">{`Raised ${D(o.prn.raised)} by ${o.prn.by || '—'} · ${sentAll} of ${plural(o.lines.length, 'item')} sent by the store`}</div>
        <Steps at={STEP_AT[o.key] ?? 0} />
        {op ? (
          <>
            <div className="fp-t" id={ctl(o.prn.id)}>
              <div className="fp-r fp-hd" aria-hidden="true"><span>Item</span><span>Asked</span><span>Sent till date</span><span>To send</span><span>In store</span><span>Ready now</span><span>Status</span></div>
              {shown.map((x) => {
                const lowShelf = x.toSend > 0.0005 && x.on < x.toSend - x.coming - 0.0005;
                const extra = [x.held > 0.0005 ? `${num(x.held)} held for review` : '', x.coming > 0.0005 ? `${num(x.coming)} coming to the store` : '',
                  x.road > 0.0005 ? `${num(x.road)}${x.short > 0.0005 && x.short >= x.road - 0.0005 ? ' not received at site' : ' on the road'}` : ''].filter(Boolean).join(' · ');
                return (
                  <div key={x.itemId} className="fp-r">
                    <span className="fp-i"><Avatar code={x.code} size={34} /><span><b>{x.name}</b><small>{`${x.code} · ${x.uom}`}</small></span></span>
                    <Cell label="Asked" v={num(x.asked)} /><Cell label="Sent till date" v={dash(x.sent)} />
                    <Cell label="To send" v={dash(x.toSend)} cls="fp-send" />
                    <Cell label="In store" v={num(x.on)} cls={lowShelf ? 'bad-t' : ''} />
                    <Cell label="Ready now" v={dash(x.ready)} cls={x.ready > 0.0005 ? 'good-t' : ''} />
                    <span className="fp-st"><Tag tone={x.state[1]}>{x.state[0]}</Tag>{extra ? <small>{extra}</small> : null}</span>
                  </div>
                );
              })}
            </div>
            {restText ? <div className="fp-more">{`Also on this PRN: ${restText}. `}<button type="button" className="btn link" onClick={() => nav(`/store/fulfil/${o.prn.id}`)}>See every line</button></div> : null}
          </>
        ) : null}
      </article>
    );
  };
  const items = () => {
    const by = new Map();
    list.forEach((o) => linesOf(o).forEach((x) => {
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
  return (
    <>
      {head}
      <div className="page-body">
        <div className="st-tools">
          <label className="tb-s" style={{ flex: '1 1 240px', maxWidth: '420px' }}><Icon name="search" /><input type="search" value={find} placeholder="Find a PRN, site or item" aria-label="Find a PRN, site or item" onChange={(e) => setFind(e.target.value)} /></label>
          {view === 'prn' ? fold.btn(list.map((o) => o.prn.id)) : null}
          <span className="sp" style={{ flex: 1 }} />
          <span className="seg" role="group" aria-label="View"><button type="button" className={view === 'prn' ? 'on' : ''} onClick={() => setView('prn')}>By PRN</button><button type="button" className={view === 'item' ? 'on' : ''} onClick={() => setView('item')}>By item</button></span>
          {isStore && n.ready ? <Btn kind="pri" icon="truck" onClick={() => nav('/store/dispatch')}>Pack & dispatch</Btn> : null}
        </div>
        <Chips items={[chip('todo', 'To send'), chip('ready', 'Ready now'), chip('wait', 'Waiting for stock'), chip('held', 'Held for review'), chip('road', 'On the road')]} />
        {view === 'prn' ? (
          <div className="fp-list">
            {list.map(card)}
            {!list.length ? <Card><Empty title={words.length ? `Nothing matches “${find}”` : tab === 'road' ? 'Nothing on the road' : 'Nothing to send'}>{tab === 'road' ? 'Every challan the store sent has been received at site.' : 'When Procurement tells the store to send something, or orders it to the store for a PRN, it shows here.'}</Empty></Card> : null}
          </div>
        ) : (
          <Card flush foot="To send is everything these PRNs still need from the store. In store is on the shelf now; free is what no PRN or review is holding. Click an item for its stock and movement.">
            <DataTable minw={1040} rows={items()} empty="Nothing to send."
              cols={[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'n', label: 'PRNs', al: 'r', sub: 'prns' }, { k: 'send', label: 'To send', al: 'r' }, { k: 'ready', label: 'Ready now', al: 'r' }, { k: 'on', label: 'In store', al: 'r' },
                { k: 'free', label: 'Free', al: 'r' }, { k: 'held', label: 'Held', al: 'r' }, { k: 'coming', label: 'Coming in', al: 'r' }, { k: 'road', label: 'On the road', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }]} />
          </Card>
        )}
        <p className="muted fp-foot">{gone ? `${gone}${gone === 1 ? ' PRN has' : ' PRNs have'} been delivered in full and left this list. ` : 'A PRN leaves this list once the site has received everything the store sent. '}Every challan stays in Reports, with the site’s acknowledgement slips.{' '}
          <button type="button" className="btn link" onClick={() => nav('/challans')}>Challans sent</button></p>
      </div>
    </>
  );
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
