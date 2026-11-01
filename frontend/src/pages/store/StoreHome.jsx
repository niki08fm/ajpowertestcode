import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Btn, Tag, useRo } from '../../components/proto';
import { Icon } from '../../components/icons';
import { D } from '../../lib/fmt';
import { MarkLoss, itemsText, ageText, daysSince, q, useStoreQs, plural } from './common';

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const Lane = ({ title, dot, list, empty }) => (
  <div className="lane">
    <div className="lane-h"><i style={{ background: dot }} /><b>{title}</b><span className="n">{list.length}</span></div>
    <div className="lane-b">{list.length ? list : <div className="lane-e">{empty}</div>}</div>
  </div>
);
const LCard = ({ go, title, sub, chips }) => (
  <button type="button" className="lcard" onClick={go}>
    <b>{title}</b><span>{sub}</span>
    {chips && chips.length ? <span className="lchips">{chips.map((c, i) => <Tag key={i} tone={c[1]}>{c[0]}</Tag>)}</span> : null}
  </button>
);

/**
 * The store's Home (design/prototype: SCR.StoreHome): a live board of
 * what is going out and coming in, damage and missing waiting for
 * approval, and what is running short. Nothing to customize.
 */
export default function StoreHome() {
  const ro = useRo();
  const { user } = useApp();
  const nav = useNavigate();
  const qs = useStoreQs();
  const [mark, setMark] = useState(false);
  const r = useApi(`/storeops/home?${qs}`, [qs]);
  const now = new Date();
  const hour = now.getHours();
  const hello = `${hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, ${(user?.name || '').split(' ')[0]}`;
  const when = `${DAYS[now.getDay()]} ${now.getDate()} ${MON[now.getMonth()]}, ${now.getFullYear()}${r.data ? `, ${r.data.store.name}` : ''}`;
  const head = <PageHead title={hello} sub={when} />;
  if (r.error) return <>{ro ? null : head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{ro ? null : head}<div className="page-body"><Loading what="the board" /></div></>;
  const d = r.data;
  const t = new Date().toISOString().slice(0, 10);
  const lineText = (ls) => itemsText(ls.map((x) => `${q(x.qty, x.uom)} ${x.name}`));
  const ready = d.queue.map((o) => ({ ...o, ls: o.lines.filter((x) => x.ready > 0.0005).map((x) => ({ ...x, qty: x.ready })) }))
    .filter((o) => o.ls.length).sort((a, b) => ((a.prn.need || '9') < (b.prn.need || '9') ? -1 : 1));
  const waits = d.queue.filter((o) => o.key === 'wait' || o.key === 'held').sort((a, b) => ((a.prn.need || '9') < (b.prn.need || '9') ? -1 : 1));
  const held = d.queue.reduce((a, o) => a + o.lines.filter((x) => x.held > 0.0005).length, 0);
  const act = (o) => (
    <button key={o.t} type="button" className={`hact${o.pri ? ' pri' : ''}`} onClick={o.go}>
      <span className="ic"><Icon name={o.icon} size={20} /></span><span><b>{o.t}</b><small>{o.s}</small></span>
      {o.n != null ? <span className={`n${o.n ? '' : ' z'}`}>{o.n}</span> : null}
    </button>
  );
  const poCard = (x) => (
    <LCard key={x.poId} go={() => nav('/grns')} title={`${x.docNo} · ${x.supplier}`} sub={itemsText(x.still)}
      chips={[[x.late ? `${daysSince(x.expected)} days late` : `due ${D(x.expected)}`, x.late ? 'stopped' : 'info']]} />
  );
  const dueNow = d.inbound.filter((x) => x.late || (x.expected && String(x.expected).slice(0, 10) <= t)).length;
  return (
    <>
      <div className="page-body">
        {ro ? null : (
          <section className="hello" aria-label="Today at the store">
            <div>
              <span className="when"><i />{when}</span>
              <h1>{hello}</h1>
              <p>
                <b>{plural(ready.length, 'PRN')}</b> ready to pack, <b>{waits.length}</b> waiting for stock, <b>{d.road.length}</b> on the road
                {dueNow ? <> and <b>{plural(dueNow, 'delivery', 'deliveries')}</b> due from suppliers</> : null}.
              </p>
              <div className="acts">
                <Btn kind="pri" icon="truck" onClick={() => nav('/store/dispatch')}>Pack & dispatch</Btn>
                <Btn icon="down" onClick={() => nav('/grns')}>Receive a delivery</Btn>
                <Btn icon="check" onClick={() => nav('/store/audit')}>Count the shelves</Btn>
              </div>
            </div>
            <div className="today">
              <button type="button" onClick={() => nav('/store/dispatch')}><b>{ready.length}</b><small>Ready to pack</small></button>
              <button type="button" onClick={() => nav('/challans')}><b>{d.road.length + d.part.length}</b><small>Challans not received in full</small></button>
              <button type="button" onClick={() => nav('/grns')}><b>{d.inbound.length}</b><small>Orders coming in</small></button>
            </div>
          </section>
        )}
        <section className="board">
          <header className="board-h"><h3>Going out</h3><span className="muted">What the store still has to send, and what is on the road. Once the site receives it, it leaves the board.</span><span className="sp" /><Btn kind="sm" onClick={() => nav('/store/fulfil')}>PRNs to fulfil</Btn></header>
          <div className="lanes">
            <Lane title="Waiting for stock" dot="var(--c4)" empty="Nothing waiting for stock." list={waits.map((o) => (
              <LCard key={o.prn.id} go={() => nav(`/store/fulfil/${o.prn.id}`)} title={`${o.prn.docNo} · ${o.prn.site}`}
                sub={lineText(o.lines.filter((x) => x.toSend > 0.0005).map((x) => ({ ...x, qty: x.toSend })))} chips={[o.st].concat(o.late ? [['late', 'stopped']] : [])} />))} />
            <Lane title="Ready to pack" dot="var(--c3)" empty="Nothing waiting to be packed." list={ready.map((o) => {
              const late = o.prn.need && o.prn.need < t;
              return <LCard key={o.prn.id} go={() => nav(`/store/dispatch/${o.prn.siteId}`)} title={`${o.prn.docNo} · ${o.prn.site}`} sub={lineText(o.ls)}
                chips={[[late ? `late · needed ${D(o.prn.need)}` : `needed ${D(o.prn.need)}`, late ? 'stopped' : 'neutral']]} />;
            })} />
            <Lane title="On the road" dot="var(--c1)" empty="Nothing on the road." list={d.road.map((x) => {
              const n = daysSince(x.sentOn);
              return <LCard key={x.id} go={() => nav(`/challans/${x.id}`)} title={`${x.docNo} · ${x.to}`} sub={itemsText(x.what)}
                chips={[[n ? `sent ${n} ${n === 1 ? 'day' : 'days'} ago` : 'sent today', n > 3 ? 'attention' : 'info']].concat(x.vehicle ? [[x.vehicle, 'neutral']] : [])} />;
            })} />
            <Lane title="Part received" dot="var(--c2)" empty="No challan short at a site." list={d.part.map((x) => (
              <LCard key={x.id} go={() => nav(`/challans/${x.id}`)} title={`${x.docNo} · ${x.to}`} sub={`${q(x.left)} not received yet`} chips={[['short at site', 'stopped']]} />))} />
          </div>
        </section>
        <section className="board">
          <header className="board-h"><h3>Coming in</h3><span className="muted">Orders delivering to the store</span><span className="sp" /><Btn kind="sm" onClick={() => nav('/grns')}>Receive</Btn></header>
          <div className="lanes l3">
            <Lane title="Due" dot="var(--c1)" empty="Nothing due." list={d.inbound.filter((x) => !x.late && !x.part).map(poCard)} />
            <Lane title="Late" dot="var(--red)" empty="Nothing late." list={d.inbound.filter((x) => x.late && !x.part).map(poCard)} />
            <Lane title="Part received" dot="var(--c2)" empty="No order part received." list={d.inbound.filter((x) => x.part).map(poCard)} />
          </div>
        </section>
        <div className="home-2">
          <div className="card needs">
            <header className="card-h"><h3>Damage & missing</h3><span className="sp" /><Btn kind="sm" icon="alert" onClick={() => setMark(true)}>Report damage</Btn></header>
            {d.losses.length || held ? (
              <div className="need-list">{d.losses.map((x) => (
                <div key={x.id} className="need"><i className={x.level === 1 ? 'y' : 'n'} />
                  <span className="t"><b>{`${x.docNo} · ${x.what || ''}`}</b><span>{`${x.level === 1 ? 'With Procurement to check' : 'With Management to approve'} · reported ${ageText(x.reportedOn)}`}</span></span>
                  <span className="a"><Btn kind="sm" onClick={() => nav(`/store/losses/${x.id}`)}>Open</Btn></span></div>
              ))}</div>
            ) : <div className="empty" style={{ textAlign: 'left' }}>Nothing waiting. Damage and missing notes appear here until Management has approved them.</div>}
          </div>
          <div className="card needs">
            <header className="card-h"><h3>Running short</h3><span className="sp" /><Btn kind="sm" onClick={() => nav('/stock?flt=short')}>Stock</Btn></header>
            {d.short.length ? (
              <div className="need-list">{d.short.map((x) => (
                <div key={x.itemId} className="need"><i className="r" />
                  <span className="t"><b>{x.name}</b><span>{`${q(Math.max(0, x.free), x.uom)} free · PRNs still need ${q(x.need, x.uom)}${x.order ? ` · ${q(x.order, x.uom)} on order` : ''}`}</span></span>
                  <span className="a"><Btn kind="sm" onClick={() => nav(`/store/requests?item=${x.itemId}`)}>Request</Btn><Btn kind="sm" onClick={() => nav(`/stock/${x.itemId}`)}>Open</Btn></span></div>
              ))}</div>
            ) : <div className="empty" style={{ textAlign: 'left' }}>Nothing is short. Procurement watches this too.</div>}
          </div>
        </div>
      </div>
      {mark ? <MarkLoss onClose={() => setMark(false)} onSaved={r.reload} /> : null}
    </>
  );
}
