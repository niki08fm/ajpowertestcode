/**
 * The prototype's building blocks (design/prototype/ui.js) as React
 * components, with the same markup and class names, so a screen built
 * from them looks exactly as it does in the prototype under proto.css.
 */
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
