import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { useApi, Loading, ErrorNote } from '../../components/ui';
import { Card, Empty } from '../../components/proto';
import { Icon } from '../../components/icons';
import { withBranch } from '../../api';
import { pref, AREA_IC } from './prefs';
import { ConsolForm } from '../mgmt/Consol';

/**
 * The Report center (design/prototype: SCR.ReportCenter). Find a report,
 * pin the ones you use; your saved versions sit under My reports and the
 * last ones you opened under Recent. Every report, and its row count, is
 * the server's answer for this login: only its projects, only the money
 * it may see.
 */
export default function ReportCenter() {
  const { user, branchId, access } = useApp();
  const nav = useNavigate();
  const uid = user.id;
  const r = useApi(withBranch('/reports', branchId), [branchId]);
  const [q0, setQ] = useState('');
  const [pins, setPins] = useState(() => pref.get('pins', uid));
  const [mine0, setMine] = useState(() => pref.get('mine', uid));

  const faces = r.data?.reports?.length && r.data.reports.every((x) => x.overview);
  const head = (
    <PageHead back={{ to: '/', label: 'Home' }} title="Report center"
      sub={faces ? 'Every report opens on an overview of your sites. Switch to Detail for every line, to search, filter and download.'
        : 'Pick a report. It opens complete; then choose a site, a period, or Consolidated for totals.'} />
  );
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="your reports" /></div></>;

  const reps = r.data.reports;
  // a login with one report goes straight to it (Planning: amendments and lines past the estimate)
  if (reps.length === 1) return <Navigate to={`/report-center/${reps[0].id}`} replace />;
  const q = q0.trim().toLowerCase();
  const mine = mine0.filter((m) => reps.some((x) => x.id === m.rep));
  const recent = pref.get('recent', uid).filter((id) => reps.some((x) => x.id === id)).slice(0, 4);
  const match = (x) => (!q || `${x.title} ${x.desc} ${x.area}`.toLowerCase().includes(q));
  const togglePin = (id) => { const n = pins.includes(id) ? pins.filter((x) => x !== id) : pins.concat([id]); setPins(n); pref.set('pins', uid, n); };
  const byId = (id) => reps.find((x) => x.id === id);
  // a report with a page of its own opens there
  const open = (id, extra = '') => nav(reps.find((x) => x.id === id)?.page || `/report-center/${id}${extra}`);

  const card = (x) => {
    const on = pins.includes(x.id); const n = x.rows;
    return (
      <div key={x.id} className="rcard">
        <button type="button" className="rc-open" onClick={() => open(x.id)}>
          <span className="rc-ic"><Icon name={AREA_IC[x.area] || 'chart'} size={18} /></span>
          <span className="rc-t"><b>{x.title}</b><small>{x.desc}</small></span>
          {n != null ? <span className="rc-n">{`${n}${n === 1 ? ' row' : ' rows'}`}</span> : null}
        </button>
        <button type="button" className={`rc-pin ${on ? 'on' : ''}`} aria-pressed={on ? 'true' : 'false'}
          title={on ? 'Unpin' : 'Pin to the top'} aria-label={`${on ? 'Unpin ' : 'Pin '}${x.title}`} onClick={() => togglePin(x.id)}>
          <Icon name="star" size={16} />
        </button>
      </div>
    );
  };
  const mineCard = (m) => {
    const base = byId(m.rep);
    const filtered = m.table && (m.table.q || Object.values(m.table.flt || {}).some(Boolean));
    return (
      <div key={m.id} className="rcard">
        <button type="button" className="rc-open" onClick={() => open(m.rep, `?v=${m.id}`)}>
          <span className="rc-ic" style={{ background: 'var(--ybg)', color: 'var(--st-attn)' }}><Icon name="person" size={18} /></span>
          <span className="rc-t"><b>{m.name}</b><small>{`Your version of ${base.title}${m.table && m.table.group ? ' · grouped' : ''}${filtered ? ' · filtered' : ''}`}</small></span>
          <span className="rc-n">{`Saved ${m.atLabel || ''}`}</span>
        </button>
        <button type="button" className="rc-pin" title="Delete this saved version" aria-label={`Delete ${m.name}`}
          onClick={() => { const n = mine0.filter((y) => y.id !== m.id); setMine(n); pref.set('mine', uid, n); }}>
          <Icon name="x" size={16} />
        </button>
      </div>
    );
  };
  const pill = (x) => <button key={x.id} type="button" className="rpill" onClick={() => open(x.id)}>{x.title}</button>;
  const found = reps.filter(match);
  const areas = r.data.areas;

  return (
    <>
      {head}
      <div className="page-body">
        <div className="gap" style={{ alignItems: 'stretch' }}>
          <label className="tb-s" style={{ maxWidth: '520px', minHeight: '46px', fontSize: '15px', flex: '1 1 260px' }}>
            <Icon name="search" size={17} />
            <input type="search" value={q0} placeholder={`Find a report — ${reps.length} open to you`} aria-label="Find a report" onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        {access?.role === 'Procurement' && !q ? (
          <div className="rgrid"><div className="rcard">
            <button type="button" className="rc-open" onClick={() => nav('/report-center/trends')}>
              <span className="rc-ic"><Icon name="trend" size={18} /></span>
              <span className="rc-t"><b>Charts and trends</b><small>Buying, stock and material over the months, drawn as charts. Click any chart for the rows behind it.</small></span>
              <Icon name="chevr" size={16} />
            </button>
          </div></div>
        ) : null}
        {!q && mine.length ? (
          <section><div className="sec-h"><Icon name="person" size={15} /><b>My reports</b><span className="muted">{mine.length}</span></div>
            <div className="rgrid">{mine.map(mineCard)}</div></section>
        ) : null}
        {!q && (pins.length || recent.length) ? (
          <div className="rquick">
            {pins.length ? <div className="rq"><span className="rq-l"><Icon name="star" size={14} />Pinned</span>{pins.map(byId).filter(Boolean).map(pill)}</div> : null}
            {recent.length ? <div className="rq"><span className="rq-l"><Icon name="clock" size={14} />Recent</span>{recent.map(byId).filter(Boolean).map(pill)}</div> : null}
          </div>
        ) : null}
        {q ? (found.length ? <section><div className="sec-h"><Icon name="search" size={15} /><b>{`Reports matching “${q0}”`}</b><span className="muted">{found.length}</span></div><div className="rgrid">{found.map(card)}</div></section> : null) : (
          <section>
            <div className="sec-h"><Icon name="list" size={15} /><b>All reports</b><span className="muted">{`${reps.length} · click a name to open it complete, then narrow it by site and period`}</span></div>
            <div className="rx">
              {areas.map((a) => {
                const rs = reps.filter((x) => x.area === a);
                if (!rs.length) return null;
                return (
                  <div key={a} className="rx-a">
                    <div className="rx-h"><span className="rx-i"><Icon name={AREA_IC[a] || 'chart'} size={16} /></span><b>{a}</b></div>
                    <ul>{rs.map((x) => (
                      <li key={x.id}>
                        <button type="button" className="rx-l" title={x.desc} onClick={() => open(x.id)}>{x.title}</button>
                        <button type="button" className={`rx-p${pins.includes(x.id) ? ' on' : ''}`} aria-pressed={pins.includes(x.id) ? 'true' : 'false'} aria-label={`${pins.includes(x.id) ? 'Unpin ' : 'Pin '}${x.title}`} title={pins.includes(x.id) ? 'Unpin' : 'Pin to the top'} onClick={() => togglePin(x.id)}><Icon name="star" size={14} /></button>
                      </li>
                    ))}</ul>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {access?.overseer && !q ? (
          <section>
            <div className="sec-h"><Icon name="chart" size={15} /><b>Analysis</b><span className="muted">live charts · click any bar or row for what is behind it</span></div>
            <div className="an-grid">
              {[['/mgmt/fin', 'wallet', 'Profit and loss', 'Billed, cost and margin, month by month and site by site'],
                ['/report-center/trends?tab=position', 'building', 'Position', 'Order book, unbilled work, and where value is stuck'],
                ['/report-center/trends?tab=money', 'receipt', 'Cost and margin', 'Where the money goes on each project'],
                ['/report-center/trends?tab=buying', 'cart', 'Procurement', 'Spend, suppliers, and orders running late'],
                ['/report-center/trends?tab=material', 'box', 'Material', 'Stock, movement, and use against the estimate']].map((x) => (
                <button key={x[0]} type="button" className="an-c" onClick={() => nav(x[0])}>
                  <span className="an-i"><Icon name={x[1]} size={18} /></span><b>{x[2]}</b><small>{x[3]}</small><span className="an-go">Open<Icon name="chevr" size={14} /></span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        {access?.overseer && !q ? <ConsolForm /> : null}
        {q && !found.length ? (
          <Card><Empty title={q ? `No report matches “${q0}”` : 'No report here'}>Try a shorter word, like “stock”, “bill” or “PRN”.</Empty></Card>
        ) : null}
        <p className="muted" style={{ fontSize: '13px', margin: 0 }}>
          {`Every report shows only your projects, and only the money a ${user.department} login may see. In any report you can search, sort, filter, group with totals, hide columns, copy the rows — and save your own version.`}
        </p>
      </div>
    </>
  );
}
