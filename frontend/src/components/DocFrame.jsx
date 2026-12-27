import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';
import '../docframe.css';

/**
 * A document over the whole window (Planning prototype, 27 Dec 2026): a slim
 * head with Back, the code and its state, a few icon actions; the details
 * behind the info icon; one table that scrolls under a fixed head; a footer
 * with the main action. No menu or top bar while it is open.
 *
 * back: what Back and Esc do. info: the details, shown on a click.
 * progress: 0 to 100, a thin bar under the head. banner: a note or steps.
 */
export default function DocFrame({ back, backLabel = 'Back', code, tags, sub, actions, info, banner, progress, foot, children, className = '' }) {
  const [showInfo, setShowInfo] = useState(false);
  const goBack = useRef(back); goBack.current = back;
  useEffect(() => {
    document.body.classList.add('docmode');
    const key = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('.scrim, .dl-menu, .fb-pop')) return;
      if (e.target?.closest?.('input, textarea, select')) return;
      goBack.current?.();
    };
    window.addEventListener('keydown', key);
    return () => { document.body.classList.remove('docmode'); window.removeEventListener('keydown', key); };
  }, []);
  return createPortal(
    <div className={`docf ${className}`} role="document">
      <header className="df-h">
        <button type="button" className="df-back" onClick={() => back?.()} title={`Back to ${backLabel}`}><Icon name="arrowLeft" size={16} /><span>{backLabel}</span></button>
        <span className="df-sep" />
        <div className="df-t">
          <div className="df-t1"><b>{code}</b>{tags}</div>
          {sub ? <small>{sub}</small> : null}
        </div>
        <span className="sp" />
        <div className="df-r">
          {actions}
          {info ? <button type="button" className={`df-ib${showInfo ? ' on' : ''}`} aria-pressed={showInfo} aria-label="Details" title="Details" onClick={() => setShowInfo(!showInfo)}><Icon name="info" size={17} /></button> : null}
        </div>
      </header>
      {progress != null ? <div className="df-prog" title={`${progress}% prepared`}><i style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} /></div> : <div className="df-prog none" />}
      {showInfo && info ? <div className="df-info">{info}</div> : null}
      {banner ? <div className="df-ban">{banner}</div> : null}
      <div className="df-s">{children}</div>
      {foot ? <footer className="df-f">{foot}</footer> : null}
    </div>,
    document.body,
  );
}

/** A search box for the head: filters the document's lines as you type. */
export const DocFind = ({ value, onChange, placeholder = 'Find a line or item' }) => (
  <label className="df-find"><Icon name="search" size={15} />
    <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label="Find" autoComplete="off" />
    {value ? <button type="button" aria-label="Clear" onClick={() => onChange('')}><Icon name="x" size={13} /></button> : null}
  </label>
);

/** An icon button for the head. */
export const DocIcon = ({ icon, label, on, onClick }) => (
  <button type="button" className={`df-ib${on ? ' on' : ''}`} aria-label={label} title={label} aria-pressed={on == null ? undefined : !!on} onClick={onClick}><Icon name={icon} size={17} /></button>
);

/** Two steps, as in an amendment with new lines: the changes, then their items. */
export const DocSteps = ({ step, labels, onStep }) => (
  <div className="df-steps">
    {labels.map((l, i) => (
      <span key={l} className="df-stp">
        {i ? <i /> : null}
        <button type="button" className={step === i + 1 ? 'on' : step > i + 1 ? 'dn' : ''} disabled={!onStep || i + 1 > step} onClick={() => onStep?.(i + 1)}>
          <span>{step > i + 1 ? <Icon name="check" size={12} /> : i + 1}</span>{l}
        </button>
      </span>
    ))}
  </div>
);

/** Matches a search: every word in the text. */
export const findMatch = (q, ...hay) => {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const h = hay.join(' ').toLowerCase();
  return words.every((w) => h.includes(w));
};
