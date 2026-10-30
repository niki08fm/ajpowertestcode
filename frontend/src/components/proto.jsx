/**
 * The prototype's building blocks (design/prototype/ui.js) as React
 * components, with the same markup and class names, so a screen built
 * from them looks exactly as it does in the prototype under proto.css.
 */
import { cloneElement, useState } from 'react';
import { Icon } from './icons';

export const Btn = ({ kind = '', icon, onClick, disabled, title, children, type = 'button' }) => (
  <button type={type} className={`btn ${kind}`} onClick={onClick} disabled={disabled} title={title}>
    {icon ? <Icon name={icon} size={15} /> : null}{children}
  </button>
);

export const Card = ({ title, sub, act, flush, foot, id, children }) => (
  <section className="card" id={id}>
    {(title || act) && (
      <div className="card-h">
        <div>{title ? <h3>{title}</h3> : null}{sub ? <p>{sub}</p> : null}</div>
        <span className="sp" />{act || null}
      </div>
    )}
    {flush ? children : <div className="card-b">{children}</div>}
    {foot ? <div className="card-f">{foot}</div> : null}
  </section>
);

export const Tiles = ({ items }) => (
  <div className="tiles">
    {items.map((t, i) => {
      const inner = [
        <span className="l" key="l">{t.label}</span>,
        <span className="v" key="v">{t.value}</span>,
        t.sub ? <span className="s" key="s">{t.sub}</span> : null,
      ];
      return t.go
        ? <button key={i} type="button" className={`tile ${t.tone || ''}`} onClick={t.go}>{inner}</button>
        : <div key={i} className={`tile ${t.tone || ''}`}>{inner}</div>;
    })}
  </div>
);

export const Banner = ({ tone = 'info', act, children }) => (
  <div className={`banner ${tone}`}><div>{children}</div>{act || null}</div>
);

export const Empty = ({ title, children }) => <div className="empty"><b>{title}</b>{children}</div>;

export const Chips = ({ label, items }) => (
  <div className="chips">
    {label ? <span className="muted" style={{ fontSize: '12.5px' }}>{label}</span> : null}
    {items.map((c, i) => (
      <button key={i} type="button" className="btn toggle" aria-pressed={c.on ? 'true' : 'false'} onClick={c.go}>
        {c.label}{c.n != null ? <> <span className="n">{c.n}</span></> : null}
      </button>
    ))}
  </div>
);

export const KV = ({ items }) => (
  <div className="kv">
    {items.filter(Boolean).map((x, i) => (
      <div key={i}><span className="lbl">{x[0]}</span><b>{x[1]}</b>{x[2] ? <small className="muted">{x[2]}</small> : null}</div>
    ))}
  </div>
);

export const Legend = ({ items }) => (
  <div className="legend">{items.map((l, i) => <span key={i}><i className={l[0]} />{l[1]}</span>)}</div>
);

let fid = 0;
/** A labelled field: label.field > span + control + small hint. */
export function Field({ label, hint, id, children }) {
  const [own] = useState(() => `f${++fid}`);
  const fieldId = id || own;
  return (
    <label className="field" htmlFor={fieldId}>
      <span>{label}</span>
      {cloneElement(children, { id: fieldId })}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}
export const Inp = ({ id, value, onChange, placeholder, num, type = 'text', label, min, max, w }) => (
  <input id={id} className={`inp ${num ? 'num' : ''}`} type={type} value={value == null ? '' : value} placeholder={placeholder}
    inputMode={num ? 'decimal' : undefined} aria-label={label} min={min} max={max} onChange={(e) => onChange(e.target.value)}
    style={w ? { width: w } : undefined} />
);
export const Area = ({ id, value, onChange, label }) => (
  <textarea id={id} className="inp" rows="3" value={value || ''} aria-label={label} onChange={(e) => onChange(e.target.value)} />
);
export const Sel = ({ id, value, onChange, options, blank, label, disabled }) => (
  <select id={id} className="inp" value={value == null ? '' : value} aria-label={label} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
    {blank ? <option value="">{blank}</option> : null}
    {options.map((o) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}
  </select>
);

export const Tag = ({ tone, children }) => <span className={`tag ${tone || ''}`}>{children}</span>;

/** A short list on a desk card (design/prototype: SCR.MiniList). rows: { k, t, s, r, tone, go } */
export function MiniList({ title, sub, rows: all, max = 5, total, all: seeAll, empty }) {
  const rows = all.slice(0, max);
  const n = total != null ? total : all.length;
  const act = seeAll ? <Btn kind="sm" onClick={seeAll}>{n > rows.length ? `See all ${n}` : 'See all'}</Btn> : null;
  return (
    <Card title={title} sub={sub} flush act={act}>
      {rows.length ? (
        <div className="mini">
          {rows.map((r, i) => {
            const inner = [
              <span key="m" className="m"><b>{r.t}</b>{r.s ? <small>{r.s}</small> : null}</span>,
              r.r != null ? <span key="r" className="r">{Array.isArray(r.r) ? <Tag tone={r.r[1]}>{r.r[0]}</Tag> : <span className={r.tone ? `${r.tone}-t` : 'muted'}>{r.r}</span>}</span> : null,
            ];
            return r.go
              ? <button key={r.k || i} type="button" className="mi" onClick={r.go}>{inner}</button>
              : <div key={r.k || i} className="mi">{inner}</div>;
          })}
        </div>
      ) : <Empty title={empty || 'Nothing here'} />}
    </Card>
  );
}
