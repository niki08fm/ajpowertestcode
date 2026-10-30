import { useNavigate } from 'react-router-dom';
import { useApp } from '../../App';
import { moneyShort, plural } from '../../api';
import { useApi, Card, ErrorNote, Loading, Tag } from '../../components/ui';

/**
 * Home for Management and the General Manager (design/prototype,
 * Management Home): four numbers that need them, then what is waiting
 * on them, the projects worst first, the money this month, and every
 * open document across the company.
 *
 * Signatures come from /approvals (routed to the person); the rest from
 * /desk/mgmt, which sees only this login's projects and works every
 * figure out on the server. Before labour throughout: labour joins in
 * a later stage.
 */

const STAGE = {
  NOWO: 'No work order yet',
  NOBOQ: 'Work order in · no BOQ',
  DRAFT: 'BOQ being prepared',
  SUBMITTED: 'BOQ with approval',
};
const HEALTH = {
  late: ['Delayed', 'bad'], risk: ['At risk', 'warn'], ok: ['On track', 'ok'], setup: ['Setting up', 'kind'],
};
const MONTH = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });
const MONTH_LONG = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const change = (now, before) => {
  if (!before) return now ? 'new this month' : 'no change';
  const d = Math.round(((now - before) / Math.abs(before)) * 100);
  return `${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}% vs last month`;
};

/** One row of a short list: what, a line under it, and a note on the right. */
function Row({ t, s, r, tone, onClick }) {
  const inner = (
    <>
      <span className="m"><b>{t}</b>{s && <small>{s}</small>}</span>
      {r != null && <span className="r">{Array.isArray(r) ? <Tag kind={r[1]}>{r[0]}</Tag> : <span className={tone || ''}>{r}</span>}</span>}
    </>
  );
  return onClick
    ? <button type="button" className="mi" onClick={onClick}>{inner}</button>
    : <div className="mi">{inner}</div>;
}

function MiniList({ title, sub, all, allLabel, rows, empty, max = 5 }) {
  return (
    <Card title={title} sub={sub} className="flush"
      actions={all && <button type="button" className="btn sm" onClick={all}>{allLabel || 'See all'}</button>}>
      {rows.length
        ? <div className="mlist">{rows.slice(0, max).map((x) => <Row key={x.k} {...x} />)}</div>
        : <div className="mlist-empty">{empty}</div>}
    </Card>
  );
}

/** Billed and cost, side by side, month by month (₹ lakh). */
function MonthBars({ months }) {
  const top = Math.max(1, ...months.flatMap((m) => [m.billed, m.cost]));
  const L = (v) => Math.round(v / 1e3) / 100;
  return (
    <figure className="hb" aria-label="Billed and cost by month, in lakh rupees">
      <div className="hb-plot">
        {months.map((m) => (
          <div key={m.month} className="hb-g">
            <div className="hb-bars">
              {[['b', m.billed, 'Billed'], ['c', m.cost, 'Cost']].map(([k, v, label]) => (
                <span key={k} className={`hb-b ${k}`} style={{ height: `${(v / top) * 100}%` }}
                  title={`${label} ${MONTH_LONG(m.month)}: ${moneyShort(v)}`}>
                  {v > 0 && <em>{L(v)}</em>}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="hb-x">{months.map((m) => <small key={m.month}>{MONTH(m.month)}</small>)}</div>
      <figcaption className="hb-leg"><span><i className="b" />Billed</span><span><i className="c" />Cost</span><span className="sp" />₹ lakh</figcaption>
    </figure>
  );
}

export default function ManagementHome() {
  const { user, branchId, branchName } = useApp();
  const nav = useNavigate();
  const q = branchId ? `?branchId=${branchId}` : '';
  const ap = useApi(`/approvals${q}`, [branchId]);
  const mg = useApi(`/desk/mgmt${q}`, [branchId]);

  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const d = mg.data;
  const waiting = ap.data?.rows || [];
  const projects = d?.projects || [];
  const thisM = d?.monthly?.at(-1) || { billed: 0, cost: 0 };
  const lastM = d?.monthly?.at(-2) || { billed: 0, cost: 0 };
  const pending = d?.pending || [];
  const openN = pending.reduce((a, x) => a + x.open, 0);
  const lateN = pending.reduce((a, x) => a + x.late, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greet()}, {String(user?.name || '').split(' ')[0]}</h1>
          <p>{today} · {branchId ? `${branchName} branch` : `All ${plural(projects.length, 'project')}`}</p>
        </div>
      </div>
      <div className="page-body">
        {(mg.error || ap.error) && <ErrorNote error={mg.error || ap.error} onRetry={() => { mg.reload(); ap.reload(); }} />}
        {!d && mg.loading ? <Loading what="your home" /> : d && (
          <>
            <div className="tiles">
              <button type="button" className={`tile ${waiting.length ? 'attention' : ''}`} onClick={() => nav('/approvals')}>
                <span className="l">To sign</span>
                <span className="v">{waiting.length}</span>
                <span className="s">{waiting.length ? `oldest waiting ${ap.data.totals.oldestDays || 'under 1'} ${ap.data.totals.oldestDays === 1 ? 'day' : 'days'}` : 'nothing waiting on you'}</span>
              </button>
              <div className={`tile ${d.attention.length ? 'attention' : 'done'}`}>
                <span className="l">Projects needing attention</span>
                <span className="v">{d.attention.length} of {projects.length}</span>
                <span className="s">{d.attention.length ? d.attention.join(', ') : 'every live project is on track'}</span>
              </div>
              <button type="button" className="tile" onClick={() => nav('/billing')}>
                <span className="l">Left to bill</span>
                <span className="v">{moneyShort(d.leftToBill)}</span>
                <span className="s">indented, not billed yet</span>
              </button>
              <div className={`tile ${d.ytd.margin < 0 ? 'stopped' : 'done'}`}>
                <span className="l">Margin this year, before labour</span>
                <span className="v">{moneyShort(d.ytd.margin)}</span>
                <span className="s">{d.ytd.billed ? `${pct(d.ytd.margin, d.ytd.billed)}% of billed since April` : 'nothing billed since April'}</span>
              </div>
            </div>

            <div className="half">
              <MiniList title="Waiting on you" sub="Oldest first · opens to read and sign"
                all={() => nav('/approvals')} allLabel={waiting.length > 5 ? `See all ${waiting.length}` : 'See all'}
                empty="Nothing is waiting for your signature."
                rows={waiting.map((r) => ({
                  k: `${r.type}-${r.id}`, t: `${r.docNo} · ${r.site?.name || r.branch?.name || ''}`,
                  s: [r.summary, r.amount != null ? moneyShort(r.amount) : null].filter(Boolean).join(' · '),
                  r: r.daysWaiting ? `${r.daysWaiting} ${r.daysWaiting === 1 ? 'day' : 'days'}` : 'today',
                  onClick: () => nav('/approvals'),
                }))} />
              <MiniList title="Projects" sub="Worst first · opens the project"
                all={() => nav('/sites')} allLabel={`See all ${projects.length}`}
                empty="No project in view yet."
                rows={projects.map((p) => ({
                  k: p.id, t: p.name,
                  s: `${p.stage === 'LOCKED' ? `${p.indentedPct}% of the work order indented` : STAGE[p.stage] || p.stage}${p.gm ? ` · GM ${p.gm}` : ''}`,
                  r: HEALTH[p.health], onClick: () => nav(`/sites/${p.id}`),
                }))} />
            </div>

            <div className="half">
              <Card title={`Money this month · ${MONTH_LONG(thisM.month || new Date().toISOString().slice(0, 7))}`}
                sub="Before labour · material issued plus site expenses"
                actions={<button type="button" className="btn sm" onClick={() => nav('/reports/pl')}>Profit &amp; loss</button>}>
                <div className="mg-pad mg-mc">
                  <div className="mg-mc-n">
                    {[['Billed', thisM.billed, lastM.billed], ['Cost', thisM.cost, lastM.cost],
                      ['Margin', thisM.billed - thisM.cost, lastM.billed - lastM.cost]].map(([l, v, b]) => (
                      <span key={l}><small>{l}</small><b className={l === 'Margin' && v < 0 ? 'bad-t' : ''}>{moneyShort(v)}</b><em>{change(v, b)}</em></span>
                    ))}
                  </div>
                  <MonthBars months={d.monthly} />
                </div>
              </Card>
              <Card title="Pending across the company" sub={`${plural(openN, 'document')} open · ${lateN} late`} className="flush">
                <div className="mg-tl">
                  {pending.filter((x) => x.open).map((x) => (
                    <div key={x.type} className="mg-tr">
                      <span className="n">{x.label}</span>
                      <span>{x.late ? <Tag kind="bad">{x.late} late</Tag> : null}</span>
                      <span className="o">{x.oldestDays != null ? `oldest ${x.oldestDays === 0 ? 'today' : plural(x.oldestDays, 'day')}` : ''}</span>
                      <b>{x.open}</b>
                    </div>
                  ))}
                  {!openN && <div className="mlist-empty">Nothing is open.</div>}
                </div>
              </Card>
            </div>
          </>
        )}
      </div>
    </>
  );
}
