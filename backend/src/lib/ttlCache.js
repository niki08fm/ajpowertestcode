'use strict';
/**
 * A tiny in-memory cache for things every request asks and almost
 * nothing changes: who a session belongs to, which sites a person sees.
 *
 * The database is a network away, so each of those lookups costs a
 * round trip on every call. Entries live seconds, not minutes, and any
 * write anywhere empties the lot (see clearOnWrite), so a sign-out, a
 * deactivation or a change of site team is felt on the very next call.
 */
const caches = new Set();

function ttlCache(ms) {
  const m = new Map();
  caches.add(m);
  return {
    get(k) {
      const e = m.get(k);
      if (!e) return undefined;
      if (e.until < Date.now()) { m.delete(k); return undefined; }
      return e.v;
    },
    set(k, v) {
      if (m.size > 500) m.clear();
      m.set(k, { v, until: Date.now() + ms });
      return v;
    },
  };
}

/** Express middleware: a write by anybody forgets everything cached. */
function clearOnWrite(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    const forget = () => { for (const m of caches) m.clear(); };
    forget();
    // and again once the write has landed: this very request may have
    // cached the state it was about to change (a sign-out reads the
    // session it then deletes)
    res.on('finish', forget);
  }
  next();
}

module.exports = { ttlCache, clearOnWrite };
