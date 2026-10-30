import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, useToast } from '../../components/ui';
import { Btn, Card, Chips, Empty, Avatar } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { PhotoPick } from '../../components/Photos';
import { Icon } from '../../components/icons';
import { D, num } from '../../lib/fmt';
import { useStoreQs, q, clean, r3, plural } from './common';

const BLANK = { counted: '', damaged: '', missing: '', photos: [], note: '' };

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

function AuditBody({ data, stock, reload }) {
  const nav = useNavigate();
  const toast = useToast();
  const { storeId } = useApp();
  const draft = data.draft;
  const [L, setL0] = useState(() => draft?.lines || {});
  const [tab, setTab] = useState('count');
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const setL = (it, o) => setL0({ ...L, [it]: { ...BLANK, ...(L[it] || {}), ...o } });
  const book = (x) => Math.max(0, r3(x.on - x.rev));
  const byId = new Map(stock.rows.map((x) => [String(x.itemId), x]));
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const items = stock.rows.filter((x) => (all || book(x) > 0 || L[x.itemId]) && words.every((w) => `${x.code} ${x.name}`.toLowerCase().includes(w)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const info = (x) => {
    const v = L[x.itemId]; if (!v || v.counted === '') return { k: 'todo' };
    const c = Number(v.counted) || 0; const diff = r3(c - book(x));
    if (Math.abs(diff) < 0.0005) return { k: 'match', diff: 0 };
    if (diff > 0) return { k: 'extra', diff };
    const dm = Number(v.damaged) || 0; const ms = v.missing === '' ? r3(-diff - dm) : Number(v.missing) || 0;
    if (dm < 0 || ms < 0 || Math.abs(dm + ms + diff) > 0.0005) return { k: 'bad', diff, why: `Damaged and missing must add up to ${q(-diff, x.uom)}` };
    if (dm > 0.0005 && !(v.photos || []).length) return { k: 'bad', diff, why: 'Add a photo of the damage' };
    return { k: 'short', diff, dm, ms };
  };
  const counted = Object.keys(L).filter((it) => L[it].counted !== '' && byId.has(String(it)));
  const diffs = counted.filter((it) => info(byId.get(String(it))).k !== 'match');
  const bad = counted.filter((it) => info(byId.get(String(it))).k === 'bad');
  const body = () => ({ storeId: storeId || data.store.id, lines: Object.fromEntries(counted.map((it) => [it, { ...BLANK, ...L[it],
    photos: (L[it].photos || []).map(({ name, type, src }) => ({ name, type, src })) }])) });
  const save = async (submit) => {
    setBusy(true);
    try {
      if (submit) {
        const res = await api.post('/storeops/audits/submit', body());
        toast(`${res.docNo} submitted.${res.note ? ` ${res.note.docNo} sent to Procurement for the differences.` : ' Everything matched.'}`, 'ok');
        setDone(res); setL0({}); reload();
      } else {
        const res = await api.put('/storeops/audits/draft', body());
        toast(`${res.docNo} saved. Carry on later.`, 'ok');
      }
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  if (done) {
    return (
      <div className="page-body"><div className="pack-done"><div className="pd-ic"><Icon name="check" size={34} /></div><h2>{`${done.docNo} is done`}</h2>
        <p className="muted">{done.note ? `${done.note.docNo} carries the differences to Procurement, then Management. Nothing changes on the books until they approve.` : 'Every count matched the books.'}</p>
        <div className="gap" style={{ justifyContent: 'center' }}>{done.note ? <Btn kind="pri" onClick={() => nav(`/store/losses/${done.note.id}`)}>{`Open ${done.note.docNo}`}</Btn> : null}<Btn onClick={() => { setDone(null); setTab('past'); }}>See past audits</Btn></div></div></div>
    );
  }
  const past = data.past;
  return (
    <div className="page-body">
      <Chips items={[{ label: draft ? `Count · ${draft.docNo} in progress` : 'Count', on: tab === 'count', go: () => setTab('count') }, { label: 'Past audits', n: past.length, on: tab === 'past', go: () => setTab('past') }]} />
      {tab === 'past' ? (
        <Card flush>
          <DataTable minw={860} empty="No audit yet."
            rows={past.map((p) => { const dl = p.lines.filter((l) => l.damaged || l.missing || l.extra);
              return { id: p.docNo, d: D(p.date), by: p.by || '—', n: p.lines.length, m: p.lines.length - dl.length,
                x: dl.map((l) => `${[l.damaged ? `${num(l.damaged)} damaged` : '', l.missing ? `${num(l.missing)} missing` : '', l.extra ? `${num(l.extra)} extra` : ''].filter(Boolean).join(', ')} ${l.name}`).join(' · ') || 'Everything matched',
                dm: p.noteNo ? [`${p.noteNo} · ${p.noteTag[0]}`, p.noteTag[1]] : ['—', 'neutral'], _key: p.id, onClick: p.noteId ? () => nav(`/store/losses/${p.noteId}`) : undefined }; })}
            cols={[{ k: 'id', label: 'Audit', kind: 'code', sub: 'd' }, { k: 'by', label: 'Counted by' }, { k: 'n', label: 'Items counted', al: 'r' }, { k: 'm', label: 'Matched', al: 'r' }, { k: 'x', label: 'Differences' }, { k: 'dm', label: 'Note', kind: 'tag' }]} />
        </Card>
      ) : (
        <>
          <div className="st-tools"><label className="tb-s" style={{ flex: '1 1 240px', maxWidth: '420px' }}><Icon name="search" /><input type="search" value={find} placeholder="Find an item" aria-label="Find an item" onChange={(e) => setFind(e.target.value)} /></label>
            <label className={`check ${all ? 'on' : ''}`}><input type="checkbox" checked={all} onChange={() => setAll(!all)} /><span>Include items with nothing on the books</span></label></div>
          <div className="au-list">
            {items.map((x) => {
              const v = L[x.itemId] || {}; const s = info(x); const sq = book(x);
              return (
                <div key={x.itemId} className={`au-row ${s.k}`}>
                  <div className="au-top"><Avatar code={x.code} cat={x.cat} /><span className="t"><b>{x.name}</b><small>{`${x.code} · on the books ${q(sq, x.uom)}`}</small></span>
                    <span className="au-in"><label><span>Counted</span><input className="inp num" inputMode="decimal" placeholder="—" aria-label={`Counted ${x.name}`} value={v.counted || ''} onChange={(e) => setL(x.itemId, { counted: clean(e.target.value), missing: '' })} /></label>
                      <Btn kind={s.k === 'match' ? 'sm pri' : 'sm'} icon="check" onClick={() => setL(x.itemId, { counted: String(sq), damaged: '', missing: '' })}>Matches</Btn></span></div>
                  {s.k === 'match' ? <small className="au-st ok">Matches the books</small>
                    : s.k === 'extra' ? <div className="au-more"><small className="au-st">{`${q(s.diff, x.uom)} more than the books — goes for approval as found extra`}</small><input className="inp" placeholder="Note · where it was found" value={v.note || ''} onChange={(e) => setL(x.itemId, { note: e.target.value })} /></div>
                      : s.k === 'short' || s.k === 'bad' ? (
                        <div className="au-more"><small className={`au-st ${s.k === 'bad' ? 'bad' : 'warn'}`}>{`${q(-s.diff, x.uom)} short of the books — split it`}</small>
                          <div className="pl-split"><label><span>Damaged</span><input className="inp num" inputMode="decimal" placeholder="0" aria-label={`Damaged ${x.name}`} value={v.damaged || ''} onChange={(e) => setL(x.itemId, { damaged: clean(e.target.value), missing: '' })} /></label>
                            <label><span>Missing</span><input className="inp num" inputMode="decimal" aria-label={`Missing ${x.name}`} value={v.missing !== '' && v.missing != null ? v.missing : s.ms != null ? String(s.ms) : ''} onChange={(e) => setL(x.itemId, { missing: clean(e.target.value) })} /></label></div>
                          {Number(v.damaged) > 0 ? <div className="ph-field"><span className="lbl">Photo of the damage<b className="req">Required</b></span><PhotoPick value={v.photos || []} onChange={(ph) => setL(x.itemId, { photos: ph })} /></div> : null}
                          <input className="inp" placeholder="Note" value={v.note || ''} onChange={(e) => setL(x.itemId, { note: e.target.value })} />
                          {s.why ? <small className="bad-t">{s.why}</small> : null}</div>
                      ) : null}
                </div>
              );
            })}
            {!items.length ? <Empty title="No item matches" /> : null}
          </div>
          <div className="au-bar"><span><b>{counted.length}</b>{` of ${items.length} counted`}{diffs.length ? ` · ${plural(diffs.length, 'difference')}` : ''}</span><span className="sp" />
            <Btn disabled={!counted.length || busy} onClick={() => save(false)}>Save for later</Btn>
            <Btn kind="pri" disabled={!counted.length || bad.length > 0 || busy} onClick={() => save(true)}>{diffs.length ? 'Submit · send differences for approval' : 'Submit audit'}</Btn></div>
        </>
      )}
    </div>
  );
}
