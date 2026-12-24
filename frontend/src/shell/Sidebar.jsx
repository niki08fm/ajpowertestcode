import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Icon } from '../components/icons';

/**
 * The menu rail, in the prototype's markup (design/prototype/app.js):
 *
 *   nav.nav[.open][.mini]
 *     div.brand   span.mark "AJ" · span.bt (AJ Power / the login's role) · button.nav-toggle
 *     div         one per group: div.nav-cap (when the group has a caption) + a.nav-item…
 *     div.nav-foot  b name + what this login looks after
 *
 * A department's screens fall into groups the way the prototype draws
 * them: the screens marked `head` (Home, Report center) first with no
 * caption, then the department's own screens under its name, then any
 * screens marked `more` under the department's `caption`.
 *
 * On a phone the rail is a drawer: `open` slides it in over a scrim and
 * choosing a screen closes it.
 */
function Item({ x, section, active, counts, mini, onPick }) {
  const n = x.badge ? counts[x.badge] || 0 : 0;
  const on = !!active && (active.to === x.to || active.up === x.to);
  return (
    <NavLink to={x.to} end={x.end} state={{ dept: section.id }} onClick={onPick}
      title={mini ? `${x.label}${n ? ` · ${n}` : ''}` : (n ? `${n} ${x.badgeSays || 'waiting'}` : undefined)}
      className={({ isActive }) => `nav-item ${isActive || on ? 'on' : ''}`}
      aria-current={on ? 'page' : undefined}>
      <Icon name={x.icon || section.icon} size={17} />
      <span className="label">{x.label}</span>
      {n > 0 && <span className={`badge ${x.tone || ''}`}>{n}</span>}
    </NavLink>
  );
}

/** A section's screens as the prototype's groups: [caption, screens][] */
export function groupsOf(section, many) {
  const listed = section.screens.filter((x) => !x.hidden);
  const head = listed.filter((x) => x.head);
  const own = listed.filter((x) => !x.head && !x.more);
  const more = listed.filter((x) => !x.head && x.more);
  return [
    head.length ? ['', head] : null,
    own.length ? [section.bare && !many ? '' : (section.navCaption || section.label), own] : null,
    more.length ? [section.caption || 'More', more] : null,
  ].filter(Boolean);
}

/** Quick create: the department's most common new pieces of work, one tap from anywhere. */
const QUICK = {
  plan: [['/sites/new', 'New site'], ['/clients?new=1', 'Add a client'], ['/items?new=1', 'Add an item'], ['/stores?new=1', 'New store']],
  store: [['/store/dispatch', 'Pack & dispatch to a site'], ['/grns', 'Receive a delivery'], ['/store/requests', 'Request material'], ['/store/losses', 'Report damage or missing']],
};
function QuickCreate({ list, onPick }) {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="qc-wrap" ref={box}>
      <button type="button" className="qc" aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen((v) => !v)}>
        <Icon name="plusCircle" size={17} /><span>Quick create</span>
      </button>
      {open ? (
        <div className="qc-menu" role="menu">
          {list.map(([to, label]) => (
            <button key={to} type="button" role="menuitem" onClick={() => { setOpen(false); onPick?.(); nav(to); }}>{label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function Sidebar({
  sections, section, screen, counts, mini, onToggleMini, open, onClose, user, roleLabel, scopeLabel, profile,
}) {
  const work = sections.filter((s) => s.id !== 'help');
  const many = work.length > 1;
  return (
    <>
      {open && <div className="nav-scrim" onClick={onClose} />}
      <nav className={`nav ${open ? 'open' : ''} ${mini ? 'mini' : ''}`} aria-label="Main">
        <div className="brand">
          <span className="mark">AJ</span>
          <span className="bt"><b>AJ Power</b><span>{roleLabel}</span></span>
          <button type="button" className="nav-toggle" onClick={onToggleMini}
            aria-label={mini ? 'Show the menu' : 'Hide the menu'} title={mini ? 'Show the menu' : 'Hide the menu'}>
            <Icon name={mini ? 'panelShut' : 'panelOpen'} size={16} />
          </button>
        </div>
        {QUICK[section?.id] && !mini ? <QuickCreate list={QUICK[section.id]} onPick={onClose} /> : null}
        {work.flatMap((s) => groupsOf(s, many).map(([cap, list], gi) => (
          <div key={`${s.id}-${gi}`}>
            {cap ? <div className="nav-cap">{cap}</div> : null}
            {list.map((x) => (
              <Item key={x.to} x={x} section={s} counts={counts} mini={mini} onPick={onClose}
                active={s.id === section.id ? (screen || s.screens[0]) : null} />
            ))}
          </div>
        )))}
        {profile || <div className="nav-foot"><b>{user?.name}</b>{scopeLabel}</div>}
      </nav>
    </>
  );
}
