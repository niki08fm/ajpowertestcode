import { useEffect, useState } from 'react';
import { api, setToken } from '../api';
import { PROTO, protoLogins } from '../proto/mock';
import {
  Banner, Field,
} from '../components/ui';

/**
 * The front door. An email and a password; what is behind it depends
 * on who signed in, and that is decided by the server, not here.
 */
export default function Login({ onSignedIn, ended }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post('/auth/login', { email: email.trim(), password });
      setToken(r.token);
      onSignedIn(r);
    } catch (err) {
      setError(err.status === 401 ? 'Wrong email or password'
        : err.status ? err.message : `Can't reach the API. Is it running on :4000? (${err.message})`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <aside className="login-side">
        <div className="brand">
          <div className="mark">AJ</div>
          <div><b>AJ Power</b><span>Solutions ERP</span></div>
        </div>
        <div>
          <h1>Every PRN is measured against what Planning sets up here.</h1>
          <p>Sites, the client's work order, and the BOQ that says what each line is made of. Then
            the material, the orders and the bills that follow from them.</p>
        </div>
        <ol>
          <li><span>01</span>Create the site and give it a client, a site head, a store keeper and a GM</li>
          <li><span>02</span>Load the client's work order, typed or dropped in as a spreadsheet</li>
          <li><span>03</span>Prepare the BOQ: what each work order line is made of, item by item</li>
          <li><span>04</span>Send it for approval; once locked, every PRN is measured against it</li>
        </ol>
      </aside>
      <main className="login-main">
        <form className="login-card" onSubmit={submit}>
          <div>
            <h2>Sign in</h2>
            <p className="login-sub">Use the email your Management team set up for you.</p>
          </div>

          {ended && !error && (
            <Banner kind="info">Your session ended. Sign in again to carry on.</Banner>
          )}
          {error && <Banner kind="bad">{error}</Banner>}

          <Field label="Email">
            <input className="inp" type="email" autoComplete="username" autoFocus required
              value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <input className="inp" type="password" autoComplete="current-password" required
              value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <button className="login-go" type="submit" disabled={busy || !email || !password}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <p className="login-foot">Forgotten your password? Ask Management to reset it.</p>
          {PROTO ? <ProtoLogins onPick={(e) => { setEmail(e); setPassword('prototype'); }} /> : null}
        </form>
      </main>
    </div>
  );
}

// who each demo login is, for the prototype's sign-in list
const ROLE = {
  'planning@ajpower.test': 'Planning', 'site1@ajpower.test': 'Site engineer', 'site2@ajpower.test': 'Site engineer 2',
  'sitestore1@ajpower.test': 'Site store keeper', 'projectmanager@ajpower.test': 'Project Manager', 'store@ajpower.test': 'Central store',
  'procurement@ajpower.test': 'Procurement', 'billing@ajpower.test': 'Billing', 'generalmanager@ajpower.test': 'General Manager',
  'management1@ajpower.test': 'Management', 'management2@ajpower.test': 'Management 2',
};

/** The prototype: every demo login, one click to fill it in. Any password works. */
function ProtoLogins({ onPick }) {
  const [list, setList] = useState(null);
  useEffect(() => { protoLogins().then(setList).catch(() => setList({ emails: [] })); }, []);
  if (!list) return null;
  return (
    <div className="proto-logins">
      <b>Prototype · demo data</b>
      <span>Sign in as anyone. Nothing you change is saved.</span>
      <div>{list.emails.map((e) => <button key={e} type="button" onClick={() => onPick(e)}>{ROLE[e] || e}</button>)}</div>
    </div>
  );
}
