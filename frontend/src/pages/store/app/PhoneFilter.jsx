import { useState } from 'react';
import { Icon } from '../../../components/icons';
import '../../../storeApp.css';

/*
 * Search with one Filter button beside it (19 Dec 2026). The filter opens
 * as a sheet from the foot of the screen; the one chosen shows as a tag
 * under the search, cleared with ✕.
 *   options: [{ k, label, n, tone }]   value / onChange: the chosen key ('all' is none)
 */
const Funnel = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V20l-4-2v-4.5z" /></svg>;

export default function PhoneFilter({ find, setFind, ph, options, value, onChange, title = 'Show' }) {
  const [open, setOpen] = useState(false);
  const on = options.find((o) => o.k === value && o.k !== 'all');
  return (
    <>
      <div className="sa-fbar">
        <label className="pk-search sa-search"><Icon name="search" size={16} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder={ph} aria-label={ph} />
          {find ? <button type="button" className="clr" aria-label="Clear search" onClick={() => setFind('')}><Icon name="x" size={14} /></button> : null}</label>
        <button type="button" className={`sa-fbtn${on ? ' on' : ''}`} aria-label="Filter" aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen(true)}><Funnel />{on ? <b>1</b> : null}</button>
      </div>
      {on ? (
        <div className="sa-active"><span className={`tag ${on.tone || ''}`}>{on.label}<b>{on.n}</b>
          <button type="button" aria-label={`Clear ${on.label}`} onClick={() => onChange('all')}><Icon name="x" size={13} /></button></span></div>
      ) : null}
      {open ? (
        <div className="sa-sheet-bg" role="presentation" onClick={() => setOpen(false)}>
          <section className="sa-sheet" role="dialog" aria-modal="true" aria-label="Filter" onClick={(e) => e.stopPropagation()}>
            <span className="grip" aria-hidden="true" />
            <header className="sh-hd"><span className="t"><b>{title}</b></span>
              <button type="button" className="x" aria-label="Close" onClick={() => setOpen(false)}><Icon name="x" size={18} /></button></header>
            <div className="sa-fopts" role="radiogroup" aria-label={title}>
              {options.map((o) => (
                <button key={o.k} type="button" role="radio" aria-checked={value === o.k ? 'true' : 'false'} className={`${value === o.k ? 'on' : ''} ${o.tone || ''}`}
                  onClick={() => { onChange(o.k); setOpen(false); }}>
                  <span className="dot" aria-hidden="true" />
                  <span className="l">{o.label}</span>
                  <b>{o.n}</b>
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
