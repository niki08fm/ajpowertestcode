import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHead, useApp } from '../../App';
import { api } from '../../api';
import { useApi, Loading, ErrorNote, Modal, useToast } from '../../components/ui';
import { Btn, Card, Banner, Chips, Tiles, Field, Inp, Sel, Empty } from '../../components/proto';
import DataTable from '../../components/DataTable';
import { D, todayIso, num } from '../../lib/fmt';

/**
 * The site store (design/prototype: SCR.Issue, SCR.TakeBack, SCR.People,
 * SlipModal). The store keeper of a site issues material to the people
 * doing the work and takes back what they return. People are typed by
 * name — they are not logins. Who holds what is open to the whole site
 * team, the project manager, the GM and Management. Quantities only.
 */
const N = (v) => Number(v) || 0;
const clean = (v) => v.replace(/[^0-9.]/g, '');
const KIND = { issue: ['Issued', 'info'], return: ['Taken back', 'done'] };
const slipWhat = (d) => d.lines.map((l) => `${num(l.qty)} ${l.uom} ${l.name}`).join(', ');
const items = (n) => `${n} ${n === 1 ? 'item' : 'items'}`;

const paperHead = (title, no, date) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', borderBottom: '2px solid #141414', paddingBottom: '10px' }}>
    <div><h2>AJ Power Solutions</h2><div>Electrical contracting</div></div>
    <div style={{ textAlign: 'right' }}><b>{title}</b><div>{no}</div><div>{date}</div></div>
  </div>
);

function SlipModal({ d, site, fresh, doneLabel, onClose }) {
  const iss = d.kind === 'issue'; const cols = '30px 110px 1fr 70px 100px';
  return (
    <Modal wide title={`${iss ? 'Issue slip ' : 'Take-back slip '}${d.docNo}`} sub={`${site} site store · ${D(d.date, true)}`} onClose={onClose}
      footer={<><span className="sp" /><Btn onClick={onClose}>{doneLabel || 'Close'}</Btn><Btn kind="pri" icon="print" onClick={() => { try { window.print(); } catch { /* printing is the browser's */ } }}>Print</Btn></>}>
      {fresh ? <Banner tone="ok"><b>{iss ? `Issued to ${d.person}.` : `Taken back from ${d.person}.`}</b> {iss ? `It has left the site stock and now shows against ${d.person} under Who holds what.` : 'It is back in the site stock.'}</Banner> : null}
      <div className="paper">
        {paperHead(iss ? 'MATERIAL ISSUE SLIP' : 'MATERIAL RETURN SLIP', d.docNo, D(d.date, true))}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', margin: '14px 0' }}>
          <div><b>Site store</b><div>{site}</div></div><div><b>{iss ? 'Issued to' : 'Returned by'}</b><div>{d.person}</div></div><div><b>Store keeper</b><div>{d.by || '—'}</div></div>
        </div>
        {d.note ? <div style={{ marginBottom: '10px' }}><b>For:</b> {d.note}</div> : null}
        <div className="pt h" style={{ gridTemplateColumns: cols }}><span>Sl</span><span>Item code</span><span>Item</span><span>Unit</span><span style={{ textAlign: 'right' }}>Qty</span></div>
        {d.lines.map((l, i) => (
          <div key={i} className="pt" style={{ gridTemplateColumns: cols }}><span>{i + 1}</span><span>{l.code}</span><span>{l.name}</span><span>{l.uom}</span><span style={{ textAlign: 'right' }}>{num(l.qty)}</span></div>
        ))}
        <div className="ack"><div>Store keeper</div><div>{iss ? 'Received by' : 'Returned by'}</div></div>
        <small>Quantities only — the site store keeps no money.</small>
      </div>
    </Modal>
  );
}

/** The keeper's own site, or why this login cannot issue from here. */
function useKeeper() {
  const { siteId, site, access } = useApp();
  const ppl = useApi(siteId ? `/consumption/holders/${siteId}` : null, [siteId]);
  const mine = siteId && (access?.keeperOf || []).map(Number).includes(Number(siteId));
  let stop = null;
  if (!siteId) stop = <Card><Empty title="No site store yet">Planning names you store keeper of a site when the site is set up.</Empty></Card>;
  else if (ppl.data && !mine) stop = <Banner tone="info">Only the store keeper of {ppl.data.site.name}, {ppl.data.keeper?.name || 'when one is named'}, issues and takes back material.</Banner>;
  return { siteId, site: ppl.data?.site || site, ppl, stop };
}

export function Issue() {
  const { user } = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const k = useKeeper();
  const stock = useApi(k.siteId ? `/consumption/issuable/${k.siteId}` : null, [k.siteId]);
  const [f, setF] = useState({ date: todayIso(), person: '', note: '' });
  const [q, setQ] = useState({});
  const [find, setFind] = useState('');
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const head = <PageHead back={{ to: '/site/stock', label: 'Store' }} title="Issue material" sub="Material out of the site store, against the name of whoever takes it." />;
  if (k.stop) return <>{head}<div className="page-body">{k.stop}</div></>;
  const err = k.ppl.error || stock.error;
  if (err) return <>{head}<div className="page-body"><ErrorNote error={err} onRetry={() => { k.ppl.reload(); stock.reload(); }} /></div></>;
  if (!k.ppl.data || !stock.data) return <>{head}<div className="page-body"><Loading what="the site store" /></div></>;
  const reset = () => { setDone(null); setQ({}); setF({ date: f.date, person: '', note: '' }); setFind(''); k.ppl.reload(); stock.reload(); };
  if (done) return <>{head}<div className="page-body" /><SlipModal d={done} site={k.site.name} fresh doneLabel="Issue more" onClose={reset} /></>;

  const who = f.person.replace(/\s+/g, ' ').trim();
  const held = k.ppl.data.held;
  const known = k.ppl.data.people.map((p) => p.person);
  const theirs = held.filter((h) => h.person === who && h.holds > 0.0005);
  const isKnown = known.includes(who);
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const all = stock.data.rows.filter((r) => N(r.on_hand) > 0.0005);
  const shown = all.filter((r) => words.every((w) => `${r.item_code} ${r.item_name}`.toLowerCase().includes(w)) || N(q[r.item_id]) > 0);
  const typed = all.filter((r) => N(q[r.item_id]) > 0);
  const over = typed.filter((r) => N(q[r.item_id]) > N(r.on_hand) + 0.0005);
  const withPeople = (id) => (who ? held.filter((h) => h.person === who && h.itemId === id) : held.filter((h) => h.itemId === id)).reduce((a, h) => a + Math.max(0, h.holds), 0);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post('/consumption/issues', { siteId: Number(k.siteId), usedOn: f.date, issuedTo: who, purpose: f.note.trim() || undefined,
        lines: typed.map((x) => ({ itemId: x.item_id, qty: N(q[x.item_id]) })) });
      toast(`${r.docNo} · ${items(typed.length)} issued to ${who}.`, 'ok');
      setDone({ kind: 'issue', docNo: r.docNo, date: f.date, person: who, by: user?.name, note: f.note.trim(),
        lines: typed.map((x) => ({ code: x.item_code, name: x.item_name, uom: x.uom, qty: N(q[x.item_id]) })) });
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <>
      {head}
      <div className="page-body">
        <div className="form" style={{ maxWidth: '860px' }}>
          <Field label="Issued to" hint={!who ? 'Pick someone this store has issued to before, or type a new name.'
            : isKnown ? `${who}${theirs.length ? ` holds ${items(theirs.length)} from this store already.` : ' holds nothing from this store right now.'}` : 'New name — it starts a line under Who holds what.'}>
            <input className="inp" list="ajp-people" value={f.person} placeholder="Name and trade, e.g. Mahesh (electrician)" onChange={(e) => setF({ ...f, person: e.target.value })} />
          </Field>
          <datalist id="ajp-people">{known.map((w) => <option key={w} value={w} />)}</datalist>
          <Field label="Issued on"><Inp type="date" value={f.date} max={todayIso()} onChange={(v) => setF({ ...f, date: v })} /></Field>
          <Field label="For (optional)"><Inp value={f.note} placeholder="e.g. DB room wiring, block B" onChange={(v) => setF({ ...f, note: v })} /></Field>
        </div>
        <Card title="What is being issued" sub={`From the ${k.site.name} site store · only items in stock are listed`} flush
          act={<input className="inp" style={{ width: '240px' }} value={find} placeholder="Find an item" aria-label="Find an item" onChange={(e) => setFind(e.target.value)} />}>
          <div className="tw"><table className="bq"><thead><tr><th style={{ width: '110px' }}>Item code</th><th>Item</th><th style={{ width: '60px' }}>Unit</th><th className="r" style={{ width: '110px' }}>In site store</th><th className="r" style={{ width: '130px' }}>{who ? 'Already with them' : 'With people'}</th><th className="r" style={{ width: '120px' }}>Issue now</th></tr></thead>
            <tbody>
              {shown.map((r) => {
                const v = q[r.item_id] || ''; const bad = N(v) > N(r.on_hand) + 0.0005; const w = withPeople(r.item_id);
                return (
                  <tr key={r.item_id} style={N(v) > 0 ? { background: 'var(--brand-soft)' } : null}>
                    <td><span className="code">{r.item_code}</span></td><td>{r.item_name}</td><td>{r.uom}</td><td className="r mono"><b>{num(r.on_hand)}</b></td><td className="r mono">{w > 0.0005 ? num(w) : '—'}</td>
                    <td><input className="inp num" placeholder="0" inputMode="decimal" aria-label={`Issue now of ${r.item_name}`} style={bad ? { borderColor: 'var(--red)' } : null} value={v} onChange={(e) => setQ({ ...q, [r.item_id]: clean(e.target.value) })} />
                      {bad ? <small className="bad-t">more than in stock</small> : null}</td>
                  </tr>
                );
              })}
              {!shown.length ? <tr><td colSpan="6" className="muted" style={{ padding: '18px' }}>{all.length ? 'No item matches.' : 'The site store holds nothing to issue. Material arrives when a delivery is received.'}</td></tr> : null}
            </tbody></table></div>
        </Card>
        <div className="card pad" style={{ display: 'flex', gap: '18px', alignItems: 'center', flexWrap: 'wrap' }}>
          <span><b className="mono" style={{ fontSize: '18px' }}>{typed.length}</b> <span className="muted">{typed.length === 1 ? 'item on this slip' : 'items on this slip'}</span></span>
          <span className="muted" style={{ flex: 1, minWidth: '220px', fontSize: '12.5px' }}>{!who ? 'Type who it is issued to.' : over.length ? 'Bring the quantities down to what is in the site store.' : typed.length ? `It leaves the site stock and shows against ${who} until they bring it back.` : 'Type a quantity against what you are handing over.'}</span>
          <Btn onClick={() => nav(-1)}>Cancel</Btn><Btn kind="pri" icon="send" disabled={busy || !who || !typed.length || over.length > 0} onClick={save}>Issue</Btn>
        </div>
      </div>
    </>
  );
}

export function TakeBack() {
  const { user } = useApp();
  const toast = useToast();
  const [params] = useSearchParams();
  const k = useKeeper();
  const [pick, setPick] = useState(params.get('person') || '');
  const [f, setF] = useState({ date: todayIso(), note: '' });
  const [q, setQ] = useState({});
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const head = <PageHead back={{ to: '/site/stock', label: 'Store' }} title="Take back" sub="What a worker brings back goes into the site stock again." />;
  if (k.stop) return <>{head}<div className="page-body">{k.stop}</div></>;
  if (k.ppl.error) return <>{head}<div className="page-body"><ErrorNote error={k.ppl.error} onRetry={k.ppl.reload} /></div></>;
  if (!k.ppl.data) return <>{head}<div className="page-body"><Loading what="who holds what" /></div></>;
  if (done) return <>{head}<div className="page-body" /><SlipModal d={done} site={k.site.name} fresh doneLabel="Done" onClose={() => { setDone(null); setQ({}); k.ppl.reload(); }} /></>;
  const ppl = k.ppl.data.people.filter((p) => p.items > 0);
  if (!ppl.length) return <>{head}<div className="page-body"><Card><Empty title="Nobody holds material from this store">Whatever you issue shows here, against the person, until they bring it back.</Empty></Card></div></>;
  const who = ppl.some((p) => p.person === pick) ? pick : ppl[0].person;
  const hold = k.ppl.data.held.filter((h) => h.person === who && h.holds > 0.0005);
  const typed = hold.filter((h) => N(q[h.itemId]) > 0);
  const over = typed.filter((h) => N(q[h.itemId]) > h.holds + 0.0005);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post('/consumption/returns', { siteId: Number(k.siteId), returnedOn: f.date, returnedBy: who, reason: f.note.trim() || undefined,
        lines: typed.map((h) => ({ itemId: h.itemId, qty: N(q[h.itemId]) })) });
      toast(`${r.docNo} · taken back from ${who}.`, 'ok');
      setDone({ kind: 'return', docNo: r.docNo, date: f.date, person: who, by: user?.name, note: f.note.trim(),
        lines: typed.map((h) => ({ code: h.code, name: h.name, uom: h.uom, qty: N(q[h.itemId]) })) });
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <>
      {head}
      <div className="page-body">
        <div className="form" style={{ maxWidth: '860px' }}>
          <Field label="Who is bringing it back"><Sel value={who} onChange={(v) => { setPick(v); setQ({}); }} options={ppl.map((p) => [p.person, `${p.person} · holds ${items(p.items)}`])} /></Field>
          <Field label="Brought back on"><Inp type="date" value={f.date} max={todayIso()} onChange={(v) => setF({ ...f, date: v })} /></Field>
          <Field label="Note (optional)"><Inp value={f.note} placeholder="e.g. unused, good condition" onChange={(v) => setF({ ...f, note: v })} /></Field>
        </div>
        <Card title={`What ${who} holds`} sub="Only what this store issued to them, less what they already brought back" flush>
          <div className="tw"><table className="bq"><thead><tr><th style={{ width: '110px' }}>Item code</th><th>Item</th><th style={{ width: '60px' }}>Unit</th><th className="r" style={{ width: '100px' }}>Issued</th><th className="r" style={{ width: '110px' }}>Brought back</th><th className="r" style={{ width: '100px' }}>Holds now</th><th className="r" style={{ width: '130px' }}>Taking back now</th></tr></thead>
            <tbody>{hold.map((h) => {
              const v = q[h.itemId] || ''; const bad = N(v) > h.holds + 0.0005;
              return (
                <tr key={h.itemId} style={N(v) > 0 ? { background: 'var(--brand-soft)' } : null}>
                  <td><span className="code">{h.code}</span></td><td>{h.name}</td><td>{h.uom}</td><td className="r mono">{num(h.issued)}</td><td className="r mono">{h.returned ? num(h.returned) : '—'}</td><td className="r mono"><b>{num(h.holds)}</b></td>
                  <td><input className="inp num" placeholder="0" inputMode="decimal" aria-label={`Taking back now of ${h.name}`} style={bad ? { borderColor: 'var(--red)' } : null} value={v} onChange={(e) => setQ({ ...q, [h.itemId]: clean(e.target.value) })} />
                    {bad ? <small className="bad-t">more than they hold</small> : null}</td>
                </tr>
              );
            })}</tbody></table></div>
        </Card>
        <div className="card pad" style={{ display: 'flex', gap: '18px', alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="muted" style={{ flex: 1, minWidth: '220px', fontSize: '12.5px' }}>{over.length ? 'Nobody can bring back more than they hold.' : typed.length ? 'It goes back into the site stock.' : 'Count what came back and type it.'}</span>
          <Btn onClick={() => setQ(Object.fromEntries(hold.map((h) => [h.itemId, String(h.holds)])))}>Fill in: everything</Btn>
          <Btn kind="pri" icon="undo" disabled={busy || !typed.length || over.length > 0} onClick={save}>Take back</Btn>
        </div>
      </div>
    </>
  );
}

export function People() {
  const { siteId, access } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [filter, setFilter] = useState('hold');
  const [who, setWho] = useState(params.get('person'));
  const [slip, setSlip] = useState(null);
  const r = useApi(siteId ? `/consumption/holders/${siteId}` : null, [siteId]);
  const head = <PageHead back={{ to: '/', label: 'Home' }} title="Who holds what" sub="Everyone the site store has issued material to, and every slip both ways." />;
  if (!siteId) return <>{head}<div className="page-body"><Card><Empty title="No site store to show">Material is issued from a site store once the site is receiving deliveries.</Empty></Card></div></>;
  if (r.error) return <>{head}<div className="page-body"><ErrorNote error={r.error} onRetry={r.reload} /></div></>;
  if (!r.data) return <>{head}<div className="page-body"><Loading what="who holds what" /></div></>;
  const { site, keeper, people, held, slips } = r.data;
  const isKeeper = (access?.keeperOf || []).map(Number).includes(Number(siteId));
  const holding = people.filter((p) => p.items > 0);
  const month = todayIso().slice(0, 7);
  const inMonth = (kind) => slips.filter((d) => d.kind === kind && String(d.date).slice(0, 7) === month).length;
  const shown = filter === 'hold' ? holding : people;
  const mine = who ? slips.filter((d) => d.person === who) : [];
  const pi = who ? held.filter((h) => h.person === who).sort((a, b) => b.holds - a.holds) : [];
  return (
    <>
      {head}
      <div className="page-body">
        <Tiles items={[{ label: 'People holding material', value: holding.length, sub: `of ${people.length} ever issued to` }, { label: 'Issue slips this month', value: inMonth('issue') },
          { label: 'Take-backs this month', value: inMonth('return') }, { label: 'Store keeper', value: keeper?.name || '—', sub: `${site.name} site store` }]} />
        <Card title="People" sub="Everyone this site store has issued material to. Click a person for everything they took and brought back." flush
          act={<Chips items={[{ label: 'Holding material', n: holding.length, on: filter === 'hold', go: () => setFilter('hold') }, { label: 'Everyone', n: people.length, on: filter === 'all', go: () => setFilter('all') }]} />}>
          <DataTable minw={640} empty="Nobody holds material from this store."
            rows={shown.map((p) => ({ w: p.person, h: p.items ? [items(p.items), 'attention'] : ['Nothing', 'neutral'], i: p.issues, r: p.returns || '—', l: p.last ? D(p.last) : '—', _s_l: String(p.last || ''), _key: p.person, onClick: () => setWho(p.person) }))}
            cols={[{ k: 'w', label: 'Person' }, { k: 'h', label: 'Holds now', kind: 'tag' }, { k: 'i', label: 'Issue slips', al: 'r' }, { k: 'r', label: 'Take-backs', al: 'r' }, { k: 'l', label: 'Last movement' }]} />
        </Card>
        <Card title="Every slip" sub="Each issue and take-back, newest first. Nothing here can be changed." flush>
          <DataTable minw={900} empty="Nothing has been issued from this store yet."
            rows={slips.map((d) => ({ d: D(d.date), _s_d: String(d.date), id: d.docNo, k: KIND[d.kind], w: d.person, what: slipWhat(d), by: d.by || '—', n: d.note || '—', _key: d.key, onClick: () => setSlip(d) }))}
            cols={[{ k: 'd', label: 'Date' }, { k: 'id', label: 'Slip', kind: 'code' }, { k: 'k', label: 'What', kind: 'tag' }, { k: 'w', label: 'Person' }, { k: 'what', label: 'Items' }, { k: 'by', label: 'Store keeper' }, { k: 'n', label: 'For / note' }]} />
        </Card>
      </div>
      {who && !slip ? (
        <Modal wide title={who} sub={`${site.name} site store · ${mine.length} ${mine.length === 1 ? 'slip' : 'slips'}`} onClose={() => setWho(null)}
          footer={<>{isKeeper && pi.some((h) => h.holds > 0.0005) ? <Btn icon="undo" onClick={() => nav(`/site/returns?person=${encodeURIComponent(who)}`)}>Take back from {who}</Btn> : null}<span className="sp" /><Btn onClick={() => setWho(null)}>Close</Btn></>}>
          <span className="lbl">What they hold now</span>
          <DataTable tools={false} rows={pi.map((h) => ({ c: h.code, i: h.name, u: h.uom, is: num(h.issued), rt: h.returned ? num(h.returned) : '—', h: h.holds > 0.0005 ? num(h.holds) : '—', hTone: h.holds > 0.0005 ? 'warn' : '', _key: h.itemId }))}
            cols={[{ k: 'c', label: 'Item code', kind: 'code' }, { k: 'i', label: 'Item' }, { k: 'u', label: 'Unit' }, { k: 'is', label: 'Issued', al: 'r' }, { k: 'rt', label: 'Brought back', al: 'r' }, { k: 'h', label: 'Holds now', al: 'r' }]} />
          <span className="lbl" style={{ marginTop: '16px' }}>History</span>
          <DataTable tools={false} rows={mine.map((d) => ({ d: D(d.date), id: d.docNo, k: KIND[d.kind], what: slipWhat(d), by: d.by || '—', _key: d.key, onClick: () => setSlip(d) }))}
            cols={[{ k: 'd', label: 'Date' }, { k: 'id', label: 'Slip', kind: 'code' }, { k: 'k', label: 'What', kind: 'tag' }, { k: 'what', label: 'Items' }, { k: 'by', label: 'Store keeper' }]} />
        </Modal>
      ) : null}
      {slip ? <SlipModal d={slip} site={site.name} onClose={() => setSlip(null)} /> : null}
    </>
  );
}
