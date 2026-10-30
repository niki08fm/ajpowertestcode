/**
 * Report center preferences, per person in this browser, as in the
 * prototype: pinned reports, recently opened, and saved versions (a
 * report's filters, search, sort, grouping and columns under a name).
 * The numbers stay live: a saved version opens on today's data.
 */
export const pref = {
  get(k, uid) {
    try { const v = JSON.parse(localStorage.getItem(`ajp.rep.${k}.${uid}`) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  },
  set(k, uid, v) {
    try { localStorage.setItem(`ajp.rep.${k}.${uid}`, JSON.stringify(v)); } catch { /* storage blocked */ }
  },
};

export const AREA_IC = {
  Position: 'chart', 'Cost and margin': 'wallet', Procurement: 'cart', Material: 'list', Billing: 'receipt',
  PRNs: 'clip', Deliveries: 'truck', 'Challans and GRNs': 'truck', Stock: 'cube', Store: 'store',
};
