import { useEffect, useState } from 'react';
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
 * each department as a heading that opens to its screens; opening one
 * closes the last, so the sidebar stays one screen tall.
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

/** A department as a heading, for logins that see several. */
function Group({ section, active, open, onToggle, counts, mini }) {
  const total = section.screens.reduce((a, x) => a + (x.badge ? counts[x.badge] || 0 : 0), 0);
  const listed = section.screens.filter((x) => !x.hidden);
  return (
    <div className="nav-group">
      <button type="button" className={`nav-sec ${open ? 'open' : ''} ${active ? 'on' : ''}`}
        onClick={onToggle} aria-expanded={open} title={mini ? section.label : undefined}>
        <Icon name={section.icon} size={18} />
        <span className="label">{section.label}</span>
        {total > 0 && <span className="count" aria-label={`${total} waiting`}>{total}</span>}
        <span className="chev"><Icon name="chevronRight" size={14} /></span>
      </button>
      {open && !mini && (
        <div className="nav-items">
          <Screens section={section} active={active} counts={counts} mini={false} nested />
        </div>
      )}
      {/* collapsed: everything, on hover or focus, without widening the sidebar */}
      <div className="flyout">
        <h4>{section.label}</h4>
        {listed.map((x) => (
          <Item key={x.to} x={x} section={section} active={active} counts={counts} mini={false} nested />
        ))}
      </div>
    </div>
  );
}

export default function Sidebar({
  sections, section, screen, counts, mini, onToggleMini, dark, onToggleDark, onPassword, soon = [], overseer,
}) {
  // Help is on every login's menu; for a one-department login it moves
  // to the footer so the list is only the department's own screens
  const work = sections.filter((s) => s.id !== 'help');
  const help = sections.find((s) => s.id === 'help');
  const single = work.length === 1;

  const [openId, setOpenId] = useState(section.id);
  useEffect(() => { setOpenId(section.id); }, [section.id]);

  return (
    <nav className="nav" aria-label="Departments and screens">
      <div className="nav-head">
        <div className="mark" aria-hidden="true">AJ</div>
        {!mini && (
          <div className="who-we">
            <b>AJ Power</b>
            <span>Solutions ERP</span>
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
            {sections.map((s) => (
              <Group key={s.id} section={s} mini={mini} counts={counts}
                active={s.id === section.id ? (screen || s.screens[0]) : null}
                open={openId === s.id}
                onToggle={() => setOpenId((cur) => (cur === s.id ? null : s.id))} />
            ))}
            {overseer && soon.map((d) => (
              <div key={d.id} className="nav-group">
                <div className="nav-sec soon" title={`${d.label} is not built yet`}>
                  <Icon name={d.icon} size={18} />
                  <span className="label">{d.label}</span>
                  <span className="soon-note">Not built yet</span>
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      <div className="nav-foot">
        {single && (
          <div className="nav-note">
            Other departments are not part of this login. Management gives access under Users &amp; access.
            {help && <> <NavLink to="/help" state={{ dept: 'help' }}>How work moves</NavLink></>}
          </div>
        )}
        {single && mini && help && (
          <NavLink to="/help" state={{ dept: 'help' }} className="nav-item" title="How work moves">
            <Icon name="help" size={18} />
          </NavLink>
        )}
        {onPassword && (
          <button type="button" className="nav-theme" onClick={onPassword} title="Change your password">
            <Icon name="key" size={16} />
            <span>Change password</span>
          </button>
        )}
        <button type="button" className="nav-theme" onClick={onToggleDark}
          title={dark ? 'Use light theme' : 'Use dark theme'}>
          <Icon name={dark ? 'sun' : 'moon'} size={16} />
          <span>{dark ? 'Use light theme' : 'Use dark theme'}</span>
        </button>
      </div>
    </nav>
  );
}
