import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Icon } from '../components/icons';
import { plural } from '../api';

/** Close a dropdown on a click outside it or on Escape. */
function useDismiss(open, setOpen) {
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', esc); };
  }, [open, setOpen]);
  return box;
}

const BellIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20h4" />
  </svg>
);

/**
 * The bell.
 *
 * For Planning it holds only what needs Planning's hands: sent back,
 * amendment due, a site with no work order near its start, a work
 * order with no BOQ. Opening it marks them seen; a new one lights it
 * again. The departments that get alerts (Store, Procurement and the
 * people overseeing) keep their Alerts page behind it instead.
 */
export function Bell({ notes, alertsLink, alertCount, userId }) {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, setOpen);
  const seenKey = `ajp.seen.${userId}`;
  const [seen, setSeen] = useState(() => {
    try { return JSON.parse(localStorage.getItem(seenKey) || '[]'); } catch { return []; }
  });
  // what had been seen before this opening, so the new ones stand out
  const [before, setBefore] = useState([]);

  if (alertsLink) {
    return (
      <NavLink to="/alerts" className="iconbtn"
        title={alertCount ? `${plural(alertCount, 'alert')} — open them` : 'No alerts'}
        aria-label={alertCount ? `${alertCount} alerts` : 'No alerts'}>
        <BellIcon />
        {alertCount > 0 && <span className="count">{alertCount}</span>}
      </NavLink>
    );
  }
  if (!notes) return null;

  const unseen = notes.filter((n) => !seen.includes(n.key)).length;
  const toggle = () => {
    setOpen((v) => !v);
    setBefore(seen);
    const keys = notes.map((n) => n.key);
    setSeen(keys);
    try { localStorage.setItem(seenKey, JSON.stringify(keys)); } catch { /* private window */ }
  };

  return (
    <div className="pop" ref={box}>
      <button type="button" className="iconbtn" onClick={toggle} title="Notifications"
        aria-expanded={open} aria-label={unseen ? `${unseen} new notifications` : 'Notifications'}>
        <BellIcon />
        {unseen > 0 && <span className="count">{unseen}</span>}
      </button>
      {open && (
        <div className="menu notes" role="dialog" aria-label="Needs your action">
          <div className="menu-head"><b>Needs your action</b><span className="eyebrow">Live</span></div>
          <div className="menu-sub">Only what is past an estimate, sent back or waiting on Planning.</div>
          {!notes.length && <div className="none">Nothing needs you right now.</div>}
          {notes.map((n) => (
            <button key={n.key} type="button" className="note"
              style={before.includes(n.key) ? undefined : { background: 'var(--brand-soft)' }}
              onClick={() => { setOpen(false); nav(n.to); }}>
              <i className={n.tone} />
              <span>{n.text}<small>{n.time}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** What each department may and may not do, said on the profile menu. */
const ACCESS = {
  Planning: [
    ['ok', 'Create sites and load the client\'s work order'],
    ['ok', 'Prepare BOQs, set the overrun ceiling, and record amendments'],
    ['ok', 'Add and correct clients; set up stores'],
    ['dim', 'Read the item master. Only Store adds items.'],
    ['no', 'Approve a BOQ. That is the site\'s GM, then Management.'],
    ['no', 'See purchase rates, stock values, bills or P&L'],
  ],
};
const MARK = { ok: '✓', dim: '·', no: '✕' };

/** The avatar: who you are, what your login can do, theme, password, sign out. */
export function Profile({ user, sections, dark, onToggleDark, onPassword, onSignOut }) {
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, setOpen);
  const initials = (user.name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const rows = ACCESS[user.department]
    || [['ok', `Your menu: ${sections.map((s) => s.label).join(', ')}`]];
  return (
    <div className="pop" ref={box}>
      <button type="button" className="avatar" onClick={() => setOpen((v) => !v)}
        title={`${user.name} · ${user.department}`} aria-expanded={open} aria-label="Your profile">
        {initials}
      </button>
      {open && (
        <div className="menu me">
          <div className="who"><b>{user.name}</b><span>{user.email} · {user.department}</span></div>
          <div className="access">
            <span className="eyebrow" style={{ fontSize: 10 }}>Your access</span>
            {rows.map(([k, t]) => (
              <div key={t}><span className={k}>{MARK[k]}</span><span className={k === 'no' ? 'dim' : ''}>{t}</span></div>
            ))}
          </div>
          <button type="button" className="item" onClick={() => { setOpen(false); onToggleDark(); }}>
            <Icon name={dark ? 'sun' : 'moon'} size={14} />{dark ? 'Use light theme' : 'Use dark theme'}
          </button>
          <button type="button" className="item" onClick={() => { setOpen(false); onPassword(); }}>
            <Icon name="key" size={14} />Change password
          </button>
          <button type="button" className="item bad" onClick={onSignOut}>Sign out</button>
        </div>
      )}
    </div>
  );
}
