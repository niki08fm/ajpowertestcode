import { NavLink, useLocation } from 'react-router-dom';
import { Icon } from '../../../components/icons';
import '../../../storeApp.css';

/*
 * The store's phone app (19 Dec 2026; four tabs, 23 Dec 2026: Today, Receive,
 * Pack, Report — the stock audit opens from Today): a bar of tabs at the foot of the
 * screen, shown on the tabs' own pages only; a flow opened from a tab
 * (receiving an order, packing for a site) has the screen to itself.
 */
export const STORE_TABS = [
  { to: '/store/home', icon: 'home', label: 'Today' },
  { to: '/grns', icon: 'download', label: 'Receive', badge: 'grn' },
  { to: '/store/dispatch', icon: 'truck', label: 'Pack', badge: 'dsp' },
  { to: '/store/losses', icon: 'alert', label: 'Report', badge: 'lossb' },
];
// reached from Today, with the tab bar still showing
const MORE = ['/store/audit', '/store/activity'];

export const onStoreTab = (pathname) => STORE_TABS.some((t) => pathname === t.to) || MORE.includes(pathname);

export default function StoreTabs({ counts = {} }) {
  const { pathname } = useLocation();
  if (!onStoreTab(pathname)) return null;
  return (
    <nav className="sa-tabs" aria-label="Store">
      {STORE_TABS.map((t) => {
        const n = t.badge ? Number(counts[t.badge]) || 0 : 0;
        return (
          <NavLink key={t.to} to={t.to} end className={({ isActive }) => (isActive ? 'on' : '')}>
            <span className="ic"><Icon name={t.icon} size={21} />{n ? <b>{n > 99 ? '99+' : n}</b> : null}</span>
            <span className="l">{t.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
