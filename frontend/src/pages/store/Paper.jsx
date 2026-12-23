import { Icon } from '../../components/icons';
import '../../storeV2.css';

/*
 * A document as paper (premium design, Dec 2026): the letterhead, the
 * document's kind and number, its status stamped on the page, the details in
 * three boxes, the lines, and who signed at each step. Beside it a rail with
 * the status, what happens next, the steps, the actions and the linked papers.
 * Shared by the store's challans, goods receipts and PRNs.
 */

/** tone: y (waiting) · t (on the way) · g (done) · r (short or sent back) · b (draft) */
export function Paper({ kind, no, stamp, meta = [], head, num = [], rows, foot, trail = [], note }) {
  return (
    <article className="sv-paper" aria-label={`${kind} ${no}`}>
      <div className="lh">
        <div><h1>AJ Power Solutions</h1><small>Specialized in HT and LT Electrical Installation</small><small>www.ajpowersolutions.com</small></div>
        <div className="ttl"><b>{kind}</b><small>{no}</small></div>
      </div>
      <div className="sv-ptitle">
        <div><small>{kind}</small><h2>{no}</h2></div>
        {stamp ? <div className={`sv-stamp ${stamp[1]}`}>{stamp[0]}{stamp[2] ? <small>{stamp[2]}</small> : null}</div> : null}
      </div>
      {meta.length ? <div className="sv-meta">{meta.map((m) => <div key={m[0]}><span>{m[0]}</span><b>{m[1]}</b>{m[2] ? <><br />{m[2]}</> : null}</div>)}</div> : null}
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr>{head.map((h, i) => <th key={h} className={num.includes(i) || i === 0 ? 'n' : ''}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, k) => (
            <tr key={k} className={r.flag ? 'f' : ''}>{r.c.map((c, i) => <td key={i} className={num.includes(i) || i === 0 ? 'n' : ''}>{c}</td>)}</tr>
          ))}</tbody>
          {foot ? <tfoot><tr>{foot.map((c, i) => <th key={i} className={num.includes(i) || i === 0 ? 'n' : ''}>{c}</th>)}</tr></tfoot> : null}
        </table>
      </div>
      {note ? <p className="note"><b>Note.</b> {note}</p> : null}
      {trail.length ? (
        <div className="sign">{trail.map((t) => (
          <div key={t[0]}><b>{t[0]}</b>{t[1]}<br />{t[3] ? <span className="ok">{t[2] || 'Done'}</span> : t[4] === 'r' ? <span style={{ color: '#c4320a' }}>{t[2]}</span> : <span className="wait">{t[2] || 'Waiting'}</span>}</div>
        ))}</div>
      ) : null}
      <div className="pf"><span>{no}</span><span>Printed from AJ Power ERP</span></div>
    </article>
  );
}

/** A small bar beside a quantity on paper: how much of it is done. */
export const Mini = ({ v, of, warn }) => (
  <span className="sv-minibar"><i className={warn ? 'y' : ''} style={{ width: `${of ? Math.min(100, (v / of) * 100) : 0}%` }} /></span>
);

/** The rail beside the paper: status, next step, the steps, actions, linked documents. */
export function Rail({ pill, next, trail = [], actions, linked = [], onOpen }) {
  return (
    <aside className="sv-rail">
      <section className="sv-panel">
        <header><h3>Status</h3></header>
        <div className="big">{pill}</div>
        {next ? <div className="nx">{next}</div> : null}
        {trail.length ? (
          <ul className="sv-trail">{trail.map((t, i) => (
            <li key={t[0]}><span className={`c${t[3] ? '' : ' wait'}`} style={t[4] === 'r' ? { borderColor: 'var(--st-stop)', color: 'var(--st-stop)' } : undefined}>{t[3] ? <Icon name="check" size={12} /> : i + 1}</span>
              <div>{t[0]}<small>{[t[1], t[2]].filter(Boolean).join(' · ')}</small></div></li>
          ))}</ul>
        ) : null}
        {actions ? <div className="acts2">{actions}</div> : null}
      </section>
      {linked.length ? (
        <section className="sv-panel">
          <header><h3>Linked documents</h3></header>
          <div className="sv-rows">{linked.map((l) => (
            <button key={l[0]} type="button" className="sv-r" onClick={() => onOpen?.(l[2])}>
              <span className="sv-tag teal"><Icon name="clipboard" size={15} /></span>
              <span className="t"><b>{l[0]}</b><small>{l[1]}</small></span><Icon name="chevronRight" size={15} />
            </button>
          ))}</div>
        </section>
      ) : null}
    </aside>
  );
}
