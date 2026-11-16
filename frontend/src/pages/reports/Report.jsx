import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { useApi, Loading, ErrorNote, useToast, Modal } from '../../components/ui';
import { Btn, Card, Tiles, Stats, Banner, Empty, Chart, DateRange, PersonPick } from '../../components/proto';
import { Icon } from '../../components/icons';
import DataTable from '../../components/DataTable';
import { withBranch } from '../../api';
import { reportPdf, reportXlsx, saveFile } from '../../lib/reportFiles';
import { pref } from './prefs';
import { DcPapers } from '../store/common';
import { ShareCard } from '../procure/common';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const todayLabel = () => { const d = new Date(); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const MONEY_NAME = { contract: 'contract value', billing: 'billing', cost: 'cost and margin', purchase: 'purchase values', stock: 'stock value', expense: 'expense amounts' };

/**
 * One report (design/prototype: SCR.Report): the filters it has, its
 * tiles, the visual filters and the smart table; Download as PDF or
 * Excel; Pin; Save my version (filters, search, sort, grouping and
 * columns, kept under a name in this browser and listed under My
 * reports). The rows come from the server, already cut to this login.
 */
const F0 = { project: 'ALL', place: 'ALL', from: '', to: '', item: 'ALL', person: '', kind: 'ALL' };
const TONE_ICON = { stopped: 'alert', attention: 'clock', info: 'info', done: 'check' };
const D = (x) => { if (!x) return ''; const p = x.split('-'); return `${Number(p[2])} ${MON[Number(p[1]) - 1]} ${p[0]}`; };

export default function ReportPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  // a link from another report carries its filters in the address
  const given = Object.fromEntries(Object.keys(F0).filter((k) => params.get(k)).map((k) => [k, params.get(k)]));
  return <Report key={`${id}:${params.toString()}`} id={id} v={params.get('v')} given={given} />;
}

function Report({ id, v, given }) {
  const { user, branchId, siteId, storeId, access, canOpen } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const uid = user.id;
  const saved = v ? pref.get('mine', uid).find((m) => m.id === v) : null;
  const [f, setF0] = useState(() => ({ ...F0, ...(saved?.f || {}), ...given }));
  const setF = (o) => setF0({ ...f, ...o });
  const [pick, setPick] = useState(null);
  // Every line, or consolidated: one line of totals for each site (or whatever it is consolidated by)
  const [cons, setCons] = useState('');
  // a report with an overview opens on it; the table is its detail (?face=detail opens the table)
  const [face, setFace] = useState(() => (given.project || saved || new URLSearchParams(window.location.search).get('face') === 'detail' ? 'detail' : 'overview'));
  const q = [f.project !== 'ALL' ? `siteId=${f.project}` : '', f.place !== 'ALL' ? `place=${f.place}` : '', f.from ? `from=${f.from}` : '', f.to ? `to=${f.to}` : '',
    f.item !== 'ALL' ? `item=${f.item}` : '', f.person ? `person=${encodeURIComponent(f.person)}` : '', f.kind !== 'ALL' ? `kind=${f.kind}` : '',
    access?.role === 'Store' && storeId ? `storeId=${storeId}` : ''].filter(Boolean).join('&');
  const path = withBranch(`/reports/${id}${q ? `?${q}` : ''}`, branchId);
  const r = useApi(path, [path]);
  const [dl, setDl] = useState(false);
  const [saving, setSaving] = useState(null);
  const [pins, setPins] = useState(() => pref.get('pins', uid));
  const tbl = useRef(saved?.table || {});

  useEffect(() => {
    const rest = pref.get('recent', uid).filter((x) => x !== id);
    pref.set('recent', uid, [id].concat(rest).slice(0, 8));
  }, [id, uid]);

  const out = r.data;
  // working on one site, a report opens on that site (design: SCR.Report)
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    if (placed || !out) return;
    setPlaced(true);
    if (siteId && f.project === 'ALL' && !saved && !given.project && out.filters.includes('project')
      && out.sites.some((x) => String(x.id) === String(siteId))) setF({ project: String(siteId) });
  }, [out]); // eslint-disable-line react-hooks/exhaustive-deps
  const pinned = pins.includes(id);
  const togglePin = () => {
    const n = pinned ? pins.filter((x) => x !== id) : pins.concat([id]);
    setPins(n); pref.set('pins', uid, n);
    toast(pinned ? 'Unpinned from the Report center.' : 'Pinned to the top of the Report center.');
  };
  const head = (
    // Planning has one report, which its Report center opens directly: back goes home
    <PageHead back={user.department === 'Planning' ? { to: '/', label: 'Home' } : { to: '/report-center', label: 'Report center' }} title={saved ? saved.name : out?.title || 'Report'}
      sub={out?.desc} actions={<Btn kind={pinned ? 'on' : ''} icon="star" onClick={togglePin}>{pinned ? 'Pinned' : 'Pin'}</Btn>} />
  );
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!out) return <>{head}<div className="page-body"><Loading what="the report" /></div></>;

  const has = (k) => out.filters.includes(k);
  const site = out.sites.find((s) => String(s.id) === String(f.project));
  const placeName = f.place !== 'ALL' ? (out.options?.place || []).find((o) => o[0] === String(f.place))?.[1] : null;
  const where = site ? site.name : placeName || 'All your sites';
  const itemName = (out.options?.item || []).find((o) => o[0] === String(f.item))?.[1];
  const fileName = `${out.title}${site ? ` - ${site.name}` : ''}${placeName ? ` - ${placeName}` : ''}${f.person ? ` - ${f.person}` : ''}${f.from || f.to ? ` - ${f.from || 'start'} to ${f.to || 'today'}` : ''}`;
  const nf = (f.project !== 'ALL' ? 1 : 0) + (f.place !== 'ALL' ? 1 : 0) + (f.from || f.to ? 1 : 0) + (f.item !== 'ALL' ? 1 : 0) + (f.person ? 1 : 0) + (f.kind !== 'ALL' ? 1 : 0);
  const download = async (kind) => {
    setDl(false);
    try {
      const fl = [f.person ? `Person: ${f.person}` : '', itemName ? `Item: ${itemName}` : '',
        out.kinds ? (out.kinds.find((k) => k[0] === f.kind) || out.kinds[0])[1] : '',
        f.from || f.to ? `Period: ${f.from ? D(f.from) : 'start'} to ${f.to ? D(f.to) : 'today'}` : 'Period: everything'].filter(Boolean);
      const b = kind === 'pdf' ? reportPdf(out.title, where, out, fl) : reportXlsx(out.title, out, where, fl);
      const res = await saveFile(`${fileName.replace(/[\\/:*?"<>|]/g, '-')}${kind === 'pdf' ? '.pdf' : '.xlsx'}`, b);
      if (res === 'saved') toast(`${out.title} downloaded.`);
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  const snapshot = (name, sid) => ({ id: sid || `v${Date.now().toString(36)}`, rep: id, name, f, table: tbl.current, atLabel: todayLabel() });
  const store = (x, replace) => {
    const list = pref.get('mine', uid).filter((m) => m.id !== x.id);
    pref.set('mine', uid, list.concat([x]));
    toast(replace ? `“${x.name}” updated.` : `“${x.name}” saved to My reports in the Report center.`);
  };
  // what the rows can be consolidated by: a column of words that repeats (site first, then place, supplier, state…)
  const cell = (x) => (Array.isArray(x) ? x[0] : x);
  const gcols = out.rows.length < 3 ? [] : out.cols.filter((c) => c.label && !c.render && c.kind !== 'bar' && c.kind !== 'code' && c.al !== 'r').filter((c) => {
    const n = new Set(out.rows.map((x) => cell(x[c.k])).filter(Boolean)).size; return n >= 2 && n < out.rows.length;
  }).sort((a, c) => { const w = (z) => (/site|project/i.test(`${z.k} ${z.label}`) ? 0 : /where|place|store|supplier|branch/i.test(`${z.k} ${z.label}`) ? 1 : 2); return w(a) - w(c); });
  // a row opens its document only for a login that may open it; otherwise it is not a link
  const rows = out.rows.map((x) => (x._go && canOpen(x._go) ? { ...x, onClick: () => nav(x._go) } : x));

  return (
    <>
      {head}
      <div className="page-body">
        {saved ? (
          <Banner tone="info" act={(
            <div className="gap">
              <Btn kind="sm" onClick={() => store(snapshot(saved.name, saved.id), true)}>Update with what I see now</Btn>
              <Btn kind="sm" onClick={() => nav(`/report-center/${id}`)}>Open the standard report</Btn>
            </div>
          )}>
            <b>{saved.name}</b> — your saved version of {out.title}. Change anything below and update it, or save it again under a new name.
          </Banner>
        ) : null}
        {out.overview ? (
          <div className="ov-switch" role="tablist" aria-label="How to see this report">
            {[['overview', 'Overview', 'All sites at a glance'], ['detail', 'Detail', site ? `${site.name} only` : 'Every line, searchable']].map(([k, l, d]) => (
              <button key={k} type="button" role="tab" aria-selected={face === k} className={face === k ? 'on' : ''}
                onClick={() => { setFace(k); if (k === 'overview' && f.project !== 'ALL') setF({ project: 'ALL' }); }}>
                <b>{l}</b><small>{d}</small>
              </button>
            ))}
          </div>
        ) : null}
        {out.overview && face === 'overview' ? null : <div className="gap fbar">
          {out.filters.length
            ? <span className="lbl">Show</span>
            : <span className="muted" style={{ fontSize: '13px' }}>Search, filter, sort or group the rows, then save it as your own report.</span>}
          {has('project') ? (
            <select className={`inp tb-f ${f.project !== 'ALL' ? 'set' : ''}`} value={f.project} aria-label="Site"
              onChange={(e) => setF({ project: e.target.value })}>
              <option value="ALL">Site: all</option>
              {out.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : null}
          {has('place') && out.options?.place ? (
            <select className={`inp tb-f ${f.place !== 'ALL' ? 'set' : ''}`} value={f.place} aria-label="place" onChange={(e) => setF({ place: e.target.value })}>
              {out.options.place.map((o) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}
            </select>
          ) : null}
          {has('dates') || has('period') ? <DateRange from={f.from} to={f.to} set={(a, b) => setF({ from: a, to: b })} /> : null}
          {has('kind') && out.kinds ? (
            <select className={`inp tb-f ${f.kind !== 'ALL' ? 'set' : ''}`} value={f.kind} aria-label="kind" onChange={(e) => setF({ kind: e.target.value })}>
              {out.kinds.map((k) => <option key={k[0]} value={k[0]}>{k[1]}</option>)}
            </select>
          ) : null}
          {has('person') ? <PersonPick value={f.person} list={out.options?.person || []} set={(p) => setF({ person: p, item: p ? f.item : 'ALL' })} /> : null}
          {has('item') ? (
            <select className={`inp tb-f ${f.item !== 'ALL' ? 'set' : ''}`} value={f.item} aria-label="item" onChange={(e) => setF({ item: e.target.value })}>
              <option value="ALL">Item: all</option>
              {(out.options?.item || []).map((o) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}
            </select>
          ) : null}
          {nf ? <button type="button" className="btn link" onClick={() => setF0({ ...F0 })}>Reset</button> : null}
          {gcols.length ? (
            <span className="rp-cons">
              <span className="seg" role="group" aria-label="Every line or consolidated">
                <button type="button" className={cons ? '' : 'on'} onClick={() => setCons('')}>Every line</button>
                <button type="button" className={cons ? 'on' : ''} onClick={() => setCons(cons || gcols[0].k)}>Consolidated</button>
              </span>
              {cons ? (
                <select className="inp tb-f set" aria-label="Consolidate by" value={cons} onChange={(e) => setCons(e.target.value)}>
                  {gcols.map((c) => <option key={c.k} value={c.k}>{`By ${String(c.label).toLowerCase()}`}</option>)}
                </select>
              ) : null}
            </span>
          ) : null}
          <span className="sp" style={{ flex: 1 }} />
          <span className="dl-wrap">
            <Btn kind="sm" icon="down" onClick={() => setDl(!dl)}>Download</Btn>
            {dl ? (
              <div className="dl-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => download('pdf')}>PDF</button>
                <button type="button" role="menuitem" onClick={() => download('xlsx')}>Excel</button>
              </div>
            ) : null}
          </span>
          <Btn kind="sm" icon="person" onClick={() => setSaving({ name: saved ? `${saved.name} (copy)` : `${out.title} — mine` })}>
            {saved ? 'Save as new' : 'Save my version'}
          </Btn>
        </div>}
        {out.overview && face === 'overview' ? (
          <>
            {out.tiles && out.tiles.length ? <Stats items={out.tiles.map((t) => ({ ...t, tone: t.tone || 'neutral', icon: TONE_ICON[t.tone] }))} /> : null}
            <Overview ov={out.overview} onPick={(sid) => { setF({ project: String(sid) }); setFace('detail'); }} />
          </>
        ) : null}
        {out.overview && face === 'detail' && site ? (
          <div className="ov-only">
            <span>Showing <b>{site.name}</b> only</span>
            <button type="button" className="btn link" onClick={() => setF({ project: 'ALL' })}>Show every site</button>
            <button type="button" className="btn link" onClick={() => { setF({ project: 'ALL' }); setFace('overview'); }}>Back to the overview</button>
          </div>
        ) : null}
        {!out.overview && out.tiles && out.tiles.length ? <Tiles items={out.tiles} /> : null}
        {out.overview && face === 'overview' ? null : <>
        {out.share ? <ShareCard share={out.share} picked={pick} onPick={setPick} /> : null}
        {out.chart ? (() => {
          const hay = out.rows.map((x) => out.cols.map((c) => { const val = x[c.k]; return Array.isArray(val) ? val.join(' ') : val == null ? '' : String(val); }).join(' ').toLowerCase());
          const pickable = out.chart.horizontal && out.chart.groups.some((g) => hay.some((h) => h.includes(String(g.label).toLowerCase())));
          return (
            <Card title={out.chart.title} sub={`${out.chart.unit ? `${out.chart.unit} · ` : ''}${pickable ? 'click a bar to show only those rows below' : ''}`}>
              <Chart groups={out.chart.groups} series={out.chart.series} horizontal={out.chart.horizontal} max={out.chart.max}
                unit={out.chart.horizontal ? null : out.chart.unit} title={out.chart.title} picked={pickable ? pick : null} onPick={pickable ? setPick : null} />
            </Card>
          );
        })() : null}
        <Card flush foot={out.foot}>
          <DataTable key={`${v || 'std'}:${cons}`} groupBy={cons || undefined} totalsOnly={!!cons} cols={rows.some((x) => x._dc) ? out.cols.concat([{ k: 'x', label: '', render: (x) => (x._dc ? <DcPapers id={x._dc} /> : null) }]) : out.cols} rows={rows} tools={out.rows.length > 1} visual={!out.plain && out.rows.length > 3} pick={pick}
            init={saved ? saved.table : undefined} onState={(st) => { tbl.current = st; }}
            minw={Math.max(560, out.cols.length * 110)} empty="Nothing to show for these filters." />
        </Card>
        </>}
        {out.hidden && out.hidden.length ? (
          <Banner tone="info">{`Columns with ${out.hidden.map((k) => MONEY_NAME[k]).join(', ')} are not shown to a ${user.department} login.`}</Banner>
        ) : null}
        {!out.rows.length && !out.cols.length ? <Card><Empty title="Nothing to show" /></Card> : null}
      </div>
      {saving ? (
        <Modal title="Save my version" sub="Keeps the filters, search, sorting, grouping and columns you have now. It appears under My reports."
          onClose={() => setSaving(null)}
          footer={<>
            <span className="sp" />
            <Btn onClick={() => setSaving(null)}>Cancel</Btn>
            <Btn kind="pri" disabled={!saving.name.trim()} onClick={() => {
              const x = snapshot(saving.name.trim()); store(x); setSaving(null); nav(`/report-center/${id}?v=${x.id}`);
            }}>Save</Btn>
          </>}>
          <label className="field"><span>Name</span>
            <input className="inp" type="text" value={saving.name} onChange={(e) => setSaving({ name: e.target.value })} />
          </label>
          <p className="muted" style={{ fontSize: '13px', margin: '10px 0 0' }}>
            {`Saved for ${user.name} in this browser. The numbers stay live: opening it later shows today’s data with your settings.`}
          </p>
        </Modal>
      ) : null}
    </>
  );
}

/**
 * A report's overview face: one line per site, a bar and a figure, or a row
 * of cells (one per department). A click opens the detail, cut to that site.
 */
function Overview({ ov, onPick }) {
  return (
    <Card title={ov.title} sub={ov.sub} flush>
      {!ov.rows.length ? <Empty title="Nothing here">{ov.empty || 'No site to show.'}</Empty> : ov.cells ? (
        <div className="ov ov-cells" style={{ '--n': ov.cells.length }}>
          <div className="ov-hd"><span />{ov.cells.map((c) => <span key={c}>{c}</span>)}<span /></div>
          {ov.rows.map((r) => (
            <button key={r.id} type="button" className="ov-r" onClick={() => onPick(r.id)}>
              <span className="ov-n"><b>{r.name}</b><small>{r.note ? <span className="ov-flag">{r.note}</span> : r.sub}</small></span>
              {r.cells.map((c, i) => (
                <span key={i} className={`ov-c ${c.tone || ''}`} data-l={ov.cells[i]}>
                  <span className="ov-cv">{c.p}%</span><span className="ov-bar"><i style={{ width: `${c.p}%` }} /></span>
                </span>
              ))}
              <Icon name="chevronRight" size={16} />
            </button>
          ))}
        </div>
      ) : (
        <div className="ov">
          {ov.steps ? <div className="ov-steps"><span />{<span className="ov-scale">{ov.steps.map((x) => <i key={x}>{x}</i>)}</span>}<span /></div> : null}
          {ov.rows.map((r) => (
            <button key={r.id} type="button" className={`ov-r ${r.tone || ''}`} onClick={() => onPick(r.id)}>
              <span className="ov-n"><b>{r.name}</b><small>{r.sub}</small></span>
              <span className="ov-b"><span className="ov-bar"><i style={{ width: `${Math.max(r.p, r.p ? 3 : 0)}%` }} /></span>{r.note ? <small>{r.note}</small> : null}</span>
              <span className="ov-v">{r.value}</span>
              <Icon name="chevronRight" size={16} />
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}
