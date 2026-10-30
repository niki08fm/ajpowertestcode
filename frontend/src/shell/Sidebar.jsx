import { NavLink } from 'react-router-dom';
import { Icon } from '../components/icons';

/**
 * The sidebar.
 *
 * A login that works in one department (Planning, Store, Site…) sees
 * that department's screens as one flat list, the way the console
 * design draws it: the department's name as a caption, the daily
 * screens, then the setup screens under a small caption. Nothing folds.
 *
 * A login that oversees several departments (Management, the GM) sees
 * every department the same way, one after another, each under its
 * caption — nothing folds, as in the redesign. The footer says who is
 * signed in; the password and the theme live in the profile menu.
 *
 * Collapsed, it is an icon rail: a tooltip names each screen and a dot
 * says something there needs you.
 */

/** One screen: icon, label, count. */
function Item({ x, section, active, counts, mini, nested }) {
  const n = x.badge ? counts[x.badge] || 0 : 0;
  const tip = mini ? `${x.label}${n ? ` · ${n}` : ''}` : (n ? `${n} ${x.badgeSays || 'waiting'}` : undefined);
  return (
    <NavLink to={x.to} end={x.end} state={{ dept: section.id }} title={tip}
      className={({ isActive }) => `nav-item ${isActive || active?.to === x.to ? 'on' : ''}`}
      aria-current={active?.to === x.to ? 'page' : undefined}>
      <Icon name={x.icon || section.icon} size={nested ? 16 : 18} />
      <span className="label">{x.label}</span>
      {n > 0 && <span className={`badge ${x.tone || ''}`} aria-label={`${n} ${x.badgeSays || 'waiting'}`}>{n}</span>}
      {n > 0 && <span className={`dot ${x.tone === 'r' ? 'r' : ''}`} aria-hidden="true" />}
    </NavLink>
  );
}

/** A department's screens: daily ones, then the rest under its caption. */
function Screens({ section, active, counts, mini, nested }) {
  const listed = section.screens.filter((x) => !x.hidden);
  const daily = listed.filter((x) => !x.more);
  const rest = listed.filter((x) => x.more);
  const item = (x) => (
    <Item key={x.to} x={x} section={section} active={active} counts={counts} mini={mini} nested={nested} />
  );
  return (
    <>
      {daily.map(item)}
      {rest.length > 0 && (mini
        ? <div className="nav-rule" />
        : <div className="nav-cap">{section.caption || 'More'}</div>)}
      {rest.map(item)}
    </>
  );
}

export default function Sidebar({
  sections, section, screen, counts, mini, onToggleMini, soon = [], overseer, user, scopeLabel,
}) {
  // Help is on every login's menu; for a one-department login it moves
  // to the footer so the list is only the department's own screens
  const work = sections.filter((s) => s.id !== 'help');
  const help = sections.find((s) => s.id === 'help');
  const single = work.length === 1;


  return (
    <nav className="nav" aria-label="Departments and screens">
      <div className="nav-head">
        <div className="mark" aria-hidden="true">AJ</div>
        {!mini && (
          <div className="who-we">
            <b>AJ Power</b>
            <span>{user?.department || 'Solutions ERP'}</span>
          </div>
        )}
        <button type="button" className="nav-toggle" onClick={onToggleMini}
          aria-label={mini ? 'Show the menu' : 'Hide the menu'} title={mini ? 'Show the menu' : 'Hide the menu'}>
          <Icon name={mini ? 'panelShut' : 'panelOpen'} size={16} />
        </button>
      </div>

      {single && <div className="nav-dept">{work[0].label}</div>}

      <div className="nav-scroll">
        {single ? (
          <Screens section={work[0]} active={section.id === work[0].id ? screen : null}
            counts={counts} mini={mini} />
        ) : (
          <>
            {work.map((s) => (
              <div key={s.id} className="nav-flat">
                {s.bare ? null : mini ? <div className="nav-rule" /> : <div className="nav-cap">{s.label}</div>}
                <Screens section={s} active={s.id === section.id ? (screen || s.screens[0]) : null}
                  counts={counts} mini={mini} />
              </div>
            ))}
          </>
        )}
      </div>

      {help && !mini && (
        <NavLink to="/help" state={{ dept: 'help' }} className="nav-item" title="How work moves">
          <Icon name="help" size={18} /><span className="label">How work moves</span>
        </NavLink>
      )}
      <div className="nav-user">
        <b>{user?.name}</b>
        {scopeLabel}
      </div>
    </nav>
  );
}
