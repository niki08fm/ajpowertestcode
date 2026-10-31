import { useNavigate } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, useDialog } from '../../components/ui';
import { Btn, Card, useRo } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { Icon } from '../../components/icons';
import { D } from '../../lib/fmt';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const today = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const ageOf = (x) => (x.late ? `${x.late} ${x.late === 1 ? 'day' : 'days'} late`
  : x.kind === 'DC' ? (x.ago ? `sent ${x.ago} ${x.ago === 1 ? 'day' : 'days'} ago` : 'sent today') : `due ${D(x.date)}`);

/**
 * The site's Home (design/prototype: SiteHome): the three things a site
 * does (raise a PRN, receive deliveries, follow its PRNs), what was sent
 * back or left as a draft, deliveries on their way, and the PRNs still to
 * receive, soonest needed first. Quantities only. A login that only keeps
 * the site store gets the keeper's Home instead: issue, take back and
 * receive, deliveries coming beside the recent slips, and no PRNs.
 */
export default function SiteHome() {
  const ro = useRo();
  const { user, site, siteId, access } = useApp();
  const keeper = !!access?.keeperOnly;
  const nav = useNavigate();
  const toast = useToast();
  const ask = useDialog();
  const r = useApi(`/sitedesk/home${siteId ? `?siteId=${siteId}` : ''}`, [siteId]);
  const head = (
    <PageHead title={`${greeting()}, ${String(user.name || '').split(' ')[0]}`} sub={`${today()} · ${site ? site.name : 'your sites'}`} />
  );
  if (r.error) return <>{ro ? null : head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{ro ? null : head}<div className="page-body"><Loading what="your site" /></div></>;
  const d = r.data;
  const toRcv = d.incoming.filter((x) => x.ok).length;
  const pm = user.department === 'Project Manager';
  const acts = keeper ? [
    { t: 'Issue to a worker', s: 'Material out of the store, against a name', icon: 'send', pri: true, go: () => nav('/site/issue') },
    { t: 'Take back', s: 'What a worker brings back', icon: 'undo', go: () => nav('/site/returns') },
    { t: 'Receive deliveries', s: 'Challans and direct POs', icon: 'down', n: toRcv, go: () => nav('/site/inbox') },
  ] : [
    { t: 'Raise a PRN', s: 'Ask for material against the BOQ', icon: 'plus', pri: true, go: () => nav('/indents/new') },
    { t: 'Receive deliveries', s: 'Challans and direct POs', icon: 'down', n: toRcv, go: () => nav('/site/inbox') },
    pm ? { t: 'Approvals', s: 'PRNs from your site team', icon: 'inbox', go: () => nav('/approvals') }
      : { t: 'PRNs', s: 'Still to receive', icon: 'clip', n: d.open.length, go: () => nav('/indents') },
  ];
  const del = async (p) => {
    const ok = await ask({ title: `Delete ${p.docNo}?`, consequence: 'The draft goes. Nothing was sent.', confirm: 'Delete', tone: 'bad' });
    if (ok === null) return;
    try { await api.del(`/indents/${p.id}`); toast(`${p.docNo} deleted.`, 'ok'); r.reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  const need = (k, tone, title, sub, age, btn) => (
    <div key={k} className="need"><i className={tone} />
      <span className="t"><b>{title}</b><span>{sub}</span></span>
      <span className="a">{age ? <span className={`age ${tone === 'r' ? 'r' : ''}`}>{age}</span> : null}{btn}</span>
    </div>
  );
  const many = !siteId;
  return (
    <>
      {ro ? null : head}
      <div className="page-body">
        <div className="home-acts">
          {acts.map((o) => (
            <button key={o.t} type="button" className={`hact${o.pri ? ' pri' : ''}`} onClick={o.go}>
              <span className="ic"><Icon name={o.icon} size={20} /></span>
              <span><b>{o.t}</b><small>{o.s}</small></span>
              {o.n != null ? <span className={`n${o.n ? '' : ' z'}`}>{o.n}</span> : null}
            </button>
          ))}
        </div>
        {!keeper && (d.drafts.length || d.returned.length) ? (
          <div className="card needs">
            <header className="card-h"><h3>{d.returned.length ? 'Sent back and drafts' : d.drafts.length === 1 ? 'Your draft PRN' : 'Your draft PRNs'}</h3><span className="sp" /><p>Finish and send, or delete a draft you do not need</p></header>
            <div className="need-list">
              {d.returned.map((p) => need(`r${p.id}`, 'r', `${p.docNo} was sent back`, `“${p.sentBackNote || 'no reason given'}” — change it and send it again`, 'sent back',
                <Btn kind="sm pri" onClick={() => nav(`/indents/${p.id}/edit`)}>Change it</Btn>))}
              {d.drafts.map((p) => need(`d${p.id}`, 'y', `${p.docNo} · draft`, `${p.what || 'nothing typed yet'}${p.neededBy ? ` · needed by ${D(p.neededBy)}` : ''}`, null,
                <div className="gap" style={{ flexWrap: 'nowrap' }}>
                  <Btn kind="sm bad" onClick={() => del(p)}>Delete</Btn>
                  <Btn kind="sm pri" onClick={() => nav(`/indents/${p.id}/edit`)}>Continue</Btn>
                </div>))}
            </div>
          </div>
        ) : null}
        <div className={keeper ? 'home-2' : undefined} style={keeper ? undefined : { display: 'contents' }}>
        <div className="card needs">
          <header className="card-h"><h3>Deliveries coming</h3><span className="sp" /><Btn kind="sm" onClick={() => nav('/site/inbox')}>All deliveries</Btn></header>
          {d.incoming.length ? (
            <div className="need-list">
              {d.incoming.map((x) => need(x.key, x.late ? 'r' : x.ok ? 'g' : 'n', `${x.doc} · from ${x.from}`,
                `${x.what}${x.prns.length ? ` · for ${x.prns.join(', ')}` : ''}${many ? ` · to ${x.to}` : ''}`, ageOf(x),
                x.ok ? <Btn kind="sm pri" onClick={() => nav(`/site/inbox?open=${encodeURIComponent(x.key)}`)}>Receive</Btn> : <small className="muted">order not approved yet</small>))}
            </div>
          ) : <div className="empty" style={{ textAlign: 'left' }}>Nothing is on its way to your site.</div>}
        </div>
        {keeper ? (
          <div className="card needs">
            <header className="card-h"><h3>Recent slips</h3><span className="sp" /><Btn kind="sm" onClick={() => nav('/report-center/person')}>Person audit</Btn></header>
            {(d.slips || []).length ? (
              <div className="need-list">
                {d.slips.map((x) => need(`${x.kind}${x.id}`, x.kind === 'ISSUE' ? 'n' : 'g', `${x.kind === 'ISSUE' ? 'Issued to' : 'Taken back from'} ${x.person}`, `${x.docNo} · ${x.what}`, D(x.date), null))}
              </div>
            ) : <div className="empty" style={{ textAlign: 'left' }}>Nothing issued yet.</div>}
          </div>
        ) : null}
        </div>
        {keeper ? null : <Card title="PRNs still to receive" sub="Soonest needed first" flush act={<Btn kind="sm" onClick={() => nav('/indents')}>All PRNs</Btn>}>
          <DataTable tools={false} minw={760} empty="Every PRN has been received in full."
            cols={[{ k: 'id', label: 'PRN', kind: 'code', sub: 'raised' }].concat(many ? [{ k: 'proj', label: 'Site' }] : [])
              .concat([{ k: 'st', label: 'Status', kind: 'tag' }, { k: 'pct', label: 'Received', kind: 'bar' }, { k: 'pend', label: 'Still to come' }, { k: 'need', label: 'Needed by' }])}
            rows={d.open.map((p) => ({
              id: p.docNo, raised: `raised ${D(p.raised)}`, proj: p.site, st: p.stage,
              pct: p.status === 'APPROVED' ? [p.pct, `${p.pct}%`] : '—', pend: p.status === 'APPROVED' ? p.stillToCome : 'waiting for approval',
              need: `${D(p.neededBy)}${p.late ? ' · late' : ''}`, needTone: p.late ? 'bad' : '', _s_need: p.neededBy, _key: p.id,
              onClick: () => nav(`/indents/${p.id}`),
            }))} />
        </Card>}
      </div>
    </>
  );
}
