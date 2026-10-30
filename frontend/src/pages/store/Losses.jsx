import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast, useDialog } from '../../components/ui';
import { Btn, Card, Chips, Tag, KV } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { PDF as P } from '../../lib/pdfWriter';
import { saveFile, toneOf } from '../../lib/reportFiles';
import { D } from '../../lib/fmt';
import { useStoreQs, MarkLoss, LossLines, LOSS, q } from './common';

const key = (d) => (d.status === 'PENDING' ? 'wait' : d.status === 'APPROVED' ? 'approved' : 'refused');
const ACT = { REPORTED: 'Reported', CHECKED: 'Checked by Procurement', APPROVED: 'Approved · stock adjusted', REFUSED: 'Refused' };

/**
 * Damage & missing (design/prototype: SCR.Losses). Every damage and
 * missing note from the store: Procurement checks it, Management
 * approves it, then the stock changes.
 */
export default function Losses() {
  const { access } = useApp();
  const nav = useNavigate();
  const qs = useStoreQs();
  const [tab, setTab] = useState('wait');
  const [mark, setMark] = useState(false);
  const isStore = access?.role === 'Store';
  const r = useApi(`/storeops/losses?${isStore ? qs : ''}`, [qs, isStore]);
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Damage & missing" sub="Every damage and missing note from the store: Procurement checks it, Management approves it, then the stock changes." />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="the notes" /></div></>;
  const all = r.data;
  const n = { wait: 0, approved: 0, refused: 0 }; all.forEach((d) => { n[key(d)] += 1; });
  const list = all.filter((d) => key(d) === tab);
  const chip = (k, l) => ({ label: l, n: n[k], on: tab === k, go: () => setTab(k) });
  return (
    <>
      {head}
      <div className="page-body">
        {isStore ? <div><Btn kind="pri" icon="alert" onClick={() => setMark(true)}>Report damaged or missing stock</Btn></div> : null}
        <Chips items={[chip('wait', 'Waiting'), chip('approved', 'Approved'), chip('refused', 'Refused')]} />
        <Card flush foot="Procurement checks each note first — anything set aside for a PRN goes back to them to buy again. Management approves it, and only then does the stock change.">
          <DataTable minw={900} filters={['st', 'src']} empty="Nothing here."
            rows={list.map((d) => { const ph = d.lines.reduce((a, l) => a + l.photoCount, 0);
              return { id: d.docNo, d: D(d.date), src: d.sourceText, w: d.lines.map((l) => `${LOSS[l.kind]} ${q(l.qty, l.uom)} ${l.name}`).join(', '), ph: ph || '—', by: d.by || '—', st: d.tag, _key: d.id, onClick: () => nav(`/store/losses/${d.id}`) }; })}
            cols={[{ k: 'id', label: 'Note', kind: 'code', sub: 'd' }, { k: 'src', label: 'How it was found' }, { k: 'w', label: 'What' }, { k: 'ph', label: 'Photos', al: 'r' }, { k: 'by', label: 'Reported by' }, { k: 'st', label: 'Status', kind: 'tag' }]} />
        </Card>
      </div>
      {mark ? <MarkLoss onClose={() => setMark(false)} onSaved={r.reload} /> : null}
    </>
  );
}

function lossPdf(d) {
  const doc = P.doc();
  const top = () => P.head(doc, 'DAMAGE / MISSING NOTE', d.docNo, `Reported ${D(d.date, true)}`);
  let y = top();
  y = P.kv(doc, y, [['Store', d.store], ['Reported by', d.by || '-'], ['How it was found', d.sourceText], ['Status', d.tag[0], (P.TONE[toneOf(d.tag[1])] || P.TONE.none)[1]],
    ['Checked by (Procurement)', d.checkedBy ? `${d.checkedBy}, ${D(d.checkedAt)}` : '-'], ['Approved by (Management)', d.status === 'APPROVED' ? `${d.decidedBy}, ${D(d.decidedAt)}` : '-']]);
  y = P.table(doc, { y: y + 4, top, title: 'Lines', cols: [{ label: 'Item code', w: 70 }, { label: 'Item', w: 160 }, { label: 'What', w: 70 }, { label: 'Qty', w: 60, al: 'r' }, { label: 'For PRN', w: 60 }, { label: 'Photos', w: 40, al: 'r' }, { label: 'Note', w: 63 }],
    rows: d.lines.map((l) => [l.code, l.name, P.chip(LOSS[l.kind], l.kind === 'DAMAGED' ? 'bad' : l.kind === 'MISSING' ? 'warn' : 'good'), q(l.qty, l.uom), l.prn || '-', String(l.photoCount || '-'), l.note || '-']) });
  P.table(doc, { y: y + 8, top, title: 'History', accent: '#6b7785', cols: [{ label: 'Date', w: 70 }, { label: 'What happened', w: 160 }, { label: 'By', w: 120 }, { label: 'Note', w: 173 }],
    rows: (d.events || []).map((e) => [D(e.created_at, true), ACT[e.action] || e.action, e.by_name || '-', e.note || '-']) });
  doc.footer(P.pageFoot(`AJ Power Solutions · ${d.docNo} · photos are kept in the ERP`));
  return doc.blob();
}

/** One note (design/prototype: SCR.Loss): the lines with their photos, and who has signed. */
export function Loss() {
  const { id } = useParams();
  const toast = useToast();
  const ask = useDialog();
  const r = useApi(`/storeops/losses/${id}`, [id]);
  const d = r.data;
  const head = <PageHead back={{ to: '/store/losses', label: 'Damage & missing' }} title={d ? d.docNo : 'Note'} sub="Damage / missing note" />;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!d) return <>{head}<div className="page-body"><Loading what="the note" /></div></>;
  const decide = async (approve) => {
    const level1 = d.level === 1;
    const note = await ask({ title: approve ? (level1 ? `Check ${d.docNo}?` : `Approve ${d.docNo}?`) : `Refuse ${d.docNo}?`,
      consequence: approve ? (level1 ? 'It goes to Management to approve. Anything set aside for a PRN goes back to you to fill again.' : 'The stock changes now: damaged and missing come off the shelf, found extra goes on.') : 'Nothing changes on the books. The store sees your reason.',
      confirm: approve ? (level1 ? 'Checked' : 'Approve') : 'Refuse', tone: approve ? '' : 'bad', note: true, noteLabel: approve ? 'Note (optional)' : 'Why it is refused', noteRequired: !approve });
    if (note == null) return;
    try {
      await api.post(`/storeops/losses/${id}/${level1 ? 'check' : 'decide'}`, { action: approve ? 'APPROVE' : 'REFUSE', note: note || undefined });
      toast(approve ? (level1 ? `${d.docNo} checked. It is with Management now.` : `${d.docNo} approved. The stock has changed.`) : `${d.docNo} refused.`, 'ok');
      r.reload();
    } catch (e) { toast(e.message, 'bad'); }
  };
  const download = async () => {
    try { const res = await saveFile(`Damage-missing note ${d.docNo.replace(/\//g, '-')}.pdf`, lossPdf(d)); if (res === 'saved') toast(`${d.docNo} downloaded.`, 'ok'); } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  const can = d.canCheck || d.canDecide;
  const steps = [
    ['Procurement checks', d.checkedBy ? ['Checked', 'done'] : d.status === 'REFUSED' && d.level === 1 ? ['Refused', 'stopped'] : ['Waiting', 'attention'], d.checkedBy ? `${d.checkedBy} · ${D(d.checkedAt)}` : ''],
    ['Management approves', d.status === 'APPROVED' ? ['Approved', 'done'] : d.status === 'REFUSED' && d.level === 2 ? ['Refused', 'stopped'] : d.level === 2 ? ['Waiting', 'attention'] : ['After Procurement', 'neutral'], d.decidedBy && d.level === 2 ? `${d.decidedBy} · ${D(d.decidedAt)}` : ''],
  ];
  return (
    <>
      {head}
      <div className="page-body">
        <div className="gap"><Tag tone={d.tag[1]}>{d.tag[0]}</Tag><span style={{ flex: 1 }} />
          <Btn icon="down" onClick={download}>Download PDF</Btn>
          {can ? <><Btn kind="bad" onClick={() => decide(false)}>Refuse</Btn><Btn kind="pri" onClick={() => decide(true)}>{d.canCheck ? 'Check it' : 'Approve'}</Btn></> : null}</div>
        <KV items={[['Store', d.store], ['Reported by', d.by || '—', D(d.date)], ['How it was found', d.sourceText]].concat(d.status === 'REFUSED' ? [['Refused', d.decideNote || '—', d.decidedBy]] : [])} />
        <LossLines doc={d} />
        <Card title="Signatures" sub="Procurement checks, then Management approves; the stock changes after both" flush>
          <DataTable tools={false} rows={steps.map((s, i) => ({ who: s[0], st: s[1], when: s[2] || '—', _key: i }))}
            cols={[{ k: 'who', label: 'Step' }, { k: 'st', label: 'State', kind: 'tag' }, { k: 'when', label: 'Signed' }]} />
          <DataTable tools={false} rows={(d.events || []).map((e, i) => ({ d: D(e.created_at, true), a: ACT[e.action] || e.action, b: e.by_name || '—', n: e.note || '—', _key: i }))}
            cols={[{ k: 'd', label: 'Date' }, { k: 'a', label: 'What happened' }, { k: 'b', label: 'By' }, { k: 'n', label: 'Note' }]} />
        </Card>
      </div>
    </>
  );
}
