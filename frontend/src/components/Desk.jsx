import { useContext, useState } from 'react';
import { Modal } from './ui';
import { Icon } from './icons';
import { RoCtx } from './proto';

/**
 * A Home made of parts, as in the redesign: each login starts with a
 * short standard set; Customize adds the optional parts or hides any of
 * them. The choice is kept per person in this browser (it is a viewing
 * preference, not data) and "Back to the standard desk" forgets it.
 *
 * parts: [{ key, title, half, extra, render: () => node }]
 *   half   sits beside the next half part on a wide screen
 *   grow   how much of that row a half part takes (2 = twice its neighbour)
 *   extra  not on the standard home; can be added
 */
const KEY = (uid, home) => `ajp.home.v1.${home}.${uid}`;
const load = (uid, home) => {
  try { const v = JSON.parse(localStorage.getItem(KEY(uid, home)) || 'null'); return Array.isArray(v) ? v : null; } catch { return null; }
};
const save = (uid, home, v) => {
  try { if (v) localStorage.setItem(KEY(uid, home), JSON.stringify(v)); else localStorage.removeItem(KEY(uid, home)); } catch { /* private window: keep it for this visit */ }
};

export function CustomizeButton({ onClick }) {
  return (
    <button type="button" className="btn" onClick={onClick}>
      <Icon name="gear" size={15} />Customize
    </button>
  );
}

export default function Desk({ uid, home, parts, customizing, onDone }) {
  const standard = parts.filter((p) => !p.extra).map((p) => p.key);
  const [chosen, setChosen] = useState(() => load(uid, home));
  const shown = chosen || standard;
  const set = (v) => { setChosen(v); save(uid, home, v); };
  const flip = (key, on) => set(on
    ? shown.filter((k) => k !== key)
    : parts.map((p) => p.key).filter((k) => k === key || shown.includes(k)));
  const ro = useContext(RoCtx);
  // read-only, as Management sees a department's desk: every part but the signatures
  const visible = ro ? parts.filter((p) => p.key !== 'mine') : parts.filter((p) => shown.includes(p.key));

  const pick = (p) => {
    const on = shown.includes(p.key);
    return (
      <label key={p.key} className={`check ${on ? 'on' : ''}`}>
        <input type="checkbox" checked={on} onChange={() => flip(p.key, on)} />
        <span>{p.title}</span>
      </label>
    );
  };

  return (
    <>
      <div className="row" style={{ gap: '20px' }}>
        {visible.map((p) => (
          <div key={p.key} className={`dk-p${p.half ? ' half' : ''}${p.third ? ' third' : ''}`} style={{ flex: p.third ? '1 1 300px' : p.half ? `${p.grow || 1} 1 420px` : '1 1 100%', minWidth: 0 }}>{p.render()}</div>
        ))}
        {!visible.length && <div className="empty" style={{ flex: '1 1 100%' }}>Nothing is on your desk. Use Customize to add parts.</div>}
      </div>
      {customizing && !ro && (
        <Modal title="Customize My desk"
          sub="Your desk starts short on purpose. Add a part when you want it every day; everything here also has its own page."
          onClose={onDone}
          footer={<>
            <button type="button" className="btn" onClick={() => set(null)}>Back to the standard desk</button>
            <span className="sp" />
            <button type="button" className="btn pri" onClick={onDone}>Done</button>
          </>}>
          <span className="lbl">On the standard desk</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>{parts.filter((p) => !p.extra).map(pick)}</div>
          {parts.some((p) => p.extra) && <>
            <span className="lbl">Can be added</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>{parts.filter((p) => p.extra).map(pick)}</div>
          </>}
        </Modal>
      )}
    </>
  );
}
