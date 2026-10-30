import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, Modal } from '../../components/ui';
import { Btn, Card, Chips, Empty, Field, Area, Sel, KV, Avatar, useFold, FoldHead, Tag } from '../../components/proto';
import { D, num, inr, todayIso } from '../../lib/fmt';
import { plural, r3, clean, q, z, wordsOf, match, NeedTag, SearchBox, Tip, FillBar, SugChips, WhereSheet } from './common';

const ctl = (id) => `ln-${String(id).replace(/\W/g, '')}`;

/**
 * PRNs (design/prototype: SCR.Decide). Decide each approved PRN line —
 * the store sends it, or you buy it — and follow every decided PRN
 * until it is at site. Store requests are here too.
 */
export default function Decide() {
  const nav = useNavigate();
  const toast = useToast();
  const { branchId } = useApp();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || 'todo');
  const [find, setFind] = useState('');
  const [close, setClose] = useState(null);
  const [busy, setBusy] = useState(false);
  const fold = useFold(find);
  const r = useApi(`/procure/prns${branchId ? `?branchId=${branchId}` : ''}`, [branchId]);
  const head = <PageHead title="PRNs" sub="Decide each approved PRN line — the store sends it, or you buy it — and follow every decided PRN until it is at site. Store requests are here too." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the PRNs" /></div></>;
  const { todo, sr, prog } = r.data;
  const words = wordsOf(find);
  const hay = (p, ls) => `${p.docNo} ${p.site} ${p.by || ''} ${ls.map((l) => `${l.code} ${l.name}`).join(' ')}`;
  const srOpen = sr.filter((x) => x.lines.some((l) => l.left > 0.0005)).length;
  const chip = (k, l, n) => ({ label: l, n, on: tab === k, go: () => setTab(k) });
  const act = async (fn) => {
    setBusy(true);
    try { const out = await fn(); toast(out.message || 'Done.', 'ok'); r.reload(); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const useSug = (p) => act(() => api.post('/procure/prns/suggested', { indentId: p.id }));

  const todoCard = (x) => {
    const p = x.prn; const ls = x.lines; const op = fold.is(p.docNo);
    const ns = ls.filter((l) => l.store > 0.0005).length; const nb = ls.filter((l) => l.buy > 0.0005).length;
    return (
      <article key={p.id} className={`pc-card${p.need && p.need < todayIso() ? ' late' : ''}${op ? ' open' : ''}`}>
        <header className="pc-h"><FoldHead open={op} ctl={ctl(p.docNo)} id={p.docNo} site={p.site} count={`${plural(ls.length, 'item')} to decide`} onClick={() => fold.flip(p.docNo)} /><NeedTag need={p.need} /><span className="sp" /><small className="muted">{`Raised ${D(p.raised)} by ${p.by || '—'}`}</small></header>
        {op ? (
          <div className="pc-t" id={ctl(p.docNo)}>
            <div className="pc-r pc-hd" aria-hidden="true"><span>Item</span><span>To decide</span><span>Free in store</span><span>Suggested</span></div>
            {ls.map((l) => (
              <div key={l.itemId} className="pc-r">
                <span className="fp-i"><Avatar code={l.code} size={34} /><span><b>{l.name}</b><small>{`${l.code} · ${l.uom}`}</small></span></span>
                <span data-l="To decide" className="fp-send">{num(l.toDecide)}</span>
                <span data-l="Free in store" className={l.free > 0.0005 ? 'good-t' : 'muted'}>{l.free > 0.0005 ? num(l.free) : 'none'}</span>
                <span data-l="Suggested"><SugChips x={l} /></span>
              </div>
            ))}
          </div>
        ) : null}
        <footer className="pc-f"><span className="muted">{`Suggested: ${[ns ? `${plural(ns, 'line')} from the store` : '', nb ? `${plural(nb, 'line')} to the cart` : ''].filter(Boolean).join(', ')}${x.done ? ` · ${plural(x.done, 'line')} already decided` : ''}`}</span><span className="sp" />
          <Btn onClick={() => nav(`/procure/prns/${p.id}`)}>Decide line by line</Btn><Btn kind="pri" icon="check" disabled={busy} onClick={() => useSug(p)}>Use suggestion</Btn></footer>
      </article>
    );
  };
  const srCard = (x) => {
    const left = x.lines.filter((l) => l.left > 0.0005).length; const ordered = x.lines.some((l) => l.ord + l.rcv > 0.0005); const op = fold.is(x.docNo);
    return (
      <article key={x.id} className={`pc-card sr${op ? ' open' : ''}`}>
        <header className="pc-h"><FoldHead open={op} ctl={ctl(x.docNo)} id={x.docNo} site={x.store || 'Central store'} count={plural(x.lines.length, 'item')} onClick={() => fold.flip(x.docNo)} /><Tag tone={x.st.tone}>{x.st.label}</Tag><NeedTag need={x.need} /><span className="sp" /><small className="muted">{`Asked ${D(x.date)} by ${x.by || '—'}`}</small></header>
        <div className="pc-for"><span className="lbl">For</span><b>{x.forWhom}</b>{x.note ? <span className="muted">{`“${x.note}”`}</span> : null}</div>
        {op ? (
          <div className="pc-t" id={ctl(x.docNo)}>
            <div className="pc-r pc-hd" aria-hidden="true"><span>Item</span><span>Asked</span><span>In store now</span><span>Where it is</span></div>
            {x.lines.map((l) => (
              <div key={l.lineId} className="pc-r">
                <span className="fp-i"><Avatar code={l.code} size={34} /><span><b>{l.name}</b><small>{`${l.code} · ${l.uom}`}</small></span></span>
                <span data-l="Asked" className="fp-send">{num(l.qty)}</span>
                <span data-l="In store now">{`${num(l.on)}${l.free > 0.0005 && l.free < l.on ? ` · ${num(l.free)} free` : ''}`}</span>
                <span data-l="Where it is" className="pc-sug">{l.rcv > 0.0005 ? <span className="sg sg-ok">{`${num(l.rcv)} received`}</span> : null}{l.ord > 0.0005 ? <span className="sg sg-by">{`${num(l.ord)} ordered`}</span> : null}{l.cart > 0.0005 ? <span className="sg sg-ct">{`${num(l.cart)} in the cart`}</span> : null}{l.left > 0.0005 ? <span className="sg sg-td">{`${num(l.left)} to decide`}</span> : null}</span>
              </div>
            ))}
          </div>
        ) : null}
        <footer className="pc-f"><span className="muted">It is bought for the central store’s own stock and delivered there.</span><span className="sp" />
          {!ordered ? <Btn onClick={() => setClose({ id: x.id, docNo: x.docNo, note: '' })}>Close…</Btn> : null}
          {left ? <Btn kind="pri" icon="cart" disabled={busy} onClick={() => act(() => api.post(`/procure/store-requests/${x.id}/cart`, {}))}>Add to cart</Btn> : <Btn onClick={() => nav('/procure/cart')}>Open the cart</Btn>}</footer>
      </article>
    );
  };
  const progCard = (x) => {
    const p = x.prn; const f = x.fill; const op = fold.is(p.docNo);
    return (
      <article key={p.id} className={`pc-card${p.need && p.need < todayIso() ? ' late' : ''}${op ? ' open' : ''}`}>
        <header className="pc-h"><FoldHead open={op} ctl={ctl(p.docNo)} id={p.docNo} site={p.site} count={plural(f.lines.length, 'item')} onClick={() => fold.flip(p.docNo)} /><NeedTag need={p.need} /><span className="sp" /><span className="pc-pct"><b>{`${Math.round(f.pct.got)}%`}</b> at site</span></header>
        <div className="pc-fill"><FillBar fill={f} /></div>
        {op ? (
          <div className="pc-t" id={ctl(p.docNo)}>
            <div className="pc-r pc-hd pc-r5" aria-hidden="true"><span>Item</span><span>Asked</span><span>From store</span><span>Bought</span><span>At site</span></div>
            {f.lines.map((l) => (
              <div key={l.itemId} className="pc-r pc-r5">
                <span className="fp-i"><Avatar code={l.code} size={30} /><span><b>{l.name}</b><small>{`${l.code} · ${l.uom}`}{l.xfer > 0.0005 ? ` · ${num(l.xfer)} from a site` : ''}{l.cart > 0.0005 ? ` · ${num(l.cart)} in the cart` : ''}</small></span></span>
                <span data-l="Asked">{num(l.asked)}</span><span data-l="From store">{z(l.stock)}</span><span data-l="Bought">{z(l.bought)}</span>
                <span data-l="At site" className={l.got >= l.asked - 0.0005 ? 'good-t' : ''}>{z(l.got)}</span>
              </div>
            ))}
            <div className="pc-open"><button type="button" className="btn link" onClick={() => nav(`/indents/${p.id}`)}>{`Open ${p.docNo} in full`}</button></div>
          </div>
        ) : null}
      </article>
    );
  };
  const shown = tab === 'todo' ? todo.filter((x) => match(words, hay(x.prn, x.lines)))
    : tab === 'sr' ? sr.filter((x) => match(words, `${x.docNo} ${x.forWhom} ${x.lines.map((l) => `${l.code} ${l.name}`).join(' ')}`))
      : prog.filter((x) => match(words, hay(x.prn, x.fill.lines)));
  const keys = shown.map((x) => (x.prn ? x.prn.docNo : x.docNo));
  return (
    <>
      {head}
      <div className="page-body">
        <div className="st-tools"><SearchBox value={find} set={setFind} ph="Find a PRN, site or item" />{fold.btn(keys)}<span className="sp" style={{ flex: 1 }} />
          {todo.length > 1 && tab === 'todo' ? <Btn disabled={busy} onClick={() => act(() => api.post('/procure/prns/suggested', branchId ? { branchId } : {}))}>Use every suggestion</Btn> : null}
          <Btn icon="cart" onClick={() => nav('/procure/cart')}>Cart</Btn></div>
        <Chips items={[chip('todo', 'To decide', todo.length), chip('sr', 'Store requests', srOpen || sr.length), chip('prog', 'Decided · on the way', prog.length)]} />
        {tab === 'todo' ? <Tip n="✓" title="For each line: the store sends it, or you buy it.">The suggestion takes free stock first, for the PRN needed soonest. Use it as it is, or decide line by line.</Tip> : null}
        {tab === 'prog' ? <Tip n="%" title="Everything decided, until it reaches the site.">Green is what the store sent from its own stock, blue is what was bought. Dark is at site; light is still on its way. A PRN leaves this list once all of it is at site.</Tip> : null}
        <div className="fp-list">
          {tab === 'todo' ? shown.map(todoCard) : tab === 'sr' ? shown.map(srCard) : shown.map(progCard)}
          {!shown.length ? (
            <Card><Empty title={words.length ? `Nothing matches “${find}”` : tab === 'todo' ? 'Every approved PRN is decided' : tab === 'sr' ? 'No store requests' : 'Nothing on the way'}>
              {tab === 'todo' ? 'New PRNs show here once their approval is done.' : tab === 'sr' ? 'When the store asks for stock it shows here.' : 'Decided PRNs show here until all of it is at site.'}</Empty></Card>
          ) : null}
        </div>
      </div>
      {close ? (
        <Modal title={`Close ${close.docNo}`} sub="The store sees your reason" onClose={() => setClose(null)}
          footer={<><span className="sp" /><Btn onClick={() => setClose(null)}>Go back</Btn><Btn kind="bad" disabled={busy || close.note.trim().length < 2} onClick={async () => { await act(() => api.post(`/procure/store-requests/${close.id}/close`, { note: close.note }).then(() => ({ message: `${close.docNo} closed.` }))); setClose(null); }}>Close the request</Btn></>}>
          <Field label="Why it is not being bought"><Area value={close.note} onChange={(v) => setClose({ ...close, note: v })} /></Field>
        </Modal>
      ) : null}
    </>
  );
}

/** One PRN, line by line: from the store, buy, split — or ask a site that holds spare (SCR.DecidePrn). */
export function DecidePrn() {
  const { id } = useParams();
  const r = useApi(`/procure/prns/${id}`, [id]);
  if (r.error) return <><PageHead back={{ to: '/procure/prns', label: 'PRNs' }} title="Decide" /><div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <><PageHead back={{ to: '/procure/prns', label: 'PRNs' }} title="Decide" /><div className="page-body"><Loading what="the PRN" /></div></>;
  return <DecideBody key={id} data={r.data} />;
}

function DecideBody({ data }) {
  const nav = useNavigate();
  const toast = useToast();
  const { prn, lines } = data;
  const [where, setWhere] = useState(null);
  const [busy, setBusy] = useState(false);
  const [d, setD] = useState(() => Object.fromEntries(lines.map((x) => [x.itemId, {
    mode: x.buy < 0.0005 ? 'store' : x.store < 0.0005 ? 'buy' : 'split', store: String(x.store), buy: String(x.buy), xferFrom: '', xferQty: '' }])));
  const head = <PageHead back={{ to: '/procure/prns', label: 'PRNs' }} title={`Decide ${prn.docNo}`} sub={`${prn.site} · needed by ${D(prn.need, true)}`} />;
  if (!lines.length) {
    return (<>{head}<div className="page-body"><Card><Empty title="Nothing left to decide on this PRN">Every line is from the store, in the cart, ordered or asked of a site.</Empty>
      <div className="gap" style={{ justifyContent: 'center' }}><Btn onClick={() => nav(`/indents/${prn.id}`)}>Open the PRN</Btn><Btn kind="pri" onClick={() => nav('/procure/prns')}>Back to PRNs</Btn></div></Card></div></>);
  }
  const set = (i, o) => setD({ ...d, [i]: { ...d[i], ...o } });
  const calc = (x) => {
    const s = d[x.itemId]; const fr = Math.max(0, x.free);
    if (s.mode === 'store') return { st: x.toDecide, by: 0, xq: 0, fr };
    if (s.mode === 'buy') return { st: 0, by: x.toDecide, xq: 0, fr };
    return { st: Number(s.store) || 0, by: Number(s.buy) || 0, xq: s.xferFrom ? Number(s.xferQty) || 0 : 0, fr };
  };
  const rows = lines.map((x) => {
    const c = calc(x); const sum = r3(c.st + c.by + c.xq);
    const site = x.sites.find((y) => String(y.siteId) === d[x.itemId].xferFrom);
    c.bad = c.st > c.fr + 0.0005 ? `Only ${q(c.fr, x.uom)} is free in the store` : sum > x.toDecide + 0.0005 ? `That is more than the ${q(x.toDecide, x.uom)} still to decide`
      : site && c.xq > site.holds + 0.0005 ? `${site.name} holds only ${q(site.holds, x.uom)}` : '';
    c.rest = r3(x.toDecide - sum); c.site = site;
    return { x, c };
  });
  const tot = { st: rows.filter((y) => y.c.st > 0.0005).length, by: rows.filter((y) => y.c.by > 0.0005).length, xq: rows.filter((y) => y.c.xq > 0.0005).length };
  const bad = rows.filter((y) => y.c.bad).length; const none = !rows.some((y) => y.c.st + y.c.by + y.c.xq > 0.0005);
  const confirm = async () => {
    setBusy(true);
    try {
      const out = await api.post(`/procure/prns/${prn.id}/decide`, { lines: rows.map((y) => ({ itemId: y.x.itemId, store: y.c.st, buy: y.c.by, xferFrom: y.c.xq ? Number(d[y.x.itemId].xferFrom) : null, xferQty: y.c.xq })) });
      toast(out.message, 'ok'); nav('/procure/prns');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <>
      {head}
      <div className="page-body">
        <KV items={[['Site', prn.site], ['Needed by', D(prn.need, true), prn.need && prn.need < todayIso() ? 'late' : ''], ['Raised by', prn.by || '—', D(prn.raised)], ['Approved by', prn.approvedBy.length ? prn.approvedBy.join(', ') : '—']]} />
        <Tip n="✓" title="Choose for each item: from the store, buy it, or split.">It starts on the suggestion — free stock first. Anything you leave undecided stays here for later.</Tip>
        <div className="dc-lines">{rows.map(({ x, c }) => {
          const s = d[x.itemId];
          const mode = (m, l, dis, tip) => <button type="button" className={`seg-b${s.mode === m ? ' on' : ''}`} aria-pressed={s.mode === m ? 'true' : 'false'} disabled={dis} title={tip || undefined} onClick={() => set(x.itemId, { mode: m })}>{l}</button>;
          const result = c.bad ? <span className="bad-t">{c.bad}</span> : (
            <span className="dc-res">{[c.st > 0.0005 ? <span key="s" className="sg sg-st">{`${num(c.st)} from the store`}</span> : null, c.by > 0.0005 ? <span key="b" className="sg sg-by">{`${num(c.by)} to the cart`}</span> : null,
              c.xq > 0.0005 ? <span key="x" className="sg sg-xf">{`${num(c.xq)} asked of ${c.site?.name || 'a site'}`}</span> : null, c.rest > 0.0005 ? <span key="r" className="sg sg-td">{`${num(c.rest)} left to decide`}</span> : null]}</span>);
          return (
            <section key={x.itemId} className={`dc-line${c.bad ? ' bad' : ''}`}>
              <div className="dc-top"><Avatar code={x.code} size={42} /><span className="t"><b>{x.name}</b><small>{`${x.code} · ${x.uom} · free in store ${num(c.fr)} · last paid ${x.last ? `${inr(x.last)}/${x.uom}` : '—'}`}</small><button type="button" className="btn link sw-wl" onClick={() => setWhere(x.itemId)}>Where it lies</button></span>
                <span className="dp-ready"><small>To decide</small><b>{num(x.toDecide)}</b></span></div>
              <div className="dc-modes"><span className="seg" role="group" aria-label={`How to fulfil ${x.name}`}>{mode('store', 'From the store', c.fr < x.toDecide - 0.0005, c.fr < x.toDecide - 0.0005 ? `Only ${q(c.fr, x.uom)} is free — split it` : '')}{mode('buy', 'Buy it')}{mode('split', x.sites.length ? 'Split or ask a site' : 'Split')}</span>{result}</div>
              {s.mode === 'split' ? (
                <div className="dc-split">
                  <label><span>From the store</span><input className="inp num" inputMode="decimal" value={s.store} aria-label={`From the store, ${x.name}`} onChange={(e) => set(x.itemId, { store: clean(e.target.value) })} /></label>
                  <label><span>Buy</span><input className="inp num" inputMode="decimal" value={s.buy} aria-label={`Buy, ${x.name}`} onChange={(e) => set(x.itemId, { buy: clean(e.target.value) })} /></label>
                  {x.sites.length ? (
                    <label className="w"><span>Ask a site that holds spare</span><span className="gap" style={{ flexWrap: 'nowrap', gap: '6px' }}>
                      <Sel label={`Site to ask, ${x.name}`} blank="No site" value={s.xferFrom} onChange={(v) => set(x.itemId, { xferFrom: v })} options={x.sites.map((y) => [String(y.siteId), `${y.name} · holds ${q(y.holds, x.uom)}`])} />
                      <input className="inp num" style={{ width: '90px' }} inputMode="decimal" placeholder="0" value={s.xferQty} aria-label={`Quantity to ask, ${x.name}`} onChange={(e) => set(x.itemId, { xferQty: clean(e.target.value) })} /></span></label>
                  ) : null}
                </div>
              ) : null}
            </section>
          );
        })}</div>
        <div className="pk-bar"><span className={bad ? 'warn-t' : 'muted'}>{bad ? `Fix ${plural(bad, 'line')} first` : [tot.st ? `${plural(tot.st, 'line')} from the store` : '', tot.by ? `${plural(tot.by, 'line')} to the cart` : '', tot.xq ? `${plural(tot.xq, 'line')} asked of a site` : ''].filter(Boolean).join(' · ') || 'Nothing chosen yet'}</span><span className="sp" />
          <Btn onClick={() => nav('/procure/prns')}>Cancel</Btn><Btn kind="pri" icon="check" disabled={bad > 0 || none || busy} onClick={confirm}>Confirm decisions</Btn></div>
      </div>
      {where ? <WhereSheet itemId={where} onClose={() => setWhere(null)} /> : null}
    </>
  );
}
