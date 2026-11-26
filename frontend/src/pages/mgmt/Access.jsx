import { useState } from 'react';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Card, Btn, Banner, Field, Inp, Sel } from '../../components/proto';
import DataTable from '../../components/DataTable';

const ROLE_ORDER = ['MGMT', 'GM', 'PM', 'PLAN', 'SITE', 'KEEPER', 'STORE', 'PROC', 'BILL', 'ACCT'];
const ROLE_SHORT = { MGMT: 'Mgmt', GM: 'GM', PM: 'PM', PLAN: 'Planning', SITE: 'Site', KEEPER: 'Store keeper', STORE: 'Store', PROC: 'Procure', BILL: 'Billing', ACCT: 'Accounts' };
const ROLE_LABEL = { MGMT: 'Management', GM: 'General Manager', PM: 'Project Manager', PLAN: 'Planning', SITE: 'Site', KEEPER: 'Site store keeper', STORE: 'Store', PROC: 'Procurement', BILL: 'Billing', ACCT: 'Accounts' };
/** What each role may do, as the server's rules allow it (design/prototype: ERP.ACCESS_ROWS). */
export const ACCESS_ROWS = [
  ['Desks and oversight', null],
  ['Company overview and department desks', { MGMT: 'see', GM: 'see' }],
  ['Own desk, Report center, issues', { MGMT: 'see', GM: 'see', PM: 'see', PLAN: 'see', SITE: 'see', STORE: 'see', PROC: 'see', BILL: 'see' }],
  ['Money shown', null],
  ['Contract value', { MGMT: 'see', GM: 'see', PLAN: 'see', BILL: 'see' }],
  ['Cost, margin, profit and loss', { MGMT: 'see', GM: 'see' }],
  ['Purchase rates and order values', { MGMT: 'see', GM: 'see', PROC: 'do' }],
  ['Stock value', { MGMT: 'see', GM: 'see', STORE: 'see', PROC: 'see' }],
  ['Site expenses', { MGMT: 'see', GM: 'sign', PM: 'do', SITE: 'do' }],
  ['Planning', null],
  ['Projects and work orders', { MGMT: 'see', GM: 'see', PLAN: 'do', BILL: 'see' }],
  ['BOQ', { MGMT: 'sign', GM: 'sign', PM: 'see', PLAN: 'do', BILL: 'see' }],
  ['Site', null],
  ['Raise a PRN', { MGMT: 'see', GM: 'see', PM: 'do', SITE: 'do' }],
  ['Approve a PRN', { MGMT: 'sign', GM: 'sign', PM: 'sign' }],
  ['Receive deliveries (challans and direct supplies)', { MGMT: 'see', GM: 'see', PM: 'do', SITE: 'do' }],
  ['Issue to and take back from workers', { MGMT: 'see', GM: 'see', SITE: 'do' }],
  ['Answer a transfer request', { MGMT: 'see', GM: 'see', PM: 'do', SITE: 'do' }],
  ['Store', null],
  ['Dispatch PRNs and make challans', { MGMT: 'see', GM: 'see', STORE: 'do', PROC: 'see' }],
  ['Receive from supplier at the store (GRN)', { MGMT: 'see', GM: 'see', STORE: 'do', PROC: 'see' }],
  ['Stock and movement', { MGMT: 'see', GM: 'see', PM: 'see', SITE: 'see', STORE: 'do', PROC: 'see' }],
  ['Item master', { PLAN: 'see', STORE: 'do', PROC: 'see' }],
  ['Procurement', null],
  ['Decide store or buy, cart', { MGMT: 'see', GM: 'see', PROC: 'do' }],
  ['Rate comparison', { MGMT: 'sign', GM: 'see', PROC: 'do' }],
  ['Purchase order', { MGMT: 'sign', GM: 'sign', STORE: 'see', PROC: 'do' }],
  ['Raise a transfer between sites', { MGMT: 'see', GM: 'see', PROC: 'do' }],
  ['Billing', null],
  ['RA bills', { MGMT: 'sign', GM: 'sign', BILL: 'do' }],
  ['Accounts', null],
  ['Supplier invoices (items at the order rates)', { MGMT: 'see', GM: 'see', PROC: 'see', ACCT: 'see' }],
  ['Type the supplier challan / invoice number on a goods receipt', { PM: 'do', SITE: 'do', KEEPER: 'do', STORE: 'do', PROC: 'do', ACCT: 'do' }],
  ['Logins', null],
  ['Users and access', { MGMT: 'do' }],
];
const WORD = { '': '—', see: 'See', do: 'Do', sign: 'Sign' };

/**
 * Logins and access (design/prototype: SCR.Access): who can sign in, which
 * projects they see, and what each role may do. A project a person sees
 * comes from their place on the project, set when Planning sets it up.
 */
export default function Access() {
  const { user } = useApp();
  const toast = useToast();
  const r = useApi('/admin/users');
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  // a new password for somebody else: { u, pw, again }
  const [pw, setPw] = useState(null);
  const head = <PageHead title="Logins and access" sub="Who can sign in, which projects they see, and what each role may do. Changes apply at once." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the logins" /></div></>;
  const users = r.data.users;
  const flip = async (u) => {
    try { await api.patch(`/admin/users/${u.id}`, { isActive: !u.isActive }); toast(`${u.name} ${u.isActive ? 'switched off' : 'switched on'}.`, 'ok'); r.reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/admin/users', { name: f.name.trim(), email: f.email.trim(), department: f.department, password: f.password });
      toast(`${f.name.trim()} can now sign in as ${f.department}.`, 'ok'); setF(null); r.reload();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true);
    try {
      await api.patch(`/admin/users/${pw.u.id}`, { password: pw.pw });
      toast(`${pw.u.name} has a new password and is signed out everywhere. Give it to them in person or on a call.`, 'ok'); setPw(null);
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  const pwOk = pw && pw.pw.length >= 8 && pw.pw === pw.again;
  const sees = (u) => (['General Manager', 'Project Manager', 'Site'].includes(u.department)
    ? [...new Set(u.sites.map((s) => s.name))].join(', ') || 'no projects yet' : 'every project');
  const rows = users.map((u) => ({
    name: u.name, email: u.email, role: [u.department === 'Site' && u.sites.some((s) => s.as === 'KEEPER') ? 'Site store keeper' : u.department, 'info'],
    sees: sees(u), st: u.isActive ? ['Active', 'done'] : ['Switched off', 'neutral'], _u: u, _key: u.id,
  }));
  const cols = [{ k: 'name', label: 'Name', sub: 'email' }, { k: 'role', label: 'Role', kind: 'tag' }, { k: 'sees', label: 'Sees' }, { k: 'st', label: 'Login', kind: 'tag' },
    { k: 'x', label: '', render: (row) => (Number(row._u.id) === Number(user.id)
      ? <small className="muted">you · change yours from your name, top right</small>
      : <span className="gap" style={{ gap: '6px', flexWrap: 'nowrap' }}>
        <Btn kind="sm" icon="key" onClick={() => setPw({ u: row._u, pw: '', again: '' })}>Reset password</Btn>
        <Btn kind="sm" onClick={() => flip(row._u)}>{row._u.isActive ? 'Switch off' : 'Switch on'}</Btn>
      </span>) }];
  const ok = f && f.name.trim().length > 1 && /@/.test(f.email) && f.password.length >= 8;
  return (
    <>
      {head}
      <div className="page-body">
        <Card title="Logins" sub={`${rows.length} people · the project a person sees comes from their place on the project (GM, PM, head, keeper or team)`} flush
          act={<Btn kind="pri" icon="plus" onClick={() => setF({ name: '', email: '', department: 'Site', password: '' })}>Add a login</Btn>}>
          <DataTable cols={cols} rows={rows} minw={760} />
        </Card>
        <Card title="What each role can do" sub="See = can open it. Do = can create or change it. Sign = approves it." flush
          foot="Every cell is one rule in backend/src/lib/access.js and the menu is drawn from the same table, so the screen and the server always agree. A change to what a role may do is made there, by the people who build the system.">
          <div className="tw"><table className="t" style={{ minWidth: '980px' }}>
            <thead><tr><th>What</th>{ROLE_ORDER.map((k) => <th key={k}>{ROLE_SHORT[k]}</th>)}</tr></thead>
            <tbody>{ACCESS_ROWS.map((row, i) => (!row[1]
              ? <tr key={i}><td colSpan="10" style={{ background: 'var(--sunk)', fontWeight: 700, fontSize: '12.5px' }}>{row[0]}</td></tr>
              : <tr key={i}><td>{row[0]}</td>{ROLE_ORDER.map((k) => { const v = row[1][k] || ''; return <td key={k}><span className={`mx-c ${v || 'none'}`} style={{ display: 'inline-grid', placeItems: 'center', cursor: 'default' }} aria-label={`${row[0]}, ${ROLE_LABEL[k]}: ${WORD[v]}`}>{WORD[v]}</span></td>; })}</tr>))}
            </tbody>
          </table></div>
        </Card>
      </div>
      {pw ? (
        <Modal title={`New password for ${pw.u.name}`} sub={`${pw.u.email} · ${pw.u.department}`} onClose={() => setPw(null)}
          footer={<><span className="sp" /><Btn onClick={() => setPw(null)}>Cancel</Btn><Btn kind="pri" disabled={!pwOk || busy} onClick={reset}>{busy ? 'Saving…' : 'Set the new password'}</Btn></>}>
          <div className="form">
            <Field label="New password" hint="At least 8 characters"><Inp type="password" value={pw.pw} onChange={(v) => setPw({ ...pw, pw: v })} /></Field>
            <Field label="Type it again" hint={pw.again && pw.again !== pw.pw ? 'The two do not match' : ' '}><Inp type="password" value={pw.again} onChange={(v) => setPw({ ...pw, again: v })} /></Field>
          </div>
          <Banner tone="info">{`${pw.u.name.split(' ')[0]} is signed out on every device and signs in with this password. They can change it to their own from their name, top right.`}</Banner>
        </Modal>
      ) : null}
      {f ? (
        <Modal title="Add a login" sub="A new login always gets its own password. Nobody is given the trial password." onClose={() => setF(null)}
          footer={<><span className="sp" /><Btn onClick={() => setF(null)}>Cancel</Btn><Btn kind="pri" disabled={!ok || busy} onClick={save}>{busy ? 'Adding…' : 'Add login'}</Btn></>}>
          <div className="form">
            <Field label="Name"><Inp value={f.name} onChange={(v) => setF({ ...f, name: v })} /></Field>
            <Field label="Email"><Inp type="email" value={f.email} onChange={(v) => setF({ ...f, email: v })} /></Field>
            <Field label="Role"><Sel value={f.department} onChange={(v) => setF({ ...f, department: v })} options={(r.data.roles || []).map((x) => [x, x])} /></Field>
            <Field label="Password" hint="At least 8 characters"><Inp type="password" value={f.password} onChange={(v) => setF({ ...f, password: v })} /></Field>
          </div>
          <Banner tone="info">Projects are given on the project itself: Planning names the GM, PM, head and store keeper when it sets the project up.</Banner>
        </Modal>
      ) : null}
    </>
  );
}
