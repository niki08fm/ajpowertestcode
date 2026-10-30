import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { useApi, Loading, ErrorNote, useToast, Modal } from '../../components/ui';
import { Btn, Card, Tiles, Banner, Empty } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { withBranch } from '../../api';
import { reportPdf, reportXlsx, saveFile } from '../../lib/reportFiles';
import { pref } from './prefs';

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
export default function ReportPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  return <Report key={`${id}:${params.get('v') || ''}`} id={id} v={params.get('v')} />;
}

function Report({ id, v }) {
  const { user, branchId } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const uid = user.id;
  const saved = v ? pref.get('mine', uid).find((m) => m.id === v) : null;
  const [f, setF] = useState(() => ({ project: 'ALL', ...(saved?.f || {}) }));
  const path = withBranch(`/reports/${id}${f.project !== 'ALL' ? `?siteId=${f.project}` : ''}`, branchId);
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
  const pinned = pins.includes(id);
  const togglePin = () => {
    const n = pinned ? pins.filter((x) => x !== id) : pins.concat([id]);
    setPins(n); pref.set('pins', uid, n);
    toast(pinned ? 'Unpinned from the Report center.' : 'Pinned to the top of the Report center.');
  };
  const head = (
    <PageHead back={{ to: '/report-center', label: 'Report center' }} title={saved ? saved.name : out?.title || 'Report'}
      sub={out?.desc} actions={<Btn kind={pinned ? 'on' : ''} icon="star" onClick={togglePin}>{pinned ? 'Pinned' : 'Pin'}</Btn>} />
  );
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!out) return <>{head}<div className="page-body"><Loading what="the report" /></div></>;

  const has = (k) => out.filters.includes(k);
  const site = out.sites.find((s) => String(s.id) === String(f.project));
  const where = site ? site.name : 'All your sites';
  const fileName = `${out.title}${site ? ` - ${site.name}` : ''}`;
  const download = async (kind) => {
    setDl(false);
    try {
      const fl = ['Period: everything'];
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
  const rows = out.rows.map((x) => (x._go ? { ...x, onClick: () => nav(x._go) } : x));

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
        <div className="gap fbar">
          {out.filters.length
            ? <span className="lbl">Show</span>
            : <span className="muted" style={{ fontSize: '13px' }}>Search, filter, sort or group the rows, then save it as your own report.</span>}
          {has('project') ? (
            <select className={`inp tb-f ${f.project !== 'ALL' ? 'set' : ''}`} value={f.project} aria-label="project"
              onChange={(e) => setF({ ...f, project: e.target.value })}>
              <option value="ALL">Project: all yours</option>
              {out.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : null}
          {f.project !== 'ALL' ? <button type="button" className="btn link" onClick={() => setF({ project: 'ALL' })}>Reset</button> : null}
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
        </div>
        {out.tiles && out.tiles.length ? <Tiles items={out.tiles} /> : null}
        <Card flush foot={out.foot}>
          <DataTable key={v || 'std'} cols={out.cols} rows={rows} tools={out.rows.length > 1} visual={out.rows.length > 3}
            init={saved ? saved.table : undefined} onState={(st) => { tbl.current = st; }}
            minw={Math.max(560, out.cols.length * 110)} empty="Nothing to show for these filters." />
        </Card>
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
