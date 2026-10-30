/* AJ Power ERP prototype — sign-in, shell, menus per login, router. */
(function (G) {
  var R = G.React, ERP = G.ERP, UI = G.UI, html = UI.html, SCR = G.SCR;
  var useState = R.useState, useEffect = R.useEffect, useRef = R.useRef;
  var KEY = 'ajp.erp.v1';
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage blocked: keep it for this visit only */ } }
  };
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  var staleData = false;
  var loadState = function () { try { var raw = store.get(KEY + '.state'), s = JSON.parse(raw || 'null'); if (s && s.v && s.v !== ERP.STATE_V && ERP.migrate) s = ERP.migrate(s); if (s && s.users && s.projects && s.prns && s.v === ERP.STATE_V) return s; if (raw) staleData = true; } catch (e) { /* fall through to a fresh seed */ } return ERP.seed(); };
  var find = function (list, id) { return list.filter(function (x) { return x.id === id; })[0]; };

  /* ---------------------------------------------------------------- routes */
  /* leaving a form for the document it saved drops the form from the trail, so Back goes where you came from */
  var FORMS = { prnForm: 1, woForm: 1, amend: 1, newProject: 1, dispatchTo: 1, poForm: 1, billsheet: 1 };
  var ROUTES = {
    desk: { c: 'Desk', t: 'Home' },
    approvals: { c: 'Approvals', t: 'Approvals', s: 'What is waiting for your signature, oldest first. Management and GMs also see where everything else is waiting.' },
    issues: { c: 'Issues', t: 'Needs attention', s: 'Worked out live from the documents: late PRNs, late suppliers, unsigned challans, sent-back papers, lines over the BOQ.' },
    reports: { c: 'ReportCenter', t: 'Report center', s: 'Find a report and pin the ones you use. Every report can be searched, sorted, filtered and copied to a spreadsheet.' },
    report: { c: 'Report', t: function (p) { if (p.name) return p.name; var r = find(ERP.REPORTS, p.id); return r ? r.title : 'Report'; }, s: function (p) { var r = find(ERP.REPORTS, p.id); return r ? r.desc : ''; }, up: 'reports' },
    fin: { c: 'Fin', t: 'Financials', s: 'Profit and loss month by month — billed, material, site expenses and margin, before labour. Switch between the visual and the statement.' },
    tracker: { c: 'Tracker', t: 'Tracker', s: 'Everything still open across the company — PRNs, comparisons, orders, challans, bills, expenses — where each one is, with whom and for how long. History keeps every closed one.' },
    mmat: { c: 'MgmtMaterial', t: 'Material', s: 'How material moves through the central store and how the sites use it.' },
    consol: { c: 'Consol', t: function (p) { var k = (SCR.CONSOL || []).filter(function (x) { return x[0] === p.kind; })[0]; return 'Consolidated ' + (k ? k[1].toLowerCase() : 'report'); }, s: 'Generated from the Report center. Switch between the visual and the statement; download either.', up: 'reports' },
    trends: { c: 'Trends', up: 'reports', t: 'Charts and trends', s: 'Position, cost and margin, procurement and material — worked out from the live documents. Click any chart or row for what is behind it.' },
    projects: { c: 'Projects', t: 'Projects', s: 'Health, progress and money for each project in your view.' },
    project: { c: 'Project', t: function (p, S) { return ERP.pname(S, p.id); }, s: function (p, S) { var x = S.projects[p.id]; return x ? S.clients[x.client].name + ' · GM ' + ERP.uname(S, x.gm) + (x.pm ? ' · PM ' + ERP.uname(S, x.pm) : '') : ''; }, up: 'projects' },
    depts: { c: 'Depts', t: 'Departments', s: 'Each department at a glance. Open one to see its own desk, read-only.' },
    dept: { c: 'Dept', t: function (p) { return { PLAN: 'Planning', SITE: 'Site', STORE: 'Store', PROC: 'Procurement', BILL: 'Billing' }[p.dept] + ' department'; }, up: 'depts' },
    access: { c: 'Access', t: 'Logins and access', s: 'Who can sign in, which projects they see, and what each role may do. Changes apply at once.', roles: ['MGMT'] },
    help: { c: 'Help', t: 'How work moves', s: 'The path of material and money, who signs what, and the problems in the current system that this design fixes.' },

    prns: { c: 'Prns', t: 'PRNs', s: 'Material requests from site. Follow each one from request to delivery.' },
    prnForm: { c: 'PrnForm', t: function (p) { return p.id ? 'Change ' + p.id : 'Raise a PRN'; }, s: 'The site’s BOQ as it was prepared. Type a quantity against the lines you need.', roles: ['SITE', 'PM'], up: 'prns' },
    prn: { c: 'Prn', t: function (p) { return p.id; }, s: function (p, S) { var r = find(S.prns, p.id); return r ? ERP.pname(S, r.project) + ' · needed by ' + ERP.d(r.need, true) : ''; }, up: 'prns' },
    receive: { c: 'Receive', t: 'Receive deliveries', s: 'Challans and direct POs coming to your site, and everything received so far.' },
    challan: { c: 'Challan', t: function (p) { return p.id; }, s: function (p, S) { var d = find(S.challans, p.id); return d ? 'Delivery challan to ' + ERP.pname(S, d.to) + ' · ' + ERP.d(d.date, true) : ''; } },
    sstock: { c: 'SiteStock', t: function (p, S, role) { return role === 'KEEPER' ? 'Store' : 'Site stock'; }, s: 'What is in stock now, what is on the road, and when each item last moved. Quantities only.' },
    moves: { c: 'Moves', t: 'Stock movement', s: 'Everything that came into or left your site.' },
    expenses: { c: 'Expenses', t: 'Expenses', s: 'Site expenses and where each claim stands.' },
    requests: { c: 'Requests', t: 'Send to another site', s: 'Another site needs what your site holds. Accept or reject; once accepted, dispatch it on a challan.' },
    issue: { c: 'Issue', t: 'Issue to a worker', s: 'Material out of the site store, against the person who takes it.', roles: ['KEEPER'] },
    takeback: { c: 'TakeBack', t: 'Take back', s: 'What a worker brings back to the site store.', roles: ['KEEPER'] },
    progress: { c: 'Progress', t: 'Progress', s: 'How far each site has got, in percent: indented, received, consumed and billed — overall and line by line.', roles: ['PM', 'GM', 'MGMT', 'SITE'] },
    people: { c: 'People', t: 'Who holds what', s: 'Every person material was issued to: what they took, what they brought back and what they still hold.' },
    sent: { c: 'Sent', t: 'Sent to other sites', s: 'What your site lent to other sites, and reordering it from the store.' },
    sites: { c: 'Sites', t: 'Sites', s: 'Every project: its client, its team, and the work order it runs on.' },
    newProject: { c: 'NewProject', t: 'New site', s: 'Name the team that runs it. The client’s work order can come now or later.', roles: ['PLAN'], up: 'sites' },
    site: { c: 'Site', t: function (p, S) { return ERP.pname(S, p.id); }, s: function (p, S) { var x = S.projects[p.id]; return x ? S.clients[x.client].name + ' · ' + S.branches[x.branch].name + (x.wo ? ' · ' + x.wo : '') : ''; }, up: 'sites' },
    woForm: { c: 'WoForm', t: 'Enter the work order', s: function (p, S) { return ERP.pname(S, p.project) + ' · the client’s agreement, line by line'; }, roles: ['PLAN'], up: 'sites' },
    amend: { c: 'Amend', t: function (p, S) { return 'Amend · ' + ERP.pname(S, p.project); }, s: 'Against the work-order line. Every item on the line follows.', roles: ['PLAN'], up: 'boqs' },
    boqs: { c: 'Boqs', t: 'BOQs', s: 'Estimates for each project and where each one is in approval.' },
    boq: { c: 'Boqs', t: function (p, S) { return 'BOQ · ' + ERP.pname(S, p.project); }, s: 'The BOQ opens over the list of BOQs. Close it to see the list.', up: 'boqs' },
    clients: { c: 'Clients', t: 'Clients', s: 'Who gives us work orders.' },
    stores: { c: 'Stores', t: 'Stores', s: 'The central store and the site stores.' },

    dispatch: { c: 'Pack', t: 'Pack & dispatch', s: 'What is ready to go out, site by site. Pick a site to pack its PRNs onto one challan.', roles: ['STORE'] },
    dispatchTo: { c: 'PackTo', t: function (p, S) { return 'Pack for ' + ERP.pname(S, p.project); }, s: 'Three steps: choose the PRNs, pack each item, then check and dispatch — on one challan to this site.', roles: ['STORE'], up: 'dispatch' },
    fulfil: { c: 'Fulfil', t: 'PRNs to fulfil', s: 'What the store still has to send — PRN by PRN, or item by item — against the stock on the shelf. A PRN leaves once the site has received it.', roles: ['STORE', 'PROC', 'MGMT', 'GM'] },
    fulfilPrn: { c: 'FulfilPrn', t: function (p) { return p.id; }, s: 'As the store sees it: asked, sent till date, still to send, the stock on the shelf and what is ready now — item by item.', up: 'fulfil' },
    audit: { c: 'Audit', t: 'Stock audit', s: 'Count the shelves. Whatever does not match goes to Procurement, then Management, before the stock changes.', roles: ['STORE'] },
    losses: { c: 'Losses', t: 'Damage & missing', s: 'Every damage and missing note from the store: Procurement checks it, Management approves it, then the stock changes.', roles: ['STORE', 'PROC', 'MGMT', 'GM'] },
    loss: { c: 'Loss', t: function (p) { return p.id; }, s: 'Damage / missing note', up: 'losses' },
    challans: { c: 'Challans', t: 'Challans', s: function (p, S, r) { return r === 'STORE' ? 'Challans the store sent that the site has not acknowledged in full yet. Each has its slip, status report and the site’s acknowledgement slips.' : 'Every delivery challan, and whether the site has received it in full.'; } },
    grn: { c: 'Grn', t: 'Receive from suppliers', s: 'Orders delivering to the central store. Each receipt is a GRN.' },
    stock: { c: 'Stock', t: function (p, S, r) { return r === 'PROC' ? 'Stock everywhere' : 'Stock'; }, s: function (p, S, r) { return r === 'PROC' ? 'What every store and site holds right now, and where each item lies. Click an item for how much is where.' : 'What the store holds: on the shelf, set aside for PRNs, under review, free — and what is coming in and going out.'; } },
    stockItem: { c: 'StockItem', t: function (p) { return ERP.iname(p.item); }, s: function (p, S, r) { return p.item + ' · in ' + ERP.ITEMS[p.item].unit + (r === 'PROC' ? ' · where it lies right now' : ''); }, up: 'stock' },
    items: { c: 'Items', t: 'Item master', s: 'Every item we stock and buy.' },
    decide: { c: 'Decide', t: 'PRNs', s: 'Decide each approved PRN line — the store sends it, or you buy it — and follow every decided PRN until it is at site. Store requests are here too.' },
    decidePrn: { c: 'DecidePrn', t: function (p) { return 'Decide ' + p.id; }, s: function (p, S) { var r = find(S.prns, p.id); return r ? ERP.pname(S, r.project) + ' · needed by ' + ERP.d(r.need, true) : ''; }, roles: ['PROC'], up: 'decide' },
    cart: { c: 'Cart', t: 'Cart', s: 'What you decided to buy, item by item, across PRNs and store requests. Pick what to order and compare quotes.' },
    checkout: { c: 'Checkout', t: function (p, S) { var c = p.cmp && find(S.cmps, p.cmp); return c ? (c.status === 'returned' ? 'Fix and resend ' + c.id : 'Place the order from ' + c.id) : 'Place an order'; }, s: 'Compare quotes, choose where it goes, then review and send for approval.', roles: ['PROC'], up: 'cart' },
    sreqs: { c: 'StoreReqs', t: 'Request material', s: 'Ask Procurement for stock the store needs, and see where each request stands.', roles: ['STORE'] },
    cmps: { c: 'Cmps', t: 'Rate comparisons', s: 'Quotes side by side. Management approves the choice before the order.' },
    cmp: { c: 'Cmp', t: function (p) { return p.id; }, s: 'Rate comparison', up: 'cmps' },
    pos: { c: 'Pos', t: function (p, S, r) { return r === 'PROC' ? 'Orders' : 'Purchase orders'; }, s: 'Every order from the moment it is sent: the approvals, then the deliveries at each location.' },
    po: { c: 'Po', t: function (p) { return p.id; }, s: function (p, S) { var po = find(S.pos, p.id); return po ? ERP.SUPPLIERS[po.sup].name : ''; }, up: 'pos' },
    poForm: { c: 'PoForm', t: 'Place an order', s: 'From the cart. Tick a PRN to have its material delivered straight to its site.', roles: ['PROC'], up: 'cart' },
    suppliers: { c: 'Suppliers', t: 'Suppliers', s: 'Who we buy from, and how they deliver.' },
    billing: { c: 'Billing', t: 'Projects', s: 'Every project at a glance: contract, billed till date and what is left to bill. Open one for its bills, or raise the next RA bill.' },
    billproj: { c: 'BillProject', t: function (p, S) { return ERP.pname(S, p.project); }, s: 'Billing overview', up: 'billing' },
    billsheet: { c: 'BillSheet', t: function (p, S) { var st = SCR.billState ? SCR.billState(S, p.project) : null; return !st ? 'RA bill' : st.k === 'pending' ? 'RA bill' : st.bill ? (st.k === 'returned' ? 'Fix ' : 'Continue ') + st.bill.id.split('/')[0] : 'Raise RA-' + st.next; }, s: function (p, S) { return ERP.pname(S, p.project) + ' · line by line: indented, the previous bill, billed till date, left to bill, and this bill'; }, up: 'billing' },
    bills: { c: 'Bills', t: 'RA bills', s: 'Running-account bills and where each one stands.' },
    bill: { c: 'Bill', t: function (p) { return p.id; }, s: 'RA bill', up: 'bills' }
  };
  var val = function (v, p, S, r) { return typeof v === 'function' ? v(p || {}, S, r) : v; };

  /* ---------------------------------------------------------------- menus */
  var I = function (k, label, icon, badge) { return { k: k, label: label, icon: icon, badge: badge }; };
  var LATER = function (label, icon) { return { later: true, label: label, icon: icon }; };
  var head = function (sign, trends) { return ['', [I('desk', 'Home', 'home')].concat(sign ? [I('approvals', 'Approvals', 'inbox', 'ap')] : []).concat([I('reports', trends ? 'Reports' : 'Report center', 'chart')])]; };
  var MENUS = {
    MGMT: [['', [I('desk', 'Home', 'home'), I('approvals', 'Approvals', 'inbox', 'ap'), I('tracker', 'Tracker', 'clock')]],
      ['See the business', [I('fin', 'Financials', 'wallet'), I('projects', 'Projects', 'building'), I('mmat', 'Material', 'box'), I('depts', 'Departments', 'grid'), I('reports', 'Report center', 'chart')]],
      ['Admin', [I('access', 'Logins and access', 'users')]]],
    GM: [['', [I('desk', 'Home', 'home'), I('approvals', 'Approvals', 'inbox', 'ap'), I('tracker', 'Tracker', 'clock')]],
      ['My projects', [I('projects', 'Projects', 'building'), I('progress', 'Progress', 'trend'), I('fin', 'Financials', 'wallet'), I('mmat', 'Material', 'box'), I('depts', 'Departments', 'grid'), I('reports', 'Report center', 'chart')]]],
    PM: [['', [I('desk', 'Home', 'home'), I('approvals', 'Approvals', 'inbox', 'ap'), I('reports', 'Reports', 'chart')]],
      ['My site', [I('progress', 'Progress', 'trend'), I('prns', 'PRNs', 'clip', 'mine'), I('receive', 'Receive deliveries', 'down', 'rcv'), I('sstock', 'Site stock', 'cube'), I('expenses', 'Expenses', 'wallet', 'exb'), I('requests', 'Send to another site', 'swap', 'xs')]]],
    PLAN: [head(false), ['Planning', [I('sites', 'Sites', 'building'), I('boqs', 'BOQs', 'list'), I('clients', 'Clients', 'person'), I('stores', 'Stores', 'store'), I('items', 'Item master', 'book')]]],
    SITE: [['', [I('desk', 'Home', 'home'), I('reports', 'Reports', 'chart')]],
      ['My site', [I('prns', 'PRNs', 'clip', 'mine'), I('receive', 'Receive deliveries', 'down', 'rcv'), I('sstock', 'Site stock', 'cube'), I('expenses', 'Expenses', 'wallet', 'exb'), I('requests', 'Send to another site', 'swap', 'xs')]]],
    KEEPER: [['', [I('desk', 'Home', 'home'), I('reports', 'Reports', 'chart')]],
      ['Site store', [I('sstock', 'Store', 'cube'), I('receive', 'Receive deliveries', 'down', 'rcv'), I('requests', 'Send to another site', 'swap', 'xs')]]],
    STORE: [['', [I('desk', 'Home', 'home'), I('reports', 'Reports', 'chart')]],
      ['Store', [I('dispatch', 'Pack & dispatch', 'truck', 'dsp'), I('fulfil', 'PRNs to fulfil', 'clip'), I('grn', 'Receive from suppliers', 'down', 'grn'), I('sreqs', 'Request material', 'cart'), I('stock', 'Stock', 'box'), I('audit', 'Stock audit', 'check'), I('losses', 'Damage & missing', 'alert', 'lossb'), I('challans', 'Challans', 'receipt'), I('items', 'Item master', 'book')]]],
    PROC: [head(true, true), ['Buying', [I('decide', 'PRNs', 'clip', 'dec'), I('cart', 'Cart', 'cart', 'cart'), I('pos', 'Orders', 'receipt', 'ord')]],
      ['Stock and masters', [I('stock', 'Stock', 'box', 'short'), I('losses', 'Damage & missing', 'alert', 'lossb'), I('suppliers', 'Suppliers', 'users'), I('items', 'Item master', 'book')]]],
    BILL: [head(false), ['Billing', [I('billing', 'Projects', 'building'), I('bills', 'RA bills', 'receipt')]]]
  };
  var menuKeys = function (role) { var ks = []; MENUS[role].forEach(function (s) { s[1].forEach(function (i) { if (i.k) ks.push(i.k); }); }); return ks; };

  /* ---------------------------------------------------------------- what each login sees */
  var LEVEL = {
    MGMT: { does: 'Oversees every project and department, signs the second level, manages logins', sign: 'BOQ, PRN, order and RA bill at level 2 · both levels of a rate comparison · level 1 of orders for stock or for more than one GM' },
    GM: { does: 'Runs his projects end to end and signs the first level', sign: 'BOQ, PRN, order and RA bill at level 1 · expenses on his projects' },
    PM: { does: 'Approves the site team’s PRNs, follows progress, receives at site, claims expenses', sign: 'PRNs raised by the site team · his own PRNs need no signature' },
    PLAN: { does: 'Creates projects from work orders and prepares BOQs', sign: 'Nothing · sends BOQs to the GM' },
    SITE: { does: 'Raises PRNs, receives deliveries, claims expenses', sign: 'Nothing · PRNs go to the project manager' },
    KEEPER: { does: 'Keeps the site store: receives deliveries, issues material to the people working and takes it back', sign: 'Requests to send spare stock to another site' },
    STORE: { does: 'Keeps the stores it is named on: receives from suppliers, packs and dispatches PRNs, audits the shelves, reports damage and missing, keeps the item master', sign: 'Nothing · damage and missing notes go to Procurement, then Management' },
    PROC: { does: 'Decides how each approved PRN line is met, compares rates and places orders', sign: 'Damage and missing notes from the store, level 1 · comparisons go to Management, orders to the GM then Management' },
    BILL: { does: 'Raises RA bills project by project; a line may be billed past the indent, and the approvers see it flagged', sign: 'Nothing · bills go to the GM then Management' }
  };
  var MONEY_WORDS = { contract: 'contract rates', billing: 'bills', cost: 'cost and margin', purchase: 'purchase rates', stock: 'stock value', expense: 'site expenses' };
  var moneyLabel = function (role) { var m = ERP.ROLES[role].money; if (m.length >= 6) return 'All money'; if (role === 'SITE' || role === 'PM') return 'Quantities only · money just for site expenses'; if (role === 'KEEPER') return 'Quantities only'; return m.map(function (k) { return MONEY_WORDS[k]; }).join(', ').replace(/^./, function (c) { return c.toUpperCase(); }) + ' · quantities for the rest'; };
  var scopeLabel = function (S, uid) { var r = ERP.role(S, uid), sc = ERP.scope(S, uid), n = Object.keys(S.projects).length; if (r === 'STORE') { var st = ERP.storesOf(S, uid); return st.length ? st.map(function (k) { return S.stores[k].name; }).join(', ') : 'No store assigned yet'; } if (['MGMT', 'PLAN', 'PROC', 'BILL'].indexOf(r) >= 0) return 'All ' + n + ' projects'; if (!sc.length) return 'No project assigned yet'; return sc.map(function (p) { return S.projects[p].name; }).join(', '); };
  var initials = function (n) { return n.split(' ').map(function (w) { return w[0]; }).slice(0, 2).join(''); };

  /* ---------------------------------------------------------------- counts for badges */
  var counts = function (S, uid) {
    var role = ERP.role(S, uid), sc = ERP.scope(S, uid), mine = ERP.mine(S, uid), c = {};
    c.ap = mine.length; c.xf = mine.filter(function (a) { return a.type === 'TRANSFER'; }).length;
    c.iss = ERP.myIssues(S, uid).length;
    c.mine = S.prns.filter(function (r) { return r.by === uid && (r.status === 'draft' || r.status === 'returned'); }).length;
    c.xs = S.transfers.filter(function (t) { return sc.indexOf(t.from) >= 0 && (t.status === 'accepted' || (t.status === 'pending' && ERP.canSign(S, uid, 'TRANSFER', t))); }).length;
    c.exb = S.expenses.filter(function (e) { return e.by === uid && e.status === 'returned'; }).length;
    c.rcv = S.challans.filter(function (d) { return d.status !== 'done' && sc.indexOf(d.to) >= 0; }).length + S.pos.filter(function (po) { return po.status === 'approved'; }).reduce(function (n, po) { return n + po.locs.filter(function (l) { return l.place !== 'STORE' && sc.indexOf(l.place) >= 0 && Object.keys(l.items).some(function (it) { return (l.rcv[it] || 0) < l.items[it]; }); }).length; }, 0);
    c.lossb = (S.dmgs || []).filter(function (d) { return d.status === 'pending' && (role !== 'STORE' || d.by === uid || ERP.storesOf(S, uid).indexOf(d.store) >= 0); }).length;
    if (role === 'STORE') { var ps = {}; ERP.fulfilLines(S).forEach(function (x) { if (x.ready > 0.0005) ps[x.prn.id] = 1; }); c.dsp = Object.keys(ps).length; c.grn = S.pos.filter(function (po) { return po.status === 'approved' && po.locs.some(function (l) { return l.place === 'STORE' && Object.keys(l.items).some(function (it) { return (l.rcv[it] || 0) < l.items[it]; }); }); }).length; }
    if (role === 'PROC') { var pr = {}; ERP.approvedLines(S).forEach(function (x) { if (x.s.toDecide > 0) pr[x.prn.id] = 1; }); c.dec = Object.keys(pr).length + (S.sreqs || []).filter(function (q) { return q.status !== 'closed' && q.lines.some(function (l) { return ERP.srLeft(l) > 0.0005; }); }).length; var lk = ERP.cartLocked(S); c.cart = ERP.cart(S).filter(function (g) { return g.total - (lk[g.item] ? lk[g.item].qty : 0) > 0.0005; }).length; c.ord = S.cmps.filter(function (x) { return !x.po && (x.status === 'returned' || x.status === 'approved'); }).length; c.short = ERP.storeRows(S).filter(function (r) { return r.st.k === 'short'; }).length; }
    return c;
  };
  var BADGE_TONE = { ap: 'y', iss: 'r', short: 'r', mine: 'y', xf: 'y', xs: 'y', exb: 'y' };

  /* ---------------------------------------------------------------- sign-in */
  var Login = function (p) {
    var S = p.S, ids = Object.keys(S.users).sort(function (a, b) { return ERP.ROLE_ORDER.indexOf(S.users[a].role) - ERP.ROLE_ORDER.indexOf(S.users[b].role); });
    return html`<div className="login"><div className="login-in">
      <div className="brand" style=${{ color: 'var(--ink)' }}><span className="mark">AJ</span><span><b>AJ Power ERP</b><span style=${{ color: 'var(--muted)' }}>Hyderabad branch · redesign prototype</span></span></div>
      <div><h1>Choose a login</h1><p className="muted" style=${{ maxWidth: '70ch', margin: '8px 0 0' }}>Every login sees its own desk, menus, reports and level of data. Everything you do here really happens in this prototype: approve a PRN as the PM and Procurement sees it to decide; place an order and the GM finds it to sign.</p></div>
      <div className="picks">${ids.map(function (id) { var u = S.users[id], r = u.role;
        return html`<button key=${id} type="button" className="pick" disabled=${!u.active} style=${u.active ? null : { opacity: 0.5, cursor: 'not-allowed' }} onClick=${function () { p.onPick(id); }}>
          <span className="gap" style=${{ justifyContent: 'space-between', width: '100%' }}><b>${u.name}</b><${UI.Tag} tone=${u.active ? 'info' : 'neutral'}>${u.active ? ERP.ROLES[r].label : 'Switched off'}</${UI.Tag}></span>
          <small>${scopeLabel(S, id)}</small>
          <span style=${{ fontSize: '13.5px', color: 'var(--ink-2)' }}>${LEVEL[r].does}.</span>
          <small style=${{ marginTop: 'auto' }}>${moneyLabel(r)}</small>
        </button>`; })}</div>
      <${UI.Banner} tone="info">In the live system each person signs in with their own password; the shared trial password must be changed at first sign-in and is never reset by a restart. Your changes here are kept in this browser until you choose <b>Reset demo data</b> from the profile menu.</${UI.Banner}>
    </div></div>`;
  };

  /* ---------------------------------------------------------------- help: how work moves + fixes */
  var FIXES = [
    ['F1', 'Nobody could raise a stock transfer between sites.', 'Procurement asks a site that holds spare stock, line by line, on PRNs to decide. The site accepts or rejects under Send to another site, then dispatches it on its own challan; what it lent shows under Sent to other sites, to reorder.', 'decide', ['PROC']],
    ['F2', 'Only the Store could receive an order delivered straight to a site.', 'The site counts and signs direct deliveries itself under Receive deliveries. The Store cannot receive at a site.', 'receive', ['SITE', 'PM']],
    ['F3', 'A transfer from a site with no site head got stuck.', 'It goes to the site’s keeper, else its head, else its PM — someone always holds it.', 'requests', ['SITE']],
    ['F4', 'Switched-off Management users still counted as approvers.', 'Only active people can sign. Switching off a Management login warns when fewer than two would remain, because a comparison needs two.', 'access', ['MGMT']],
    ['F5', 'Any Site login could accept or refuse any transfer.', 'Only the asked site’s keeper, head or PM can decide it.', 'requests', ['SITE']],
    ['F6', 'Any GM could decide any expense.', 'Only the GM of that project can.', 'approvals', ['GM', 'MGMT']],
    ['F7', 'Reads were open: any login could pull any project’s money through the API.', 'Every screen and report is cut to the login’s projects and money level. A report says which columns it left out and why.', 'reports', null],
    ['F8', 'Every restart reset passwords to the trial password.', 'Trial passwords change at first sign-in and only an admin can reset one. New logins need at least 8 characters.', 'access', ['MGMT']],
    ['F9', 'Orders for the central store skipped the GM.', 'Level 1 is the GM of the projects the order serves. A stock top-up, or an order for more than one GM, goes to Management at level 1.', 'pos', null],
    ['F10', 'An order could deliver to one place only.', 'An order carries a delivery schedule: the central store and any sites. Each place signs for its own quantity.', 'pos', null],
    ['F11', 'A refused expense was saved as approved ₹0.', 'Approved stays blank until decided. Refused stays blank; part-approved keeps the amount.', 'expenses', ['SITE', 'PM', 'GM', 'MGMT']],
    ['F12', 'Management landed on Approvals; desks were parked.', 'Every login lands on its own My desk, and can choose what it shows.', 'desk', null],
    ['F13', 'Procurement had no stock screen.', 'Stock everywhere shows what every store and site holds right now and the share each holds; an item shows how much lies at each store, each site and on the road, with the total. A PRN line or a cart item opens the same view without leaving the page. What the stock is worth, place by place, is the Stock everywhere report in the Report center. The desk carries a stock check for open PRNs.', 'stock', ['PROC', 'STORE', 'MGMT', 'GM']],
    ['F14', 'Site and PM logins got no alerts.', 'Needs attention works for every login, with only the issues they can act on.', 'issues', null],
    ['F15', 'The approvals filter missed BOQ, comparison and bill.', 'Approvals lists all seven document types.', 'approvals', ['MGMT', 'GM', 'PM']],
    ['F16', 'Two migrations carry the same number.', 'Backend fix: renumber and add the missing 029 file. No screen change.', null, null],
    ['F17', 'The docs no longer match the code.', 'Backend fix: update the docs with the backend changes. No screen change.', null, null],
    ['F18', 'Access changes took up to 20 seconds to apply.', 'Changes to a login apply at once.', 'access', ['MGMT']]
  ];
  SCR.Help = function () {
    var ctx = UI.use(), S = ctx.S;
    var flow = [['Work order', 'Planning creates the project from the client’s work order.'], ['BOQ', 'Planning estimates each line; GM then Management approve.'], ['PRN', 'Site asks for material within the BOQ; the PM, or GM then Management, approve.'], ['Decide', 'Procurement meets each line from store, by buying, or from another site.'], ['Order', 'Rates compared and approved by Management; the order by the GM then Management.'], ['Receive', 'The store or the site signs for what arrives. The store dispatches on a challan.'], ['Bill', 'Billing claims up to what has been indented; GM then Management approve.']];
    var rules = [['BOQ', 'GM of the project', 'Management'], ['PRN', 'The PM alone when someone else raised it on his project; otherwise the GM', 'Management (when the GM signed first)'], ['Rate comparison', 'Management', 'A second Management person'], ['Purchase order', 'GM of the projects it serves; Management for stock or for more than one GM', 'Management'], ['RA bill', 'GM of the project', 'Management'], ['Expense', 'GM of the project', '—'], ['Transfer', 'The asked site’s keeper, else its head, else its PM', '—']];
    return html`<${R.Fragment}>
      <${UI.Card} title="How work moves"><div className="journey">${flow.map(function (f, i) { return html`<div key=${i} className="jstep done" style=${{ paddingRight: '14px' }}><b>${(i + 1) + '. ' + f[0]}</b><small>${f[1]}</small></div>`; })}</div></${UI.Card}>
      <${UI.Card} title="Who signs what" sub="The same person never signs both levels. Only active logins count." flush=${true}><${UI.Table} cols=${[{ k: 'd', label: 'Document' }, { k: 'a', label: 'First signature' }, { k: 'b', label: 'Second signature' }]} rows=${rules.map(function (r, i) { return { d: r[0], a: r[1], b: r[2], _key: i }; })} minw=${620} /></${UI.Card}>
      <${UI.Card} title="Problems in the current system, and how this design fixes them" sub="Found by reading the code. Backend changes follow once you confirm this design." flush=${true}>
        <${UI.Table} cols=${[{ k: 'f', label: '', kind: 'code' }, { k: 'p', label: 'Problem' }, { k: 'x', label: 'In this design' }, { k: 'g', label: '', render: function (r) { return r._go ? html`<${UI.Btn} kind="sm" onClick=${function (e) { e.stopPropagation(); ctx.nav(r._go); }}>See it</${UI.Btn}>` : null; } }]}
          rows=${FIXES.map(function (f) { var ok = f[3] && (!f[4] || f[4].indexOf(ctx.role) >= 0) && menuKeys(ctx.role).concat(['desk', 'issues', 'reports']).indexOf(f[3]) >= 0; return { f: f[0], p: f[1], x: f[2], _go: ok ? f[3] : null, _key: f[0] }; })} minw=${760} />
      </${UI.Card}>
      <${UI.Card} title="What this login sees"><${UI.KV} items=${[['Projects', scopeLabel(S, ctx.uid)], ['Money', moneyLabel(ctx.role)], ['Signs', LEVEL[ctx.role].sign]]} /></${UI.Card}>
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- shell */
  var App = function () {
    var sS = useState(loadState), S = sS[0], ref = useRef(S); ref.current = S;
    var uS = useState(function () { var u = store.get(KEY + '.uid'); return u && S.users[u] && S.users[u].active ? u : null; }), uid = uS[0];
    var stackS = useState([{ k: 'desk', p: {} }]), stack = stackS[0], cur = stack[stack.length - 1];
    var apS = useState(null), tS = useState([]), menuS = useState(''), navS = useState(false), custS = useState(false), epoch = useState(0);
    /* the menu hides to an icon rail and comes back, as in the live sidebar; remembered per browser */
    /* a site login with more than one site picks one first, and switches from the top bar; remembered per login */
    var pjS = useState(function () { try { return JSON.parse(store.get(KEY + '.proj') || '{}'); } catch (e) { return {}; } });
    var setProj = function (u, p) { var v = Object.assign({}, pjS[0]); v[u] = p; pjS[1](v); store.set(KEY + '.proj', JSON.stringify(v)); stackS[1]([{ k: 'desk', p: {} }]); };
    var miniS = useState(function () { try { return store.get(KEY + '.mini') === '1'; } catch (e) { return false; } });
    var toggleMini = function () { var v = !miniS[0]; miniS[1](v); try { store.set(KEY + '.mini', v ? '1' : '0'); } catch (e) { /* only a convenience */ } };
    var thS = useState(function () { return store.get(KEY + '.theme') || 'system'; }), theme = thS[0];
    var brS = useState(function () { return store.get(KEY + '.branch') || 'ALL'; }), branch = brS[0];
    useEffect(function () { store.set(KEY + '.branch', branch); }, [branch]);
    var laterQ = useRef([]), tid = useRef(0), pinT = useState(0);

    var fullS = R.useRef(false);
    useEffect(function () { try { localStorage.setItem(KEY + '.state', JSON.stringify(S)); fullS.current = false; } catch (e) { if (!fullS.current && e && /quota/i.test((e.name || '') + (e.message || ''))) { fullS.current = true; toast('This browser’s storage is full, so the latest change is kept only until the page is closed. Remove a few photos, or reset the demo data.', 'bad'); } } }, [S]);
    useEffect(function () { if (staleData) { staleData = false; toast('This version changed how sites, work orders and BOQs are kept, so the demo data was reset to fresh sample data.'); } }, []);
    useEffect(function () { store.set(KEY + '.uid', uid); }, [uid]);
    useEffect(function () { if (theme === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', theme); store.set(KEY + '.theme', theme); }, [theme]);
    useEffect(function () { try { G.scrollTo(0, 0); } catch (e) { /* ignore */ } }, [stack]);

    var toast = function (text, tone) { var id = ++tid.current; tS[1](function (l) { return l.concat([{ id: id, text: text, tone: tone || '' }]).slice(-4); }); setTimeout(function () { tS[1](function (l) { return l.filter(function (x) { return x.id !== id; }); }); }, tone === 'bad' ? 7000 : 4500); };
    var signIn = function (id) { uS[1](id); stackS[1]([{ k: 'desk', p: {} }]); apS[1](null); menuS[1](''); custS[1](false); };

    if (!uid || !S.users[uid]) return html`<${R.Fragment}><${Login} S=${S} onPick=${signIn} /><${Toasts} list=${tS[0]} close=${function (id) { tS[1](function (l) { return l.filter(function (x) { return x.id !== id; }); }); }} /></${R.Fragment}>`;

    var role = ERP.role(S, uid), me = S.users[uid], picker = ['MGMT', 'PLAN', 'PROC', 'BILL'].indexOf(role) >= 0 && S.branches;
    var br = picker && S.branches[branch] ? branch : 'ALL', sc = ERP.scope(S, uid).filter(function (p) { return br === 'ALL' || S.projects[p].branch === br; });
    var pickProj = ['SITE', 'PM', 'KEEPER'].indexOf(role) >= 0 && sc.length > 1, chosen = pickProj && sc.indexOf(pjS[0][uid]) >= 0 ? pjS[0][uid] : null;
    if (pickProj && chosen) sc = [chosen];
    /* a store login works in one store at a time: only the stores it keeps, picked first when there is more than one */
    var stores = role === 'STORE' ? ERP.storesOf(S, uid) : [], pickStore = stores.length > 1, chosenStore = role !== 'STORE' ? null : pickStore ? (stores.indexOf(pjS[0]['st:' + uid]) >= 0 ? pjS[0]['st:' + uid] : null) : stores[0] || null;
    var noStore = role === 'STORE' && !stores.length, choosing = (pickProj && !chosen) || (pickStore && !chosenStore);
    var nav = function (k, p) { navS[1](false); menuS[1](''); stackS[1](function (st) { var top = st[st.length - 1]; if (top.k === k && JSON.stringify(top.p) === JSON.stringify(p || {})) return st; var base = FORMS[top.k] && st.length > 1 ? st.slice(0, -1) : st; return base.concat([{ k: k, p: p || {} }]).slice(-30); }); };
    var go = function (k) { navS[1](false); menuS[1](''); stackS[1](k === 'desk' ? [{ k: 'desk', p: {} }] : [{ k: 'desk', p: {} }, { k: k, p: {} }]); };
    var back = function () { stackS[1](function (st) { if (st.length > 1) return st.slice(0, -1); var up = ROUTES[st[0].k].up; return [{ k: up || 'desk', p: {} }]; }); };
    var ctx = {
      S: S, uid: uid, role: role, sc: sc, branch: br, store: chosenStore, nav: nav, back: back, toast: toast,
      money: function (kind) { return ERP.sees(S, uid, kind); },
      later: function (fn) { laterQ.current.push(fn); },
      openAp: function (k) { apS[1](k); }, closeAp: function () { apS[1](null); },
      act: function (fn) {
        var N = clone(ref.current); laterQ.current = [];
        try {
          var r = fn(N); ref.current = N; sS[1](N);
          if (typeof r === 'string' && r) toast(r);
          var q = laterQ.current; laterQ.current = []; if (q.length) setTimeout(function () { q.forEach(function (f) { f(); }); }, 0);
          return r === undefined ? null : r;
        } catch (e) { laterQ.current = []; toast(e && e.message ? e.message : String(e), 'bad'); return undefined; }
      }
    };

    var route = ROUTES[cur.k] || ROUTES.desk, Comp = SCR[route.c], allowed = !route.roles || route.roles.indexOf(role) >= 0;
    var cnt = {}, myIss = []; try { cnt = counts(S, uid); myIss = ERP.myIssues(S, uid); } catch (e) { /* a bad record must not take the shell down */ }
    var activeTop = (function () { var ks = menuKeys(role); for (var i = stack.length - 1; i >= 0; i--) { if (ks.indexOf(stack[i].k) >= 0) return stack[i].k; var up = ROUTES[stack[i].k] && ROUTES[stack[i].k].up; if (up && ks.indexOf(up) >= 0) return up; } return 'desk'; })();
    var title = val(route.t, cur.p, S, role), sub = val(route.s, cur.p, S, role);
    var canBack = stack.length > 1 || (cur.k !== 'desk' && route.up);
    var backLabel = stack.length > 1 ? val((ROUTES[stack[stack.length - 2].k] || ROUTES.desk).t, stack[stack.length - 2].p, S, role) : route.up ? val(ROUTES[route.up].t, {}, S, role) : '';
    var acts = [];
    if (cur.k === 'report' && cur.p.id) { var pins = SCR.repPref.get('pins', uid), pinned = pins.indexOf(cur.p.id) >= 0; acts.push(html`<${UI.Btn} key="pin" kind=${pinned ? 'on' : ''} icon="star" onClick=${function () { SCR.repPref.set('pins', uid, pinned ? pins.filter(function (x) { return x !== cur.p.id; }) : pins.concat([cur.p.id])); pinT[1](pinT[0] + 1); toast(pinned ? 'Unpinned from the Report center.' : 'Pinned to the top of the Report center.'); }}>${pinned ? 'Pinned' : 'Pin'}</${UI.Btn}>`); }
    if (cur.k === 'project' && S.projects[cur.p.id] && (role === 'PLAN' || (role === 'GM' && S.projects[cur.p.id].gm === uid))) acts.push(html`<${UI.Btn} key="st" icon="users" onClick=${function () { nav('site', { id: cur.p.id, tab: 'team' }); }}>Site details and team</${UI.Btn}>`);
    var siteHome = ['SITE', 'PM', 'KEEPER', 'STORE'].indexOf(role) >= 0;
    if (cur.k === 'desk' && !siteHome) acts.push(html`<${UI.Btn} key="cu" icon="gear" onClick=${function () { custS[1](true); }}>Customize</${UI.Btn}>`);
    if (cur.k === 'requests' && (role === 'SITE' || role === 'PM')) acts.push(html`<${UI.Btn} key="snt" icon="sent" onClick=${function () { nav('sent'); }}>Sent to other sites</${UI.Btn}>`);
    if (cur.k === 'prns' && (role === 'SITE' || role === 'PM')) acts.push(html`<${UI.Btn} key="np" kind="pri" icon="plus" onClick=${function () { nav('prnForm', {}); }}>Raise a PRN</${UI.Btn}>`);
    if (cur.k === 'desk' && role === 'PROC' && cnt.dec) acts.push(html`<${UI.Btn} key="dc" kind="pri" onClick=${function () { go('decide'); }}>${'Decide ' + cnt.dec + (cnt.dec === 1 ? ' PRN' : ' PRNs')}</${UI.Btn}>`);
    if (cur.k === 'desk' && role === 'BILL') acts.push(html`<${UI.Btn} key="bl" kind="pri" onClick=${function () { go('billing'); }}>Raise an RA bill</${UI.Btn}>`);
    if (cur.k === 'desk' && role === 'PLAN') acts.push(html`<${UI.Btn} key="pj" kind="pri" icon="plus" onClick=${function () { nav('newProject'); }}>New site</${UI.Btn}>`);
    var todayLabel = new Date(ERP.TODAY + 'T10:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    var hour = 10, greet = cur.k === 'desk' ? (hour < 12 ? 'Good morning, ' : 'Good afternoon, ') + me.name.split(' ')[0] : null;

    var themeNext = { system: 'light', light: 'dark', dark: 'system' }, themeName = { system: 'Follow the device', light: 'Light', dark: 'Dark' };
    var menuOpen = menuS[0];

    return html`<${UI.Ctx.Provider} value=${ctx}>
      <div className="app">
        ${navS[0] ? html`<div className="nav-scrim" onClick=${function () { navS[1](false); }}></div>` : null}
        <nav className=${'nav ' + (navS[0] ? 'open ' : '') + (miniS[0] ? 'mini' : '')} aria-label="Main">
          <div className="brand"><span className="mark">AJ</span><span className="bt"><b>AJ Power</b><span>${ERP.ROLES[role].label}</span></span>
            <button type="button" className="nav-toggle" onClick=${toggleMini} aria-label=${miniS[0] ? 'Show the menu' : 'Hide the menu'} title=${miniS[0] ? 'Show the menu' : 'Hide the menu'}><${UI.Icon} name=${miniS[0] ? 'panelShut' : 'panelOpen'} size=${16} /></button></div>
          ${MENUS[role].map(function (sec, si) { return html`<div key=${si}>
            ${sec[0] ? html`<div className="nav-cap">${sec[0]}</div>` : null}
            ${sec[1].map(function (it, ii) {
              if (it.later) return html`<div key=${ii} className="nav-item later" title=${it.label + ' · designed in the next round'} aria-disabled="true"><${UI.Icon} name=${it.icon} /><span className="label">${it.label}</span><span className="badge">later</span></div>`;
              var n = it.badge ? cnt[it.badge] : 0;
              return html`<button key=${ii} type="button" title=${miniS[0] ? it.label + (n ? ' · ' + n : '') : undefined} className=${'nav-item ' + (activeTop === it.k ? 'on' : '')} aria-current=${activeTop === it.k ? 'page' : undefined} onClick=${function () { go(it.k); }}><${UI.Icon} name=${it.icon} /><span className="label">${it.label}</span>${n ? html`<span className=${'badge ' + (BADGE_TONE[it.badge] || '')}>${n}</span>` : null}</button>`;
            })}</div>`; })}
          <div className="nav-foot"><b>${me.name}</b>${scopeLabel(S, uid)}</div>
        </nav>
        <div className="main">
          <header className="top">
            <button type="button" className="topbtn hamb" aria-label="Open the menu" onClick=${function () { navS[1](true); }}><${UI.Icon} name="menu" /></button>
            <div className="crumb"><span className="muted">${ERP.ROLES[role].short}</span><span className="sep">/</span><b>${val((ROUTES[activeTop] || ROUTES.desk).t, {}, S, role)}</b>${cur.k !== activeTop ? html`<${R.Fragment}><span className="sep">/</span><span style=${{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>${title}</span></${R.Fragment}>` : null}</div>
            ${pickStore && chosenStore ? html`<label className="topbtn" style=${{ padding: '2px 4px 2px 10px' }}><${UI.Icon} name="store" /><select className="brsel" style=${{ maxWidth: '220px' }} aria-label="Store" value=${chosenStore} onChange=${function (e) { setProj('st:' + uid, e.target.value); }}>${stores.map(function (k) { return html`<option key=${k} value=${k}>${S.stores[k].name}</option>`; })}</select></label>` : null}
            ${pickProj && chosen ? html`<label className="topbtn" style=${{ padding: '2px 4px 2px 10px' }}><${UI.Icon} name=${role === 'KEEPER' ? 'store' : 'building'} /><select className="brsel" style=${{ maxWidth: '200px' }} aria-label=${role === 'KEEPER' ? 'Store' : 'Site'} value=${chosen} onChange=${function (e) { setProj(uid, e.target.value); }}>${ERP.scope(S, uid).map(function (p) { return html`<option key=${p} value=${p}>${S.projects[p].name + (role === 'KEEPER' ? ' site store' : '')}</option>`; })}</select></label>` : null}
            ${picker ? html`<label className="topbtn" style=${{ padding: '2px 4px 2px 10px' }}><${UI.Icon} name="building" /><select className="brsel" aria-label="Branch" value=${br} onChange=${function (e) { brS[1](e.target.value); stackS[1](function (st) { return st.length > 2 ? st.slice(0, 2) : st; }); }}><option value="ALL">All branches</option>${Object.keys(S.branches).map(function (k) { return html`<option key=${k} value=${k}>${S.branches[k].name}</option>`; })}</select></label>` : null}
            <div style=${{ position: 'relative' }}>
              <button type="button" className="topbtn" aria-label=${myIss.length + ' issues need attention'} aria-expanded=${menuOpen === 'bell' ? 'true' : 'false'} onClick=${function () { menuS[1](menuOpen === 'bell' ? '' : 'bell'); }}><${UI.Icon} name="bell" />${myIss.length ? html`<span className="cnt">${myIss.length}</span>` : null}</button>
              ${menuOpen === 'bell' ? html`<${R.Fragment}><div style=${{ position: 'fixed', inset: 0, zIndex: 55 }} onClick=${function () { menuS[1](''); }}></div><div className="menu" style=${{ width: 'min(360px, calc(100vw - 32px))' }}>
                <div className="who"><b>Needs attention</b>${myIss.length ? myIss.length + ' open, newest problems first' : 'Nothing needs you right now'}</div>
                ${myIss.slice(0, 6).map(function (i) { return html`<button key=${i.key} type="button" onClick=${function () { if (i.go) nav(i.go[0], i.go[1]); else go('issues'); }}><b style=${{ display: 'block', fontSize: '13.5px' }}>${i.title}</b><small className="muted">${ERP.pname(S, i.project || 'STORE') + ' · ' + i.kind}</small></button>`; })}
                ${myIss.length ? html`<button type="button" onClick=${function () { go('issues'); }} style=${{ color: 'var(--brand-ink, var(--brand))', fontWeight: 600 }}>${'See all ' + myIss.length}</button>` : null}
              </div></${R.Fragment}>` : null}
            </div>
            <div style=${{ position: 'relative' }}>
              <button type="button" className="topbtn" aria-expanded=${menuOpen === 'me' ? 'true' : 'false'} onClick=${function () { menuS[1](menuOpen === 'me' ? '' : 'me'); }}><span style=${{ width: '26px', height: '26px', borderRadius: '50%', background: 'var(--navy)', color: 'var(--navy-ink)', display: 'grid', placeItems: 'center', fontSize: '11.5px', fontWeight: 700 }}>${initials(me.name)}</span><span className="who-n">${me.name.split(' ')[0]}</span></button>
              ${menuOpen === 'me' ? html`<${R.Fragment}><div style=${{ position: 'fixed', inset: 0, zIndex: 55 }} onClick=${function () { menuS[1](''); }}></div><div className="menu">
                <div className="who"><b>${me.name}</b>${ERP.ROLES[role].label + ' · ' + me.email}</div>
                <button type="button" onClick=${function () { menuS[1](''); uS[1](null); }}>Switch login</button>
                <button type="button" onClick=${function () { thS[1](themeNext[theme]); }}>${'Theme: ' + themeName[theme]}</button>
                <button type="button" onClick=${function () { go('help'); }}>What this login can see and do</button>
                <button type="button" onClick=${function () { go('help'); }}>How work moves, and what was fixed</button>
                <button type="button" onClick=${function () { var f = ERP.seed(); ref.current = f; sS[1](f); store.set('ajp.desk.' + uid, null); Object.keys(f.users).forEach(function (u) { store.set('ajp.desk.' + u, null); }); stackS[1]([{ k: 'desk', p: {} }]); apS[1](null); menuS[1](''); epoch[1](epoch[0] + 1); toast('Demo data reset to the starting point.'); }}>Reset demo data</button>
                <button type="button" onClick=${function () { menuS[1](''); uS[1](null); }}>Sign out</button>
              </div></${R.Fragment}>` : null}
            </div>
          </header>
          <div className="page-head">
            <div style=${{ minWidth: 0, flex: '1 1 420px' }}>
              ${canBack ? html`<button type="button" className="back" onClick=${back}>${'← ' + (backLabel || 'Back')}</button>` : null}
              <h1>${pickStore && !chosenStore ? 'Which store are you working in?' : pickProj && !chosen ? (role === 'KEEPER' ? 'Which site store are you working in?' : 'Which site are you working on?') : cur.k === 'desk' ? greet : title}</h1>
              ${choosing ? html`<p>You look after more than one. Pick one to start — everything is then answered for it, and you can switch from the top bar any time.</p>` : cur.k === 'desk' ? html`<p>${todayLabel + ' · ' + scopeLabel(S, uid)}</p>` : sub ? html`<p>${sub}</p>` : null}
            </div>
            ${acts.length && !choosing ? html`<div className="acts">${acts}</div>` : null}
          </div>
          <main className="page-body" key=${epoch[0] + ':' + stack.length + ':' + cur.k + ':' + JSON.stringify(cur.p)}>
            ${pickStore && !chosenStore ? html`<${SCR.ChooseStore} list=${stores} pick=${function (k) { setProj('st:' + uid, k); }} />`
              : noStore ? html`<${UI.Card}><${UI.Empty} title="No store is assigned to your login">Planning names the keeper of each store under Stores. Until then there is nothing for this login to work on.</${UI.Empty}></${UI.Card}>`
              : pickProj && !chosen ? html`<${SCR.Choose} roleKey=${role} list=${ERP.scope(S, uid)} pick=${function (p) { setProj(uid, p); }} />`
              : !allowed ? html`<${UI.Card}><${UI.Empty} title="Not part of this login">${'Only ' + route.roles.map(function (r) { return ERP.ROLES[r].label; }).join(' or ') + ' can open this.'}</${UI.Empty}></${UI.Card}>`
              : cur.k === 'desk' ? html`<${Boundary} inline=${true}>${role === 'STORE' ? html`<${SCR.StoreHome} />` : siteHome ? html`<${SCR.SiteHome} />` : html`<${SCR.Desk} customize=${custS[0]} setCustomize=${custS[1]} />`}</${Boundary}>`
              : Comp ? html`<${Boundary} inline=${true}><${Comp} key=${cur.k + JSON.stringify(cur.p)} ...${cur.p} /></${Boundary}>` : html`<${UI.Empty} title="This screen is missing" />`}
          </main>
        </div>
      </div>
      ${apS[0] ? html`<${SCR.ApprovalSheet} key=${apS[0]} k=${apS[0]} />` : null}
      <${Toasts} list=${tS[0]} close=${function (id) { tS[1](function (l) { return l.filter(function (x) { return x.id !== id; }); }); }} />
    </${UI.Ctx.Provider}>`;
  };
  var Toasts = function (p) {
    return html`<div className="toasts" role="status" aria-live="polite">${p.list.map(function (t) { return html`<div key=${t.id} className=${'toast ' + t.tone}><span style=${{ flex: 1 }}>${t.text}</span><button type="button" aria-label="Dismiss" onClick=${function () { p.close(t.id); }}>✕</button></div>`; })}</div>`;
  };

  /* ---------------------------------------------------------------- start */
  var Boundary = (function () {
    function B(props) { R.Component.call(this, props); this.state = { err: null }; }
    B.prototype = Object.create(R.Component.prototype); B.prototype.constructor = B;
    B.getDerivedStateFromError = function (e) { return { err: e }; };
    B.prototype.render = function () {
      var self = this;
      if (!this.state.err) return this.props.children;
      if (this.props.inline) return html`<${UI.Banner} tone="bad" act=${html`<${UI.Btn} onClick=${function () { self.setState({ err: null }); }}>Try again</${UI.Btn}>`}><b>This screen hit a problem:</b> ${String(this.state.err && this.state.err.message || this.state.err)}</${UI.Banner}>`;
      return html`<div className="login"><div className="login-in"><h1>Something broke on this screen</h1><p className="muted">${String(this.state.err && this.state.err.message || this.state.err)}</p><div className="gap"><${UI.Btn} kind="pri" onClick=${function () { self.setState({ err: null }); }}>Try again</${UI.Btn}><${UI.Btn} onClick=${function () { store.set(KEY + '.state', null); store.set(KEY + '.uid', null); location.reload(); }}>Reset demo data and reload</${UI.Btn}></div></div></div>`;
    };
    return B;
  })();
  ERP.APP = { ROUTES: ROUTES, MENUS: MENUS, counts: counts, LEVEL: LEVEL, FIXES: FIXES };
  var root = document.getElementById('app');
  if (root && G.ReactDOM) G.ReactDOM.createRoot(root).render(html`<${Boundary}><${App} /></${Boundary}>`);
})(window);
