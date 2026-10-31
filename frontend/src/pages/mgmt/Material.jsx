import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Tiles, Chart } from '../../components/proto';
import { M, num } from '../../lib/fmt';
import { useMonths, ViewSwitch, Statement, HBars, Download, stOut, SelMonth, L } from './common';

export const MAT_FOOT = 'Values at the store rate. Used is what was issued to the people working less what they returned. Lying there now is today’s site stock.';

/** The central store's statement: opening, received, sent, written off, closing. */
export const matStatement = (mt) => {
  const st = mt.store; const rows = [];
  if (st) rows.push({ kind: 'head', label: 'Central store' }, { label: 'Opening stock', indent: 1, vals: [M(st.open)] }, { label: 'Received from suppliers', indent: 1, vals: [M(st.inV)] }, { label: 'Sent to sites', indent: 1, vals: [`− ${M(st.outV)}`] }, { label: 'Written off · damage and missing', indent: 1, vals: [`− ${M(st.lossV)}`] }, { label: 'Closing stock', kind: 'total', vals: [M(st.close)] });
  return rows;
};
/** Each site: received, used, sent on, lying there now. */
export const siteStatement = (mt, open) => {
  const ss = mt.sites.filter((s) => s.recv || s.used || s.hand || s.out);
  return { cols: ['Received', 'Used', 'Sent to other sites', 'Lying there now'],
    rows: ss.map((s) => ({ label: s.name, vals: [M(s.recv), M(s.used), s.out ? M(s.out) : '—', M(s.hand)], go: open ? () => open(s.id) : null }))
      .concat(ss.length > 1 ? [{ label: 'All sites', kind: 'grand', vals: [M(mt.recv), M(mt.used), M(ss.reduce((a, s) => a + s.out, 0)), M(mt.hand)] }] : []) };
};
/** From the supplier to the store, to the sites, to the people working. */
export function Flow({ mt }) {
  const st = mt.store;
  const steps = (st ? [['Received at the store', st.inV, 'from suppliers'], ['Sent to sites', st.outV, 'on challans']] : [])
    .concat([['Received at sites', mt.recv, 'from the store, suppliers and other sites'], ['Used at sites', mt.used, 'issued to the people working, less returns']]);
  const max = Math.max(1, ...steps.map((s) => s[1]));
  return (
    <div className="mg-flow">{steps.map((s, i) => (
      <div key={i} className="mg-fs">{i ? <span className="mg-arr" aria-hidden="true">→</span> : null}<span className="mg-fl">{s[0]}</span><b>{M(s[1])}</b>
        <span className="mg-fb"><i style={{ width: `${Math.max(1, (s[1] / max) * 100)}%` }} /></span><small>{s[2]}</small></div>
    ))}</div>
  );
}
export const usedBars = (mt) => mt.sites.filter((s) => s.used > 0).map((s) => ({ label: s.name, values: [L(s.used)] }));
export const itemBars = (mt) => mt.topItems.slice(0, 6).map((x) => ({ label: x.name, sub: `${num(x.q)} ${x.uom || ''}`, values: [L(x.v)] }));

/**
 * Material (design/prototype: SCR.MgmtMaterial): how material moves
 * through the central store and how the sites use it — a flow and charts,
 * or the store's statement and each site's.
 */
export default function Material() {
  const nav = useNavigate();
  const mo = useMonths();
  const [month, setMonth] = useState(null);
  const [place, setPlace] = useState('ALL');
  const [view, setView] = useState('visual');
  const m = month || mo.now;
  const from = m === 'ALL' ? mo.months[0]?.key : m; const to = m === 'ALL' ? mo.now : m;
  const reps = useApi('/reports');
  const r = useApi(mo.now ? `/mgmt/material?from=${from}&to=${to}&place=${place}${mo.branchId ? `&branchId=${mo.branchId}` : ''}` : null, [from, to, place, mo.now, mo.branchId]);
  const head = <PageHead title="Material" sub="How material moves through the central store and how the sites use it." />;
  const err = mo.error || r.error;
  if (err) return <>{head}<div className="page-body"><ErrorNote error={err} onRetry={() => { mo.reload(); r.reload(); }} /></div></>;
  if (!mo.data || !r.data) return <>{head}<div className="page-body"><Loading what="the store and the sites" /></div></>;
  const mt = r.data;
  const period = m === 'ALL' ? `${mo.name(mo.months[0].key).split(' ')[0]} to ${mo.name(mo.now)}` : mo.name(m);
  const openSite = (id) => nav(`/report-center/consumption?project=${id}`);
  const ss = siteStatement(mt, openSite);
  const tiles = (mt.store ? [{ label: 'Received at the store', value: M(mt.store.inV), sub: period }, { label: 'Sent to sites', value: M(mt.store.outV), sub: `store closing ${M(mt.store.close)}` }] : [])
    .concat(place === 'STORE' && mt.store ? [{ label: 'Written off', value: M(mt.store.lossV), sub: 'damage and missing' }]
      : [{ label: 'Used at sites', value: M(mt.used), sub: 'issued to the people working, less returns' }, { label: 'Lying at sites now', value: M(mt.hand), sub: 'not issued yet' }]);
  const stRows = matStatement(mt);
  return (
    <>
      {head}
      <div className="page-body">
        <div className="mg-bar">
          <SelMonth value={m} set={setMonth} label="Month" withAll months={mo.months} />
          <select className={`inp tb-f ${place !== 'ALL' ? 'set' : ''}`} aria-label="Place" value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="ALL">Store and every site</option><option value="STORE">Central store only</option>
            {mo.sites.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <span className="sp" /><ViewSwitch value={view} set={setView} />
          <Download title={`Material movement - ${period}`} where={period} out={stOut('Line', ['Value'], stRows.concat(ss.rows.map((x) => ({ label: `${x.label} · used`, vals: [x.vals[1]] }))), MAT_FOOT)} />
        </div>
        <Tiles items={tiles} />
        {view === 'visual' ? (
          <>
            <Card title={`How material moved · ${period}`} sub="From the supplier to the store, to the sites, to the people working"><Flow mt={mt} /></Card>
            {place !== 'STORE' ? (
              <>
                <Card title="Received at the store and used at sites, month by month" sub="₹ lakh at the store rate">
                  <Chart groups={mt.allMonths.map((x) => ({ label: x.label, values: [L(x.recv), L(x.used)] }))} series={['Received at the store', 'Used at sites']} cls={['s1', 's3']} unit="₹ lakh" title="Received and used by month" />
                </Card>
                <div className="half">
                  <Card title="Used at each site" sub={`${period} · ₹ lakh`}><HBars groups={usedBars(mt)} title="Used at each site" /></Card>
                  <Card title="Most used items" sub={`${period} · ₹ lakh`}><HBars groups={itemBars(mt)} title="Most used items" /></Card>
                </div>
              </>
            ) : null}
          </>
        ) : (
          <>
            {stRows.length ? <Card title={`Central store · ${period}`} flush foot="Damage and missing come off only after Management approves them."><Statement cols={['Value']} rows={stRows} /></Card> : null}
            {place !== 'STORE' ? <Card title={`Sites · ${period}`} sub="Click a site for its item-by-item consumption" flush foot={MAT_FOOT}><Statement first="Site" cols={ss.cols} rows={ss.rows} /></Card> : null}
          </>
        )}
        <div className="mg-more"><span className="muted">In detail:</span>
          {[['storesum', 'Store stock movement'], ['consumption', 'Consumption at sites'], ['stockall', 'Stock everywhere'], ['reconcile', 'Material reconciliation']]
            .filter((x) => (reps.data?.reports || []).some((y) => y.id === x[0])).map((x) => (
            <button key={x[0]} type="button" className="btn link" onClick={() => nav(`/report-center/${x[0]}`)}>{x[1]}</button>
          ))}
        </div>
      </div>
    </>
  );
}
