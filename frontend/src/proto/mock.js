/**
 * The prototype's API: no server, only answers recorded from the real one
 * (frontend/proto/record.mjs writes them to public/proto/). Every screen
 * of main runs on them as it is, so a change to a screen can be tried here
 * and seen with real-looking data.
 *
 * On this branch the prototype is on by default. To run the same screens
 * against the real API: VITE_PROTO=0 npm run dev
 *
 *   GET      the answer recorded for this login and this address; else
 *            another login's; else the nearest address of the same kind
 *   writes   succeed and change nothing (a note says so)
 *   sign in  any recorded login, any password
 */
import './proto.css';

export const PROTO = (import.meta.env.VITE_PROTO ?? '1') !== '0';
if (PROTO && typeof document !== 'undefined') document.body.classList.add('proto');

const ROOT = `${import.meta.env.BASE_URL || '/'}proto/`;
let index = null;
const bodies = new Map();
const load = async () => {
  if (!index) index = fetch(`${ROOT}index.json`).then((r) => { if (!r.ok) throw new Error('The prototype data is missing'); return r.json(); });
  return index;
};
const bodyOf = (h) => {
  if (!bodies.has(h)) bodies.set(h, fetch(`${ROOT}b/${h}.json`).then((r) => r.json()));
  return bodies.get(h);
};

export class ProtoError extends Error {
  constructor(status, body) { super(body?.error?.message || 'Not in the prototype'); this.status = status; this.body = body; }
}
const miss = (path) => new ProtoError(404, { error: { code: 'NOT_RECORDED', message: `The prototype has no data for this (${path.split('?')[0]}). Record it again to add it.` } });

/** Which login is signed in: the prototype's token is "proto:<email>". */
const whoOf = (token) => (token && token.startsWith('proto:') ? token.slice(6) : null);

/** How alike two queries are: the keys they share with the same value count most. */
const alike = (a, b) => {
  const x = new URLSearchParams(a); const y = new URLSearchParams(b);
  let n = 0;
  for (const [k, v] of x) { if (y.has(k)) n += y.get(k) === v ? 3 : 1; }
  return n - Math.abs([...x.keys()].length - [...y.keys()].length) * 0.1;
};

async function find(path, who) {
  const ix = await load();
  const [p, q = ''] = path.split('?');
  const own = ix.answers[who] || {};
  const all = [own, ...Object.entries(ix.answers).filter(([k]) => k !== who).map(([, v]) => v)];
  for (const a of all) if (a[path]) return a[path];
  // the same address with other filters (another site, another date)
  let best = null; let score = -Infinity;
  for (const a of all) {
    for (const [k, v] of Object.entries(a)) {
      const [kp, kq = ''] = k.split('?');
      if (kp !== p) continue;
      const s = alike(q, kq) + (a === own ? 0.5 : 0);
      if (s > score) { score = s; best = v; }
    }
    if (best && a === own) break;
  }
  return best;
}

let noted = 0;
function note(text) {
  if (typeof document === 'undefined') return;
  const el = document.createElement('div');
  el.className = 'proto-note';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/** The prototype's answer to one request, or a ProtoError. */
export async function protoRequest(path, { method = 'GET', body, token }) {
  if (method === 'POST' && path.startsWith('/auth/login')) {
    const ix = await load();
    const email = String(body?.email || '').trim().toLowerCase();
    const h = ix.logins[email];
    if (!h) throw new ProtoError(401, { error: { code: 'BAD_LOGIN', message: 'Wrong email or password' } });
    const r = await bodyOf(h);
    return { ...r, token: `proto:${email}` };
  }
  if (method !== 'GET') {
    if (path.startsWith('/auth/')) return { ok: true };
    if (noted++ % 3 === 0) note('Prototype: this works as it would, but nothing is saved.');
    return { ok: true, id: 1, docNo: 'PROTO/0001', lines: [], rows: [], items: [] };
  }
  const hit = await find(path, whoOf(token));
  if (!hit) throw miss(path);
  const [status, h] = hit;
  const data = await bodyOf(h);
  if (status >= 400) throw new ProtoError(status, data);
  return structuredClone(data);
}

/** The demo logins, for the sign-in screen. */
export async function protoLogins() {
  const ix = await load();
  return { recorded: ix.recorded, emails: Object.keys(ix.logins) };
}
