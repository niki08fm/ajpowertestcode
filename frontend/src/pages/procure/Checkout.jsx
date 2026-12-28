import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, SearchSelect } from '../../components/ui';
import { Btn, Card, Empty, Banner, Field, Area, Avatar } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { D, M, inr, todayIso } from '../../lib/fmt';
import { plural, r3, clean, q, Tip } from './common';

const TERMS = [['disc', 'Discount %'], ['freight', 'Freight (₹)'], ['fg', 'GST on freight %'], ['credit', 'Credit days'], ['days', 'Delivery days']];
const N = (v) => Number(v) || 0;
const GSTS = ['0', '5', '12', '18', '28'];
const rates = (v) => (GSTS.includes(String(N(v))) ? GSTS : [...GSTS, String(N(v))]);

/** Where an order would deliver each item (design/prototype: ERP.planSplit). */
function planSplit(groups, qty, direct, storeId) {
  const out = {};
  const add = (pl, key, n, who) => { const o = out[pl] || (out[pl] = { items: {}, for: {} }); o.items[key] = r3((o.items[key] || 0) + n); if (who) o.for[who] = 1; };
  Object.keys(qty).forEach((key) => {
    let rem = N(qty[key]); const g = groups.find((x) => x.key === key);
    (g ? g.parts : []).forEach((pt) => {
      if (rem <= 0.0005) return;
      const take = Math.min(rem, pt.qty); rem = r3(rem - take);
      add(pt.srLineId ? storeId : direct[pt.siteId] ? pt.siteId : storeId, key, take, pt.prn || pt.sr);
    });
    if (rem > 0.0005) add(storeId, key, rem, 'stock');
  });
  return out;
}
const landedOf = (items, quotes, t) => {
  let basic = 0; let quoted = 0;
  items.forEach((it) => { const r = N(quotes[it.key]); if (r > 0) { basic += r * N(it.qty); quoted += 1; } });
  return { landed: basic * (1 - N(t.disc) / 100) + N(t.freight), quoted, complete: quoted === items.length && items.length > 0 };
};

/**
 * Checkout (design/prototype: SCR.Checkout). Compare quotes, choose
 * where it goes, then review and send the order for approval.
 */
export default function Checkout() {
  const [params] = useSearchParams();
  const keys = params.get('keys') || ''; const cmp = params.get('cmp') || '';
  const r = useApi(`/procure/checkout?${cmp ? `cmp=${cmp}` : `keys=${encodeURIComponent(keys)}`}`, [keys, cmp]);
  const title = r.data?.old ? (r.data.old.status === 'RETURNED' ? `Fix and resend ${r.data.old.docNo}` : `Place the order from ${r.data.old.docNo}`) : 'Place an order';
  const head = <PageHead back={{ to: '/procure/cart', label: 'Cart' }} title={title} sub="Compare quotes, choose where it goes, then review and send the order for approval." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the order" /></div></>;
  return <>{head}<CheckoutBody key={keys + cmp} data={r.data} /></>;
}

function CheckoutBody({ data }) {
  const nav = useNavigate();
  const toast = useToast();
  const { old, items: its, groups, store, sites, suppliers, terms: houseTerms = [] } = data;
  const SUP = Object.fromEntries(suppliers.map((s) => [s.id, s]));
  const legacy = !!(old && old.status === 'APPROVED');
  const [f, setF0] = useState(() => {
    const sups = old ? old.sups.map((s) => s.supplierId) : suppliers.slice(0, 2).map((s) => s.id);
    const quotes = {}; const terms = {};
    // freight follows the items: it starts at the highest GST among them
    const topGst = String(Math.max(0, ...its.map((it) => N(it.gst ?? 18))));
    suppliers.forEach((s) => {
      const o = old?.sups.find((x) => x.supplierId === s.id);
      quotes[s.id] = Object.fromEntries(its.map((it) => [it.key, o?.rates[it.key] != null ? String(o.rates[it.key]) : '']));
      terms[s.id] = { disc: String(o?.disc || 0), freight: String(o?.freight || 0), fg: o?.freightGst ? String(o.freightGst) : topGst, credit: String(o ? o.credit : s.credit || 30), days: String(o?.days || 7) };
    });
    return { sups, quotes, terms, qty: Object.fromEntries(its.map((it) => [it.key, String(it.qty)])), gst: Object.fromEntries(its.map((it) => [it.key, String(it.gst ?? 18)])),
      chosen: old?.chosen || '', reason: old?.reason || '', direct: { ...(old?.plan?.direct || {}) }, notes: old?.plan?.notes || '',
      // the terms and conditions the order will carry; filled from the house terms when the step is first opened
      tc: old?.plan?.terms ? old.plan.terms.map((x) => ({ ...x })) : null };
  });
  const steps = legacy ? [['del', 'Delivery'], ['tc', 'Terms & conditions'], ['rev', 'Review and place']] : [['cmp', 'Compare quotes'], ['del', 'Delivery'], ['tc', 'Terms & conditions'], ['rev', 'Review and send']];
  const [step, setStep] = useState(steps[0][0]);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const setF = (o) => setF0({ ...f, ...o });
  const go = (st) => { setStep(st); try { window.scrollTo(0, 0); } catch { /* ignore */ } };
  const name = (s) => SUP[s]?.name || 'Supplier';
  if (done) {
    return (
      <div className="page-body"><div className="pack-done">
        <div className="pd-ic"><Icon name="check" size={34} /></div>
        <h2>{`${done.id} ${done.id.includes(' and ') ? 'are' : 'is'} sent for approval`}</h2>
        <p className="muted">{`Once it is approved, ${name(f.chosen)} can deliver.`}</p>
        <div className="gap" style={{ justifyContent: 'center' }}><Btn kind="pri" onClick={() => nav('/procure/orders')}>Track it in Orders</Btn><Btn onClick={() => nav('/procure/cart')}>Back to the cart</Btn></div></div></div>
    );
  }
  if (!its.length) {
    return (<div className="page-body"><Card><Empty title="Nothing to order">Pick items in the cart first.</Empty><div className="gap" style={{ justifyContent: 'center' }}><Btn kind="pri" onClick={() => nav('/procure/cart')}>Open the cart</Btn></div></Card></div>);
  }
  const items = its.map((it) => ({ ...it, qty: N(f.qty[it.key]) }));
  const land = (s) => landedOf(items, f.quotes[s] || {}, { disc: f.terms[s]?.disc, freight: f.terms[s]?.freight });
  let best = null;
  f.sups.forEach((s) => { const l = land(s); if (l.complete && (best == null || l.landed < land(best).landed)) best = s; });
  const chosenOk = f.chosen && f.sups.includes(Number(f.chosen)); const chosenFull = chosenOk && land(f.chosen).complete;
  const needWhy = chosenFull && best && best !== Number(f.chosen) && !f.reason.trim();
  const cmpBlock = !items.some((it) => it.qty > 0) ? 'Every quantity is 0' : !f.sups.length ? 'Add a supplier to compare' : !chosenOk ? 'Choose the supplier to order from' : !chosenFull ? `Type every rate for ${name(f.chosen)}` : needWhy ? `Say why ${name(f.chosen)} and not ${name(best)}` : '';
  const qty = Object.fromEntries(items.filter((it) => it.qty > 0).map((it) => [it.key, it.qty]));
  const split = planSplit(groups, qty, f.direct, store?.id);
  const places = Object.keys(split).sort((a, b) => (Number(a) === store?.id) - (Number(b) === store?.id));
  const placeName = (pl) => (Number(pl) === store?.id ? store.name : sites.find((x) => x.id === Number(pl))?.name || 'Site');
  const itemOf = (k) => its.find((x) => x.key === k) || {};
  const sitesIn = sites.filter((s) => groups.some((g) => qty[g.key] && g.parts.some((pt) => pt.siteId === s.id)));
  const t = chosenOk ? f.terms[f.chosen] : { disc: 0, freight: 0, fg: 0, credit: 0, days: 0 };
  const rateOf = (k) => Math.round(N(f.quotes[f.chosen]?.[k]) * (1 - N(t.disc) / 100) * 100) / 100;
  const basic = Object.keys(qty).reduce((a, k) => a + qty[k] * rateOf(k), 0);
  const gstAmt = Object.keys(qty).reduce((a, k) => a + qty[k] * rateOf(k) * N(f.gst[k]) / 100, 0);
  const freightGst = Math.round(N(t.freight) * N(t.fg)) / 100;
  const total = basic + gstAmt + N(t.freight) + freightGst;
  const stepper = (
    <div className="pk-steps" role="list" aria-label="Steps">{steps.map((x, i) => {
      const at = steps.map((y) => y[0]).indexOf(step); const on = i === at; const past = i < at;
      return <button key={x[0]} type="button" role="listitem" className={`pk-step${on ? ' on' : past ? ' past' : ''}`} disabled={!past} aria-current={on ? 'step' : undefined} onClick={() => past && go(x[0])}><span>{past ? '✓' : i + 1}</span>{x[1]}</button>;
    })}</div>
  );

  /* ---- the comparison sheet, out to Excel and back */
  const download = async () => {
    try {
      const { XL } = await import('../../lib/xlsx');
      const cols = f.sups.concat(suppliers.map((s) => s.id).filter((s) => !f.sups.includes(s)));
      const rows = [[{ v: 'Rate comparison', s: 'title' }], [{ v: `AJ Power Solutions · ${D(todayIso(), true)} · type each supplier’s rate per unit, before GST. Leave a supplier blank if it did not quote.`, s: 'sub' }], [],
        ['Sl', 'Item code', 'Item', 'Unit', 'Qty'].concat(cols.map((s) => name(s)))];
      items.forEach((it, i) => rows.push([i + 1, it.code, it.name, it.uom, it.qty].concat(cols.map((s) => { const v = N(f.quotes[s][it.key]); return v > 0 ? v : ''; }))));
      rows.push([]);
      TERMS.forEach((tm) => rows.push(['', '', { v: tm[1], s: 'bold' }, '', ''].concat(cols.map((s) => N(f.terms[s][tm[0]])))));
      const blob = XL.write([{ name: 'Comparison', headAt: 3, widths: [6, 14, 40, 8, 10].concat(cols.map(() => 24)), rows },
        { name: 'How to fill', wrap: true, widths: [100], rows: [['How to fill the rate comparison'], ['One column per supplier. Type the rate per unit, before GST, against each item. Leave it blank if the supplier did not quote.'], ['Under the items: discount %, freight in rupees before GST, the GST % on freight, credit days and delivery days for each supplier.'], ['Keep the item codes and the supplier names in the heading row as they are. Save the file and upload it on the same screen.']] }]);
      const res = await XL.save(`Rate comparison ${todayIso()}.xlsx`, blob);
      if (res === 'saved') toast('Comparison sheet downloaded. Fill it in and upload it back here.', 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  const upload = async (e) => {
    const file = e.target.files && e.target.files[0]; e.target.value = ''; if (!file) return;
    try {
      const { XL } = await import('../../lib/xlsx');
      const grid = await XL.readFile(file); let head = -1; let cells = [];
      for (let r = 0; r < Math.min(grid.length, 12) && head < 0; r += 1) { cells = grid[r].map((c) => String(c == null ? '' : c).trim().toLowerCase()); if (cells.includes('item code')) head = r; }
      if (head < 0) throw new Error('This is not the comparison sheet: the “Item code” heading was not found. Download the sheet from this screen and fill that.');
      const codeC = cells.indexOf('item code'); const labC = cells.indexOf('item'); const supC = {};
      cells.forEach((c, i) => suppliers.forEach((s) => { if (c && (c === s.name.toLowerCase() || c === String(s.code || '').toLowerCase())) supC[s.id] = i; }));
      if (!Object.keys(supC).length) throw new Error('No supplier names were found in the heading row.');
      const quotes = JSON.parse(JSON.stringify(f.quotes)); const terms = JSON.parse(JSON.stringify(f.terms)); const got = {}; let n = 0;
      grid.slice(head + 1).forEach((row) => {
        const code = String(row[codeC] == null ? '' : row[codeC]).trim().toUpperCase(); const lab = String(labC >= 0 && row[labC] != null ? row[labC] : '').trim().toLowerCase();
        const it = items.find((x) => String(x.code).toUpperCase() === code);
        if (code && it) { n += 1; Object.keys(supC).forEach((s) => { const v = Number(String(row[supC[s]] == null ? '' : row[supC[s]]).replace(/[^0-9.]/g, '')); if (v > 0) { quotes[s][it.key] = String(v); got[s] = 1; } }); return; }
        const key = /discount/.test(lab) ? 'disc' : /gst/.test(lab) ? 'fg' : /freight/.test(lab) ? 'freight' : /credit/.test(lab) ? 'credit' : /delivery/.test(lab) ? 'days' : null;
        if (key) Object.keys(supC).forEach((s) => { const raw = row[supC[s]]; if (raw == null || raw === '') return; const v = Number(String(raw).replace(/[^0-9.]/g, '')); if (Number.isFinite(v)) terms[s][key] = String(v); });
      });
      const sups = f.sups.slice(); Object.keys(got).forEach((s) => { if (!sups.includes(Number(s))) sups.push(Number(s)); });
      if (!Object.keys(got).length) throw new Error('No rates were found against the items on this order.');
      setF({ quotes, terms, sups });
      toast(`Read the rates of ${plural(Object.keys(got).length, 'supplier')} for ${plural(n, 'item')} from ${file.name}.`, 'ok');
    } catch (err) { toast(err.message || 'That file could not be read', 'bad'); }
  };

  const cmpStep = () => {
    const lowOf = (k) => { const vs = f.sups.map((s) => N(f.quotes[s][k])).filter((v) => v > 0); return vs.length ? Math.min(...vs) : 0; };
    const addable = suppliers.filter((s) => !f.sups.includes(s.id));
    const setQ = (s, k, v) => setF({ quotes: { ...f.quotes, [s]: { ...f.quotes[s], [k]: clean(v) } } });
    const setT = (s, k, v) => setF({ terms: { ...f.terms, [s]: { ...f.terms[s], [k]: clean(v) } } });
    return (
      <>
        <Tip n={1} title="Compare the suppliers’ quotes">Type each rate per unit, before GST — or download the sheet, fill it in Excel and upload it back. The lowest landed cost is marked; choose who to order from.</Tip>
        {old && old.status === 'RETURNED' ? <Banner tone="bad"><b>{`Sent back by ${old.returnedBy || 'Management'}:`}</b> {old.returnNote}</Banner> : null}
        <div className="gap ck-tools">
          <Btn icon="down" onClick={download}>Download comparison sheet</Btn>
          <label className="btn"><Icon name="up" />Upload filled sheet<input type="file" accept=".xlsx,.csv" style={{ display: 'none' }} aria-label="Upload the filled comparison sheet" onChange={upload} /></label>
          <span className="sp" style={{ flex: 1 }} />
          <SearchSelect clear width={320} placeholder={addable.length ? 'Add a supplier — type to search' : 'Every supplier is in'} ariaLabel="Add a supplier"
            empty="No supplier by that name" options={addable.map((x) => ({ value: x.id, label: x.name, sub: [x.code, x.city].filter(Boolean).join(' · ') || undefined }))}
            onChange={(v) => setF({ sups: f.sups.concat([Number(v)]) })} />
        </div>
        <div className="card ck-card"><div className="ck-scroll"><table className="ck-mx">
          <thead><tr><th className="it">Item</th><th className="q">Qty</th>{f.sups.map((s) => { const on = Number(f.chosen) === s; return (
            <th key={s} className={`sup${on ? ' on' : ''}`}><span className="sh"><b>{name(s)}</b><small>{`${SUP[s]?.city || ''}${s === best ? ' · lowest' : ''}`}</small>
              <button type="button" className="ck-rm" title={`Take ${name(s)} out of the comparison`} aria-label={`Remove ${name(s)}`} onClick={() => setF({ sups: f.sups.filter((x) => x !== s), chosen: Number(f.chosen) === s ? '' : f.chosen })}>Remove</button></span></th>); })}</tr></thead>
          <tbody>
            {items.map((it) => { const lo = lowOf(it.key); return (
              <tr key={it.key}><td className="it"><span className="fp-i"><Avatar code={it.code} size={30} /><span><b>{it.name}</b><small>{`${it.code}${it.make ? ` · ${it.make}` : ''}${it.last ? ` · last paid ${inr(it.last)}` : ''}`}</small></span></span></td>
                <td className="q"><span className="ck-qty"><input className="inp num" inputMode="decimal" value={f.qty[it.key]} aria-label={`Order quantity, ${it.name}`} onChange={(e) => setF({ qty: { ...f.qty, [it.key]: clean(e.target.value) } })} /><small>{it.uom}</small></span></td>
                {f.sups.map((s) => { const v = f.quotes[s][it.key]; const n = N(v); return (
                  <td key={s} className={`r${n > 0 && n === lo && f.sups.length > 1 ? ' lo' : ''}${Number(f.chosen) === s ? ' on' : ''}`}><input className="inp num" inputMode="decimal" placeholder={it.last ? String(it.last) : ''} value={v} aria-label={`${name(s)} rate for ${it.name}`} onChange={(e) => setQ(s, it.key, e.target.value)} /></td>); })}</tr>); })}
            {TERMS.map((tm) => (
              <tr key={tm[0]} className="ck-tm"><td className="it" colSpan="2">{tm[1]}</td>{f.sups.map((s) => <td key={s} className={`r${Number(f.chosen) === s ? ' on' : ''}`}>{tm[0] === 'fg'
                ? <select className="inp num" value={String(N(f.terms[s].fg))} aria-label={`${tm[1]}, ${name(s)}`} onChange={(e) => setT(s, 'fg', e.target.value)}>{rates(f.terms[s].fg).map((v) => <option key={v} value={v}>{`${v}%`}</option>)}</select>
                : <input className="inp num" inputMode="decimal" value={f.terms[s][tm[0]]} aria-label={`${tm[1]}, ${name(s)}`} onChange={(e) => setT(s, tm[0], e.target.value)} />}</td>)}</tr>
            ))}
            <tr className="ck-totr"><td className="it" colSpan="2">Landed cost<small>quoted − discount + freight, before GST</small></td>{f.sups.map((s) => { const l = land(s); return (
              <td key={s} className={`r${s === best ? ' lo' : ''}${Number(f.chosen) === s ? ' on' : ''}`}><b>{l.complete ? M(l.landed) : `${l.quoted} of ${items.length} quoted`}</b>{s === best ? <small className="good-t">lowest</small> : null}</td>); })}</tr>
            <tr className="ck-pickr"><td className="it" colSpan="2">Order from</td>{f.sups.map((s) => { const on = Number(f.chosen) === s; return (
              <td key={s} className={on ? 'on' : ''}><button type="button" className={`ck-pick${on ? ' on' : ''}`} aria-pressed={on ? 'true' : 'false'} title={on ? 'Click again to undo the choice' : undefined} onClick={() => setF({ chosen: on ? '' : s })}><span className="box" aria-hidden="true">{on ? '✓' : ''}</span>{on ? 'Chosen' : 'Choose'}</button></td>); })}</tr>
          </tbody></table></div>{f.sups.length ? null : <div className="ck-none">No supplier in the comparison. Add one above — type its name.</div>}</div>
        {chosenFull && best && best !== Number(f.chosen) ? (
          <Field label={`Why ${name(f.chosen)} and not ${name(best)}, which lands ${M(land(f.chosen).landed - land(best).landed)} cheaper? Whoever approves the order reads this.`}><Area value={f.reason} onChange={(v) => setF({ reason: v })} /></Field>
        ) : null}
        <small className="muted">Ordering more than the cart holds? The extra comes to the central store as stock. Ordering less leaves the rest in the cart.</small>
        <div className="pk-bar"><Btn onClick={() => nav('/procure/cart')}>Back to the cart</Btn><span className="sp" /><span className={cmpBlock ? 'warn-t' : 'good-t'}>{cmpBlock || `${name(f.chosen)} chosen`}</span>{chosenOk ? <Btn kind="sm" onClick={() => setF({ chosen: '', reason: '' })}>Clear choice</Btn> : null}<Btn kind="pri" disabled={!!cmpBlock} onClick={() => go('del')}>Next: delivery</Btn></div>
      </>
    );
  };
  const whatFor = (pl) => { const o = split[pl]; return o ? Object.keys(o.items).map((k) => `${q(o.items[k], itemOf(k).uom)} ${itemOf(k).name}`).join(', ') : 'nothing'; };
  const delStep = () => {
    const toggle = (site, on) => { const d = { ...f.direct }; if (on) d[site] = true; else delete d[site]; setF({ direct: d }); };
    return (
      <>
        <Tip n={legacy ? 1 : 2} title="Choose where it goes">Like choosing a delivery address. Send a site’s share straight to the site, or let it come to the central store. Anything not sent straight to a site comes to the central store.</Tip>
        {legacy ? <Banner tone="ok">{`${old.docNo} was approved with ${old.chosenName}. Choose the delivery, check the order and place it.`}</Banner> : null}
        <div className="ad-grid">
          {sitesIn.map((x) => { const on = !!f.direct[x.id]; const mine = [];
            groups.forEach((g) => { if (qty[g.key]) g.parts.forEach((pt) => { if (pt.siteId === x.id) mine.push(`${q(pt.qty, itemOf(g.key).uom)} ${itemOf(g.key).name} · ${pt.prn}`); }); });
            return (
              <section key={x.id} className={`ad-card${on ? ' on' : ''}`}>
                <div className="ad-h"><span className="ic"><Icon name="building" size={20} /></span><span className="t"><b>{x.name}</b><small>{x.location || ''}</small></span></div>
                <div className="ad-for"><span className="lbl">This site’s share</span>{mine.join(', ')}</div>
                <div className="seg" role="group" aria-label={`Deliver ${x.name}’s share to`}><button type="button" className={on ? '' : 'on'} aria-pressed={on ? 'false' : 'true'} onClick={() => toggle(x.id, false)}>Central store</button><button type="button" className={on ? 'on' : ''} aria-pressed={on ? 'true' : 'false'} onClick={() => toggle(x.id, true)}>Straight to site</button></div>
                <small className="muted">{on ? 'The supplier delivers to the site; the site receives it and the GRN is made there.' : 'It comes to the central store first, then goes to the site on a challan.'}</small>
              </section>
            ); })}
          <section className="ad-card store">
            <div className="ad-h"><span className="ic"><Icon name="store" size={20} /></span><span className="t"><b>{store?.name || 'Central store'}</b><small>{store?.location || ''}</small></span></div>
            <div className="ad-for"><span className="lbl">Gets</span>{whatFor(String(store?.id))}</div>
            <small className="muted">Everything not sent straight to a site: store indents, extra stock, and the sites’ shares you keep at the store. The store receives it (GRN) and sends PRN material on to its site.</small>
          </section>
        </div>
        <div className="card ad-sum"><b>Deliveries on this order</b>{places.map((pl) => <div key={pl} className="ck-row"><span>{placeName(pl)}</span><span className="muted">{whatFor(pl)}</span></div>)}</div>
        <div className="pk-bar"><Btn onClick={() => (legacy ? nav('/procure/cart') : go('cmp'))}>Back</Btn><span className="sp" /><span className="muted">{plural(places.length, 'delivery address', 'delivery addresses')}</span><Btn kind="pri" onClick={() => { if (!f.tc) setF({ tc: houseTerms.map((x) => ({ title: x.title, text: x.text.replace('{days}', String(N(t.credit) || 30)) })) }); go('tc'); }}>Next: terms & conditions</Btn></div>
      </>
    );
  };
  // the terms and conditions, written on every order: numbered, each a heading and its text
  const tcList = f.tc || [];
  const tcBad = !tcList.length ? 'An order needs its terms and conditions' : tcList.some((x) => !x.title.trim() || !x.text.trim()) ? 'Give every term a heading and its text' : '';
  const tcStep = () => {
    const put = (i, o) => setF({ tc: tcList.map((x, k) => (k === i ? { ...x, ...o } : x)) });
    const move = (i, by) => { const n = tcList.slice(); const [x] = n.splice(i, 1); n.splice(i + by, 0, x); setF({ tc: n }); };
    return (
      <>
        <Tip n={legacy ? 2 : 3} title="Write the terms and conditions">They print on the last page of the purchase order, numbered as here. They start from AJ Power’s standard terms: change any, take out what does not apply, and add what this order needs.</Tip>
        <Card flush>
          <ol className="tc-list">{tcList.map((x, i) => (
            <li key={i} className="tc-row">
              <span className="tc-n">{`${i + 1}.0`}</span>
              <div className="tc-f">
                <input className={`inp${x.title.trim() ? '' : ' bad'}`} placeholder="Heading, e.g. Payment" aria-label={`Term ${i + 1} heading`} value={x.title} maxLength={80} onChange={(e) => put(i, { title: e.target.value })} />
                <textarea className={`inp${x.text.trim() ? '' : ' bad'}`} rows={2} placeholder="What the supplier agrees to" aria-label={`Term ${i + 1} text`} value={x.text} maxLength={800} onChange={(e) => put(i, { text: e.target.value })} />
              </div>
              <span className="tc-a">
                <Btn kind="sm" disabled={!i} title="Move up" onClick={() => move(i, -1)}>↑</Btn>
                <Btn kind="sm" disabled={i === tcList.length - 1} title="Move down" onClick={() => move(i, 1)}>↓</Btn>
                <Btn kind="sm" title="Take this term out" onClick={() => setF({ tc: tcList.filter((_, k) => k !== i) })}>Remove</Btn>
              </span>
            </li>
          ))}</ol>
          <div className="gap tc-foot">
            <Btn kind="sm" icon="plus" onClick={() => setF({ tc: [...tcList, { title: '', text: '' }] })}>Add a term</Btn>
            <Btn kind="sm" onClick={() => setF({ tc: houseTerms.map((x) => ({ title: x.title, text: x.text.replace('{days}', String(N(t.credit) || 30)) })) })}>Start again from the standard terms</Btn>
            <span className="sp" /><span className="muted">{`${tcList.length} ${tcList.length === 1 ? 'term' : 'terms'}`}</span>
          </div>
        </Card>
        <div className="pk-bar"><Btn onClick={() => go('del')}>Back</Btn><span className="sp" />{tcBad ? <span className="warn-t">{tcBad}</span> : null}<Btn kind="pri" disabled={!!tcBad} onClick={() => go('rev')}>Next: review</Btn></div>
      </>
    );
  };
  const revStep = () => {
    const sup = SUP[f.chosen] || {};
    const servedBy = new Set();
    places.forEach((pl) => { if (Number(pl) !== store?.id) servedBy.add(Number(pl)); else Object.keys(split[pl].for).forEach((k) => { groups.forEach((g) => g.parts.forEach((pt) => { if (pt.prn === k && pt.siteId) servedBy.add(pt.siteId); })); }); });
    const gms = [...new Set([...servedBy].map((id) => sites.find((x) => x.id === id)?.gm).filter(Boolean))];
    const poWho = gms.length === 1 ? `${gms[0]} (GM of the project it serves), then Management` : servedBy.size === 1 ? 'Management' : 'Management, then a second Management signer';
    const send = async () => {
      setBusy(true);
      try {
        if (legacy) {
          const out = await api.post(`/procure/orders/${old.id}/place`, { direct: f.direct, gst: Object.fromEntries(items.map((it) => [it.key, N(f.gst[it.key])])), freightGst: N(t.fg), notes: f.notes, terms: tcList });
          toast(out.message, 'ok'); setDone({ id: out.placed.map((p) => p.docNo).join(' and ') });
        } else {
          const out = await api.post('/procure/orders', {
            cmpId: old ? old.id : undefined,
            items: items.map((it) => ({ key: it.key, qty: it.qty })),
            sups: f.sups.map((s) => ({ supplierId: s, disc: N(f.terms[s].disc), freight: N(f.terms[s].freight), freightGst: N(f.terms[s].fg), credit: N(f.terms[s].credit), days: N(f.terms[s].days),
              rates: Object.fromEntries(items.filter((it) => N(f.quotes[s][it.key]) > 0).map((it) => [it.key, N(f.quotes[s][it.key])])) })),
            chosen: Number(f.chosen), reason: f.reason, direct: f.direct, gst: Object.fromEntries(items.map((it) => [it.key, N(f.gst[it.key])])), notes: f.notes, terms: tcList,
          });
          toast(out.message, 'ok'); setDone({ id: out.placed.map((p) => p.docNo).join(' and ') });
        }
      } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
    };
    return (
      <>
        <Tip n={legacy ? 3 : 4} title={legacy ? 'Check the order and place it' : 'Check the order and send it for approval'}>{`The order goes to ${poWho}.`}</Tip>
        <div className="ck-rev">
          <div className="ck-main">
            <Card title={sup.name || '—'} sub={`${sup.city || ''}${sup.gstin ? ` · GSTIN ${sup.gstin}` : ''}`}>
              <div className="kv">{[['Credit', `${N(t.credit)} days`], ['Delivers in', `${N(t.days)} days after the order is approved`], ['Discount', `${N(t.disc)}%`], ['Freight', inr(N(t.freight))]].map((k) => <div key={k[0]}><span className="lbl">{k[0]}</span><b>{k[1]}</b></div>)}</div>
              {f.reason ? <p className="muted" style={{ margin: '10px 0 0' }}>{`Why this supplier: “${f.reason}”`}</p> : best && best === Number(f.chosen) ? <p className="good-t" style={{ margin: '10px 0 0', fontSize: '13px' }}>{`The lowest landed cost of ${plural(f.sups.length, 'quote')}.`}</p> : null}
            </Card>
            <Card title="Items" flush>
              <DataTable tools={false} cols={[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'r', label: 'Rate', al: 'r' },
                { k: 'g', label: 'GST', render: (row) => <select className="inp" style={{ width: '84px' }} aria-label={`GST on ${row.i}`} value={f.gst[row._k]} onChange={(e) => setF({ gst: { ...f.gst, [row._k]: e.target.value } })}>{['0', '5', '12', '18', '28'].map((v) => <option key={v} value={v}>{`${v}%`}</option>)}</select> },
                { k: 'a', label: 'Amount', al: 'r' }]}
                rows={Object.keys(qty).map((k) => ({ i: itemOf(k).name, c: itemOf(k).code, q: q(qty[k], itemOf(k).uom), r: inr(rateOf(k)), a: inr(qty[k] * rateOf(k) * (1 + N(f.gst[k]) / 100)), _k: k, _key: k }))} />
              <div className="ck-tot"><div><span>Basic</span><b>{inr(basic)}</b></div><div><span>GST on items</span><b>{inr(gstAmt)}</b></div>{N(t.freight) ? <><div><span>Freight</span><b>{inr(N(t.freight))}</b></div>
                <div><span className="gap" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>GST on freight <select className="inp" style={{ width: 84 }} aria-label="GST on freight" value={String(N(t.fg))} onChange={(e) => setF({ terms: { ...f.terms, [f.chosen]: { ...t, fg: e.target.value } } })}>{rates(t.fg).map((v) => <option key={v} value={v}>{`${v}%`}</option>)}</select></span><b>{inr(freightGst)}</b></div></> : null}<div className="big"><span>Total</span><b>{inr(total)}</b></div></div>
            </Card>
            <Card title="Deliveries">{places.map((pl) => { const o = split[pl]; const isStore = Number(pl) === store?.id; return (
              <div key={pl} className="ck-del"><span className="ic"><Icon name={isStore ? 'store' : 'building'} size={18} /></span><span className="t"><b>{placeName(pl)}</b><small>{Object.keys(o.items).map((k) => `${q(o.items[k], itemOf(k).uom)} ${itemOf(k).name}`).join(', ')}</small>
                <small className="muted">{`For ${Object.keys(o.for).map((k) => (k === 'stock' ? 'store stock' : k)).join(', ')} · received by ${isStore ? 'the central store' : 'the site'}`}</small></span></div>); })}</Card>
            <Card title="Terms & conditions" sub="Printed on the last page of the purchase order" act={<Btn kind="sm" onClick={() => go('tc')}>Change</Btn>}>
              <ol className="tc-sum">{tcList.map((x, i) => <li key={i}><b>{`${i + 1}.0 ${x.title}`}</b><span className="muted">{` — ${x.text}`}</span></li>)}</ol>
            </Card>
            <Field label="Note to the supplier · optional"><Area value={f.notes} onChange={(v) => setF({ notes: v })} /></Field>
          </div>
          <aside className="ct-sum">
            <h3>{legacy ? 'Place the order' : 'Send for approval'}</h3>
            <div className="ck-row big"><span>Total incl. GST</span><b>{inr(total)}</b></div>
            <div className="ck-row"><span>Supplier</span><b>{sup.name}</b></div>
            <div className="ck-row"><span>Deliveries</span><b>{places.length}</b></div>
            <Btn kind="pri" icon="send" disabled={busy || !!tcBad} onClick={send}>{legacy ? 'Place the order' : 'Send for approval'}</Btn>
            <ol className="ck-next"><li><b>The order is approved</b><small>{`by ${poWho}`}</small></li><li><b>{`${sup.name} delivers`}</b><small>the store and the sites receive it</small></li></ol>
          </aside>
        </div>
        <div className="pk-bar"><Btn onClick={() => go('tc')}>Back</Btn><span className="sp" /><Btn kind="pri" icon="send" disabled={busy || !!tcBad} onClick={send}>{legacy ? 'Place the order' : 'Send for approval'}</Btn></div>
      </>
    );
  };
  return <div className="page-body">{stepper}{step === 'cmp' ? cmpStep() : step === 'del' ? delStep() : step === 'tc' ? tcStep() : revStep()}</div>;
}
