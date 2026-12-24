import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/icons';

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

/**
 * The bell, in the prototype's markup: a top-bar button with the count,
 * and a menu headed "Needs attention" listing the newest few, each with
 * where it is and what kind it is, and "See all".
 *
 * For Planning it holds only what needs Planning's hands (sent back,
 * amendment due, a site with no work order, a work order with no BOQ);
 * the departments that get alerts see their count and go to Alerts.
 */
export function Bell({ notes, alertsLink, alertCount }) {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, setOpen);
  const list = notes || [];
  const n = alertsLink ? alertCount : list.length;
  if (!alertsLink && !notes) return null;
  const go = (to) => { setOpen(false); nav(to); };
  return (
    <div style={{ position: 'relative' }} ref={box}>
      <button type="button" className="topbtn top-bell" aria-label={`${n} issues need attention`}
        aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen((v) => !v)}>
        <Icon name="bell" size={17} />{n ? <span className="cnt">{n}</span> : null}
      </button>
      {open && (
        <div className="menu" style={{ width: 'min(360px, calc(100vw - 32px))' }}>
          <div className="who"><b>Needs attention</b>{n ? `${n} open, newest problems first` : 'Nothing needs you right now'}</div>
          {list.slice(0, 6).map((x) => (
            <button key={x.key} type="button" onClick={() => go(x.to)}>
              <b style={{ display: 'block', fontSize: '13.5px' }}>{x.text}</b>
              <small className="muted">{x.where ? `${x.where} · ` : ''}{x.time}</small>
            </button>
          ))}
          {n ? (
            <button type="button" onClick={() => go(alertsLink ? '/alerts' : (list[0]?.all || list[0]?.to || '/'))}
              style={{ color: 'var(--brand-ink, var(--brand))', fontWeight: 600 }}>{`See all ${n}`}</button>
          ) : null}
        </div>
      )}
    </div>
  );
}

const THEME_NEXT = { system: 'light', light: 'dark', dark: 'system' };
const THEME_NAME = { system: 'Follow the device', light: 'Light', dark: 'Dark' };
const initialsOf = (name) => (name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('');

/** The profile button: initials and first name; the menu as in the prototype. */
export function Profile({ user, roleLabel, theme, setTheme, onPassword, onSignOut, side, scopeLabel }) {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, setOpen);
  const go = (to) => { setOpen(false); nav(to); };
  return (
    <div style={{ position: 'relative' }} ref={box} className={side ? 'me-wrap' : undefined}>
      {side ? (
        <button type="button" className="me" aria-expanded={open ? 'true' : 'false'} title={user.name} onClick={() => setOpen((v) => !v)}>
          <span className="av3">{initialsOf(user.name).toUpperCase()}</span>
          <span className="mt2"><b>{user.name}</b><small>{scopeLabel || roleLabel}</small></span>
        </button>
      ) : (
        <button type="button" className="topbtn" aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen((v) => !v)}>
          <span style={{ width: '26px', height: '26px', borderRadius: '50%', background: 'var(--navy)', color: 'var(--navy-ink)', display: 'grid', placeItems: 'center', fontSize: '11.5px', fontWeight: 700 }}>{initialsOf(user.name)}</span>
          <span className="who-n">{(user.name || '').split(' ')[0]}</span>
        </button>
      )}
      {open && (
        <div className="menu">
          <div className="who"><b>{user.name}</b>{`${roleLabel} · ${user.email}`}</div>
          <button type="button" onClick={() => setTheme(THEME_NEXT[theme])}>{`Theme: ${THEME_NAME[theme]}`}</button>
          <button type="button" onClick={() => go('/help')}>What this login can see and do</button>
          <button type="button" onClick={() => go('/help')}>How work moves, and what was fixed</button>
          <button type="button" onClick={() => { setOpen(false); onPassword(); }}>Change password</button>
          <button type="button" onClick={onSignOut}>Sign out</button>
        </div>
      )}
    </div>
  );
}
