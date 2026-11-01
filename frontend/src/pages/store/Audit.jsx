import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Card, Chips, Empty, Avatar } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { PhotoPick } from '../../components/Photos';
import { Icon } from '../../components/icons';
import Success from '../../components/Success';
import { D, num } from '../../lib/fmt';
import { useStoreQs, q, clean, r3, plural } from './common';

const BLANK = { counted: '', damaged: '', missing: '', photos: [], note: '', reason: '', detail: '' };

/**
 * Stock audit (design/prototype: SCR.Audit). Count the shelves. Whatever
 * does not match goes to Procurement, then Management, before the stock
 * changes. A count can be saved and carried on later.
 */
export default function Audit() {
  const qs = useStoreQs();
  const a = useApi(`/storeops/audits?${qs}`, [qs]);
  const st = useApi(`/storeops/stock?${qs}`, [qs]);
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Stock audit" sub="Count the shelves. Whatever does not match goes to Procurement, then Management, before the stock changes." />;
  const err = a.error || st.error;
  if (err) return <>{head}<div className="page-body"><ErrorNote error={err} onRetry={() => { a.reload(); st.reload(); }} /></div></>;
  if (!a.data || !st.data) return <>{head}<div className="page-body"><Loading what="the shelves" /></div></>;
  return <>{head}<AuditBody key={a.data.draft?.id || 'new'} data={a.data} stock={st.data} reload={() => { a.reload(); st.reload(); }} /></>;
}

// a short reason for every difference, picked in one tap; the detail is optional
const REASONS = {
  missing: ['Not found on the shelf', 'Issued without a challan', 'Short from the supplier', 'Counted wrong last time'],
  damage: ['Broken in handling', 'Water or rust', 'Damaged in transit', 'Damaged on the rack'],
  extra: ['Found on another rack', 'Returned without a note', 'Counted wrong last time'],
};
const ALL_REASONS = [...REASONS.missing, ...REASONS.damage, ...REASONS.extra];
const splitNote = (n = '') => { const r = ALL_REASONS.find((x) => n === x || n.startsWith(`${x}: `)); return r ? { reason: r, detail: n.slice(r.length + 2) } : { reason: '', detail: n }; };

function AuditBody({ data, stock, reload }) {
  const nav = useNavigate();
  const toast = useToast();
  const { storeId } = useApp();
  const draft = data.draft;
  const [L, setL0] = useState(() => Object.fromEntries(Object.entries(draft?.lines || {}).map(([k, v]) => [k, { ...BLANK, ...v, ...splitNote(v.note) }])));
  const [tab, setTab] = useState('count');
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  const [diffOnly, setDiffOnly] = useState(false);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const setL = (it, o) => setL0((cur) => ({ ...cur, [it]: { ...BLANK, reason: '', detail: '', ...(cur[it] || {}), ...o } }));
  const book = (x) => Math.max(0, r3(x.on - x.rev));
  const byId = new Map(stock.rows.map((x) => [String(x.itemId), x]));

  /* what a row says: good and damaged against the books; missing and extra work themselves out */
  const info = (x) => {
    const v = L[x.itemId]; if (!v || v.counted === '') return { k: 'todo' };
    const b = book(x); const good = Number(v.counted) || 0; const dmg = Number(v.damaged) || 0;
    if (good > b + 0.0005) {
      if (dmg > 0.0005) return { k: 'bad', why: 'Good is already more than the books. Report damage on its own from Damage & missing.' };
      return { k: 'extra', extra: r3(good - b), need: 'extra' };
    }
    const missing = r3(b - good - dmg);
    if (missing < -0.0005) return { k: 'bad', why: `Good and damaged add up to more than the books (${q(b, x.uom)}).` };
    if (missing < 0.0005 && dmg < 0.0005) return { k: 'match' };
    const need = dmg > 0.0005 && missing < 0.0005 ? 'damage' : 'missing';
    if (!v.reason) return { k: 'short', dmg, missing, need, why: 'Pick a reason' };
    if (dmg > 0.0005 && !(v.photos || []).length) return { k: 'short', dmg, missing, need, why: 'Add a photo of the damage' };
    return { k: 'short', dmg, missing, need, ok: true };
  };
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const items = stock.rows.filter((x) => (all || book(x) > 0 || L[x.itemId]) && words.every((w) => `${x.code} ${x.name}`.toLowerCase().includes(w))
    && (!diffOnly || ['extra', 'short', 'bad'].includes(info(x).k)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const counted = Object.keys(L).filter((it) => L[it].counted !== '' && byId.has(String(it)));
  const inf = (it) => info(byId.get(String(it)));
  const n = { match: 0, dmg: 0, miss: 0, extra: 0 };
  counted.forEach((it) => { const s = inf(it); if (s.k === 'match') n.match += 1; if (s.dmg > 0.0005) n.dmg += 1; if (s.missing > 0.0005) n.miss += 1; if (s.k === 'extra') n.extra += 1; });
  const extraNeedsReason = counted.filter((it) => inf(it).k === 'extra' && !L[it].reason);
  const blocked = counted.filter((it) => { const s = inf(it); return s.k === 'bad' || (s.k === 'short' && !s.ok); }).concat(extraNeedsReason);
  const diffs = counted.filter((it) => inf(it).k !== 'match');
  const shelf = stock.rows.filter((x) => all || book(x) > 0).length;
  const body = () => ({ storeId: storeId || data.store.id, lines: Object.fromEntries(counted.map((it) => { const v = L[it];
    return [it, { counted: String(v.counted), damaged: v.damaged || '', missing: '', note: [v.reason, v.detail].filter(Boolean).join(': '),
      photos: (v.photos || []).map(({ name, type, src }) => ({ name, type, src })) }]; })) });
  const save = async (submit) => {
    setBusy(true);
    try {
      if (submit) {
        const res = await api.post('/storeops/audits/submit', body());
        setDone({ ...res, sum: { counted: counted.length, ...n } }); setL0({}); reload();
      } else {
        const res = await api.put('/storeops/audits/draft', body());
        toast(`${res.docNo} saved. Carry on later.`, 'ok');
      }
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };

  if (done) {
    const s = done.sum;
    return (
      <div className="page-body">
        <Success title={`${done.docNo} submitted`}
          lead={done.note ? `${done.note.docNo} carries the differences to Procurement to check, then Management to approve. The books change only after that.` : 'Every count matched the books. Nothing to approve.'}
          facts={[['Items counted', s.counted], ['Matched', s.match], ['Damaged', plural(s.dmg, 'item')], ['Missing', plural(s.miss, 'item')], ['Extra', plural(s.extra, 'item')]]}
          steps={done.note ? ['Counted', 'Procurement checks', 'Management approves', 'Books change'] : null} at={1}
          actions={<>
            {done.note ? <Btn kind="pri" icon="alert" onClick={() => nav(`/store/losses/${done.note.id}`)}>{`Open ${done.note.docNo}`}</Btn> : null}
            <Btn icon="list" onClick={() => { setDone(null); setTab('past'); }}>See past audits</Btn>
            <Btn icon="home" onClick={() => nav('/')}>Back to Home</Btn>
          </>} />
      </div>
    );
  }
  const past = data.past;
  return (
    <div className="page-body">
      <Chips items={[{ label: draft ? `Count, ${draft.docNo} in progress` : 'Count', on: tab === 'count', go: () => setTab('count') }, { label: 'Past audits', n: past.length, on: tab === 'past', go: () => setTab('past') }]} />
      {tab === 'past' ? (
        <Card flush>
          <DataTable minw={860} empty="No audit yet."
            rows={past.map((p) => { const dl = p.lines.filter((l) => l.damaged || l.missing || l.extra);
              return { id: p.docNo, d: D(p.date), by: p.by || '—', n: p.lines.length, m: p.lines.length - dl.length,
                x: dl.map((l) => `${[l.damaged ? `${num(l.damaged)} damaged` : '', l.missing ? `${num(l.missing)} missing` : '', l.extra ? `${num(l.extra)} extra` : ''].filter(Boolean).join(', ')} ${l.name}`).join('; ') || 'Everything matched',
                dm: p.noteNo ? [`${p.noteNo}, ${p.noteTag[0]}`, p.noteTag[1]] : ['—', 'neutral'], _key: p.id, onClick: p.noteId ? () => nav(`/store/losses/${p.noteId}`) : undefined }; })}
            cols={[{ k: 'id', label: 'Audit', kind: 'code', sub: 'd' }, { k: 'by', label: 'Counted by' }, { k: 'n', label: 'Items counted', al: 'r' }, { k: 'm', label: 'Matched', al: 'r' }, { k: 'x', label: 'Differences' }, { k: 'dm', label: 'Note', kind: 'tag' }]} />
        </Card>
      ) : (
        <>
          <div className="tiles au-sum">
            <div className="tile"><span className="l">Counted</span><span className="v">{`${counted.length} / ${shelf}`}</span><span className="s">items on the shelf</span></div>
            <div className="tile done"><span className="l">Matched</span><span className="v">{n.match}</span><span className="s">same as the books</span></div>
            <div className="tile attention"><span className="l">Damaged</span><span className="v">{n.dmg}</span><span className="s">items with damage</span></div>
            <div className="tile stopped"><span className="l">Missing</span><span className="v">{n.miss}</span><span className="s">items short</span></div>
            <div className="tile"><span className="l">Extra</span><span className="v">{n.extra}</span><span className="s">more than the books</span></div>
          </div>
          <div className="st-tools">
            <label className="tb-s" style={{ flex: '1 1 240px', maxWidth: '420px' }}><Icon name="search" /><input type="search" value={find} placeholder="Find an item or code" aria-label="Find an item" onChange={(e) => setFind(e.target.value)} /></label>
            <label className={`check ${diffOnly ? 'on' : ''}`}><input type="checkbox" checked={diffOnly} onChange={() => setDiffOnly(!diffOnly)} /><span>Only differences</span></label>
            <label className={`check ${all ? 'on' : ''}`}><input type="checkbox" checked={all} onChange={() => setAll(!all)} /><span>Include items with nothing on the books</span></label>
          </div>
          <div className="au2">
            <div className="au2-h" aria-hidden="true"><span>Item</span><span>On the books</span><span>Good</span><span>Damaged</span><span>Result</span><span /></div>
            {items.map((x, i) => {
              const v = L[x.itemId] || {}; const s = info(x); const b = book(x);
              const result = s.k === 'todo' ? <span className="tag">Not counted</span>
                : s.k === 'match' ? <span className="tag done">Matches</span>
                  : s.k === 'extra' ? <span className="tag info">{`${q(s.extra, x.uom)} extra`}</span>
                    : s.k === 'bad' ? <span className="tag stopped">Check the count</span>
                      : <span className="au2-res">{s.missing > 0.0005 ? <span className="tag stopped">{`${q(s.missing, x.uom)} missing`}</span> : null}{s.dmg > 0.0005 ? <span className="tag attention">{`${q(s.dmg, x.uom)} damaged`}</span> : null}</span>;
              const open = s.k === 'extra' || s.k === 'short' || s.k === 'bad';
              const reasons = s.k === 'extra' ? REASONS.extra : s.need === 'damage' ? REASONS.damage : s.dmg > 0.0005 ? [...REASONS.missing, ...REASONS.damage] : REASONS.missing;
              return (
                <div key={x.itemId} className={`au2-row ${s.k}`} style={{ '--i': Math.min(i, 12) }}>
                  <span className="au2-i"><Avatar code={x.code} cat={x.cat} /><span><b>{x.name}</b><small className="code">{x.code}</small></span></span>
                  <span className="au2-b" data-l="On the books"><b>{num(b)}</b> {x.uom}</span>
                  <label className="au2-in" data-l="Good"><input className="inp num" inputMode="decimal" placeholder="—" aria-label={`Good ${x.name}`} value={v.counted ?? ''} onChange={(e) => setL(x.itemId, { counted: clean(e.target.value) })} /></label>
                  <label className="au2-in" data-l="Damaged"><input className="inp num" inputMode="decimal" placeholder="0" aria-label={`Damaged ${x.name}`} value={v.damaged ?? ''} onChange={(e) => setL(x.itemId, { damaged: clean(e.target.value) })} /></label>
                  <span className="au2-r" data-l="Result">{result}</span>
                  <span className="au2-a"><Btn kind={s.k === 'match' ? 'sm pri' : 'sm'} icon="check" onClick={() => setL(x.itemId, { counted: String(b), damaged: '' })}>Matches</Btn></span>
                  {open ? (
                    <div className="au2-why">
                      {s.k === 'bad' ? <small className="bad-t">{s.why}</small> : (
                        <>
                          <span className="lbl">{s.k === 'extra' ? 'Why is there more?' : 'Why does it not match?'}<b className="req">Required</b></span>
                          <div className="au2-reasons" role="group" aria-label="Reason">{reasons.map((r) => (
                            <button key={r} type="button" className={`btn sm toggle ${v.reason === r ? 'on' : ''}`} aria-pressed={v.reason === r ? 'true' : 'false'} onClick={() => setL(x.itemId, { reason: r })}>{r}</button>
                          ))}</div>
                          <input className="inp" placeholder="Anything else (optional)" value={v.detail || ''} onChange={(e) => setL(x.itemId, { detail: e.target.value })} />
                          {s.dmg > 0.0005 ? <div className="ph-field"><span className="lbl">Photo of the damage<b className="req">Required</b></span><PhotoPick value={v.photos || []} onChange={(ph) => setL(x.itemId, { photos: ph })} /></div> : null}
                          {s.why && s.k !== 'extra' ? <small className="warn-t">{s.why}</small> : null}
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {!items.length ? <Empty title={diffOnly ? 'No differences yet' : 'No item matches'} /> : null}
          </div>
          <div className="au-bar"><span><b>{counted.length}</b>{` of ${shelf} counted`}{diffs.length ? `, ${plural(diffs.length, 'difference')}` : ''}{blocked.length ? `, ${blocked.length} need a reason or photo` : ''}</span><span className="sp" />
            <Btn disabled={!counted.length || busy} onClick={() => save(false)}>Save for later</Btn>
            <Btn kind="pri" icon="send" disabled={!counted.length || blocked.length > 0 || busy} onClick={() => save(true)}>{diffs.length ? 'Submit and send the differences' : 'Submit the audit'}</Btn></div>
        </>
      )}
    </div>
  );
}
