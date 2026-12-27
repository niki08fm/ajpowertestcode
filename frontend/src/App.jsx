import { lazy, Suspense, createContext, useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, setToken, getToken, whenSignedOut, setWrites } from './api';
import {
  ToastHost, DialogHost, Loading, ErrorNote, Field, Modal, useToast, Status, useApi,
} from './components/ui';
import { Icon } from './components/icons';
import Sidebar from './shell/Sidebar';
import { Bell, Profile } from './shell/TopMenus';
import CommandBar from './shell/CommandBar';
import { Chooser } from './pages/Choose';








import { usePlanningBoard, needsOf, stateOf } from './pages/planning/board';

import Login from './pages/Login';
import { DocHost } from './components/DocPanel';
import { useTrackOrigin } from './lib/docNav';
import StoreTabs, { onStoreTab } from './pages/store/app/Tabs';
import { usePhone } from './lib/usePhone';



// Fetch each screen only when it is opened; keep sign-in and the shell small.
const Alerts = lazy(() => import('./pages/Alerts'));
const Approvals = lazy(() => import('./pages/Approvals').then((m) => ({ default: m.Approvals })));
const Decided = lazy(() => import('./pages/Approvals').then((m) => ({ default: m.Decided })));
const ReconList = lazy(() => import('./pages/Recons').then((m) => ({ default: m.ReconList })));
const ReconNew = lazy(() => import('./pages/Recons').then((m) => ({ default: m.ReconNew })));
const ReconPage = lazy(() => import('./pages/Recons').then((m) => ({ default: m.ReconPage })));
const SiteAudit = lazy(() => import('./pages/Recons').then((m) => ({ default: m.SiteAudit })));
const SiteBills = lazy(() => import('./pages/RaBill').then((m) => ({ default: m.SiteBills })));
const RaNew = lazy(() => import('./pages/RaBill').then((m) => ({ default: m.RaNew })));
const SupplierPending = lazy(() => import('./pages/procure/Pending'));
const RaBillPage = lazy(() => import('./pages/RaBill').then((m) => ({ default: m.RaBillPage })));
/** An old address that now lives elsewhere, with its id carried over. */
const ToRa = ({ to }) => { const p = useParams(); return <Navigate to={to(p)} replace />; };
const Invoices = lazy(() => import('./pages/procure/Invoices'));
const InvoiceView = lazy(() => import('./pages/procure/Invoices').then((m) => ({ default: m.InvoiceView })));
const ApprovalPage = lazy(() => import('./pages/Approvals').then((m) => ({ default: m.ApprovalPage })));
const PlanningDesk = lazy(() => import('./pages/planning/Desk'));
const MgmtHome = lazy(() => import('./pages/mgmt/MgmtHome'));
const MgmtFin = lazy(() => import('./pages/mgmt/Fin'));
const MgmtDocuments = lazy(() => import('./pages/mgmt/Documents'));
const MgmtMaterial = lazy(() => import('./pages/mgmt/Material'));
const MgmtProjects = lazy(() => import('./pages/mgmt/Projects'));
const MgmtProject = lazy(() => import('./pages/mgmt/Projects').then((m) => ({ default: m.Project })));
const MgmtDepts = lazy(() => import('./pages/mgmt/Depts'));
const MgmtDept = lazy(() => import('./pages/mgmt/Depts').then((m) => ({ default: m.Dept })));
const MgmtAccess = lazy(() => import('./pages/mgmt/Access'));
const MgmtConsol = lazy(() => import('./pages/mgmt/Consol'));
const BillHome = lazy(() => import('./pages/billing/BillHome'));
const BillProjects = lazy(() => import('./pages/billing/BillProjects'));
const BillProject = lazy(() => import('./pages/billing/BillProjects').then((m) => ({ default: m.BillProject })));
const RaBills = lazy(() => import('./pages/billing/Bills'));
const Sites = lazy(() => import('./pages/planning/Sites'));
const NewSite = lazy(() => import('./pages/planning/NewSite'));
const SiteDetail = lazy(() => import('./pages/planning/SiteDetail'));
const Stores = lazy(() => import('./pages/planning/Stores'));
const Items = lazy(() => import('./pages/planning/Items'));
const Clients = lazy(() => import('./pages/planning/Clients'));
const BoqList = lazy(() => import('./pages/planning/BoqList'));
const ProcHome = lazy(() => import('./pages/procure/ProcHome'));
const ProcDecide = lazy(() => import('./pages/procure/Decide'));
const ProcDecidePrn = lazy(() => import('./pages/procure/Decide').then((m) => ({ default: m.DecidePrn })));
const ProcCart = lazy(() => import('./pages/procure/Cart'));
const ProcCheckout = lazy(() => import('./pages/procure/Checkout'));
const ProcOrders = lazy(() => import('./pages/procure/Orders'));
const ProcOrder = lazy(() => import('./pages/procure/Orders').then((m) => ({ default: m.OrderDetail })));
const ProcStock = lazy(() => import('./pages/procure/Stock'));
const ProcSuppliers = lazy(() => import('./pages/procure/Suppliers'));
const ProcStockItem = lazy(() => import('./pages/procure/Stock').then((m) => ({ default: m.ProcStockItem })));
const PurchaseOrderDetail = lazy(() => import('./pages/PurchaseOrders').then((m) => ({ default: m.PurchaseOrderDetail })));
const ComparisonDetail = lazy(() => import('./pages/Comparisons').then((m) => ({ default: m.ComparisonDetail })));
const ReceivePo = lazy(() => import('./pages/ReceivePo'));
const PhoneHome = lazy(() => import('./pages/store/app/PhoneHome'));
const PhoneReceiveList = lazy(() => import('./pages/store/app/PhoneReceiveList'));
const PhonePackList = lazy(() => import('./pages/store/app/PhonePackList'));
const PhonePack = lazy(() => import('./pages/store/app/PhonePack'));
const PhoneAudit = lazy(() => import('./pages/store/app/PhoneAudit'));
const PhoneDamage = lazy(() => import('./pages/store/app/PhoneDamage'));
const PhoneActivity = lazy(() => import('./pages/store/app/PhoneActivity'));
/** The store's own login on a phone gets the app screens; everyone else the usual one. */
function ForStorePhone({ phone: P, children }) {
  const isPhone = usePhone();
  const { access } = useApp();
  return isPhone && access?.role === 'Store' ? <P /> : children;
}
const GrnDetail = lazy(() => import('./pages/Grns').then((m) => ({ default: m.GrnDetail })));
const SiteStock = lazy(() => import('./pages/site/SiteStock'));
const IssueStock = lazy(() => import('./pages/site/StoreKeeper').then((m) => ({ default: m.Issue })));
const ReturnStock = lazy(() => import('./pages/site/StoreKeeper').then((m) => ({ default: m.TakeBack })));
const StoreHome = lazy(() => import('./pages/store/StoreHome'));
const Fulfil = lazy(() => import('./pages/store/Fulfil'));
const FulfilPrn = lazy(() => import('./pages/store/Fulfil').then((m) => ({ default: m.FulfilPrn })));
const Pack = lazy(() => import('./pages/store/Pack'));
const PackTo = lazy(() => import('./pages/store/Pack').then((m) => ({ default: m.PackTo })));
const StoreStock = lazy(() => import('./pages/store/Stock'));
const StoreStockItem = lazy(() => import('./pages/store/Stock').then((m) => ({ default: m.StoreStockItem })));
const Losses = lazy(() => import('./pages/store/Losses'));
const Loss = lazy(() => import('./pages/store/Losses').then((m) => ({ default: m.Loss })));
const StockAudit = lazy(() => import('./pages/store/Audit'));
const StoreRequests = lazy(() => import('./pages/store/Requests'));
const StoreReceive = lazy(() => import('./pages/store/ReceiveChallans').then((m) => ({ default: m.StoreReceive })));
const StoreChallans = lazy(() => import('./pages/store/ReceiveChallans').then((m) => ({ default: m.StoreChallans })));
const StoreTransfers = lazy(() => import('./pages/store/Transfers'));
const StoreTransfer = lazy(() => import('./pages/store/Transfers').then((m) => ({ default: m.StoreTransfer })));
const SiteProgress = lazy(() => import('./pages/site/Progress'));
const WhoHolds = lazy(() => import('./pages/site/StoreKeeper').then((m) => ({ default: m.People })));
const SiteExpenses = lazy(() => import('./pages/site/Expenses'));
const SiteHome = lazy(() => import('./pages/site/SiteHome'));
const SitePrns = lazy(() => import('./pages/site/SitePrns'));
const SitePrn = lazy(() => import('./pages/site/Prn'));
const RaisePrn = lazy(() => import('./pages/site/RaisePrn'));
const EditPrn = lazy(() => import('./pages/site/RaisePrn').then((m) => ({ default: m.EditPrn })));
const SiteReceive = lazy(() => import('./pages/site/Receive'));
const ReportCenter = lazy(() => import('./pages/reports/ReportCenter'));
const PlanReports = lazy(() => import('./pages/planning/PlanReports'));
const ReportPage = lazy(() => import('./pages/reports/Report'));
const Trends = lazy(() => import('./pages/reports/Trends'));
const ChallanDetail = lazy(() => import('./pages/Challans').then((m) => ({ default: m.ChallanDetail })));
const SiteTransfers = lazy(() => import('./pages/site/SiteTransfers'));
const AskSite = lazy(() => import('./pages/site/SiteTransfers').then((m) => ({ default: m.AskSite })));
const TransferDoc = lazy(() => import('./pages/site/SiteTransfers').then((m) => ({ default: m.TransferDoc })));
const SentAndReorder = lazy(() => import('./pages/site/Transfers').then((m) => ({ default: m.SentElsewhere })));
const HowWorkMoves = lazy(() => import('./pages/Help').then((m) => ({ default: m.HowWorkMoves })));
const Glossary = lazy(() => import('./pages/Help').then((m) => ({ default: m.Glossary })));

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

/**
 * Navigation: one sidebar, every screen in it, nothing hidden.
 *
 * Trial 1 folded the monthly screens behind "+ N more", and people
 * could not find what they could not see. Here every screen is listed;
 * the ones used daily come first and the rest sit under a small caption
 * in the same department, so the list stays readable without hiding
 * anything.
 *
 * A screen's label here is also its page title — you arrive where you
 * clicked, under the same name. The words come from vocab.js: PRN for
 * the site's request, Receive for taking a delivery, Dispatch for the
 * store sending, Issue for handing material to a worker.
 */
/** The Tracker is now the Pending view of Documents; its old address keeps working, type and all. */
function TrackerMoved() {
  const { search } = useLocation();
  const q = new URLSearchParams(search); q.set('view', 'pending');
  return <Navigate to={`/mgmt/docs?${q.toString()}`} replace />;
}

export const SECTIONS = [
  {
    // Management and the GM (design/prototype: MENUS.MGMT, MENUS.GM): Home,
    // Approvals, Tracker; then the business (Management) or their projects
    // (the GM); Logins and access under Admin, for Management only
    id: 'mgmt',
    label: 'Management',
    navCaption: 'See the business',
    caption: 'Admin',
    icon: 'grid',
    screens: [
      { to: '/home', icon: 'home', label: 'Home', head: true, end: true },
      { to: '/approvals', icon: 'inbox', label: 'Approvals', head: true, end: true, badge: 'approvals', badgeSays: 'waiting for your decision' },
      { to: '/mgmt/docs', icon: 'receipt', label: 'Documents', head: true },
      { to: '/mgmt/fin', icon: 'wallet', label: 'Financials' },
      { to: '/invoices', icon: 'receipt', label: 'Supplier invoices' },
      { to: '/pending-suppliers', icon: 'clock', label: 'Pending with suppliers' },
      { to: '/mgmt/projects', icon: 'building', label: 'Projects' },
      { to: '/site/progress', icon: 'trend', label: 'Progress', gm: true },
      { to: '/mgmt/material', icon: 'box', label: 'Material' },
      { to: '/mgmt/depts', icon: 'grid', label: 'Departments' },
      { to: '/report-center', icon: 'chart', label: 'Report center' },
      { to: '/admin/users', icon: 'users', label: 'Logins and access', more: true, mgmtOnly: true },
      // reached from other pages, never from the menu
      { to: '/mgmt/consol', label: 'Consolidated report', hidden: true, up: '/report-center' },
      { to: '/approvals/decided', label: 'Decided by me', hidden: true, up: '/approvals' },
      { to: '/alerts', label: 'Alerts', hidden: true },
    ],
  },
  {
    id: 'plan',
    label: 'Planning',
    icon: 'clipboard',
    caption: 'Setup',
    screens: [
      { to: '/desk/plan', label: 'Home', icon: 'home', end: true, head: true },
      { to: '/report-center', label: 'Report center', icon: 'chart', head: true },
      { to: '/sites', label: 'Sites', icon: 'building', badge: 'boqToDo', tone: 'y', badgeSays: 'with a BOQ to prepare, fix or amend' },
      { to: '/clients', label: 'Clients', icon: 'person' },
      { to: '/stores', label: 'Stores', icon: 'store' },
      { to: '/items', label: 'Item master', icon: 'book' },
    ],
  },
  {
    id: 'site',
    label: 'Site',
    navCaption: 'My site',
    icon: 'helmet',
    caption: 'More',
    screens: [
      { to: '/site/home', icon: 'home', label: 'Home', head: true, end: true },
      { to: '/report-center', icon: 'chart', label: 'Reports', head: true },
      { to: '/site/progress', icon: 'trend', label: 'Progress', pm: true },
      { to: '/indents', icon: 'clip', label: 'PRNs', badge: 'indentsSentBack', tone: 'y', badgeSays: 'sent back to the site' },
      { to: '/site/inbox', icon: 'down', label: 'Receive deliveries' },
      { to: '/site/stock', icon: 'cube', label: 'Site stock' },
      { to: '/site/expenses', icon: 'wallet', label: 'Expenses', badge: 'expensesSentBack', tone: 'y', badgeSays: 'sent back to the site' },
      { to: '/site/transfers', icon: 'swap', label: 'Site transfers' },
      { to: '/site/audit', icon: 'check', label: 'Stock audit' },
      { to: '/site/bills', icon: 'receipt', label: 'RA bills' },
      // reached from Site stock, Send to another site and Home, not the menu (design: MENUS.SITE)
      { to: '/site/issue', icon: 'send', label: 'Issue material', hidden: true, up: '/site/stock' },
      { to: '/site/returns', icon: 'undo', label: 'Take back', hidden: true, up: '/site/stock' },
      { to: '/site/people', icon: 'users', label: 'Who holds what', hidden: true, up: '/site/stock' },
      { to: '/site/sent', icon: 'flow', label: 'Sent to other sites', hidden: true, up: '/site/transfers' },
      { to: '/site/inbox/receive/', label: 'Receive a delivery', hidden: true, up: '/site/inbox' },
      { to: '/recons/', label: 'Stock audit', hidden: true, up: '/site/audit' },
      { to: '/rabills/', label: 'RA bill', hidden: true, up: '/site/bills' },
      // an order delivering straight to the site, opened from its PRN
      { to: '/purchase-orders/', label: 'Purchase order', hidden: true, up: '/indents' },
    ],
  },
  {
    id: 'store',
    label: 'Store',
    icon: 'store',
    screens: [
      { to: '/store/home', icon: 'home', label: 'Home', head: true, end: true },
      { to: '/report-center', icon: 'chart', label: 'Reports', head: true },
      { to: '/store/dispatch', icon: 'truck', label: 'Pack & dispatch', badge: 'dsp', badgeSays: 'PRNs ready to go out' },
      { to: '/store/fulfil', icon: 'clip', label: 'PRNs to fulfil' },
      { to: '/grns', icon: 'down', label: 'Receive from suppliers', end: true, badge: 'grn', badgeSays: 'orders to receive' },
      { to: '/store/requests', icon: 'cart', label: 'Request material' },
      // one central store sends to another, with Procurement's approval (6 Dec 2026)
      { to: '/store/transfers', icon: 'swap', label: 'Store transfers', badge: 'stx', tone: 'y', badgeSays: 'transfers to send or receive' },
      { to: '/stock', icon: 'box', label: 'Stock' },
      { to: '/store/audit', icon: 'check', label: 'Stock audit' },
      { to: '/store/losses', icon: 'alert', label: 'Damage & missing', badge: 'lossb', tone: 'y', badgeSays: 'notes waiting for approval' },
      { to: '/challans', icon: 'receipt', label: 'Challans' },
      { to: '/items', label: 'Item master', icon: 'book' },
      // reached from other pages, never from the menu (design: MENUS.STORE)
      { to: '/grns/receive/', label: 'Receive a delivery', hidden: true, up: '/grns' },
      { to: '/grns/', label: 'Goods receipt', hidden: true, up: '/grns' },
      { to: '/purchase-orders/', label: 'Purchase order', hidden: true, up: '/stock' },
      // who did what at the store, from the phone app's Home (19 Dec 2026)
      { to: '/store/activity', label: 'Store activity', hidden: true, up: '/store/home' },
      { to: '/alerts', label: 'Alerts', hidden: true },
    ],
  },
  {
    // design/prototype: MENUS.PROC — Home, Approvals, Reports; Buying; Stock and masters
    id: 'procure',
    label: 'Procurement',
    navCaption: 'Buying',
    icon: 'cart',
    caption: 'Stock and masters',
    screens: [
      { to: '/procure/home', icon: 'home', label: 'Home', head: true, end: true },
      { to: '/report-center', icon: 'chart', label: 'Reports', head: true },
      { to: '/procure/prns', icon: 'clip', label: 'PRNs', badge: 'dec', tone: 'y', badgeSays: 'PRNs and store indents to decide' },
      { to: '/procure/cart', icon: 'cart', label: 'Cart', end: true, badge: 'cart', badgeSays: 'items to order' },
      { to: '/procure/orders', icon: 'receipt', label: 'Orders', badge: 'ord', tone: 'y', badgeSays: 'orders that need you' },
      { to: '/pending-suppliers', icon: 'clock', label: 'Pending with suppliers' },
      { to: '/invoices', icon: 'wallet', label: 'Invoices' },
      { to: '/procure/stock', icon: 'box', label: 'Stock', more: true, badge: 'short', tone: 'r', badgeSays: 'items short for open PRNs' },
      { to: '/store/transfers', icon: 'swap', label: 'Store transfers', more: true },
      { to: '/store/losses', icon: 'alert', label: 'Damage & missing', more: true, badge: 'lossb', tone: 'y', badgeSays: 'notes waiting for you to check' },
      { to: '/suppliers', icon: 'users', label: 'Suppliers', more: true },
      { to: '/items', label: 'Item master', icon: 'book', more: true },
      // reached from other pages, never from the menu (design: checkout, cmp, po)
      { to: '/procure/checkout', label: 'Checkout', hidden: true, up: '/procure/cart' },
      // a rate comparison or an order opened on its own, from a PRN, a project or Approvals
      { to: '/comparisons/', label: 'Rate comparison', hidden: true, up: '/procure/orders' },
      { to: '/purchase-orders/', label: 'Purchase order', hidden: true, up: '/procure/orders' },
      { to: '/alerts', label: 'Alerts', hidden: true },
    ],
  },
  {
    // design/prototype: MENUS.BILL — Home, Report center; Billing: Projects, RA bills
    id: 'billing',
    label: 'Billing',
    icon: 'receipt',
    screens: [
      { to: '/billing/home', icon: 'home', label: 'Home', head: true, end: true },
      { to: '/report-center', icon: 'chart', label: 'Report center', head: true },
      { to: '/billing', icon: 'building', label: 'Projects', end: true },
      { to: '/billing/bills', icon: 'receipt', label: 'RA bills' },
      { to: '/billing/recons', icon: 'check', label: 'Reconciliations' },
      // reached from other pages, never from the menu
      { to: '/billing/projects', label: 'Billing overview', hidden: true, up: '/billing' },
      { to: '/billing/sheet', label: 'Bill sheet', hidden: true, up: '/billing' },
      { to: '/recons/', label: 'Stock audit', hidden: true, up: '/billing/recons' },
      { to: '/rabills/', label: 'RA bill', hidden: true, up: '/billing/bills' },
    ],
  },
  {
    // the suppliers' invoices: typed on the goods receipt, read with the items at the order's rates
    id: 'accounts',
    label: 'Accounts',
    icon: 'wallet',
    screens: [
      { to: '/invoices', icon: 'wallet', label: 'Supplier invoices', head: true },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    icon: 'help',
    scope: 'none',
    screens: [
      { to: '/help', icon: 'flow', label: 'How work moves', end: true },
      { to: '/help/glossary', icon: 'book', label: 'Glossary' },
    ],
  },
];

/** The label a screen has in the menu — pages use it as their title. */
export const titleOf = (to) => {
  for (const s of SECTIONS) {
    const x = s.screens.find((y) => y.to === to);
    if (x) return x.label;
  }
  return '';
};

/**
 * What each login is shown.
 *
 * A department sees its own department, all of it. Management and the
 * General Manager oversee: every department, but the screens that show
 * the work rather than the ones that do it — nobody overseeing raises
 * a PRN or issues material. The server holds the same line
 * (backend/src/lib/access.js); this only decides what is drawn.
 *
 * `all` is every screen of the section; a list names the ones shown.
 */
const OVERSEE = {
  plan: ['/sites', '/boq', '/clients'],
  site: ['/indents', '/site/inbox', '/site/stock', '/site/expenses', '/site/sent', '/site/people'],
  // '/grns' itself is the receiving form; it is here so a GRN opened
  // from the register still has somewhere to belong
  store: ['/store/fulfil', '/grns', '/grns/', '/challans', '/stock', '/store/losses', '/store/requests'],
  procure: ['/procure/orders', '/procure/stock', '/suppliers', '/comparisons/', '/purchase-orders/'],
  billing: ['/billing', '/billing/bills', '/billing/projects', '/billing/recons'],
  // drawn under Management's own Supplier invoices, not as a section of its own
  accounts: ['/invoices'],
  help: 'all',
};
const MENU = {
  // the department screens are reached from Management's own pages and
  // drawn under them; the menu itself is the prototype's (MENUS.MGMT, MENUS.GM)
  Management: { mgmt: 'all', ...OVERSEE },
  'General Manager': { mgmt: 'all', ...OVERSEE },
  Planning: { plan: 'all', help: 'all' },
  // the site answers transfer requests from its Approvals
  // a site answers transfer requests on Send to another site, as in the prototype
  Site: { site: 'all', help: 'all' },
  // a Site login's screens, on their projects — and the PRNs they sign
  // arrive in the same Approvals
  'Project Manager': { site: 'all', help: 'all' },
  Store: { store: 'all', help: 'all' },
  Procurement: { procure: 'all', help: 'all' },
  Billing: { billing: 'all', help: 'all' },
  Accounts: { accounts: 'all', help: 'all' },
};
// open to an overseer by path, but they are forms for doing the work
const DOING = [/^\/indents\/new/, /\/edit$/, /^\/sites\/new/, /^\/site\/(issue|returns)/, /^\/site\/transfers(\/new)?$/,
  /^\/store\/(issue|source)/, /^\/grns$/, /^\/grns\/receive\//, /^\/site\/inbox\/receive\//];

// who is told when a delivery goes wrong or an order runs late
const ALERTED = ['Management', 'General Manager', 'Store', 'Procurement'];

export function menuFor(access) {
  const pick = MENU[access?.role] || {};
  return SECTIONS.filter((sec) => pick[sec.id]).map((sec) => {
    const want = pick[sec.id];
    let screens = want === 'all' ? sec.screens : sec.screens.filter((x) => want.includes(x.to));
    // chosen for an overseer: the department's screens are reached from
    // Management's own pages, not the menu, and a form for doing the work
    // is not reached at all
    if (want !== 'all') {
      screens = screens.map((x) => ({ ...x, more: false, hidden: true }));
    }
    if (sec.id === 'mgmt') {
      const gm = access?.role === 'General Manager';
      screens = screens.filter((x) => !(x.mgmtOnly && gm)).map((x) => (x.gm && !gm ? { ...x, hidden: true } : x));
      // the GM's menu runs Projects, Progress, Financials, Material, Departments, Report center
      if (gm) {
        const order = ['/home', '/approvals', '/mgmt/docs', '/mgmt/projects', '/site/progress', '/mgmt/fin', '/invoices', '/mgmt/material', '/mgmt/depts', '/report-center'];
        screens = [...screens].sort((a, b) => (order.indexOf(a.to) + 1 || 99) - (order.indexOf(b.to) + 1 || 99));
      }
      return { ...sec, navCaption: gm ? 'My projects' : sec.navCaption, screens };
    }
    // a login that only keeps site stores: Home, Reports, then Site store —
    // Store, Receive deliveries, Send to another site (design: MENUS.KEEPER)
    if (sec.id === 'site' && access?.keeperOnly) {
      const keep = ['/site/home', '/report-center', '/site/stock', '/site/inbox', '/site/transfers'];
      screens = screens.filter((x) => x.hidden ? x.to !== '/site/sent' && x.to !== '/purchase-orders/' : keep.includes(x.to))
        .map((x) => (x.to === '/site/stock' ? { ...x, label: 'Store', icon: 'cube' } : x))
        .sort((a, b) => (keep.indexOf(a.to) + 1 || 99) - (keep.indexOf(b.to) + 1 || 99));
      return { ...sec, navCaption: 'Site store', screens };
    }
    // issuing is the store keeper's, so only a keeper is offered it
    // (taking material back is any site person's, as the server allows)
    if (sec.id === 'site' && !(access.keeperOf || []).length) {
      screens = screens.filter((x) => x.to !== '/site/issue');
    }
    // progress line by line is the project manager's (design: MENUS.PM)
    if (access?.role !== 'Project Manager') screens = screens.filter((x) => !x.pm || x.hidden);
    // the project manager's menu is Home, Approvals, Reports, then My site
    // Procurement signs damage and missing notes and sees its orders' approvals (design: MENUS.PROC)
    if (access?.role === 'Procurement' && sec.id === 'procure') {
      const at = screens.findIndex((x) => x.to === '/procure/home') + 1;
      screens = [...screens.slice(0, at),
        { to: '/approvals', icon: 'inbox', label: 'Approvals', head: true, end: true, badge: 'approvals', badgeSays: 'waiting for your decision' },
        ...screens.slice(at),
        { to: '/approvals/decided', icon: 'check', label: 'Decided by me', hidden: true, up: '/approvals' }];
    }
    // Accounts checks the site expense claims between the GM and Management
    if (access?.role === 'Accounts' && sec.id === 'accounts') {
      screens = [{ to: '/approvals', icon: 'inbox', label: 'Expense approvals', head: true, end: true, badge: 'approvals', badgeSays: 'waiting for your decision' },
        ...screens, { to: '/approvals/decided', icon: 'check', label: 'Decided by me', hidden: true, up: '/approvals' }];
    }
    if (access?.role === 'Project Manager' && sec.id === 'site') {
      const at = screens.findIndex((x) => x.to === '/site/home') + 1;
      screens = [...screens.slice(0, at),
        { to: '/approvals', icon: 'inbox', label: 'Approvals', head: true, end: true, badge: 'approvals', badgeSays: 'waiting for your decision' },
        ...screens.slice(at),
        { to: '/approvals/decided', icon: 'check', label: 'Decided by me', hidden: true, up: '/approvals' },
        { to: '/alerts', label: 'Alerts', hidden: true }];
    }
    return { ...sec, screens };
  });
}

// One document, by its number: a PRN, a goods receipt, a challan, a purchase order,
// a site transfer request, a rate comparison, a damage note. Every login may read one
// it is handed a link to (a PRN on a store's list, a challan on a bill, a GRN in a
// report, anything waiting on it or received by it); the server still keeps a site's
// PRNs to that site, and the page offers only the actions the login may take.
const DOC = /^\/(indents|grns|challans|purchase-orders|site\/transfers|recons|rabills)\/\d+$/;
// these carry rates and values, so a site login (quantities only) does not open them
const MONEY_DOC = /^\/(comparisons|store\/losses)\/\d+$/;

/** May this login open this path at all? */
const reachable = (sections, access, pathname) => {
  // these only redirect to the login's first screen
  if (pathname === '/' || pathname.startsWith('/desk/')) return true;
  if (access?.overseer && DOING.some((re) => re.test(pathname))) return false;
  // a login that only keeps a site store sees quantities, never an order's money
  // a site login's purchase order page shows quantities only (PurchaseOrders.jsx, noMoney)
  if (DOC.test(pathname)) return true;
  if (MONEY_DOC.test(pathname)) return !['Site', 'Project Manager'].includes(access?.role);
  // the Tracker's old address is the Pending view of Documents now
  if (pathname === '/mgmt/tracker') return reachable(sections, access, '/mgmt/docs');
  return sections.some((sec) => sec.screens.some((x) => pathname === x.to
    || pathname.startsWith(`${x.to}/`) || (!x.end && pathname.startsWith(x.to))));
};

// departments moved to the agreed look (look-v2.css, unslop.css), one at a time
const NEW_LOOK = ['Planning', 'Management', 'General Manager', 'Project Manager', 'Site', 'Store', 'Procurement', 'Billing', 'Accounts'];

export const SOON = [];

/**
 * Which department's options to open.
 *
 * Normally the path decides. The item master is the exception: it
 * belongs to Planning, which reads it, and to Store, which is the only
 * department allowed to add to it — one screen under two headings. So
 * a link can say which department it was clicked from, and that wins
 * over the path when it is a department the screen really lives in.
 */
const sectionFor = (sections, pathname, from) =>
  (from && sections.find((s) => s.id === from
    && s.screens.some((x) => pathname.startsWith(x.to))))
  || sections.find((s) => s.screens.some((x) => (x.end ? pathname === x.to || pathname.startsWith(`${x.to}/`) : pathname.startsWith(x.to))))
  || sections[0];

const screenFor = (section, pathname) =>
  [...section.screens].sort((a, b) => b.to.length - a.to.length)
    .find((x) => pathname === x.to || pathname.startsWith(`${x.to}/`) || (!x.end && pathname.startsWith(x.to)));

/* ------------------------------------------------------------ theme */
/** Theme as in the prototype: follow the device, light or dark. */
const useTheme = () => {
  const [theme, setTheme] = useState(() => {
    try { const t = localStorage.getItem('ajp.theme'); return ['light', 'dark'].includes(t) ? t : 'system'; } catch { return 'system'; }
  });
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    const apply = () => {
      if (theme === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
      root.classList.toggle('dark', theme === 'dark' || (theme === 'system' && !!mq?.matches));
    };
    apply();
    try { localStorage.setItem('ajp.theme', theme); } catch { /* private window */ }
    mq?.addEventListener?.('change', apply);
    return () => mq?.removeEventListener?.('change', apply);
  }, [theme]);
  return [theme, setTheme];
};

/** The login's role as the prototype names it: full on the brand, short in the crumb. */
const ROLE_SHORT = { Management: 'Mgmt', 'General Manager': 'GM', 'Project Manager': 'PM', Procurement: 'Procure' };

/** Where a Planning note on the bell goes. */
const noteRoute = (n) => (n.k === 'RETURNED' ? `/boq?open=${n.site.boq.id}`
  : n.k === 'AMEND' ? `/boq?amend=${n.site.boq.id}`
    : n.k === 'NOWO' ? `/sites/new?site=${n.site.id}`
      : `/sites/${n.site.id}`);

function Shell({ children }) {
  const outer = useApp();
  const {
    branches, branchSel, setBranch, allStores, storeId, setStore,
    allSites, siteId, setSite, user, access, sections, signOut, desk, approvalsWaiting,
  } = outer;
  const { pathname, state } = useLocation();
  const section = sectionFor(sections, pathname, state?.dept);
  useTrackOrigin();   // where a full-window BOQ or work order goes back to
  const [pwOpen, setPwOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  // the store's badges: PRNs ready to pack, orders to receive, notes waiting (design: counts for STORE)
  const storeBoard = useApi(access.role === 'Store' && storeId ? `/storeops/home?storeId=${storeId}` : null, [storeId, pathname]);
  // Procurement's badges: PRNs to decide, the cart, orders that need it, items short (design: counts for PROC)
  const procBoard = useApi(access.role === 'Procurement' ? `/procure/counts${branchSel !== 'ALL' ? `?branchId=${branchSel}` : ''}` : null, [branchSel, pathname]);

  // alerts for the people who oversee and for the store: checked every
  // minute and whenever the screen changes, so a fix clears the count
  const alerted = ALERTED.includes(user.department);
  const [alertCount, setAlertCount] = useState(0);
  const refreshAlerts = useCallback(() => {
    if (!alerted) return;
    const b = access.overseer && branchSel !== 'ALL' ? `?branchId=${branchSel}` : '';
    api.get(`/alerts/count${b}`).then((r) => setAlertCount(r.count)).catch(() => {});
  }, [alerted, access.overseer, branchSel]);
  useEffect(() => {
    refreshAlerts();
    const t = setInterval(refreshAlerts, 60000);
    return () => clearInterval(t);
  }, [refreshAlerts, pathname]);
  const screen = screenFor(section, pathname);
  const [theme, setTheme] = useTheme();
  const [navOpen, setNavOpen] = useState(false);
  const [crumbAt, setCrumb] = useState({ path: '', title: '' });
  const crumb = crumbAt.path === pathname ? crumbAt.title : '';
  const bar = crumbAt.path === pathname ? crumbAt.bar : null;
  useEffect(() => { setNavOpen(false); }, [pathname]);
  // the agreed look goes department by department; these wear it so far
  useEffect(() => {
    const el = document.documentElement;
    if (NEW_LOOK.includes(user?.department)) { el.dataset.look = 'u1'; el.dataset.shell = 'v2'; }
    else { delete el.dataset.look; delete el.dataset.shell; }
  }, [user?.department]);

  const [mini, setMini] = useState(() => {
    try { return localStorage.getItem('ajp.nav') === 'mini'; } catch { return false; }
  });
  const toggleMini = () => setMini((v) => {
    try { localStorage.setItem('ajp.nav', v ? 'wide' : 'mini'); } catch { /* private window */ }
    return !v;
  });

  // Ctrl K (or ⌘K) opens search from anywhere
  useEffect(() => {
    const kd = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCmdOpen(true); }
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, []);

  // Where every Planning site stands, for the desk, the menu's counts,
  // the bell and search. Follows the branch picker; refreshed on every
  // screen change so a BOQ locked shows at once.
  const hasPlan = sections.some((s) => s.id === 'plan');
  const board = usePlanningBoard(hasPlan, branchSel === 'ALL' ? null : branchSel);
  const reloadBoard = board.reload;
  useEffect(() => { reloadBoard(); }, [pathname, reloadBoard]);
  const planner = access.role === 'Planning';
  const notes = useMemo(() => (planner
    ? needsOf(board.sites, board.boqs).map((n) => ({
      key: `${n.k}-${n.site.id}`, text: n.title, where: n.site.name, time: n.age, tone: n.tone, to: noteRoute(n),
    }))
    : null), [planner, board.sites, board.boqs]);

  // an overseer working in one branch sees that branch's sites and
  // stores only: a site from another branch is put down, not shown
  const inBranch = (bid) => !access.overseer || branchSel === 'ALL' || bid === branchSel;
  const branchSites = allSites.filter((x) => inBranch(x.branch.id));
  const branchStores = allStores.filter((x) => inBranch(x.branch_id));
  const site = section.id === 'site' ? branchSites.find((x) => x.id === siteId) : null;
  const store = section.id === 'store' ? branchStores.find((x) => x.id === storeId) : null;
  // A document opened from somewhere else (a PRN from Approvals, a GRN
  // from the register) is shown, not replaced by the site chooser — the
  // document already says which site it belongs to.
  const onDocument = /\/\d+(\/|$)/.test(pathname);
  const choosing = !onDocument && ((section.id === 'site' && !site) || (section.id === 'store' && !store));

  const branchId =
    section.id === 'site' ? (site?.branch.id ?? null)
      : section.id === 'store' ? (store?.branch_id ?? null)
        : (branchSel === 'ALL' ? null : branchSel);
  const branchName = branchSel === 'ALL' ? 'All branches'
    : branches.find((b) => b.id === branchSel)?.name || 'All branches';

  const inner = {
    refreshAlerts, alertCount, setCrumb,
    // may this login open that address? A page asks before it draws a link (Report rows do)
    canOpen: (to) => reachable(sections, access, String(to).split('?')[0]),
    ...outer,
    branchId,
    branchName,
    // true only where the picker really is on every branch; the Site and
    // Store departments are never "all", they are one site or one store
    allBranches: !['site', 'store'].includes(section.id) && branchSel === 'ALL',
    siteId: site ? site.id : outer.siteId,
    site,
    store,
    stores: branchId ? allStores.filter((x) => x.branch_id === branchId) : allStores,
    board,
  };
  // A number in the menu means "this needs you", nothing else. Waiting
  // on an approver is counted once, under Approvals, for the approver;
  // a site's menu counts only what came back to the site to be changed,
  // for the site in the top bar (or every site this login can see).
  const mySites = new Set((site ? [site] : allSites).map((x) => x.id));
  const siteRole = access.role === 'Site' || access.role === 'Project Manager';
  const onMySites = (rows) => (rows || []).filter((r) => mySites.has(r.site_id)).length;
  const planStates = planner ? board.sites.map((s) => stateOf(s)) : [];
  const counts = {
    noWo: planStates.filter((k) => k === 'NOWO').length,
    boqToDo: planStates.filter((k) => ['NOBOQ', 'DRAFT', 'RETURNED', 'AMEND'].includes(k)).length,
    indentsSentBack: siteRole ? onMySites(desk?.indentsSentBack) : 0,
    expensesSentBack: siteRole ? onMySites(desk?.expensesSentBack) : 0,
    approvals: approvalsWaiting || 0,
    dsp: (storeBoard.data?.queue || []).filter((o) => o.lines.some((x) => x.ready > 0.0005)).length,
    grn: (storeBoard.data?.inbound || []).length,
    stx: (storeBoard.data?.transfers?.send || 0) + (storeBoard.data?.transfers?.receive || 0),
    lossb: access.role === 'Procurement' ? procBoard.data?.lossb || 0 : (storeBoard.data?.losses || []).length,
    dec: procBoard.data?.dec || 0,
    cart: procBoard.data?.cart || 0,
    ord: procBoard.data?.ord || 0,
    short: procBoard.data?.short || 0,
  };
  const viewOnly = access.overseer && !['mgmt', 'home', 'approvals', 'admin', 'help'].includes(section.id);
  // the store on a phone works from a bar of tabs at the foot (19 Dec 2026)
  const phone = usePhone();
  const storeApp = phone && access.role === 'Store';

  const roleLabel = access?.keeperOnly ? 'Store keeper' : user.department;
  const projects = board.sites.length || allSites.length;
  const scopeLabel = site ? site.name : store ? store.name
    : ['Management', 'Planning', 'Procurement', 'Billing', 'Accounts'].includes(user.department) ? `All ${projects} projects`
      : access.overseer ? branchName
        : allSites.length ? allSites.map((x) => x.name).join(', ') : 'No project assigned yet';
  // a screen reached from another page sits under it in the crumb
  const upTo = screen?.hidden && screen.up ? section.screens.find((x) => x.to === screen.up) : null;
  const topTitle = upTo ? upTo.label : section.bare ? (screen?.label || section.label) : (screen && !screen.hidden ? screen.label : section.label);

  return (
    <div className={`app${storeApp ? ' store-app' : ''}${storeApp && onStoreTab(pathname) ? ' with-tabs' : ''}`}>
      <a className="skip" href="#main">Skip to the page</a>
      <Sidebar sections={sections} section={section} screen={screen} counts={counts}
        mini={mini} onToggleMini={toggleMini} open={navOpen} onClose={() => setNavOpen(false)}
        user={user} roleLabel={roleLabel} scopeLabel={scopeLabel}
        profile={<Profile side user={user} roleLabel={roleLabel} scopeLabel={scopeLabel} theme={theme} setTheme={setTheme}
          onPassword={() => setPwOpen(true)} onSignOut={signOut} />} />

      <div className="main">
        <header className="top">
          <button type="button" className="topbtn hamb" aria-label="Open the menu" onClick={() => setNavOpen(true)}>
            <Icon name="menu" size={17} />
          </button>
          {bar?.go ? (
            <button type="button" className="top-back" aria-label="Back" title="Back" onClick={() => bar.go()}><Icon name="arrowLeft" size={19} /></button>
          ) : null}
          <button type="button" className="top-tgl" hidden={!!bar?.go} onClick={toggleMini} aria-label={mini ? 'Show the menu' : 'Hide the menu'} title={mini ? 'Show the menu' : 'Hide the menu'}>
            <Icon name={mini ? 'panelShut' : 'panelOpen'} size={17} />
          </button>
          <span className="top-vsep" aria-hidden="true" hidden={!!bar?.go} />
          <div className="crumb">
            {bar ? <h1 className="top-title">{bar.title}</h1> : <><span className="muted">{ROLE_SHORT[user.department] || user.department}</span>
            <span className="sep">/</span><b>{topTitle}</b>
            {crumb && screen && (pathname !== screen.to || upTo) && crumb !== topTitle ? <><span className="sep">/</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{crumb}</span></> : null}</>}
            {viewOnly && (
              <Status tone="neutral" icon="eye" label="View only"
                hint={`You oversee ${section.label}; its own team does the work here`} />
            )}
          </div>
          <button type="button" className="topbtn top-search" hidden={!!bar} onClick={() => setCmdOpen(true)} aria-label="Search sites, BOQs and pages">
            <Icon name="search" size={16} /><span>Search</span><kbd>Ctrl K</kbd>
          </button>
          <span className="top-date" aria-label="Today"><Icon name="calendar" size={15} />{new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          <Scope section={section} site={site} store={store} branches={branches}
            allSites={allSites} allStores={allStores} setSite={setSite} setStore={setStore} keeper={!!access?.keeperOnly}
            branchSel={branchSel} setBranch={setBranch} overseer={access.overseer} />
          <Bell userId={user.id} alertsLink={alerted} alertCount={alertCount} notes={notes} />
        </header>
        {pwOpen && <PasswordForm onClose={() => setPwOpen(false)} />}
        {cmdOpen && (
          <CommandBar onClose={() => setCmdOpen(false)} sections={sections}
            sites={board.sites.length ? board.sites : allSites} boqs={board.boqs} />
        )}

        <DocHost />
        <main className="pg" id="main" tabIndex={-1}>
          <AppCtx.Provider value={inner}>
            {!reachable(sections, access, pathname)
              ? <NotYours home={sections[0]?.screens[0]?.to || '/'} />
              : choosing
                ? <Chooser kind={section.id} keeper={!!access?.keeperOnly} sites={branchSites} stores={branchStores} branches={branches}
                    onPick={(id) => (section.id === 'site' ? setSite(id) : setStore(id))} />
                : children}
          </AppCtx.Provider>
        </main>
        {storeApp ? <StoreTabs counts={counts} /> : null}
      </div>
    </div>
  );
}

/**
 * What the page is showing, said in the top bar.
 *
 * Three kinds of page, and the bar never pretends one is another:
 * a site's or store's own pages (one place, switchable), pages that
 * follow the branch picker, and pages the picker does not touch —
 * Approvals is routed to the person, so it says so rather than showing
 * a branch picker that changes nothing.
 */
function Scope({
  section, site, store, branches, allSites, allStores, setSite, setStore, branchSel, setBranch, overseer, keeper,
}) {
  if (section.scope === 'none') return null;
  const shown = overseer && branchSel !== 'ALL' ? branches.filter((b) => b.id === branchSel) : branches;
  const pick = (icon, label, value, onChange, options, maxWidth) => (
    <label className="topbtn" style={{ padding: '2px 4px 2px 10px' }}>
      <Icon name={icon} size={17} />
      <select className="brsel" style={maxWidth ? { maxWidth } : undefined} aria-label={label} value={value} onChange={onChange}>{options}</select>
    </label>
  );
  const grouped = (list, branchOf, name) => shown.map((b) => {
    const here = list.filter((x) => branchOf(x) === b.id);
    return here.length ? <optgroup key={b.id} label={b.name}>{here.map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}</optgroup> : null;
  });
  const branchPick = pick('building', 'Branch', branchSel ?? 'ALL',
    (e) => setBranch(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value)),
    [<option key="ALL" value="ALL">All branches</option>, ...branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)]);
  if (section.id === 'site' && site) {
    return (<>{overseer && branchPick}{(overseer || allSites.length > 1) && pick(keeper ? 'store' : 'building', keeper ? 'Store' : 'Site', site.id,
      (e) => setSite(Number(e.target.value)), grouped(allSites, (x) => x.branch.id, (x) => (keeper ? `${x.name} site store` : x.name)), '200px')}</>);
  }
  if (section.id === 'store' && store) {
    return (<>{overseer && branchPick}{(overseer || allStores.length > 1) && pick('store', 'Store', store.id,
      (e) => setStore(Number(e.target.value)), grouped(allStores, (x) => x.branch_id, (x) => x.name), '220px')}</>);
  }
  // a site or store login picks its place on the chooser; no branch picker there
  if ((section.id === 'site' || section.id === 'store') && !overseer) return null;
  if (section.scope === 'person' && !overseer) return null;
  return branches.length > 1 || overseer ? branchPick : null;
}

/**
 * A page's title row. `title` defaults to the screen's menu label, so a
 * screen is called the same thing in the menu and on the page.
 */
export const PageHead = ({ title, sub, actions, back, pre, badge }) => {
  const nav = useNavigate();
  const setCrumb = useContext(AppCtx)?.setCrumb;
  const { pathname } = useLocation();
  useEffect(() => { if (setCrumb) setCrumb({ path: pathname, title: typeof title === 'string' ? title : '' }); }, [title, pathname, setCrumb]);
  return (
    <div className="page-head">
      <div style={{ minWidth: 0, flex: '1 1 420px' }}>
        {back && <button type="button" className="back" onClick={() => (back.onClick ? back.onClick() : nav(back.to))}>{`← ${back.label || 'Back'}`}</button>}
        {pre && <div className="pre">{pre}</div>}
        <h1>{title}{badge ? <> {badge}</> : null}</h1>{sub && <p>{sub}</p>}
      </div>
      {actions && <div className="acts">{actions}</div>}
    </div>
  );
};
/**
 * A screen that fills the page puts its name, and the way back, in the top
 * bar: no title row and no search there. `back`: an address, or what to do.
 */
export function BarTitle({ title, back }) {
  const nav = useNavigate();
  const setCrumb = useContext(AppCtx)?.setCrumb;
  const { pathname } = useLocation();
  const way = useRef(back); way.current = back;
  const has = !!back;
  useEffect(() => {
    if (setCrumb) setCrumb({ path: pathname, title, bar: { title, go: has ? () => (typeof way.current === 'function' ? way.current() : nav(way.current)) : null } });
  }, [title, pathname, has, setCrumb]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
/** Somewhere this login does not go. */
/**
 * An address this login has no screen for (typed, or an old bookmark): go to
 * its first screen and say so once. No page links to such an address — a link
 * a login cannot follow is not drawn.
 */
function NotYours({ home }) {
  const toast = useToast();
  useEffect(() => { toast('That page is not open to your login, so here is your Home.', 'info'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <Navigate to={home} replace />;
}

/** Change your own password. */
function PasswordForm({ onClose }) {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const short = f.next.length > 0 && f.next.length < 8;
  const same = f.next.length > 0 && f.next === f.current;
  const differ = f.again.length > 0 && f.next !== f.again;
  const save = async () => {
    if (f.next.length < 8) return toast('The new password needs at least 8 characters', 'bad');
    if (f.next !== f.again) return toast('The two new passwords do not match', 'bad');
    if (f.next === f.current) return toast('The new password is the same as the current one', 'bad');
    setBusy(true);
    try {
      await api.post('/auth/password', { current: f.current, next: f.next });
      toast('Password changed. Your other sessions are signed out.', 'ok');
      onClose();
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
    return undefined;
  };
  const inp = (k, label, auto) => (
    <input className="inp" type={show ? 'text' : 'password'} autoComplete={auto} value={f[k]} aria-label={label}
      onChange={(e) => setF({ ...f, [k]: e.target.value })} />
  );
  return (
    <Modal title="Change your password" sub="Your other devices are signed out once it is changed." onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn pri" onClick={save}
          disabled={busy || !f.current || !f.next || short || differ || same}>
          {busy ? 'Changing…' : 'Change password'}
        </button>
      </>}>
      <Field label="Current password">{inp('current', 'Current password', 'current-password')}</Field>
      <Field label="New password" hint={same ? 'Choose one different from your current password' : 'At least 8 characters'} bad={short || same}>
        {inp('next', 'New password', 'new-password')}
      </Field>
      <Field label="New password again" hint={differ ? 'Does not match the new password' : undefined} bad={differ}>
        {inp('again', 'New password again', 'new-password')}
      </Field>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--muted)', cursor: 'pointer' }}>
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
        Show passwords
      </label>
    </Modal>
  );
}

/**
 * Signed in, or not. Everything else waits on this: until the server
 * has said who this is and what they may do, there is nothing to draw.
 */
export default function App() {
  const [auth, setAuth] = useState(() => (getToken() ? { checking: true } : { out: true }));

  const signedIn = useCallback(({ user, access }) => {
    setWrites(access.writes);
    setAuth({ user, access });
  }, []);

  useEffect(() => {
    whenSignedOut(() => setAuth({ out: true, ended: true }));
    if (!getToken()) return;
    api.get('/auth/me').then(signedIn)
      .catch((e) => setAuth(e.status === 401 ? { out: true, ended: true } : { out: true, error: e }));
  }, [signedIn]);

  const signOut = useCallback(() => {
    api.post('/auth/logout').catch(() => {}).finally(() => {
      setToken(null);
      setWrites([]);
      setAuth({ out: true });
    });
  }, []);

  if (auth.checking) return <Loading what="your login" />;
  if (auth.out) {
    return (
      <ToastHost>
        <Login ended={auth.ended} onSignedIn={signedIn} />
      </ToastHost>
    );
  }
  // a fresh App per person, so nothing of the last login's state survives
  return <Workspace key={auth.user.id} user={auth.user} access={auth.access} signOut={signOut} />;
}

const remembered = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

function Workspace({ user, access, signOut }) {
  const sections = menuFor(access);
  // the site Home is home only for a login that has it: Management and the GM oversee sites without one
  const home = sections.some((s) => s.id === 'site' && s.screens.some((x) => x.to === '/site/home')) ? '/site/home'
    : access?.role === 'Store' ? '/store/home' : access?.role === 'Procurement' ? '/procure/home'
      : access?.role === 'Billing' ? '/billing/home' : access?.role === 'Accounts' ? '/invoices'
        : (sections[0]?.screens[0]?.to || '/approvals');
  const [boot, setBoot] = useState({ loading: true });
  // The branch picker: a branch id, or 'ALL'. Remembered. It starts on
  // All branches — trial 1 started on whichever branch sorted first
  // (Bengaluru), and every Hyderabad document was invisible until
  // somebody noticed the picker.
  const [branchSel, setBranchSel] = useState(() => {
    const v = remembered('ajp.branchId');
    return v === 'ALL' || !v ? 'ALL' : (Number(v) || 'ALL');
  });
  const [storeId, setStoreId] = useState(Number(remembered('ajp.storeId')) || null);
  const [siteId, setSiteId] = useState(Number(remembered('ajp.siteId')) || null);
  const [allStores, setAllStores] = useState([]);
  const [allSites, setAllSites] = useState([]);
  const [desk, setDesk] = useState(null);
  // what is waiting on the signed-in person: the badge on Approvals
  const [approvalsWaiting, setApprovalsWaiting] = useState(0);
  const refreshApprovals = useCallback(() => {
    const b = access.overseer && branchSel !== 'ALL' ? `?branchId=${branchSel}` : '';
    api.get(`/approvals/count${b}`).then((r) => setApprovalsWaiting(r.waiting))
      .catch(() => setApprovalsWaiting(0));
  }, [access.overseer, branchSel]);
  useEffect(refreshApprovals, [refreshApprovals]);

  useEffect(() => {
    Promise.all([api.get('/masters/branches'), api.get('/users')])
      .then(([branches, users]) => {
        setBoot({ loading: false, branches, users, me: user });
        // a remembered branch that no longer exists falls back to all
        setBranchSel((b) => (b === 'ALL' || branches.some((x) => x.id === b) ? b : 'ALL'));
      })
      .catch((error) => setBoot({ loading: false, error }));
  }, []);

  // Every site and every store, across every branch. The Site and Store
  // departments open on a chooser of these, and the branch follows from
  // the one picked. A remembered choice that has since closed is dropped
  // rather than trusted, so the chooser shows instead of a dead page.
  const loadPlaces = useCallback(() => {
    api.get('/sites').then((rows) => {
      setAllSites(rows);
      // somebody on exactly one site has nothing to choose
      setSiteId((cur) => (rows.some((r) => r.id === cur) ? cur
        : rows.length === 1 ? rows[0].id : null));
    }).catch(() => setAllSites([]));
    api.get('/store/stores').then((rows) => {
      setAllStores(rows);
      setStoreId((cur) => (rows.some((r) => r.id === cur) ? cur
        : rows.length === 1 ? rows[0].id : null));
    }).catch(() => setAllStores([]));
  }, []);
  useEffect(loadPlaces, [loadPlaces]);

  // counts for the menu badges: an amendment that is due should be
  // visible from wherever you happen to be standing. On every branch
  // they are counted across every branch.
  const refreshDesk = useCallback(() => {
    if (!branchSel) return;
    api.get(`/progress/desk${branchSel === 'ALL' ? '' : `?branchId=${branchSel}`}`)
      .then(setDesk).catch(() => setDesk(null));
  }, [branchSel]);
  useEffect(refreshDesk, [refreshDesk]);

  if (boot.loading) return <Loading what="the workspace" />;
  if (boot.error) {
    return (
      <div style={{ maxWidth: 560, margin: '80px auto', padding: '0 16px' }}>
        <ErrorNote
          error={{ message: `Cannot reach the AJ Power server. Check that the API is running, then try again. (${boot.error.message})` }}
          onRetry={() => window.location.reload()} />
      </div>
    );
  }

  const remember = (key, v) => {
    try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, String(v)); } catch { /* private window */ }
  };
  const setBranch = (v) => { setBranchSel(v); remember('ajp.branchId', v); };
  const setStore = (id) => { setStoreId(id); remember('ajp.storeId', id); };
  const setSite = (id) => { setSiteId(id); remember('ajp.siteId', id); };

  return (
    <AppCtx.Provider value={{
      ...boot,
      // outside the Shell there is no department yet, so the branch is
      // simply what the picker says; Shell re-provides the effective one
      branchSel, setBranch, branchId: branchSel === 'ALL' ? null : branchSel,
      storeId, setStore, siteId, setSite,
      allStores, allSites, stores: allStores, loadPlaces,
      desk, refreshDesk, approvalsWaiting, refreshApprovals,
      user, access, sections, signOut,
    }}>
      <ToastHost>
        <DialogHost>
          <BrowserRouter>
            <Shell>
              <Suspense fallback={<Loading what="the screen" />}>
              <Routes>
                <Route path="/" element={<Navigate to={home} replace />} />
                <Route path="/home" element={access.overseer ? <MgmtHome /> : <Navigate to={home} replace />} />
                <Route path="/mgmt/tracker" element={<TrackerMoved />} />
                <Route path="/mgmt/docs" element={<MgmtDocuments />} />
                <Route path="/mgmt/fin" element={<MgmtFin />} />
                <Route path="/mgmt/material" element={<MgmtMaterial />} />
                <Route path="/mgmt/projects" element={<MgmtProjects />} />
                <Route path="/mgmt/projects/:id" element={<MgmtProject />} />
                <Route path="/mgmt/depts" element={<MgmtDepts />} />
                <Route path="/mgmt/depts/:dept" element={<MgmtDept />} />
                <Route path="/mgmt/consol" element={<MgmtConsol />} />
                {/* Planning's own desk (the console design). It is the
                    Planning login's first screen; anyone else who lands
                    here goes to their own first screen. */}
                <Route path="/desk/plan" element={sections.some((s) => s.screens.some((x) => x.to === '/desk/plan'))
                  ? <PlanningDesk /> : <Navigate to={home} replace />} />
                {/* the old department desks: every department now has its own Home */}
                <Route path="/desk/*" element={<Navigate to={home} replace />} />
                <Route path="/approvals" element={<Approvals />} />
                <Route path="/alerts" element={<Alerts />} />
                <Route path="/approvals/decided" element={<Decided />} />
                <Route path="/approvals/:type/:id" element={<ApprovalPage />} />
                <Route path="/invoices" element={<Invoices />} />
                <Route path="/billing/recons" element={<ReconList />} />
                <Route path="/billing/recons/new" element={<ReconNew />} />
                <Route path="/recons/:id" element={<ReconPage />} />
                <Route path="/site/audit" element={<SiteAudit />} />
                <Route path="/site/bills" element={<SiteBills />} />
                <Route path="/pending-suppliers" element={<SupplierPending />} />
                <Route path="/rabills/site/:siteId" element={<RaNew />} />
                <Route path="/rabills/:id" element={<RaBillPage />} />
                <Route path="/invoices/view" element={<InvoiceView />} />
                <Route path="/sites" element={<Sites />} />
                <Route path="/sites/new" element={<NewSite />} />
                <Route path="/sites/:id" element={<SiteDetail />} />
                <Route path="/stores" element={<Stores />} />
                <Route path="/boq" element={<BoqList />} />
                <Route path="/items" element={<Items />} />
                <Route path="/clients" element={<Clients />} />
                <Route path="/store" element={<Navigate to="/store/home" replace />} />
                <Route path="/store/home" element={<ForStorePhone phone={PhoneHome}><StoreHome /></ForStorePhone>} />
                <Route path="/store/fulfil" element={<Fulfil />} />
                <Route path="/store/fulfil/:id" element={<FulfilPrn />} />
                <Route path="/store/dispatch" element={<ForStorePhone phone={PhonePackList}><Pack /></ForStorePhone>} />
                <Route path="/store/dispatch/:siteId" element={<ForStorePhone phone={PhonePack}><PackTo /></ForStorePhone>} />
                <Route path="/store/losses" element={<ForStorePhone phone={PhoneDamage}><Losses /></ForStorePhone>} />
                <Route path="/store/activity" element={<PhoneActivity />} />
                <Route path="/store/losses/:id" element={<Loss />} />
                <Route path="/store/audit" element={<ForStorePhone phone={PhoneAudit}><StockAudit /></ForStorePhone>} />
                <Route path="/store/requests" element={<StoreRequests />} />
                <Route path="/store/transfers" element={<StoreTransfers />} />
                <Route path="/store/transfers/:id" element={<StoreTransfer />} />
                <Route path="/stock/:itemId" element={<StoreStockItem />} />
                {/* the older store screens were replaced by Pack & dispatch, PRNs to fulfil and Stock */}
                <Route path="/store/prns" element={<Navigate to="/store/fulfil" replace />} />
                <Route path="/store/issue" element={<Navigate to="/store/dispatch" replace />} />
                <Route path="/store/source" element={<Navigate to="/store/fulfil" replace />} />
                <Route path="/store/transfers" element={<Navigate to="/store/fulfil" replace />} />
                <Route path="/grns" element={<ForStorePhone phone={PhoneReceiveList}><StoreReceive /></ForStorePhone>} />
                <Route path="/grns/register" element={<Navigate to="/report-center/grnbook" replace />} />
                <Route path="/grns/receive/:poId" element={<ReceivePo />} />
                <Route path="/grns/:id" element={<GrnDetail />} />
                <Route path="/stock" element={<StoreStock />} />
                <Route path="/movements" element={<Navigate to="/stock" replace />} />
                <Route path="/challans" element={<StoreChallans />} />
                <Route path="/challans/new" element={<Navigate to="/store/dispatch" replace />} />
                <Route path="/challans/:id" element={<ChallanDetail />} />
                <Route path="/site/inbox" element={<SiteReceive />} />
                <Route path="/site/inbox/receive/:poId" element={<ReceivePo />} />
                <Route path="/site/stock" element={<SiteStock />} />
                <Route path="/site/transfers" element={<SiteTransfers />} />
                <Route path="/site/transfers/new" element={<AskSite />} />
                <Route path="/site/transfers/:id" element={<TransferDoc />} />
                <Route path="/site/sent" element={<SentAndReorder />} />
                <Route path="/site/issue" element={<IssueStock />} />
                <Route path="/site/returns" element={<ReturnStock />} />
                <Route path="/site/people" element={<WhoHolds />} />
                <Route path="/site/progress" element={<SiteProgress />} />
                {/* the site's ledgers became reports in the Report center */}
                <Route path="/site/transactions" element={<Navigate to="/report-center/ledger" replace />} />
                <Route path="/site/audit" element={<Navigate to="/report-center/ledger" replace />} />
                <Route path="/site/consumption" element={<Navigate to="/report-center/consumption" replace />} />
                <Route path="/site/expenses" element={<SiteExpenses />} />
                <Route path="/billing/home" element={<BillHome />} />
                <Route path="/billing" element={<BillProjects />} />
                <Route path="/billing/projects/:siteId" element={<BillProject />} />
                <Route path="/billing/sheet/:siteId" element={<ToRa to={(p) => `/rabills/site/${p.siteId}`} />} />
                <Route path="/billing/bills" element={<RaBills />} />
                <Route path="/billing/bills/:id" element={<ToRa to={(p) => `/rabills/${p.id}`} />} />
                <Route path="/billing/site/:siteId" element={<Navigate to="/billing" replace />} />
                <Route path="/report-center" element={user.department === 'Planning' ? <PlanReports /> : <ReportCenter />} />
                <Route path="/report-center/trends" element={<Trends />} />
                <Route path="/report-center/:id" element={<ReportPage />} />
                {/* the old Expense report and Profit & loss: Financials and the Report center replace them */}
                <Route path="/reports/pl" element={<Navigate to={access.overseer ? '/mgmt/fin' : '/report-center'} replace />} />
                <Route path="/reports/*" element={<Navigate to="/report-center" replace />} />
                <Route path="/reports" element={<Navigate to="/report-center" replace />} />
                <Route path="/procure" element={<Navigate to="/procure/home" replace />} />
                <Route path="/procure/home" element={<ProcHome />} />
                <Route path="/procure/prns" element={<ProcDecide />} />
                <Route path="/procure/prns/:id" element={<ProcDecidePrn />} />
                <Route path="/procure/cart" element={<ProcCart />} />
                <Route path="/procure/checkout" element={<ProcCheckout />} />
                <Route path="/procure/orders" element={<ProcOrders />} />
                <Route path="/procure/orders/:key" element={<ProcOrder />} />
                <Route path="/procure/stock" element={<ProcStock />} />
                <Route path="/procure/stock/:itemId" element={<ProcStockItem />} />
                {/* Pending PRNs, To buy and the comparison and order lists became PRNs, Cart and Orders */}
                <Route path="/procurement/*" element={<Navigate to="/procure/prns" replace />} />
                <Route path="/procurement" element={<Navigate to="/procure/prns" replace />} />
                <Route path="/comparisons" element={<Navigate to="/procure/orders" replace />} />
                <Route path="/comparisons/:id" element={<ComparisonDetail />} />
                <Route path="/purchase-orders" element={<Navigate to="/procure/orders" replace />} />
                <Route path="/purchase-orders/:id" element={<PurchaseOrderDetail />} />
                <Route path="/suppliers" element={<ProcSuppliers />} />
                <Route path="/indents" element={<SitePrns />} />
                <Route path="/site/home" element={<SiteHome />} />
                <Route path="/indents/new" element={<RaisePrn />} />
                <Route path="/indents/:id" element={<SitePrn />} />
                <Route path="/indents/:id/edit" element={<EditPrn />} />
                <Route path="/admin/users" element={<MgmtAccess />} />
                <Route path="/help" element={<HowWorkMoves />} />
                <Route path="/help/glossary" element={<Glossary />} />
                <Route path="*" element={(
                  <div className="page-body">
                    <div className="empty" style={{ marginTop: 40 }}>
                      <b>There is no page at this address</b>
                      <p>The link may be old. Use the menu on the left to find the screen.</p>
                    </div>
                  </div>
                )} />
              </Routes>
              </Suspense>
            </Shell>
          </BrowserRouter>
        </DialogHost>
      </ToastHost>
    </AppCtx.Provider>
  );
}
