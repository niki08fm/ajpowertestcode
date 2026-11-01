import { Icon } from './icons';

/**
 * The screen after a piece of work is done (a challan sent, a GRN made,
 * an audit submitted): a tick that pops in, what happened in one line,
 * the few facts worth keeping, where the document goes next as a
 * pipeline, and the papers to download or the next thing to do.
 *
 *   steps  ['Packed', 'On the road', 'Received at site']
 *   at     index of the step that is happening now (the ones before are done)
 *   facts  [['Vehicle', 'TS 09 UB 7712'], ...]
 */
export default function Success({ title, lead, facts = [], steps, at = 0, actions, tone = 'ok' }) {
  return (
    <section className={`done-panel ${tone}`} role="status" aria-live="polite">
      <div className="done-tick"><Icon name={tone === 'ok' ? 'check' : 'alert'} size={34} /></div>
      <h2>{title}</h2>
      {lead ? <p className="done-lead">{lead}</p> : null}
      {facts.length ? (
        <dl className="done-facts">
          {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      ) : null}
      {steps?.length ? (
        <div className="wsteps done-steps" aria-label={`Next: ${steps[at] || steps[steps.length - 1]}`}>
          {steps.map((l, n) => <div key={l} className={`s ${n < at ? 'done' : n === at ? 'now' : ''}`}><span className="d" />{l}</div>)}
        </div>
      ) : null}
      {actions ? <div className="done-acts">{actions}</div> : null}
    </section>
  );
}
