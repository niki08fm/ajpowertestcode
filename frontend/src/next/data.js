/* AJ Power ERP prototype — seed data as of 25 Oct 2026.
   Everything here is demo data for the Hyderabad branch. */
(function (G) {
  var ERP = G.ERP = G.ERP || {};

  ERP.TODAY = '2026-10-25';

  ERP.ROLES = {
    MGMT: { label: 'Management', short: 'Mgmt', money: ['contract', 'billing', 'cost', 'purchase', 'stock', 'expense'] },
    GM: { label: 'General Manager', short: 'GM', money: ['contract', 'billing', 'cost', 'purchase', 'stock', 'expense'] },
    PM: { label: 'Project Manager', short: 'PM', money: ['expense'] },
    PLAN: { label: 'Planning', short: 'Planning', money: ['contract'] },
    SITE: { label: 'Site', short: 'Site', money: ['expense'] },
    KEEPER: { label: 'Site store keeper', short: 'Store keeper', money: [] },
    STORE: { label: 'Store', short: 'Store', money: ['stock'] },
    PROC: { label: 'Procurement', short: 'Procure', money: ['purchase', 'stock'] },
    BILL: { label: 'Billing', short: 'Billing', money: ['contract', 'billing'] }
  };
  ERP.ROLE_ORDER = ['MGMT', 'GM', 'PM', 'PLAN', 'SITE', 'KEEPER', 'STORE', 'PROC', 'BILL'];

  ERP.ITEMS = {
    'CB-4C-25': { cat: 'Cables', name: '4 core 25 sqmm armoured cable', unit: 'm', rate: 452, last: 445, make: 'Polycab' , makes: ['Polycab', 'Finolex', 'KEI'], gst: 18, hsn: '8544', type: 'BILLABLE' },
    'CB-2C-6': { cat: 'Cables', name: '2 core 6 sqmm cable', unit: 'm', rate: 96, last: 95, make: 'Finolex' , makes: ['Finolex', 'Polycab', 'Havells'], gst: 18, hsn: '8544', type: 'BILLABLE' },
    'CT-PVC-25': { cat: 'Conduits and trays', name: 'PVC conduit 25 mm', unit: 'm', rate: 40, last: 41, make: 'Precision' , makes: ['Precision', 'Supreme'], gst: 18, hsn: '3917', type: 'BILLABLE' },
    'ES-GI-25': { cat: 'Earthing', name: 'GI earthing strip 25x3', unit: 'm', rate: 178, last: 176, make: 'Jindal' , makes: ['Jindal', 'Tata'], gst: 18, hsn: '7326', type: 'BILLABLE' },
    'MCB-32-3P': { cat: 'Switchgear', name: 'MCB 32A triple pole', unit: 'nos', rate: 900, last: 905, make: 'Schneider' , makes: ['Schneider', 'Legrand', 'ABB'], gst: 18, hsn: '8536', type: 'BILLABLE' },
    'CL-25': { cat: 'Accessories', name: 'Cable lugs 25 sqmm', unit: 'nos', rate: 24, last: 24, make: 'Dowells' , makes: ['Dowells', 'Jainson'], gst: 18, hsn: '8536', type: 'BILLABLE' },
    'DB-8W': { cat: 'Switchgear', name: 'Distribution board 8 way TPN', unit: 'nos', rate: 6400, last: 6250, make: 'Legrand' , makes: ['Legrand', 'Schneider', 'Havells'], gst: 18, hsn: '8536', type: 'BILLABLE' },
    'CT-TRAY-300': { cat: 'Conduits and trays', name: 'Cable tray 300 mm perforated', unit: 'm', rate: 610, last: 600, make: 'Profab' , makes: ['Profab', 'Indiana'], gst: 18, hsn: '3917', type: 'BILLABLE' },
    'CB-XLPE-95': { cat: 'Cables', name: '3.5 core 95 sqmm XLPE cable', unit: 'm', rate: 1450, last: 1430, make: 'KEI' , makes: ['KEI', 'Polycab'], gst: 18, hsn: '8544', type: 'BILLABLE' },
    'CG-25': { cat: 'Accessories', name: 'Cable gland 25 mm double compression', unit: 'nos', rate: 85, last: 84, make: 'Comet', makes: ['Comet', 'Hex'], gst: 18, hsn: '8547', type: 'CONSUMABLE' },
    'SD-25': { cat: 'Conduits and trays', name: 'PVC saddle 25 mm', unit: 'nos', rate: 6, last: 6, make: 'Precision', makes: ['Precision', 'Supreme'], gst: 18, hsn: '3926', type: 'CONSUMABLE' },
  };

  ERP.SUPPLIERS = {
    DEC: { name: 'Deccan Electricals', city: 'Secunderabad', gstin: '36AAKFD0000A1Z2', credit: 45 },
    SBC: { name: 'Sri Balaji Cables', city: 'Hyderabad', gstin: '36ABBFS0000B1Z7', credit: 30 },
    HSG: { name: 'Hyderabad Switchgear', city: 'Hyderabad', gstin: '36AACFH0000C1Z4', credit: 30 }
  };

  ERP.EXPENSE_CATS = ['Labour', 'Transport', 'Hardware', 'Food and water', 'Tools hire', 'Other'];

  // contract rate per WO line is supply and install, so it is well above the store rate
  var WO = {
    KOK: [['CB-4C-25', 2400, 1450], ['CB-2C-6', 6000, 310], ['CT-PVC-25', 9000, 140], ['ES-GI-25', 1500, 520], ['MCB-32-3P', 400, 2600], ['DB-8W', 120, 18500], ['CT-TRAY-300', 1800, 1900], ['CB-XLPE-95', 1600, 4850], ['CL-25', 20000, 109]],
    MDP: [['CB-4C-25', 1000, 1450], ['CB-2C-6', 4000, 310], ['CT-PVC-25', 5000, 140], ['ES-GI-25', 800, 520], ['MCB-32-3P', 200, 2600], ['DB-8W', 60, 18500], ['CB-XLPE-95', 900, 4850], ['CL-25', 11000, 109]],
    GCB: [['CB-4C-25', 1800, 1450], ['CB-2C-6', 5000, 310], ['CT-PVC-25', 7000, 140], ['ES-GI-25', 1200, 520], ['MCB-32-3P', 300, 2600], ['DB-8W', 90, 18500], ['CT-TRAY-300', 1500, 1900], ['CB-XLPE-95', 1200, 4850], ['CL-25', 14700, 109]],
    SMB: [['CB-4C-25', 900, 1450], ['CB-2C-6', 3500, 310], ['CT-PVC-25', 4000, 140], ['ES-GI-25', 700, 520], ['MCB-32-3P', 160, 2600], ['DB-8W', 50, 18500], ['CB-XLPE-95', 800, 4850], ['CL-25', 6000, 109]],
    KDP: [['CB-4C-25', 700, 1450], ['CB-2C-6', 3000, 310], ['CT-PVC-25', 3500, 140], ['ES-GI-25', 600, 520], ['MCB-32-3P', 120, 2600], ['DB-8W', 40, 18500], ['CB-XLPE-95', 650, 4850], ['CL-25', 5000, 109]]
  };
  var DESC = {
    'CB-4C-25': 'Supply and lay 4 core 25 sqmm armoured cable', 'CB-2C-6': 'Wiring with 2 core 6 sqmm cable', 'CT-PVC-25': 'Supply and fix 25 mm PVC conduit',
    'ES-GI-25': 'Earthing with 25x3 GI strip', 'MCB-32-3P': 'Supply and fix 32A TP MCB', 'DB-8W': 'Supply and install 8 way TPN DB',
    'CT-TRAY-300': 'Supply and fix 300 mm perforated cable tray', 'CB-XLPE-95': 'Supply and lay 3.5C 95 sqmm XLPE feeder cable', 'CL-25': 'Crimp 25 sqmm cable lugs'
  };

  // how far each live project had got before the documents listed below:
  // indented, delivered to site, issued to workers, billed — as shares of the WO quantity
  var PACE = {
    KOK: { ind: 0.58, dlv: 0.9, iss: 0.72, bill: 0.6 },
    MDP: { ind: 0.44, dlv: 0.93, iss: 0.8, bill: 0.66 },
    GCB: { ind: 0.66, dlv: 0.9, iss: 0.78, bill: 0.36 }
  };
  // Gachibowli was indented past its estimate on three lines
  var GCB_EST = { 'CB-4C-25': 1100, 'CT-TRAY-300': 900, 'DB-8W': 50 };
  var GCB_IND = { 'CB-4C-25': 1300, 'CT-TRAY-300': 990, 'DB-8W': 54 };

  var chain = function (levels, level, status, since, signed, events) {
    return { levels: levels, level: level, status: status, since: since, signed: signed || [], events: events || [] };
  };
  var ln = function (item, qty, o) { return Object.assign({ item: item, qty: qty, remark: '', store: 0, cart: 0, ord: 0, xfer: 0, sent: 0, dlv: 0 }, o || {}); };

  // the sample work order Planning can import for a site that has none yet (one RA line: rate only, no quantity)
  ERP.WO_SAMPLE = [
    { desc: 'Supply and lay 4 core 25 sqmm armoured cable, with glands', unit: 'm', qty: 800, srate: 1210, irate: 260 },
    { desc: 'Wiring with 2 core 6 sqmm cable in conduit', unit: 'm', qty: 2600, srate: 255, irate: 55 },
    { desc: 'Supply and fix 25 mm PVC conduit with saddles', unit: 'm', qty: 3000, srate: 112, irate: 30 },
    { desc: 'Earthing with 25x3 GI strip', unit: 'm', qty: 500, srate: 430, irate: 90 },
    { desc: 'Supply and install 8 way TPN DB with 32A TP MCBs', unit: 'nos', qty: 36, srate: 21500, irate: 3500 },
    { desc: 'Extra cable laying where the client asks (rate only)', unit: 'm', qty: 0, srate: 0, irate: 95 }
  ];
  // Saved demo data carries this number. When the screens change shape, it goes up and any
  // data saved by an older version is replaced with fresh sample data instead of breaking screens.
  ERP.STATE_V = 13;
  /* Saved data one version behind is brought forward instead of being thrown away. */
  ERP.migrate = function (s) {
    if (s.v === 6) { s.amendReqs = s.amendReqs || []; s.seq.AM = s.seq.AM || 1; s.v = 7; }
    if (s.v === 7) {
      // receiving in parts: a challan is on the road, part received or received in full
      s.challans.forEach(function (d) {
        if (d.status === 'signed') d.status = 'done'; else if (d.status === 'short') d.status = 'part';
        d.lines.forEach(function (l) { if (l.rcv == null && d.status !== 'transit') l.rcv = l.qty; });
        if (!d.acks && d.signedBy) d.acks = [{ at: d.signedAt, by: d.signedBy, note: '', lines: d.lines.map(function (l, i) { return { i: i, qty: l.rcv || 0 }; }) }];
      });
      s.prns.forEach(function (r) { r.lines.forEach(function (l) { delete l.short; }); });
      // an accepted transfer used to dispatch itself
      s.transfers.forEach(function (t) { if (t.status === 'accepted') { t.status = 'sent'; t.sent = t.qty; } });
      s.expenses.forEach(function (e) { e.events = e.events || []; });
      s.v = 8;
    }
    if (s.v === 8) { ERP.seedSite(s); s.v = 9; }
    if (s.v === 9) { ERP.seedHistory(s); s.v = 10; }
    if (s.v === 10) { ERP.seedBills(s); s.v = 11; }
    if (s.v === 11) { ERP.seedStore(s); s.v = 12; }
    if (s.v === 12) { ERP.seedBuying(s); s.v = 13; }
    return s;
  };
  ERP.seed = function () {
    var S = {};
    S.users = {
      anil: { id: 'anil', name: 'Anil Menon', role: 'MGMT', email: 'management1@ajpower.test', active: true },
      deepak: { id: 'deepak', name: 'Deepak Shetty', role: 'MGMT', email: 'management2@ajpower.test', active: true },
      kavya: { id: 'kavya', name: 'Kavya Reddy', role: 'GM', email: 'generalmanager@ajpower.test', active: true },
      meera: { id: 'meera', name: 'Meera Iyer', role: 'PM', email: 'projectmanager@ajpower.test', active: true },
      suresh: { id: 'suresh', name: 'Suresh Rao', role: 'PLAN', email: 'planning@ajpower.test', active: true },
      ravi: { id: 'ravi', name: 'Ravi Kumar', role: 'SITE', email: 'site1@ajpower.test', active: true },
      vikram: { id: 'vikram', name: 'Vikram Nair', role: 'SITE', email: 'site2@ajpower.test', active: true },
      imran: { id: 'imran', name: 'Imran Sheikh', role: 'STORE', email: 'store@ajpower.test', active: true },
      prakash: { id: 'prakash', name: 'Prakash Jain', role: 'PROC', email: 'procurement@ajpower.test', active: true },
      lakshmi: { id: 'lakshmi', name: 'Lakshmi Devi', role: 'BILL', email: 'billing@ajpower.test', active: true }
    };
    S.clients = {
      BRG: { name: 'Brigade Enterprises Ltd', gstin: '36AABCB0000A1Z5', city: 'Nanakramguda, Hyderabad' },
      GMR: { name: 'GMR Infrastructure Ltd', gstin: '36AABCG0000A1Z5', city: 'Shamshabad, Hyderabad' },
      APR: { name: 'Aparna Constructions', gstin: '36AAECA0000D1Z9', city: 'Gachibowli, Hyderabad' }
    };
    S.stores = { HYD: { name: 'Hyderabad central store', keeper: 'imran', branch: 'Hyderabad' }, PUN: { name: 'Pune store', keeper: null, branch: 'Pune' } };
    S.projects = {
      KOK: { id: 'KOK', name: 'Kokapet towers', client: 'BRG', gm: 'kavya', pm: 'meera', head: 'ravi', keeper: 'ravi', team: ['ravi'], start: '2026-06-12', finish: '2027-03-31', wo: 'WO/0011', lab: 2800000, oth: 500000 },
      MDP: { id: 'MDP', name: 'Madhapur', client: 'GMR', gm: 'anil', pm: null, head: 'vikram', keeper: 'vikram', team: ['vikram'], start: '2026-07-01', finish: '2027-01-31', wo: 'WO/0012', lab: 1000000, oth: 250000 },
      GCB: { id: 'GCB', name: 'Gachibowli', client: 'APR', gm: 'kavya', pm: 'meera', head: null, keeper: 'vikram', team: ['vikram'], start: '2026-05-20', finish: '2026-12-31', wo: 'WO/0014', lab: 2400000, oth: 600000 },
      SMB: { id: 'SMB', name: 'Shamshabad', client: 'GMR', gm: 'kavya', pm: null, head: null, keeper: null, team: [], start: '2026-11-15', finish: '2027-06-30', wo: 'WO/0018', lab: 0, oth: 0 },
      KDP: { id: 'KDP', name: 'Kondapur', client: 'BRG', gm: 'anil', pm: null, head: null, keeper: null, team: [], start: '2026-12-01', finish: '2027-08-31', wo: 'WO/0019', lab: 0, oth: 0 }
    };
    S.wo = {};
    S.hist = {};
    S.siteStock = {};
    Object.keys(WO).forEach(function (p) {
      S.wo[p] = WO[p].map(function (r, i) { return { ln: i + 1, item: r[0], desc: DESC[r[0]], qty: r[1], rate: r[2] }; });
      S.hist[p] = {}; S.siteStock[p] = {};
      S.wo[p].forEach(function (l) {
        var pc = PACE[p], ind = 0, dlv = 0, iss = 0, bill = 0;
        if (pc) {
          ind = p === 'GCB' && GCB_IND[l.item] ? GCB_IND[l.item] : Math.round(l.qty * pc.ind);
          dlv = Math.round(ind * pc.dlv); iss = Math.round(dlv * pc.iss); bill = Math.round(ind * pc.bill);
        }
        S.hist[p][l.item] = { ind: ind, bill: bill };
        S.siteStock[p][l.item] = { rx: dlv, iss: iss };
      });
    });
    S.boqs = {
      KOK: { no: 'BOQ/0005', status: 'approved', overPct: 5, est: {}, by: 'suresh', on: '2026-06-20', chain: chain(2, 2, 'approved', '2026-06-24', [{ by: 'kavya', at: '2026-06-22', lv: 1 }, { by: 'deepak', at: '2026-06-24', lv: 2 }]) },
      MDP: { no: 'BOQ/0004', status: 'approved', overPct: 5, est: {}, by: 'suresh', on: '2026-06-28', chain: chain(2, 2, 'approved', '2026-07-02', [{ by: 'anil', at: '2026-06-30', lv: 1 }, { by: 'deepak', at: '2026-07-02', lv: 2 }]) },
      GCB: { no: 'BOQ/0006', status: 'approved', overPct: 5, est: {}, by: 'suresh', on: '2026-05-10', chain: chain(2, 2, 'approved', '2026-05-16', [{ by: 'kavya', at: '2026-05-12', lv: 1 }, { by: 'anil', at: '2026-05-16', lv: 2 }]) },
      SMB: { no: 'BOQ/0007', status: 'pending', overPct: 5, est: {}, by: 'suresh', on: '2026-10-21', chain: chain(2, 1, 'pending', '2026-10-21', [], [{ at: '2026-10-21', by: 'suresh', act: 'Sent for approval' }]) },
      KDP: { no: '', status: 'none', overPct: 5, est: {}, by: null, on: null, chain: null }
    };
    Object.keys(S.boqs).forEach(function (p) {
      S.wo[p].forEach(function (l) { S.boqs[p].est[l.item] = p === 'GCB' && GCB_EST[l.item] ? GCB_EST[l.item] : (S.boqs[p].status === 'none' ? 0 : l.qty); });
    });
    S.store = { on: { 'CB-4C-25': 120, 'CB-2C-6': 300, 'CT-PVC-25': 0, 'ES-GI-25': 55, 'MCB-32-3P': 0, 'CL-25': 240, 'DB-8W': 3, 'CT-TRAY-300': 6, 'CB-XLPE-95': 40 } };

    S.prns = [
      { id: 'PRN/0022', project: 'KOK', by: 'ravi', raised: '2026-10-08', need: '2026-10-22', status: 'approved', lines: [ln('CB-4C-25', 30, { ord: 0, dlv: 30, direct: 30 }), ln('MCB-32-3P', 20, { dlv: 20, direct: 20 }), ln('ES-GI-25', 15, { dlv: 15, direct: 15 })], chain: chain(1, 1, 'approved', '2026-10-09', [{ by: 'meera', at: '2026-10-09', lv: 1 }]) },
      { id: 'PRN/0026', project: 'MDP', by: 'vikram', raised: '2026-10-11', need: '2026-11-01', status: 'approved', lines: [ln('CB-2C-6', 200, { ord: 200 }), ln('CT-PVC-25', 300, { ord: 300 })], chain: chain(2, 2, 'approved', '2026-10-14', [{ by: 'anil', at: '2026-10-12', lv: 1 }, { by: 'deepak', at: '2026-10-14', lv: 2 }]) },
      { id: 'PRN/0027', project: 'KOK', by: 'ravi', raised: '2026-10-13', need: '2026-11-03', status: 'approved', lines: [ln('CB-XLPE-95', 300, { ord: 300 })], chain: chain(1, 1, 'approved', '2026-10-14', [{ by: 'meera', at: '2026-10-14', lv: 1 }]) },
      { id: 'PRN/0028', project: 'KOK', by: 'ravi', raised: '2026-10-09', need: '2026-10-16', status: 'approved', lines: [ln('CB-4C-25', 40, { store: 40, sent: 40, dlv: 36 }), ln('CL-25', 100, { store: 100, sent: 100, dlv: 100 }), ln('MCB-32-3P', 10, { store: 10, sent: 10, dlv: 10 })], chain: chain(1, 1, 'approved', '2026-10-10', [{ by: 'meera', at: '2026-10-10', lv: 1 }]) },
      { id: 'PRN/0029', project: 'GCB', by: 'vikram', raised: '2026-10-12', need: '2026-10-20', status: 'approved', lines: [ln('ES-GI-25', 40, { store: 40, sent: 40, dlv: 25 }), ln('DB-8W', 4, { store: 4, sent: 2 }), ln('CT-TRAY-300', 18, { store: 18, sent: 18 }), ln('CL-25', 60, { store: 60, sent: 60, dlv: 60 }), ln('MCB-32-3P', 12, { ord: 12 })], chain: chain(1, 1, 'approved', '2026-10-13', [{ by: 'meera', at: '2026-10-13', lv: 1 }]) },
      { id: 'PRN/0030', project: 'MDP', by: 'vikram', raised: '2026-10-10', need: '2026-10-18', status: 'approved', lines: [ln('CB-2C-6', 120, { store: 120, sent: 120, dlv: 120 }), ln('CT-PVC-25', 200, { store: 200, sent: 200, dlv: 200 }), ln('CL-25', 80, { store: 80, sent: 80, dlv: 80 }), ln('ES-GI-25', 30, { store: 30, sent: 30, dlv: 30 })], chain: chain(2, 2, 'approved', '2026-10-12', [{ by: 'anil', at: '2026-10-11', lv: 1 }, { by: 'deepak', at: '2026-10-12', lv: 2 }]) },
      { id: 'PRN/0031', project: 'GCB', by: 'vikram', raised: '2026-10-15', need: '2026-10-24', status: 'approved', lines: [ln('CB-4C-25', 50, { cart: 50 }), ln('CT-TRAY-300', 24, { cart: 24 }), ln('CL-25', 40, { store: 40 })], chain: chain(1, 1, 'approved', '2026-10-16', [{ by: 'meera', at: '2026-10-16', lv: 1 }]) },
      { id: 'PRN/0032', project: 'KOK', by: 'ravi', raised: '2026-10-18', need: '2026-10-27', status: 'returned', returnNote: 'Split the cable lengths floor by floor', lines: [ln('CB-4C-25', 120), ln('CB-2C-6', 80)], chain: chain(1, 1, 'returned', '2026-10-19', [], [{ at: '2026-10-18', by: 'ravi', act: 'Sent for approval' }, { at: '2026-10-19', by: 'meera', act: 'Sent back', note: 'Split the cable lengths floor by floor' }]) },
      { id: 'PRN/0033', project: 'KOK', by: 'ravi', raised: '2026-10-19', need: '2026-10-28', status: 'approved', lines: [ln('CB-2C-6', 60, { store: 60, sent: 60 }), ln('CB-4C-25', 50, { store: 50, sent: 50 })], chain: chain(1, 1, 'approved', '2026-10-20', [{ by: 'meera', at: '2026-10-20', lv: 1 }]) },
      { id: 'PRN/0034', project: 'KOK', by: 'ravi', raised: '2026-10-23', need: '2026-10-30', status: 'pending', lines: [ln('CB-4C-25', 60), ln('CB-2C-6', 30), ln('CL-25', 40), ln('MCB-32-3P', 6), ln('DB-8W', 1), ln('ES-GI-25', 10)], chain: chain(1, 1, 'pending', '2026-10-23', [], [{ at: '2026-10-23', by: 'ravi', act: 'Sent for approval' }]) },
      { id: 'PRN/0035', project: 'KOK', by: 'ravi', raised: '2026-10-24', need: '2026-11-06', status: 'draft', lines: [ln('CT-PVC-25', 150), ln('CL-25', 50)], chain: null },
      { id: 'PRN/0036', project: 'MDP', by: 'vikram', raised: '2026-10-24', need: '2026-11-02', status: 'pending', lines: [ln('CB-2C-6', 80), ln('CT-PVC-25', 120), ln('CL-25', 60), ln('ES-GI-25', 20)], chain: chain(2, 1, 'pending', '2026-10-24', [], [{ at: '2026-10-24', by: 'vikram', act: 'Sent for approval' }]) },
      { id: 'PRN/0037', project: 'KOK', by: 'meera', raised: '2026-10-20', need: '2026-11-05', status: 'approved', lines: [ln('CB-4C-25', 100), ln('ES-GI-25', 30), ln('MCB-32-3P', 20), ln('DB-8W', 4)], chain: chain(2, 2, 'approved', '2026-10-22', [{ by: 'kavya', at: '2026-10-21', lv: 1 }, { by: 'deepak', at: '2026-10-22', lv: 2 }]) },
      { id: 'PRN/0038', project: 'MDP', by: 'vikram', raised: '2026-10-21', need: '2026-11-02', status: 'approved', lines: [ln('CB-2C-6', 60), ln('DB-8W', 2, { xfer: 1 })], chain: chain(2, 2, 'approved', '2026-10-23', [{ by: 'anil', at: '2026-10-22', lv: 1 }, { by: 'deepak', at: '2026-10-23', lv: 2 }]) },
      { id: 'PRN/0024', project: 'KOK', by: 'ravi', raised: '2026-10-05', need: '2026-10-09', status: 'approved', lines: [ln('CT-PVC-25', 50, { xsent: 50, dlv: 50 })], chain: chain(1, 1, 'approved', '2026-10-05', [{ by: 'meera', at: '2026-10-05', lv: 1 }]) },
      { id: 'PRN/0039', project: 'MDP', by: 'vikram', raised: '2026-10-22', need: '2026-11-04', status: 'approved', lines: [ln('CT-PVC-25', 80)], chain: chain(2, 2, 'approved', '2026-10-24', [{ by: 'anil', at: '2026-10-23', lv: 1 }, { by: 'deepak', at: '2026-10-24', lv: 2 }]) }
    ];

    S.challans = [
      { id: 'DC/0136', from: 'MDP', to: 'KOK', date: '2026-10-07', vehicle: 'TS08 HK 3020', driver: 'Yadagiri', status: 'done', by: 'vikram', tr: 'TR/0007', signedBy: 'ravi', signedAt: '2026-10-08', lines: [{ item: 'CT-PVC-25', qty: 50, rcv: 50, prn: 'PRN/0024', idx: 0 }] },
      { id: 'DC/0138', from: 'STORE', to: 'KOK', date: '2026-10-21', vehicle: 'TS09 UB 4471', status: 'part', by: 'imran', signedBy: 'ravi', signedAt: '2026-10-22', ackNote: 'Two coils short, driver says they were not loaded', lines: [{ item: 'CB-4C-25', qty: 40, rcv: 36, prn: 'PRN/0028', idx: 0 }, { item: 'CL-25', qty: 100, rcv: 100, prn: 'PRN/0028', idx: 1 }, { item: 'MCB-32-3P', qty: 10, rcv: 10, prn: 'PRN/0028', idx: 2 }] },
      { id: 'DC/0139', from: 'STORE', to: 'GCB', date: '2026-10-19', vehicle: 'TS07 EK 2210', status: 'done', by: 'imran', signedBy: 'vikram', signedAt: '2026-10-20', lines: [{ item: 'ES-GI-25', qty: 25, rcv: 25, prn: 'PRN/0029', idx: 0 }, { item: 'CL-25', qty: 60, rcv: 60, prn: 'PRN/0029', idx: 3 }] },
      { id: 'DC/0140', from: 'STORE', to: 'MDP', date: '2026-10-20', vehicle: 'TS09 UB 4471', status: 'done', by: 'imran', signedBy: 'vikram', signedAt: '2026-10-21', lines: [{ item: 'CB-2C-6', qty: 120, rcv: 120, prn: 'PRN/0030', idx: 0 }, { item: 'CT-PVC-25', qty: 200, rcv: 200, prn: 'PRN/0030', idx: 1 }, { item: 'CL-25', qty: 80, rcv: 80, prn: 'PRN/0030', idx: 2 }, { item: 'ES-GI-25', qty: 30, rcv: 30, prn: 'PRN/0030', idx: 3 }] },
      { id: 'DC/0141', from: 'STORE', to: 'GCB', date: '2026-10-22', vehicle: 'TS07 EK 2210', status: 'transit', by: 'imran', lines: [{ item: 'ES-GI-25', qty: 15, rcv: null, prn: 'PRN/0029', idx: 0 }, { item: 'DB-8W', qty: 2, rcv: null, prn: 'PRN/0029', idx: 1 }, { item: 'CT-TRAY-300', qty: 18, rcv: null, prn: 'PRN/0029', idx: 2 }] },
      { id: 'DC/0143', from: 'STORE', to: 'KOK', date: '2026-10-24', vehicle: 'TS09 UB 4471', status: 'transit', by: 'imran', lines: [{ item: 'CB-2C-6', qty: 60, rcv: null, prn: 'PRN/0033', idx: 0 }, { item: 'CB-4C-25', qty: 50, rcv: null, prn: 'PRN/0033', idx: 1 }] }
    ];
    // what the sites have received off these challans is in their stock; each receipt is on the challan
    S.challans.forEach(function (d) {
      d.lines.forEach(function (l) { if (l.rcv) S.siteStock[d.to][l.item].rx += l.rcv; });
      if (d.signedBy) d.acks = [{ at: d.signedAt, by: d.signedBy, note: d.ackNote || '', lines: d.lines.map(function (l, i) { return { i: i, qty: l.rcv || 0 }; }) }];
      delete d.ackNote;
    });
    S.siteStock.MDP['CT-PVC-25'].out = 50;

    S.pos = [
      { id: 'PO/0020', sup: 'HSG', date: '2026-10-08', expected: '2026-10-14', status: 'approved', cmp: '', by: 'prakash', notes: '',
        lines: [{ item: 'ES-GI-25', qty: 40, rate: 182, gst: 18 }, { item: 'MCB-32-3P', qty: 22, rate: 920, gst: 18 }],
        locs: [{ place: 'STORE', items: { 'ES-GI-25': 40 }, rcv: { 'ES-GI-25': 25 }, alloc: [] },
               { place: 'KOK', items: { 'MCB-32-3P': 10 }, rcv: { 'MCB-32-3P': 10 }, alloc: [] },
               { place: 'GCB', items: { 'MCB-32-3P': 12 }, rcv: {}, alloc: [{ prn: 'PRN/0029', idx: 4, item: 'MCB-32-3P', qty: 12 }] }],
        rcpts: [{ doc: 'GRN/0103', date: '2026-10-13', place: 'KOK', items: { 'MCB-32-3P': 10 }, by: 'ravi' }, { doc: 'GRN/0104', date: '2026-10-14', place: 'STORE', items: { 'ES-GI-25': 25 }, by: 'imran' }],
        chain: chain(2, 2, 'approved', '2026-10-09', [{ by: 'kavya', at: '2026-10-08', lv: 1 }, { by: 'anil', at: '2026-10-09', lv: 2 }]) },
      { id: 'PO/0021', sup: 'DEC', date: '2026-10-12', expected: '2026-10-28', status: 'approved', cmp: 'CMP/0008', by: 'prakash', notes: 'Stock top-up for the central store',
        lines: [{ item: 'CB-4C-25', qty: 120, rate: 445, gst: 18 }, { item: 'CT-PVC-25', qty: 200, rate: 40, gst: 18 }],
        locs: [{ place: 'STORE', items: { 'CB-4C-25': 120, 'CT-PVC-25': 200 }, rcv: {}, alloc: [] }], rcpts: [],
        chain: chain(2, 2, 'approved', '2026-10-13', [{ by: 'anil', at: '2026-10-12', lv: 1 }, { by: 'deepak', at: '2026-10-13', lv: 2 }]) },
      { id: 'PO/0022', sup: 'DEC', date: '2026-10-15', expected: '2026-10-22', status: 'approved', cmp: 'CMP/0007', by: 'prakash', notes: '',
        lines: [{ item: 'CB-4C-25', qty: 80, rate: 445, gst: 18 }, { item: 'MCB-32-3P', qty: 20, rate: 880, gst: 18 }, { item: 'ES-GI-25', qty: 15, rate: 180, gst: 18 }],
        locs: [{ place: 'KOK', items: { 'CB-4C-25': 30, 'MCB-32-3P': 20, 'ES-GI-25': 15 }, rcv: { 'CB-4C-25': 30, 'MCB-32-3P': 20, 'ES-GI-25': 15 }, alloc: [{ prn: 'PRN/0022', idx: 0, item: 'CB-4C-25', qty: 30, rel: 30 }, { prn: 'PRN/0022', idx: 1, item: 'MCB-32-3P', qty: 20, rel: 20 }, { prn: 'PRN/0022', idx: 2, item: 'ES-GI-25', qty: 15, rel: 15 }] },
               { place: 'STORE', items: { 'CB-4C-25': 50 }, rcv: { 'CB-4C-25': 50 }, alloc: [{ prn: 'PRN/0033', idx: 1, item: 'CB-4C-25', qty: 50, rel: 50 }] }],
        rcpts: [{ doc: 'GRN/0106', date: '2026-10-21', place: 'KOK', items: { 'CB-4C-25': 30, 'MCB-32-3P': 20, 'ES-GI-25': 15 }, by: 'ravi' }, { doc: 'GRN/0107', date: '2026-10-22', place: 'STORE', items: { 'CB-4C-25': 50 }, by: 'imran' }],
        chain: chain(2, 2, 'approved', '2026-10-16', [{ by: 'kavya', at: '2026-10-15', lv: 1 }, { by: 'deepak', at: '2026-10-16', lv: 2 }]) },
      { id: 'PO/0023', sup: 'DEC', date: '2026-10-24', expected: '2026-11-02', status: 'pending', cmp: '', by: 'prakash', notes: 'Feeder cable for the tower B riser',
        lines: [{ item: 'CB-XLPE-95', qty: 300, rate: 1430, gst: 18 }],
        locs: [{ place: 'KOK', items: { 'CB-XLPE-95': 300 }, rcv: {}, alloc: [{ prn: 'PRN/0027', idx: 0, item: 'CB-XLPE-95', qty: 300 }] }], rcpts: [],
        chain: chain(2, 2, 'pending', '2026-10-24', [{ by: 'kavya', at: '2026-10-24', lv: 1 }], [{ at: '2026-10-24', by: 'prakash', act: 'Sent for approval' }, { at: '2026-10-24', by: 'kavya', act: 'Signed level 1' }]) },
      { id: 'PO/0024', sup: 'SBC', date: '2026-10-25', expected: '2026-11-01', status: 'pending', cmp: '', by: 'prakash', notes: '',
        lines: [{ item: 'CB-2C-6', qty: 200, rate: 94, gst: 18 }, { item: 'CT-PVC-25', qty: 300, rate: 39, gst: 18 }],
        locs: [{ place: 'MDP', items: { 'CB-2C-6': 200, 'CT-PVC-25': 300 }, rcv: {}, alloc: [{ prn: 'PRN/0026', idx: 0, item: 'CB-2C-6', qty: 200 }, { prn: 'PRN/0026', idx: 1, item: 'CT-PVC-25', qty: 300 }] }], rcpts: [],
        chain: chain(2, 1, 'pending', '2026-10-25', [], [{ at: '2026-10-25', by: 'prakash', act: 'Sent for approval' }]) }
    ];
    // direct-to-site receipts already counted in hist for KOK (PO/0020 MCB) — PO/0022's direct part reached site stock
    ['CB-4C-25', 'MCB-32-3P', 'ES-GI-25'].forEach(function (it) { S.siteStock.KOK[it].rx += S.pos[2].locs[0].rcv[it]; });

    S.cmps = [
      { id: 'CMP/0007', items: [{ item: 'CB-4C-25', qty: 80 }, { item: 'MCB-32-3P', qty: 20 }, { item: 'ES-GI-25', qty: 15 }], sups: ['DEC', 'SBC', 'HSG'],
        quotes: { DEC: { 'CB-4C-25': 445, 'MCB-32-3P': 880, 'ES-GI-25': 180 }, SBC: { 'CB-4C-25': 452, 'MCB-32-3P': 930, 'ES-GI-25': 175 }, HSG: { 'CB-4C-25': 470, 'MCB-32-3P': 905, 'ES-GI-25': 182 } },
        terms: { DEC: { disc: 0, freight: 2500, credit: 45, days: 5, dest: 'SITE' }, SBC: { disc: 2, freight: 3000, credit: 30, days: 7, dest: 'STORE' }, HSG: { disc: 0, freight: 0, credit: 30, days: 10, dest: 'STORE' } },
        chosen: 'DEC', reason: '', status: 'approved', by: 'prakash', on: '2026-10-13', po: 'PO/0022',
        chain: chain(2, 2, 'approved', '2026-10-14', [{ by: 'anil', at: '2026-10-14', lv: 1 }, { by: 'deepak', at: '2026-10-14', lv: 2 }]) },
      { id: 'CMP/0009', items: [{ item: 'CB-4C-25', qty: 50 }, { item: 'CT-TRAY-300', qty: 24 }], sups: ['DEC', 'SBC', 'HSG'],
        quotes: { DEC: { 'CB-4C-25': 445, 'CT-TRAY-300': 598 }, SBC: { 'CB-4C-25': 452, 'CT-TRAY-300': 605 }, HSG: { 'CB-4C-25': 460, 'CT-TRAY-300': 590 } },
        terms: { DEC: { disc: 0, freight: 1500, credit: 45, days: 5, dest: 'SITE' }, SBC: { disc: 2, freight: 2500, credit: 30, days: 7, dest: 'STORE' }, HSG: { disc: 0, freight: 4000, credit: 30, days: 6, dest: 'STORE' } },
        chosen: 'DEC', reason: '', status: 'pending', by: 'prakash', on: '2026-10-24', po: '',
        chain: chain(2, 1, 'pending', '2026-10-24', [], [{ at: '2026-10-24', by: 'prakash', act: 'Sent for approval' }]) }
    ];

    S.transfers = [
      { id: 'TR/0007', from: 'MDP', to: 'KOK', prn: 'PRN/0024', idx: 0, item: 'CT-PVC-25', qty: 50, sent: 50, status: 'sent', by: 'prakash', date: '2026-10-06', decidedBy: 'vikram', decidedAt: '2026-10-06', note: 'Kokapet ran out on floor 9; Madhapur had a spare 50 m' },
      { id: 'TR/0008', from: 'KOK', to: 'MDP', prn: 'PRN/0038', idx: 1, item: 'DB-8W', qty: 1, status: 'pending', by: 'prakash', date: '2026-10-24', note: 'Kokapet holds 2 boards it will not fix before 5 Nov' }
    ];

    S.expenses = [
      { id: 'EXP/0047', project: 'GCB', by: 'vikram', date: '2026-10-17', cat: 'Hardware', desc: 'Drill bits and anchor fasteners', amt: 9500, status: 'part', approved: 8000, note: 'Anchors were billed twice', decidedBy: 'kavya', decidedAt: '2026-10-19', paidTo: 'Sri Sai Hardware, Gachibowli', billNo: 'SSH/2210', submitted: '2026-10-17' },
      { id: 'EXP/0049', project: 'KOK', by: 'ravi', date: '2026-10-18', cat: 'Food and water', desc: 'Tea and water for week 42', amt: 4800, status: 'approved', approved: 4800, note: '', decidedBy: 'kavya', decidedAt: '2026-10-20', submitted: '2026-10-18' },
      { id: 'EXP/0050', project: 'MDP', by: 'vikram', date: '2026-10-19', cat: 'Transport', desc: 'Tempo from store to site', amt: 3200, status: 'approved', approved: 3200, note: '', decidedBy: 'anil', decidedAt: '2026-10-20', paidTo: 'Ramesh, tempo owner', submitted: '2026-10-19' },
      { id: 'EXP/0051', project: 'GCB', by: 'vikram', date: '2026-10-23', cat: 'Labour', desc: 'Night shift for cable pulling, 6 helpers', amt: 12400, status: 'pending', approved: null, note: '', submitted: '2026-10-23', paidTo: 'Labour contractor — Narsimha', claimNote: 'Attendance sheet with the site file' },
      { id: 'EXP/0052', project: 'KOK', by: 'ravi', date: '2026-10-24', cat: 'Tools hire', desc: 'Crane hire, half day', amt: 2150, status: 'draft', approved: null, note: '' }
    ];

    // each claim's history, from what the sample data already says
    S.expenses.forEach(function (e) {
      e.paidTo = e.paidTo || ''; e.billNo = e.billNo || ''; e.claimNote = e.claimNote || ''; e.events = [];
      if (e.submitted) e.events.push({ at: e.submitted, by: e.by, act: 'Sent for approval', amt: e.amt, note: '' });
      if (e.decidedBy) e.events.push({ at: e.decidedAt, by: e.decidedBy, act: { approved: 'Approved', part: 'Part approved', refused: 'Refused', returned: 'Sent back' }[e.status], amt: e.approved, note: e.note || '' });
    });

    // raised RA bills split what was billed before into RA-1 and RA-2
    S.bills = [];
    var BD = { KOK: ['2026-08-28', '2026-09-30'], MDP: ['2026-09-05', '2026-10-12'], GCB: ['2026-08-14', '2026-09-18'] };
    Object.keys(BD).forEach(function (p) {
      var l1 = [], l2 = [];
      S.wo[p].forEach(function (l) { var b = S.hist[p][l.item].bill, a = Math.round(b * 0.55); if (a) l1.push({ item: l.item, qty: a }); if (b - a) l2.push({ item: l.item, qty: b - a }); });
      S.bills.push({ id: 'RA-1/' + p, project: p, ra: 1, date: BD[p][0], status: 'raised', by: 'lakshmi', lines: l1, chain: chain(2, 2, 'approved', BD[p][0], [{ by: S.projects[p].gm, at: BD[p][0], lv: 1 }, { by: S.projects[p].gm === 'anil' ? 'deepak' : 'anil', at: BD[p][0], lv: 2 }]) });
      S.bills.push({ id: 'RA-2/' + p, project: p, ra: 2, date: BD[p][1], status: 'raised', by: 'lakshmi', lines: l2, chain: chain(2, 2, 'approved', BD[p][1], [{ by: S.projects[p].gm, at: BD[p][1], lv: 1 }, { by: S.projects[p].gm === 'anil' ? 'deepak' : 'anil', at: BD[p][1], lv: 2 }]) });
      S.wo[p].forEach(function (l) { S.hist[p][l.item].bill = 0; });
    });
    S.bills.push({ id: 'RA-3/KOK', project: 'KOK', ra: 3, date: '2026-10-22', status: 'pending', by: 'lakshmi', lines: [{ item: 'CB-XLPE-95', qty: 120 }, { item: 'DB-8W', qty: 8 }, { item: 'CT-TRAY-300', qty: 200 }], chain: chain(2, 1, 'pending', '2026-10-22', [], [{ at: '2026-10-22', by: 'lakshmi', act: 'Sent for approval' }]) });
    S.bills.push({ id: 'RA-3/GCB', project: 'GCB', ra: 3, date: null, status: 'draft', by: 'lakshmi', lines: [{ item: 'CB-XLPE-95', qty: 300 }, { item: 'CB-4C-25', qty: 300 }, { item: 'DB-8W', qty: 14 }], chain: null });

    // stock movement log (store and sites), newest first is done on read
    S.moves = [
      { date: '2026-10-07', doc: 'DC/0136', place: 'MDP', dir: 'out', item: 'CT-PVC-25', qty: 50, note: 'to Kokapet towers · TR/0007' },
      { date: '2026-10-08', doc: 'DC/0136', place: 'KOK', dir: 'in', item: 'CT-PVC-25', qty: 50, note: 'from Madhapur' },
      { date: '2026-10-13', doc: 'GRN/0103', place: 'KOK', dir: 'in', item: 'MCB-32-3P', qty: 10, note: 'straight from Hyderabad Switchgear · PO/0020' },
      { date: '2026-10-14', doc: 'GRN/0104', place: 'STORE', dir: 'in', item: 'ES-GI-25', qty: 25, note: 'from Hyderabad Switchgear · PO/0020' },
      { date: '2026-10-19', doc: 'DC/0139', place: 'STORE', dir: 'out', item: 'ES-GI-25', qty: 25, note: 'to Gachibowli' },
      { date: '2026-10-19', doc: 'DC/0139', place: 'STORE', dir: 'out', item: 'CL-25', qty: 60, note: 'to Gachibowli' },
      { date: '2026-10-20', doc: 'DC/0139', place: 'GCB', dir: 'in', item: 'ES-GI-25', qty: 25, note: 'from the central store' },
      { date: '2026-10-20', doc: 'DC/0139', place: 'GCB', dir: 'in', item: 'CL-25', qty: 60, note: 'from the central store' },
      { date: '2026-10-20', doc: 'DC/0140', place: 'STORE', dir: 'out', item: 'CB-2C-6', qty: 120, note: 'to Madhapur' },
      { date: '2026-10-21', doc: 'DC/0140', place: 'MDP', dir: 'in', item: 'CB-2C-6', qty: 120, note: 'from the central store' },
      { date: '2026-10-21', doc: 'DC/0140', place: 'MDP', dir: 'in', item: 'CT-PVC-25', qty: 200, note: 'from the central store' },
      { date: '2026-10-21', doc: 'DC/0138', place: 'STORE', dir: 'out', item: 'CB-4C-25', qty: 40, note: 'to Kokapet towers' },
      { date: '2026-10-21', doc: 'GRN/0106', place: 'KOK', dir: 'in', item: 'CB-4C-25', qty: 30, note: 'straight from Deccan Electricals · PO/0022' },
      { date: '2026-10-21', doc: 'GRN/0106', place: 'KOK', dir: 'in', item: 'MCB-32-3P', qty: 20, note: 'straight from Deccan Electricals · PO/0022' },
      { date: '2026-10-22', doc: 'DC/0138', place: 'KOK', dir: 'in', item: 'CB-4C-25', qty: 36, note: 'from the central store · 4 m not yet received' },
      { date: '2026-10-22', doc: 'GRN/0107', place: 'STORE', dir: 'in', item: 'CB-4C-25', qty: 50, note: 'from Deccan Electricals · PO/0022' },
      { date: '2026-10-22', doc: 'DC/0141', place: 'STORE', dir: 'out', item: 'CT-TRAY-300', qty: 18, note: 'to Gachibowli' },
      { date: '2026-10-22', doc: 'ISS/0207', place: 'GCB', dir: 'issue', item: 'CT-PVC-25', qty: 40, note: 'issued to Srinu (electrician)' },
      { date: '2026-10-23', doc: 'RET/0041', place: 'KOK', dir: 'return', item: 'CL-25', qty: 10, note: 'taken back from Raju (helper)' },
      { date: '2026-10-24', doc: 'DC/0143', place: 'STORE', dir: 'out', item: 'CB-4C-25', qty: 50, note: 'to Kokapet towers' },
      { date: '2026-10-24', doc: 'DC/0143', place: 'STORE', dir: 'out', item: 'CB-2C-6', qty: 60, note: 'to Kokapet towers' },
      { date: '2026-10-24', doc: 'ISS/0210', place: 'KOK', dir: 'issue', item: 'CB-4C-25', qty: 30, note: 'issued to Mahesh (electrician)' }
    ];

    // who decided what, for "Decided by me" (older than the documents above)
    S.decisions = [
      { at: '2026-10-24', by: 'kavya', type: 'PO', doc: 'PO/0023', project: 'KOK', what: 'Signed level 1 of 2' },
      { at: '2026-10-23', by: 'deepak', type: 'PRN', doc: 'PRN/0038', project: 'MDP', what: 'Approved · level 2 of 2' },
      { at: '2026-10-22', by: 'anil', type: 'PRN', doc: 'PRN/0038', project: 'MDP', what: 'Signed level 1 of 2' },
      { at: '2026-10-22', by: 'deepak', type: 'PRN', doc: 'PRN/0037', project: 'KOK', what: 'Approved · level 2 of 2' },
      { at: '2026-10-21', by: 'kavya', type: 'PRN', doc: 'PRN/0037', project: 'KOK', what: 'Signed level 1 of 2' },
      { at: '2026-10-20', by: 'meera', type: 'PRN', doc: 'PRN/0033', project: 'KOK', what: 'Approved' },
      { at: '2026-10-20', by: 'anil', type: 'EXPENSE', doc: 'EXP/0050', project: 'MDP', what: 'Approved ₹3,200' },
      { at: '2026-10-20', by: 'kavya', type: 'EXPENSE', doc: 'EXP/0049', project: 'KOK', what: 'Approved ₹4,800' },
      { at: '2026-10-19', by: 'kavya', type: 'EXPENSE', doc: 'EXP/0047', project: 'GCB', what: 'Part approved ₹8,000 of ₹9,500' },
      { at: '2026-10-19', by: 'meera', type: 'PRN', doc: 'PRN/0032', project: 'KOK', what: 'Sent back · Split the cable lengths floor by floor' },
      { at: '2026-10-16', by: 'deepak', type: 'PO', doc: 'PO/0022', project: 'KOK', what: 'Approved · level 2 of 2' },
      { at: '2026-10-14', by: 'anil', type: 'COMPARISON', doc: 'CMP/0007', project: null, what: 'Signed level 1 of 2' },
      { at: '2026-10-14', by: 'deepak', type: 'COMPARISON', doc: 'CMP/0007', project: null, what: 'Approved · level 2 of 2' }
    ];

    // monthly cost profile for the charts (share of today's labour and other spend per month)
    S.costCurve = [0.04, 0.12, 0.17, 0.2, 0.23, 0.24];

    // who can do what — the editable role table on Logins & access
    S.access = {};

    var I = ERP.ITEMS;
    /* ---- Planning model (as in the live system): branches, site details, WO supply and installation
       rates, and the BOQ recipe — each work-order line built from one or more items. */
    S.branches = { HYD: { name: 'Hyderabad', gstin: '36AAAAA0000A1Z5', address: 'Hyderabad, Telangana' }, BLR: { name: 'Bengaluru', gstin: '29AAAAA0000A1Z5', address: 'Bengaluru, Karnataka' }, PUN: { name: 'Pune', gstin: '', address: 'Pune, Maharashtra' } };
    var CL = { BRG: ['Arvind Rao', '98490 11223', 'Brigade Gateway, Nanakramguda, Hyderabad'], GMR: ['Sunita Varma', '98480 44556', 'GMR Aero Towers, Shamshabad, Hyderabad'], APR: ['K. Prasad', '99490 77881', 'Aparna Sarovar, Nallagandla, Hyderabad'] };
    Object.keys(S.clients).forEach(function (k) { var c = S.clients[k]; c.branch = 'HYD'; c.contact = CL[k][0]; c.phone = CL[k][1]; c.address = CL[k][2]; });
    S.clients.GLD = { name: 'Greenline Developers', gstin: '29AAFCG0000K1Z2', city: 'Whitefield, Bengaluru', branch: 'BLR', contact: 'Rohan Mehta', phone: '98450 12345', address: 'ITPL Main Road, Whitefield, Bengaluru' };
    S.stores = { STORE: { name: 'Central Store — Hyderabad', branch: 'HYD', keeper: 'imran', location: 'Kukatpally, Hyderabad' }, BLR1: { name: 'Central Store — Bengaluru', branch: 'BLR', keeper: null, location: 'Peenya, Bengaluru' } };
    var SD = { KOK: ['BRG/KT/26/114', 'Kokapet, Hyderabad'], MDP: ['GMR/MD/26/031', 'Madhapur, Hyderabad'], GCB: ['APR/GB/26/207', 'Gachibowli, Hyderabad'], SMB: ['GMR/SB/26/044', 'Shamshabad, Hyderabad'], KDP: ['BRG/KD/26/129', 'Kondapur, Hyderabad'] };
    Object.keys(S.projects).forEach(function (p) { var x = S.projects[p]; x.branch = 'HYD'; x.clientWo = SD[p][0]; x.location = SD[p][1]; x.billAddr = CL[x.client][2]; x.history = [{ at: x.start < ERP.TODAY ? x.start : '2026-10-02', by: 'suresh', what: 'Project created', why: '' }]; });
    S.projects.WFD = { id: 'WFD', name: 'Whitefield tech park', client: 'GLD', branch: 'BLR', gm: 'anil', pm: null, head: null, keeper: null, team: [], start: '2026-11-20', finish: '2027-09-30', wo: '', lab: 0, oth: 0, clientWo: 'GLD/WTP/26/031', location: 'Whitefield, Bengaluru', billAddr: 'ITPL Main Road, Whitefield, Bengaluru', history: [{ at: '2026-10-22', by: 'suresh', what: 'Project created', why: '' }] };
    S.wo.WFD = []; S.hist.WFD = {}; S.siteStock.WFD = {};
    Object.keys(S.wo).forEach(function (p) { S.wo[p].forEach(function (l) { l.unit = I[l.item].unit; l.srate = Math.round(l.rate * 0.82); l.irate = l.rate - l.srate; }); });
    S.boqs.WFD = { no: '', status: 'none', overPct: 5, est: {}, by: null, on: null, chain: null };
    Object.keys(S.boqs).forEach(function (p) {
      var b = S.boqs[p]; b.policy = { mode: 'warn', pct: b.overPct }; b.estLine = {}; b.comps = {}; b.off = []; b.amends = []; b.history = b.on ? [{ at: b.on, by: b.by, what: 'Prepared' }] : [];
      if (b.status !== 'none') S.wo[p].forEach(function (l) { b.estLine[l.ln] = b.est[l.item] || 0; b.comps[l.ln] = [{ item: l.item, iq: 1, manual: false, est: 0, make: I[l.item].make }]; });
    });
    // Shamshabad's BOQ (with approval now) builds two lines from more than one item
    S.boqs.SMB.comps[1].push({ item: 'CG-25', iq: 0.02, manual: false, est: 0, make: 'Comet' });
    S.boqs.SMB.comps[3].push({ item: 'SD-25', iq: 1.5, manual: false, est: 0, make: 'Precision' });
    S.boqs.SMB.policy = { mode: 'stop', pct: 0 };
    S.store.on['CG-25'] = 0; S.store.on['SD-25'] = 0;
    ['CG-25', 'SD-25'].forEach(function (it) { Object.keys(S.projects).forEach(function (p) { S.hist[p][it] = S.hist[p][it] || { ind: 0, bill: 0 }; S.siteStock[p][it] = S.siteStock[p][it] || { rx: 0, iss: 0 }; }); });
    S.v = ERP.STATE_V;
    S.seq = { PRN: 40, DC: 144, GRN: 108, PO: 25, CMP: 10, TR: 9, EXP: 53, ISS: 211, BOQ: 8, P: 1, AM: 1 };
    S.amendReqs = [];
    ERP.seedSite(S);
    ERP.seedHistory(S);
    ERP.seedBills(S);
    ERP.seedStore(S);
    ERP.seedBuying(S);
    return S;
  };
  /* The site store keeper is a login of its own: he receives at the site, issues to the people working there
     and takes back what they return. Issued material is recorded against the person, so anyone can see who
     holds what. The sample's issued quantities are split across a few workers per site. */
  /* The material that reached the live sites before the documents above was carried as bare totals.
     Turn it into the papers it would have come on — three earlier PRNs per site, each delivered in full on
     a challan from the central store and received by the site's store keeper — so every register, the
     stock ledger and the consumption figures add up from documents alone. */
  /* Every claim that was sent carries a photo of its bill. The sample ones are drawn: a paper slip with the
     shop, the bill number, the date and the amount, as a phone photo of it would show. */
  ERP.billSvg = function (e) {
    var x = function (s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var shop = e.paidTo || ({ Labour: 'Labour contractor', Transport: 'Transport', 'Food and water': 'Sri Sai Canteen', Hardware: 'Balaji Hardware', 'Tools hire': 'Hire services' }[e.cat] || 'Local supplier');
    var amt = 'Rs ' + Number(e.amt).toLocaleString('en-IN') + '.00', lines = String(e.desc || '').match(/.{1,30}(\s|$)/g) || [''];
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="480" viewBox="0 0 360 480"><rect width="360" height="480" fill="#8d8a84"/>'
      + '<g transform="rotate(-2 180 240)"><rect x="46" y="28" width="268" height="424" fill="#fbfaf6" stroke="#d8d4ca"/>'
      + (function () { var parts = shop.split(/\s+[—-]\s+/), a = parts[0], b = parts.slice(1).join(' '); if (!b && a.length > 20) { b = a.slice(20); a = a.slice(0, 20); }
        return '<text x="180" y="' + (b ? 62 : 70) + '" font-family="Courier New,monospace" font-size="16" font-weight="700" text-anchor="middle" fill="#222">' + x(a.slice(0, 22).toUpperCase()) + '</text>' + (b ? '<text x="180" y="80" font-family="Courier New,monospace" font-size="13" font-weight="700" text-anchor="middle" fill="#222">' + x(b.slice(0, 26)) + '</text>' : ''); })()
      + '<text x="180" y="94" font-family="Courier New,monospace" font-size="10.5" text-anchor="middle" fill="#555">Hyderabad · GSTIN 36AAxxxx1Z5</text>'
      + '<line x1="66" y1="104" x2="294" y2="104" stroke="#999" stroke-dasharray="4 3"/>'
      + '<text x="66" y="126" font-family="Courier New,monospace" font-size="12" fill="#333">Bill no: ' + x(e.billNo || ('B-' + e.id.slice(-3))) + '</text>'
      + '<text x="66" y="144" font-family="Courier New,monospace" font-size="12" fill="#333">Date: ' + x(e.date) + '</text>'
      + lines.slice(0, 4).map(function (l, i) { return '<text x="66" y="' + (180 + i * 18) + '" font-family="Courier New,monospace" font-size="12" fill="#222">' + x(l.trim()) + '</text>'; }).join('')
      + '<line x1="66" y1="290" x2="294" y2="290" stroke="#999" stroke-dasharray="4 3"/>'
      + '<text x="66" y="318" font-family="Courier New,monospace" font-size="14" font-weight="700" fill="#222">TOTAL</text><text x="294" y="318" font-family="Courier New,monospace" font-size="14" font-weight="700" text-anchor="end" fill="#222">' + x(amt) + '</text>'
      + '<text x="180" y="380" font-family="Courier New,monospace" font-size="11" text-anchor="middle" fill="#666">Thank you · Paid in cash</text>'
      + '<circle cx="240" cy="410" r="24" fill="none" stroke="#3b5ba5" stroke-width="2" opacity=".55"/><text x="240" y="414" font-family="Arial" font-size="9" text-anchor="middle" fill="#3b5ba5" opacity=".7">PAID</text></g></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };
  /* A photo of a damaged item, as the store keeper's phone would take it (drawn for the sample). */
  ERP.damageSvg = function (label) {
    var x = function (s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect width="400" height="300" fill="#6f6a62"/><rect x="0" y="210" width="400" height="90" fill="#5b5750"/>'
      + '<g transform="rotate(-6 200 150)"><rect x="95" y="70" width="210" height="150" rx="6" fill="#c9a46a" stroke="#8a6b3c" stroke-width="3"/><rect x="95" y="70" width="210" height="34" fill="#b8925a"/>'
      + '<path d="M150 104 L176 140 L160 160 L190 200" fill="none" stroke="#3b2a14" stroke-width="5" stroke-linejoin="round"/><path d="M240 104 L226 128 L250 150" fill="none" stroke="#3b2a14" stroke-width="4"/>'
      + '<text x="200" y="185" font-family="Arial" font-size="15" font-weight="700" text-anchor="middle" fill="#3b2a14">' + x(label).slice(0, 24) + '</text></g>'
      + '<rect x="12" y="12" width="128" height="26" rx="13" fill="#b42318"/><text x="76" y="30" font-family="Arial" font-size="13" font-weight="700" text-anchor="middle" fill="#fff">DAMAGED</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };
  /* The central store's own books: the stock it opened with, the earlier supplier orders that filled it, a
     stock audit that found a shortage, and a damaged item waiting for Procurement — so the store's ledger,
     GRN book and damage and missing reports all add up from documents. */
  /* the store asks Procurement for stock: one request still to decide, one already in the cart */
  ERP.seedBuying = function (S) {
    S.sreqs = S.sreqs || []; if (!S.seq.SR) S.seq.SR = 3;
    if (S.sreqs.some(function (q) { return q.id === 'SR/0001'; })) return;
    var day = function (n) { return ERP.addDays(ERP.TODAY, n); };
    S.sreqs.push(
      { id: 'SR/0002', store: 'STORE', by: 'imran', date: day(-1), need: day(9), forWhom: 'Buffer stock · lugs and glands for the November jobs', note: 'We ran out twice last month.', status: 'open',
        lines: [{ item: 'CG-25', qty: 150, cart: 150, ord: 0, rcv: 0, declined: 0 }, { item: 'CL-25', qty: 200, cart: 200, ord: 0, rcv: 0, declined: 0 }] },
      { id: 'SR/0001', store: 'STORE', by: 'imran', date: day(-3), need: day(7), forWhom: 'Monsoon stock for Kokapet and Madhupur · asked by Meera Iyer', note: 'Conduit and saddles run short every rainy season.', status: 'open',
        lines: [{ item: 'CT-PVC-25', qty: 300, cart: 0, ord: 0, rcv: 0, declined: 0 }, { item: 'SD-25', qty: 400, cart: 0, ord: 0, rcv: 0, declined: 0 }] });
  };
  ERP.seedStore = function (S) {
    S.dmgs = S.dmgs || []; S.audits = S.audits || [];
    if (!S.seq.DM) S.seq.DM = 1; if (!S.seq.AUD) S.seq.AUD = 1;
    var have = function (id) { return S.dmgs.some(function (d) { return d.id === id; }); };
    if (!have('DM/0001') && S.store.on['CB-2C-6'] != null) {
      S.audits.push({ id: 'AUD/0001', store: 'STORE', date: '2026-10-10', by: 'imran', status: 'done', lines: Object.keys(S.store.on).filter(function (it) { return S.store.on[it] > 0; }).slice(0, 6).map(function (it) { return { item: it, system: S.store.on[it] + (it === 'CB-2C-6' ? 20 : 0), counted: S.store.on[it], damaged: 0, missing: it === 'CB-2C-6' ? 20 : 0, extra: 0, photos: [], note: '' }; }), dm: 'DM/0001' });
      S.dmgs.push({ id: 'DM/0001', store: 'STORE', source: 'audit', ref: 'AUD/0001', date: '2026-10-10', by: 'imran', status: 'approved', decidedBy: 'deepak', decidedAt: '2026-10-12', note: 'Approved the write-off.',
        lines: [{ item: 'CB-2C-6', kind: 'missing', qty: 20, photos: [], note: 'Half coil not on the rack' }], checkedBy: 'prakash', checkedAt: '2026-10-11', chain: { levels: 2, level: 2, status: 'approved', since: '2026-10-11', signed: [{ by: 'prakash', at: '2026-10-11', lv: 1 }, { by: 'deepak', at: '2026-10-12', lv: 2 }], events: [{ at: '2026-10-10', by: 'imran', act: 'Sent for approval' }, { at: '2026-10-11', by: 'prakash', act: 'Checked by Procurement', note: 'Checked the racks, the coil is not there. Reordered with the next cable order.' }, { at: '2026-10-12', by: 'deepak', act: 'Approved by Management', note: 'Write-off approved.' }] } });
      S.moves.push({ date: '2026-10-12', doc: 'DM/0001', place: 'STORE', dir: 'loss', kind: 'missing', item: 'CB-2C-6', qty: 20, by: 'deepak', note: 'missing · stock audit AUD/0001' });
      S.dmgs.push({ id: 'DM/0002', store: 'STORE', source: 'direct', ref: '', date: '2026-10-24', by: 'imran', status: 'pending',
        lines: [{ item: 'DB-8W', kind: 'damaged', qty: 1, photos: [{ name: 'DB-8W damaged', type: 'image/svg+xml', src: ERP.damageSvg('8 WAY TPN DB'), at: '2026-10-24' }], note: 'Door hinge broken when the carton fell off the rack' }], chain: { levels: 2, level: 1, status: 'pending', since: '2026-10-24', signed: [], events: [{ at: '2026-10-24', by: 'imran', act: 'Sent for approval' }] } });
      S.seq.DM = 3; S.seq.AUD = 2;
    }
    /* opening stock and the earlier orders, sized so the store never went below zero */
    if (!S.moves.some(function (m) { return m.place === 'STORE' && m.doc === 'OPENING'; })) {
      var need = {};
      Object.keys(S.store.on).forEach(function (it) { var net = 0; S.moves.forEach(function (m) { if (m.place !== 'STORE' || m.item !== it) return; net += m.dir === 'in' || m.dir === 'found' ? m.qty : -m.qty; }); var v = Math.round(S.store.on[it] - net); if (v > 0) need[it] = v; });
      var its = Object.keys(need);
      if (its.length) {
        its.forEach(function (it) { S.moves.push({ date: '2026-06-01', doc: 'OPENING', place: 'STORE', dir: 'in', item: it, qty: Math.round(need[it] * 0.35), by: 'imran', note: 'opening stock when the store was set up' }); });
        var supOf = function (it) { return /^CB-/.test(it) ? 'SBC' : /^(MCB|DB)-/.test(it) ? 'HSG' : 'DEC'; };
        var waves = [['2026-07-02', '2026-07-10', 0.30], ['2026-07-27', '2026-08-04', 0.20], ['2026-08-18', '2026-08-26', 1]], po = 11, grn = 91, left = {};
        its.forEach(function (it) { left[it] = need[it] - Math.round(need[it] * 0.35); });
        var done = {}; its.forEach(function (it) { done[it] = 0; });
        waves.forEach(function (w, k) {
          ['SBC', 'HSG', 'DEC'].forEach(function (sup) {
            var lines = its.filter(function (it) { return supOf(it) === sup; }).map(function (it) { var q = k === waves.length - 1 ? left[it] - done[it] : Math.round(need[it] * w[2]); done[it] += q; return { item: it, qty: q }; }).filter(function (l) { return l.qty > 0; });
            if (!lines.length) return;
            var id = 'PO/' + ('000' + po++).slice(-4), g = 'GRN/' + ('000' + grn++).slice(-4), items = {}; lines.forEach(function (l) { items[l.item] = l.qty; });
            S.pos.push({ id: id, sup: sup, date: w[0], expected: ERP.addDays(w[0], 10), status: 'approved', cmp: '', by: 'prakash', notes: 'Store stock', lines: lines.map(function (l) { return { item: l.item, qty: l.qty, rate: ERP.ITEMS[l.item].rate, gst: 18 }; }),
              locs: [{ place: 'STORE', items: items, rcv: Object.assign({}, items), alloc: [] }], rcpts: [{ doc: g, date: w[1], place: 'STORE', items: Object.assign({}, items), by: 'imran', supplierDc: sup + '/' + (4100 + po) }],
              chain: { levels: 2, level: 2, status: 'approved', since: w[0], signed: [{ by: 'anil', at: w[0], lv: 1 }, { by: 'deepak', at: ERP.addDays(w[0], 1), lv: 2 }], events: [] } });
            lines.forEach(function (l) { S.moves.push({ date: w[1], doc: g, place: 'STORE', dir: 'in', item: l.item, qty: l.qty, by: 'imran', note: 'from ' + ERP.SUPPLIERS[sup].name + ' · ' + id }); });
          });
        });
      }
      S.moves = S.moves.map(function (m, i) { return { m: m, i: i }; }).sort(function (a, b) { return a.m.date < b.m.date ? -1 : a.m.date > b.m.date ? 1 : a.i - b.i; }).map(function (o) { return o.m; });
    }
  };
  ERP.seedBills = function (S) {
    (S.expenses || []).forEach(function (e) { if (e.photos && e.photos.length) return; e.photos = e.status === 'draft' ? [] : [{ name: 'Bill ' + e.id.replace('/', '-'), type: 'image/svg+xml', src: ERP.billSvg(e), at: e.submitted || e.date }]; });
  };
  ERP.seedHistory = function (S) {
    var plan = [['2026-07-14', '2026-07-21', '2026-07-22', 0.45], ['2026-08-04', '2026-08-11', '2026-08-12', 0.35], ['2026-08-25', '2026-09-01', '2026-09-02', 1]];
    var prnNo = 5, dcNo = 101, veh = ['TS09 UB 4471', 'TS07 EK 2290', 'TS08 HK 3020'], drv = ['Yadagiri', 'Mallesh', 'Srisailam'];
    ['KOK', 'MDP', 'GCB'].forEach(function (p) {
      var x = S.projects[p]; if (!x || !S.hist[p]) return;
      var miss = {};
      Object.keys(S.siteStock[p]).forEach(function (it) { var inm = 0; S.moves.forEach(function (m) { if (m.place === p && m.item === it && m.dir === 'in') inm += m.qty; }); var v = Math.round(S.siteStock[p][it].rx - inm); if (v > 0) miss[it] = v; });
      var items = Object.keys(miss); if (!items.length) return;
      var left = {}; items.forEach(function (it) { left[it] = miss[it]; });
      var by = x.head || x.team[0] || x.pm, keeper = x.keeper || by;
      plan.forEach(function (pl, k) {
        var id = 'PRN/' + ('000' + prnNo++).slice(-4), dc = 'DC/' + ('000' + dcNo++).slice(-4);
        var lines = items.map(function (it) { var q = k === plan.length - 1 ? left[it] : Math.round(miss[it] * pl[3]); left[it] -= q; return { item: it, qty: q }; }).filter(function (l) { return l.qty > 0; });
        var lv = x.pm && x.pm !== by ? 1 : 2, gm = x.gm, mg = gm === 'anil' ? 'deepak' : 'anil';
        var signed = lv === 1 ? [{ by: x.pm, at: pl[0], lv: 1 }] : [{ by: gm, at: pl[0], lv: 1 }, { by: mg, at: ERP.addDays(pl[0], 1), lv: 2 }];
        S.prns.push({ id: id, project: p, by: by, raised: pl[0], need: ERP.addDays(pl[0], 10), status: 'approved', lines: lines.map(function (l) { return { item: l.item, qty: l.qty, remark: '', store: l.qty, cart: 0, ord: 0, xfer: 0, sent: l.qty, dlv: l.qty }; }),
          chain: { levels: lv, level: lv, status: 'approved', since: pl[0], signed: signed, events: [{ at: pl[0], by: by, act: 'Sent for approval' }].concat(signed.map(function (s2) { return { at: s2.at, by: s2.by, act: 'Approved' }; })) } });
        S.challans.push({ id: dc, from: 'STORE', to: p, date: pl[1], vehicle: veh[k], driver: drv[k], status: 'done', by: 'imran', signedBy: keeper, signedAt: pl[2],
          lines: lines.map(function (l, i) { return { item: l.item, qty: l.qty, rcv: l.qty, prn: id, idx: i }; }), acks: [{ at: pl[2], by: keeper, note: '', lines: lines.map(function (l, i) { return { i: i, qty: l.qty }; }) }] });
        lines.forEach(function (l) {
          S.moves.push({ date: pl[1], doc: dc, place: 'STORE', dir: 'out', item: l.item, qty: l.qty, note: 'to ' + x.name + ' · ' + id });
          S.moves.push({ date: pl[2], doc: dc, place: p, dir: 'in', item: l.item, qty: l.qty, by: keeper, note: 'from the central store · ' + id });
          if (S.hist[p][l.item]) S.hist[p][l.item].ind = Math.max(0, S.hist[p][l.item].ind - l.qty);
        });
      });
    });
    S.moves = S.moves.map(function (m, i) { return { m: m, i: i }; }).sort(function (a, b) { return a.m.date < b.m.date ? -1 : a.m.date > b.m.date ? 1 : a.i - b.i; }).map(function (o) { return o.m; });
  };
  ERP.seedSite = function (S) {
    S.users.sunil = S.users.sunil || { id: 'sunil', name: 'Sunil Yadav', role: 'KEEPER', email: 'sitestore1@ajpower.test', active: true };
    S.users.naveen = S.users.naveen || { id: 'naveen', name: 'Naveen Gowda', role: 'KEEPER', email: 'sitestore2@ajpower.test', active: true };
    var K = { KOK: 'sunil', MDP: 'naveen', GCB: 'naveen' };
    Object.keys(K).forEach(function (p) { var x = S.projects[p]; if (!x) return; var old = x.keeper; x.keeper = K[p]; x.team = x.team.filter(function (u) { return u !== K[p]; }); if (old && old !== K[p] && x.team.indexOf(old) < 0 && S.users[old] && S.users[old].role === 'SITE') x.team.push(old); });
    if (S.projects.MDP && !S.projects.MDP.head) S.projects.MDP.head = 'vikram';
    var W = { KOK: ['Mahesh (electrician)', 'Srinivas (electrician)', 'Raju (helper)', 'Kiran (helper)'], MDP: ['Venkat (electrician)', 'Ramesh (electrician)', 'Babu (helper)'], GCB: ['Srinu (electrician)', 'Anand (electrician)', 'Yusuf (helper)'] };
    /* every few days each worker draws what their part of the work needs; now and then someone brings back
       what was left over. The net of it all is what the site has used. */
    var DATES = ['2026-09-05', '2026-09-10', '2026-09-15', '2026-09-21', '2026-09-26', '2026-10-01', '2026-10-07', '2026-10-12', '2026-10-17', '2026-10-22'];
    var RDATES = ['2026-09-30', '2026-10-14', '2026-10-23'], NOTES = ['DB room, ground floor', 'Riser, block A', 'Lighting circuits, floor 2', 'Earthing pits', 'Cable tray run, basement', 'Floor 3 wiring', 'Panel room', ''];
    S.issues = []; S.seq.ISS = S.seq.ISS || 180; var iss = 180, ret = 30;
    S.moves = S.moves.filter(function (m) { return m.dir !== 'issue' && m.dir !== 'return'; });
    Object.keys(W).forEach(function (p) {
      if (!S.siteStock[p]) return;
      var ws = W[p], n = ws.length, items = Object.keys(S.siteStock[p]).filter(function (it) { return S.siteStock[p][it].iss > 0; });
      var slots = {}, backs = [];
      items.forEach(function (it, i) {
        var hands = [i % n, (i + 1) % n], ds = DATES.map(function (_, d) { return d; }).filter(function (d) { return (d + i) % 2 === 0; }), list = [];
        ds.forEach(function (d) { hands.forEach(function (k) { list.push([d, k]); }); });
        var tot = S.siteStock[p][it].iss, left = tot;
        list.forEach(function (sl, j) { var q = j === list.length - 1 ? left : Math.round(tot / list.length); q = Math.min(q, left); left -= q; if (q <= 0) return; var key = sl[0] + '|' + sl[1]; (slots[key] = slots[key] || {})[it] = q; });
      });
      // three take-backs a site: a little of one item, from someone who had drawn it earlier
      RDATES.forEach(function (rd, r) { var it = items[(r * 3) % items.length], k = (r + (r * 3) % n) % n; if (!it) return;
        var first = DATES.map(function (_, d) { return d; }).filter(function (d) { return DATES[d] < rd && slots[d + '|' + k] && slots[d + '|' + k][it]; })[0]; if (first == null) return;
        var q = Math.max(1, Math.round(slots[first + '|' + k][it] * 0.08)); slots[first + '|' + k][it] += q; backs.push({ date: rd, w: ws[k], it: it, q: q }); });
      DATES.forEach(function (dt, d) { ws.forEach(function (w, k) {
        var o = slots[d + '|' + k]; if (!o) return; var lines = Object.keys(o).map(function (it) { return { item: it, qty: o[it] }; }); if (!lines.length) return;
        var doc = { id: 'ISS/' + String(iss++).padStart(4, '0'), kind: 'issue', project: p, date: dt, person: w, lines: lines, by: S.projects[p].keeper, note: NOTES[(d + k) % NOTES.length] };
        S.issues.push(doc); lines.forEach(function (l) { S.moves.push({ date: dt, doc: doc.id, place: p, dir: 'issue', item: l.item, qty: l.qty, by: doc.by, note: 'issued to ' + w }); });
      }); });
      backs.forEach(function (b) { var rd = { id: 'RET/' + String(ret++).padStart(4, '0'), kind: 'return', project: p, date: b.date, person: b.w, lines: [{ item: b.it, qty: b.q }], by: S.projects[p].keeper, note: 'Left over after the work was finished' }; S.issues.push(rd); S.moves.push({ date: rd.date, doc: rd.id, place: p, dir: 'return', item: b.it, qty: b.q, by: rd.by, note: 'taken back from ' + b.w }); });
    });
    S.moves.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    S.seq.ISS = Math.max(S.seq.ISS || 0, iss); S.seq.RET = Math.max(S.seq.RET || 0, ret);
    return S;
  };

  ERP.ACCESS_ROWS = [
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
    ['Logins', null],
    ['Users and access', { MGMT: 'do' }]
  ];
})(typeof window !== 'undefined' ? window : globalThis);
