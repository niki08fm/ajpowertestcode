import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { canWrite } from '../api';
import { describe } from '../pages/planning/board';

/**
 * Search or jump to (Ctrl K).
 *
 * Actions first (New site, Add a client), then the login's own
 * screens, then sites and BOQs by name, code or client. Enter opens
 * the highlighted one — the first, unless the arrows moved it — and
 * Escape closes. Words match in any order, so "kok boq" finds the
 * Kokapet BOQ.
 */
export default function CommandBar({ onClose, sections, sites, boqs }) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [cur, setCur] = useState(0);
  const input = useRef(null);
  useEffect(() => { input.current?.focus(); }, []);

  const groups = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (s) => words.every((w) => s.toLowerCase().includes(w));
    const hasPlan = sections.some((s) => s.id === 'plan');

    const acts = [
      hasPlan && canWrite('/sites') && { label: 'New site', sub: 'Create a site and load its work order', hint: 'action', to: '/sites/new' },
      hasPlan && canWrite('/masters/clients') && { label: 'Add a client', sub: 'One client belongs to one branch', hint: 'action', to: '/clients', state: { add: true } },
    ].filter(Boolean).filter((a) => hit(`${a.label} ${a.sub}`));

    const screens = sections.flatMap((s) => s.screens.filter((x) => !x.hidden)
      .map((x) => ({ label: `Go to ${x.label}`, sub: s.label, hint: 'screen', to: x.to, state: { dept: s.id } })))
      .filter((x, i, all) => all.findIndex((y) => y.to === x.to) === i)
      .filter((x) => words.length && hit(`${x.label} ${x.sub}`))
      .slice(0, 6);

    const siteHits = hasPlan ? (sites || [])
      .filter((s) => hit(`${s.code} ${s.name} ${s.client?.name || ''}`))
      .slice(0, 6)
      .map((s) => ({
        label: s.name, sub: `${s.code} · ${s.client?.name || 'no client'} · ${describe(s).label}`,
        hint: s.branch.name, to: `/sites/${s.id}`,
      })) : [];

    const boqHits = hasPlan ? (boqs || [])
      .filter((b) => hit(`boq ${b.doc_no} ${b.site_name} ${b.state === 'AMENDMENT_DUE' ? 'amend' : ''}`))
      .slice(0, 5)
      .map((b) => ({
        label: b.doc_no, sub: `${b.site_name} · ${b.client_wo_no || b.wo_doc_no}`,
        hint: b.state === 'AMENDMENT_DUE' ? 'amend' : 'open',
        to: b.state === 'AMENDMENT_DUE' ? `/boq?amend=${b.id}` : `/boq?open=${b.id}`,
      })) : [];

    return [['Actions', acts], ['Screens', screens], ['Sites', siteHits], ['BOQs', boqHits]]
      .filter(([, items]) => items.length);
  }, [q, sections, sites, boqs]);

  const flat = groups.flatMap(([, items]) => items);
  useEffect(() => { setCur(0); }, [q]);
  const go = (x) => { onClose(); nav(x.to, x.state ? { state: x.state } : undefined); };

  let n = -1;
  return (
    <div className="cmdk-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="Search or jump to">
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Search sites, BOQs, clients, or type an action…" spellCheck={false}
          role="combobox" aria-expanded="true" aria-controls="cmdk-list"
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault(); onClose(); }
            if (e.key === 'ArrowDown') { e.preventDefault(); setCur((c) => Math.min(c + 1, flat.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setCur((c) => Math.max(c - 1, 0)); }
            if (e.key === 'Enter' && flat[cur]) { e.preventDefault(); go(flat[cur]); }
          }} />
        <div className="list" id="cmdk-list" role="listbox">
          {groups.map(([label, items]) => (
            <div key={label}>
              <div className="grp eyebrow" style={{ fontSize: 10 }}>{label}</div>
              {items.map((x) => {
                n += 1;
                const i = n;
                return (
                  <button key={`${label}-${x.to}-${x.label}`} type="button" role="option" aria-selected={i === cur}
                    className={`hit ${i === cur ? 'cur' : ''}`}
                    onMouseEnter={() => setCur(i)} onClick={() => go(x)}>
                    <span>{x.label}{x.sub && <small>{x.sub}</small>}</span>
                    <span className="hint">{x.hint}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {!groups.length && (
            <div className="none">Nothing matches. Try a site code like ST-0003, or “new site”.</div>
          )}
        </div>
        <div className="foot"><span>Enter opens the first</span><span>↑ ↓ to move</span><span>Esc closes</span></div>
      </div>
    </div>
  );
}
