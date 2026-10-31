import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Banner } from '../../components/proto';
import { D, inr, todayIso } from '../../lib/fmt';
import { bq, billFlag, raName } from './common';

const numOnly = (v) => String(v).replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');

/**
 * Raise an RA bill (design/prototype: SCR.BillSheet): line by line —
 * indented till date, the previous RA bill, billed till date, left to bill,
 * and this bill. There is no ceiling: a line may go past what is indented,
 * or past the contract; it is flagged as it is typed, and the approvers
 * see it flagged too.
 */
export default function BillSheet() {
  const { siteId } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { access } = useApp();
  const r = useApi(`/billdesk/sheet/${siteId}`, [siteId]);
  const [q, setQ] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (r.data && q == null) { const o = {}; for (const l of r.data.lines) if (l.cur) o[l.woLineId] = String(l.cur); setQ(o); }
  }, [r.data, q]);
  const sh = r.data;
  const draft = sh?.bill || null;
  const thisName = sh ? `RA-${sh.ra}` : 'RA bill';
  const title = !sh ? 'RA bill' : sh.pending && !draft ? 'RA bill' : draft ? `${draft.status === 'RETURNED' ? 'Fix' : 'Continue'} ${thisName}` : `Raise ${thisName}`;
  const head = <PageHead back={{ to: '/billing', label: 'Projects' }} title={title} sub={`${sh?.project?.name || ''} · line by line: indented, the previous bill, billed till date, left to bill, and this bill`} />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!sh || q == null) return <>{head}<div className="page-body"><Loading what="the bill sheet" /></div></>;

  const can = access.role === 'Billing' && !(sh.pending && !draft);
  const qty = (l) => Number(q[l.woLineId]) || 0;
  const set = (id, v) => setQ({ ...q, [id]: v });
  const prevName = sh.prev ? raName(sh.prev) : null;
  const total = sh.lines.reduce((a, l) => a + qty(l) * l.rate, 0);
  const nLines = sh.lines.filter((l) => qty(l) > 0).length;
  const flags = sh.lines.map((l) => ({ l, f: billFlag(l, qty(l)) })).filter((x) => x.f && qty(x.l) > 0);
  const fill = () => { const o = {}; for (const l of sh.lines) if (l.left > 0.0005) o[l.woLineId] = String(Math.round(l.left * 1000) / 1000); setQ(o); };
  const save = async (submit) => {
    setBusy(true);
    const lines = sh.lines.filter((l) => qty(l) > 0).map((l) => ({ woLineId: l.woLineId, qty: qty(l) }));
    try {
      let id; let docNo;
      if (draft) {
        await api.put(`/bills/${draft.id}`, { lines });
        if (submit) await api.post(`/bills/${draft.id}/raise`);
        id = draft.id; docNo = draft.docNo;
      } else {
        const res = await api.post('/bills', { siteId: Number(siteId), billDate: todayIso(), lines, raise: submit });
        id = res.id; docNo = res.docNo;
      }
      toast(`${docNo}${submit ? ' sent for approval — to the project’s GM, then Management.' : ' saved as a draft.'}`, 'ok');
      nav(`/billing/bills/${id}`);
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  const inp = (l) => {
    const f = billFlag(l, qty(l));
    return (
      <span className="bl-in">
        <input className={`inp num${f && qty(l) > 0 ? (f.k === 'contract' ? ' bad' : ' warn') : ''}`} inputMode="decimal" placeholder="0" value={q[l.woLineId] || ''}
          aria-label={`${thisName} quantity, line ${l.ln}`} disabled={!can} onChange={(e) => set(l.woLineId, numOnly(e.target.value))} />
        {f && qty(l) > 0 ? <small className={f.k === 'contract' ? 'bad-t' : 'warn-t'}>{`${bq(f.by)} past the ${f.k === 'contract' ? 'contract' : 'indent'}`}</small> : null}
      </span>
    );
  };
  return (
    <>
      {head}
      <div className="page-body">
        {sh.pending && !draft ? <Banner tone="info" act={<Btn kind="sm" onClick={() => nav(`/billing/bills/${sh.pending.id}`)}>Open it</Btn>}><b>{sh.pending.docNo}</b> is with approval. The next bill can be raised once it is approved or sent back.</Banner> : null}
        {draft && draft.status === 'RETURNED' ? <Banner tone="bad"><b>{`${draft.docNo} was sent back: `}</b>{draft.returnNote || ''}</Banner> : null}
        <div className="bl-sh-h">
          <div><span className="lbl">{draft ? 'Editing' : 'New bill'}</span><b>{`${thisName} · ${sh.project.name}`}</b>
            <small className="muted">{`${sh.project.client || '—'}${sh.prev ? ` · previous bill ${sh.prev.docNo} on ${D(sh.prev.date)}` : ' · first bill on this project'}`}</small></div>
          <span className="sp" />{can ? <><Btn kind="sm" onClick={fill}>Fill what is left to bill</Btn><Btn kind="sm" onClick={() => setQ({})}>Clear</Btn></> : null}
        </div>
        <div className="bl-sheet" role="table" aria-label={`${thisName} bill sheet`}>
          <div className="bl-r bl-hd" role="row"><span role="columnheader">Line</span><span role="columnheader">Indented till date</span><span role="columnheader">{prevName ? `Previous · ${prevName}` : 'Previous bill'}</span><span role="columnheader">Billed till date</span><span role="columnheader">Left to bill</span><span role="columnheader" className="bl-this">{`This bill · ${thisName}`}</span><span role="columnheader">Amount</span></div>
          {sh.lines.map((l) => {
            const qn = qty(l);
            return (
              <div key={l.woLineId} className={`bl-r${qn > 0 ? ' on' : ''}`} role="row">
                <span className="bl-d" role="cell"><b>{`${l.ln}. ${l.desc}`}</b><small>{`${l.unit} · ${inr(l.rate)} a ${l.unit} · contract ${bq(l.contract)}`}</small></span>
                <span role="cell" data-l="Indented till date">{bq(l.ind)}</span>
                <span role="cell" data-l={prevName ? `Previous · ${prevName}` : 'Previous bill'} className={l.prev ? '' : 'muted'}>{l.prev ? bq(l.prev) : '—'}</span>
                <span role="cell" data-l="Billed till date">{bq(l.till)}</span>
                <span role="cell" data-l="Left to bill" className={l.left < -0.0005 ? 'bad-t' : l.left > 0.0005 ? 'warn-t' : 'muted'}>{l.left > 0.0005 ? bq(l.left) : l.left < -0.0005 ? `${bq(-l.left)} over` : '—'}</span>
                <span role="cell" data-l={`This bill · ${thisName}`} className="bl-this">{inp(l)}</span>
                <span role="cell" data-l="Amount" className={qn > 0 ? '' : 'muted'}>{qn > 0 ? inr(qn * l.rate) : '—'}</span>
              </div>
            );
          })}
        </div>
        {can ? (
          <div className="pk-bar bl-bar-f">
            <span className="bl-tot"><small>{`${thisName} · ${nLines}${nLines === 1 ? ' line' : ' lines'}`}</small><b>{inr(total)}</b></span>
            {flags.length
              ? <span className="warn-t bl-flags">{`${flags.length}${flags.length === 1 ? ' line goes' : ' lines go'} past ${flags.some((x) => x.f.k === 'contract') ? 'the indent or the contract' : 'what is indented'} — the approvers will see it`}</span>
              : <span className="muted bl-flags">Goes to the project’s GM, then Management</span>}
            <span className="sp" /><Btn disabled={!nLines || busy} onClick={() => save(false)}>Save draft</Btn><Btn kind="pri" icon="send" disabled={!nLines || busy} onClick={() => save(true)}>Send for approval</Btn>
          </div>
        ) : null}
      </div>
    </>
  );
}
