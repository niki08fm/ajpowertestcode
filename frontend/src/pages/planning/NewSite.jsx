import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { api, money, qtyRa, isRaText, today, ApiError, withBranch, plural, dmy, canWrite } from '../../api';
import {
  useApi, Card, Field, Banner, Empty, useToast, ClientPicker, Loading,
} from '../../components/ui';
import { Icon } from '../../components/icons';
import { downloadWoTemplate } from './woTemplate';

/**
 * Creating a site is two steps because that is how it happens: agree
 * who the project belongs to, then load the work order the client
 * signed. A long work order takes days to type, so both steps are kept
 * as a draft on the server as Planning types (saved on their own a
 * moment after each change) and the draft becomes the site and its
 * work order when it is created.
 *
 * A site that was created without its work order (?site=ID) opens
 * straight on step 2, and only the work order is saved.
 */
const Steps = ({ step }) => (
  <div className="wiz">
    <div className={`s ${step === 1 ? 'on' : 'done'}`}><b>{step > 1 ? '✓' : '1'}</b><span>The project</span></div>
    <div className="ln" />
    <div className={`s ${step === 2 ? 'on' : ''}`}><b>2</b><span>The work order</span></div>
  </div>
);

const blankLine = (uom) => ({ description: '', uom, qty: '', supplyRate: '', instRate: '' });
const lineTotal = (l) => (Number(l.qty) || 0) * ((Number(l.supplyRate) || 0) + (Number(l.instRate) || 0));
// RA, rate only: the client agreed a rate and no quantity. Typed as
// "RA" or as 0; saved as 0. A blank quantity is not RA, it is missing.
const isRa = (l) => isRaText(l.qty) || (String(l.qty).trim() !== '' && Number(l.qty) === 0);
const hasQty = (l) => isRa(l) || Number(l.qty) > 0;
const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export default function NewSite() {
  const { branchId: viewing, branches, users, loadPlaces, allSites } = useApp();
  const [params] = useSearchParams();
  const existingId = Number(params.get('site')) || null;
  const { data: existing, loading: loadingExisting } = useApi(existingId ? `/sites/${existingId}` : null, [existingId]);

  const [pickedBranch, setPickedBranch] = useState(viewing ? String(viewing) : '');
  const branchId = existing ? existing.branch.id : (pickedBranch ? Number(pickedBranch) : null);
  const nav = useNavigate();
  const toast = useToast();
  const fileRef = useRef(null);

  const { data: clients } = useApi(
    branchId ? withBranch('/masters/clients', branchId) : null, [branchId]);
  const { data: uoms } = useApi('/masters/uoms');
  const defaultUom = uoms?.find((u) => /^no/i.test(u.code))?.code || uoms?.[0]?.code || '';

  const [step, setStep] = useState(existingId ? 2 : 1);
  const [busy, setBusy] = useState(false);
  const [p, setP] = useState({
    name: '', clientId: '', headUserId: '', pmUserId: '', keeperUserId: '', gmUserId: '',
    location: '', billingAddress: '', startDate: today(), targetCompletion: '',
    clientWoNo: '', team: [],
  });
  const [lines, setLines] = useState([]);
  const [imported, setImported] = useState(null);
  const [hot, setHot] = useState(false);

  useEffect(() => {
    if (step === 2 && !lines.length && defaultUom) setLines([blankLine(defaultUom)]);
  }, [step, lines.length, defaultUom]);

  /* ------------------------------------------------ the draft, kept as you type */
  const mayDraft = canWrite('/work-orders/drafts');
  const [draft, setDraft] = useState({ id: null, savedAt: null, state: 'idle' });
  const [offer, setOffer] = useState(null);       // a draft found on opening a new site
  const doneRef = useRef(false);
  const lookedRef = useRef(false);
  const applyDraft = (d) => {
    setDraft({ id: d.id, savedAt: d.savedAt, state: 'saved' });
    if (d.project) {
      const { branch, ...rest } = d.project;
      setP((x) => ({ ...x, ...rest }));
      if (branch) setPickedBranch(String(branch));
    }
    if (d.clientWoNo) setP((x) => ({ ...x, clientWoNo: d.clientWoNo }));
    if (d.lines?.length) setLines(d.lines);
  };
  useEffect(() => {
    if (!mayDraft || lookedRef.current || (existingId && loadingExisting)) return;
    lookedRef.current = true;
    api.get(`/work-orders/drafts/current${existingId ? `?siteId=${existingId}` : ''}`)
      .then((d) => { if (!d) return; if (existingId) applyDraft(d); else setOffer(d); })
      .catch(() => {});
  }, [mayDraft, existingId, loadingExisting]); // eslint-disable-line react-hooks/exhaustive-deps
  const typed = lines.some((l) => (l.description || '').trim()) || (!existingId && p.name.trim().length > 0);
  useEffect(() => {
    if (!mayDraft || offer || !typed || doneRef.current || existing?.workOrder) return undefined;
    const t = setTimeout(async () => {
      if (doneRef.current) return;
      setDraft((d) => ({ ...d, state: 'saving' }));
      try {
        const d = await api.put('/work-orders/drafts', {
          siteId: existingId || null,
          clientWoNo: p.clientWoNo || null,
          project: existingId ? null : { ...p, branch: pickedBranch || null },
          lines: lines.map((l) => ({
            description: l.description || '', uom: l.uom || '', qty: String(l.qty ?? ''),
            supplyRate: String(l.supplyRate ?? ''), instRate: String(l.instRate ?? ''),
          })),
        });
        if (!doneRef.current) setDraft({ id: d.id, savedAt: d.savedAt, state: 'saved' });
      } catch {
        setDraft((d) => ({ ...d, state: 'error' }));
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [lines, p, pickedBranch, offer, typed, mayDraft]); // eslint-disable-line react-hooks/exhaustive-deps
  const discardDraft = async () => {
    try { if (offer) await api.del(`/work-orders/drafts/${offer.id}`); } catch { /* it may be gone already */ }
    setOffer(null);
  };
  const savedNote = !mayDraft ? null
    : draft.state === 'saving' ? 'Saving the draft…'
      : draft.state === 'error' ? 'Draft not saved — check the connection; it retries on your next change'
        : draft.savedAt ? `Draft saved ${dmy(draft.savedAt)} ${new Date(draft.savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
          : 'Your typing is kept as a draft as you go';
  const offerBanner = offer && (
    <div className="banner" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
      <span><b style={{ fontWeight: 600 }}>You have a draft</b> · {offer.project?.name || 'a new site'} · {plural((offer.lines || []).filter((l) => (l.description || '').trim()).length, 'line')} · saved {dmy(offer.savedAt)}</span>
      <span style={{ display: 'flex', gap: 8 }}>
        <button className="btn sm" onClick={discardDraft}>Start fresh</button>
        <button className="btn sm pri" onClick={() => { applyDraft(offer); setOffer(null); if ((offer.lines || []).some((l) => (l.description || '').trim())) setStep(2); }}>Continue the draft</button>
      </span>
    </div>
  );

  const set = (k) => (e) => setP((x) => ({ ...x, [k]: e.target.value }));
  // people are offered by the job they do: site logins run a site, the
  // GM (or Management) answers for it
  // (everyone, if nobody of that kind has a login yet)
  const pick = (list) => (list.length ? list : users);
  const siteUsers = pick(users.filter((u) => u.department === 'Site'));
  const gms = pick(users.filter((u) => u.department === 'General Manager' || u.department === 'Management'));
  // only a Project Manager login can sign PRNs, so nobody else is offered
  const pms = users.filter((u) => u.department === 'Project Manager');
  const free = users.filter((u) => !p.team.includes(u.id)
    && ![p.headUserId, p.pmUserId, p.keeperUserId, p.gmUserId].map(Number).includes(u.id));

  const totals = useMemo(() => lines.reduce((a, l) => ({
    supply: a.supply + (Number(l.qty) || 0) * (Number(l.supplyRate) || 0),
    inst: a.inst + (Number(l.qty) || 0) * (Number(l.instRate) || 0),
  }), { supply: 0, inst: 0 }), [lines]);

  const dup = p.name.trim().length > 2 && (allSites || []).find((s) => norm(s.name) === norm(p.name));
  const endBad = p.targetCompletion && p.startDate && p.targetCompletion < p.startDate;
  const checks = [
    [p.name.trim().length > 2 && !dup, 'A name no other site has'],
    [!!p.clientId, 'A client of this branch'],
    [!!p.headUserId && !!p.keeperUserId, 'A project engineer and a store keeper'],
    [!!p.pmUserId, 'The project manager'],
    [!!p.gmUserId, 'The general manager'],
    [!endBad, 'Completion after the start date'],
    [step === 2 && lines.some((l) => l.description.trim()), 'The work order lines'],
  ];

  const next = () => {
    if (p.name.trim().length < 3) return toast('Give the site a name', 'bad');
    if (dup) return toast(`${dup.name} (${dup.code}) already exists`, 'bad');
    if (!branchId) return toast('Pick the branch this site belongs to', 'bad');
    if (!p.clientId) return toast('Pick the client this site belongs to', 'bad');
    if (!p.headUserId) return toast('Choose the project engineer', 'bad');
    if (!p.pmUserId) return toast('Choose the project manager', 'bad');
    if (!p.keeperUserId) return toast('Choose the site store keeper', 'bad');
    if (!p.gmUserId) return toast('Choose the general manager', 'bad');
    if (endBad) return toast('Completion cannot be before the start date', 'bad');
    return setStep(2);
  };

  const readFile = async (file) => {
    if (!file) return;
    try {
      const r = await api.upload('/work-orders/parse', file);
      setImported(r);
    } catch (e) {
      toast(e.message, 'bad');
    }
  };

  const applyImport = (replace) => {
    const rows = imported.lines.map((l) => ({
      description: l.description, uom: l.uom,
      qty: l.qty === 0 ? 'RA' : l.qty || '', supplyRate: l.supplyRate || '', instRate: l.instRate || '',
    }));
    setLines(replace ? rows : lines.filter((l) => l.description.trim()).concat(rows));
    toast(`${plural(rows.length, 'line')} ${replace ? 'imported' : 'added'}`, 'ok');
    setImported(null);
  };

  const submit = async () => {
    const clean = lines.filter((l) => l.description.trim());
    if (!clean.length) return toast('Add at least one work order line', 'bad');
    const bad = clean.find((l) => !hasQty(l) || (!Number(l.supplyRate) && !Number(l.instRate)));
    if (bad) return toast(`"${bad.description.slice(0, 40)}" needs a quantity (or RA) and a rate`, 'bad');

    setBusy(true);
    doneRef.current = true;
    try {
      const site = existing || await api.post('/sites', {
        name: p.name.trim(), branchId, clientId: Number(p.clientId),
        headUserId: Number(p.headUserId), pmUserId: Number(p.pmUserId),
        keeperUserId: Number(p.keeperUserId), gmUserId: Number(p.gmUserId),
        location: p.location || undefined, billingAddress: p.billingAddress || undefined,
        startDate: p.startDate || undefined, targetCompletion: p.targetCompletion || undefined,
        team: p.team,
      });
      await api.post('/work-orders', {
        siteId: site.id, clientWoNo: p.clientWoNo || undefined, draftId: draft.id || undefined,
        woDate: (existing ? today() : p.startDate) || today(),
        lines: clean.map((l) => ({
          description: l.description.trim(), uom: l.uom,
          qty: isRa(l) ? 0 : Number(l.qty), supplyRate: Number(l.supplyRate) || 0, instRate: Number(l.instRate) || 0,
        })),
      });
      toast(existing ? `Work order loaded for ${site.name}. Next: prepare its BOQ.`
        : `${site.name} is live · ${site.code}. Next: prepare its BOQ.`, 'ok');
      loadPlaces?.();   // so the site team's cards include it straight away
      nav(`/sites/${site.id}`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not save', 'bad');
      doneRef.current = false;
      setBusy(false);
    }
  };

  if (existingId && loadingExisting) return <Loading what="the site" />;
  if (existing?.workOrder) {
    return (
      <div className="page-body" style={{ paddingTop: 26 }}>
        <Empty title={`${existing.name} already has its work order`}>
          Correct its lines from the site page until its BOQ is approved; after that it changes only through an amendment.
        </Empty>
      </div>
    );
  }

  /* ------------------------------------------------------- step 1 */
  if (step === 1) {
    return (
      <>
        <PageHead back={{ to: '/sites', label: 'Sites' }} title="New site"
          sub="Who the project belongs to, then the work order it runs on. Everything you type is kept as a draft until the site is created." />
        <div className="page-body">
          <Steps step={1} />
          {offerBanner}
          <section className="grid2">
            <Card className="pad" >
              <div className="row2">
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Branch</label>
                  <div className="fchips">
                    {(branches || []).map((b) => (
                      <button key={b.id} type="button" className="fchip" aria-pressed={String(b.id) === pickedBranch}
                        onClick={() => { setPickedBranch(String(b.id)); setP((x) => ({ ...x, clientId: '' })); }}>
                        {b.name}
                      </button>
                    ))}
                  </div>
                  <div className="hint">Decides which clients, GM and store the site can be given.</div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                <Field label="Site name" bad={!!dup}
                  hint={dup ? `${dup.name} (${dup.code}) already exists. Checked ignoring case and punctuation.`
                    : 'Checked against every site you already have, ignoring case and punctuation.'}>
                  <input className={`inp ${dup ? 'bad' : ''}`} value={p.name} onChange={set('name')} autoFocus
                    placeholder="e.g. Madhapur office fit-out, floors 3–5" />
                </Field>
                </div>
                <Field label="Client">
                  {branchId
                    ? <ClientPicker value={p.clientId} branchId={branchId} width="100%"
                        onChange={(v) => setP((x) => ({ ...x, clientId: v }))} />
                    : <select className="inp" disabled><option>Choose the branch first</option></select>}
                </Field>
                <Field label="Client work order no.">
                  <input className="inp code" value={p.clientWoNo} onChange={set('clientWoNo')}
                    placeholder="e.g. LVH/EL/2026/031" />
                </Field>
                <Field label="Project engineer" hint="Runs the site day to day. Site logins only.">
                  <select className="inp" value={p.headUserId} onChange={set('headUserId')}>
                    <option value="">— choose —</option>
                    {siteUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </Field>
                <Field label="Project manager"
                  hint={pms.length ? 'Oversees the project, and approves every PRN raised on it by anyone else.'
                    : 'Nobody has a Project Manager login yet — Management makes one under Users & access.'}
                  bad={!pms.length}>
                  <select className="inp" value={p.pmUserId} onChange={set('pmUserId')}>
                    <option value="">— choose —</option>
                    {pms.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </Field>
                <Field label="Site store keeper" hint="Receives deliveries at the site and is the only one who issues material.">
                  <select className="inp" value={p.keeperUserId} onChange={set('keeperUserId')}>
                    <option value="">— choose —</option>
                    {siteUsers.filter((u) => String(u.id) !== p.headUserId)
                      .map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </Field>
                <Field label="General manager" hint="Signs level 1 on this site's BOQ and bills — and on a PRN only when the project manager raised it.">
                  <select className="inp" value={p.gmUserId} onChange={set('gmUserId')}>
                    <option value="">— choose —</option>
                    {gms.map((u) => <option key={u.id} value={u.id}>{u.name} — {u.department}</option>)}
                  </select>
                </Field>
                <Field label="Site team" hint="They can raise PRNs and expense claims for this site. They cannot issue material.">
                  <select className="inp" value="" onChange={(e) => {
                    const uid = Number(e.target.value);
                    if (uid) setP((x) => ({ ...x, team: [...x.team, uid] }));
                  }}>
                    <option value="">— add a person —</option>
                    {free.map((u) => <option key={u.id} value={u.id}>{u.name} — {u.department}</option>)}
                  </select>
                </Field>
                <div className="chips" style={{ gridColumn: '1 / -1', marginTop: -6, marginBottom: 12, minHeight: 28 }}>
                  {p.team.map((uid) => {
                    const u = users.find((x) => x.id === uid);
                    return (
                      <span className="chip" key={uid}>
                        {u?.name}
                        <button type="button" title="Remove" aria-label={`Remove ${u?.name}`}
                          onClick={() => setP((x) => ({ ...x, team: x.team.filter((t) => t !== uid) }))}><Icon name="x" size={13} /></button>
                      </span>
                    );
                  })}
                </div>
                <Field label="Site location">
                  <input className="inp" value={p.location} onChange={set('location')} placeholder="where the work is" />
                </Field>
                <Field label="Billing address">
                  <input className="inp" value={p.billingAddress} onChange={set('billingAddress')} placeholder="printed on every RA bill" />
                </Field>
                <Field label="Project start">
                  <input className="inp" type="date" value={p.startDate} onChange={set('startDate')} />
                </Field>
                <Field label="Target completion" hint={endBad ? 'Completion cannot be before the start date' : undefined} bad={endBad}>
                  <input className={`inp ${endBad ? 'bad' : ''}`} type="date" value={p.targetCompletion} onChange={set('targetCompletion')} />
                </Field>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', paddingTop: 14, borderTop: '1px solid var(--line-2)' }}>
                <button className="btn" onClick={() => nav('/sites')}>Cancel</button>
                <button className="btn pri" onClick={next}>Add the work order</button>
              </div>
            </Card>

            <Card className="pad sticky">
              <h3 style={{ fontSize: 19, marginBottom: 12 }}>What happens next</h3>
              <p style={{ margin: '0 0 14px', fontSize: 14, lineHeight: 1.6 }}>
                The work order is the contract. Once it is loaded, every quantity downstream (BOQ, PRN,
                purchase order, client bill) is measured against it, and it can only change through an
                amendment.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {checks.map(([ok, t]) => (
                  <div key={t} style={{ display: 'grid', gridTemplateColumns: '18px minmax(0, 1fr)', gap: 8, fontSize: 13.5 }}>
                    <span className="code" style={{ color: ok ? 'var(--g)' : 'var(--muted)' }}>{ok ? '✓' : '○'}</span>
                    <span style={{ color: ok ? 'var(--ink)' : 'var(--muted)' }}>{t}</span>
                  </div>
                ))}
              </div>
            </Card>
          </section>
        </div>
      </>
    );
  }

  /* ------------------------------------------------------- step 2 */
  const upd = (i, k, v) => setLines((ls) => ls.map((l, n) => (n === i ? { ...l, [k]: v } : l)));
  // fit a text box to what is in it
  const grow = (el) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; } };
  const who = existing
    ? `${existing.name} · ${existing.client?.name || 'no client'} · ${existing.branch.name}`
    : `${p.name} · ${(clients || []).find((c) => c.id === Number(p.clientId))?.name || ''} · ${(branches || []).find((b) => b.id === branchId)?.name || ''}`;

  return (
    <>
      <PageHead back={existing ? { to: `/sites/${existing.id}`, label: existing.name } : { to: '/sites', label: 'Sites' }}
        title={existing ? 'Load the work order' : 'New site'}
        sub={existing ? 'The client\'s work order for this site. It can be corrected until its BOQ is approved; after that it changes only through an amendment.'
          : 'Who the project belongs to, then the work order it runs on. Everything you type is kept as a draft until the site is created.'} />
      <div className="page-body">
        {!existing && <Steps step={2} />}
        {offerBanner}
        <div className="banner" style={{ justifyContent: 'space-between' }}>
          <span><b style={{ fontWeight: 600 }}>{who.split(' · ')[0]}</b> · {who.split(' · ').slice(1).join(' · ')}</span>
          {!existing && <button className="btn sm" style={{ background: 'var(--card)', borderColor: 'var(--line)' }} onClick={() => setStep(1)}>Edit the project</button>}
        </div>
        {existing && (
          <Field label="Client work order no.">
            <input className="inp code" style={{ maxWidth: 320, background: 'var(--card)' }} value={p.clientWoNo}
              onChange={set('clientWoNo')} placeholder="e.g. LVH/EL/2026/031" />
          </Field>
        )}

        <Card
          title="Work order lines"
          sub="Amounts are worked out for you: quantity × rate."
          actions={(
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn sm" onClick={downloadWoTemplate}>Download template</button>
              <button className="btn sm pri" onClick={() => setLines((l) => [...l, blankLine(defaultUom)])}>Add line</button>
            </div>
          )}
        >
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.txt" style={{ display: 'none' }}
            onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />

          <div className="pad" style={{ paddingBottom: 0 }}>
            <div role="button" tabIndex={0} onClick={() => fileRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click(); }}
              onDragOver={(e) => { e.preventDefault(); setHot(true); }}
              onDragLeave={() => setHot(false)}
              onDrop={(e) => { e.preventDefault(); setHot(false); readFile(e.dataTransfer.files?.[0]); }}
              style={{
                border: `2px dashed ${hot ? 'var(--brand)' : 'var(--line)'}`,
                background: hot ? 'var(--brand-soft)' : 'transparent',
                borderRadius: 10, padding: '22px 16px', textAlign: 'center', cursor: 'pointer',
              }}>
              <b>Drop the client's work order here</b>, or click to browse
              <div style={{ fontSize: 12.5, opacity: 0.7, marginTop: 4 }}>
                .xlsx or .csv — the client's own sheet, or our template filled in
              </div>
            </div>
          </div>

          {imported && (
            <div style={{ padding: '0 20px 12px' }}>
              <Banner kind="ok"
                action={(
                  <span style={{ display: 'flex', gap: 8 }}>
                    <button className="btn sm" onClick={() => applyImport(true)}>Replace the lines</button>
                    <button className="btn sm" onClick={() => applyImport(false)}>Add to what's there</button>
                    <button className="btn sm" onClick={() => setImported(null)}>Cancel</button>
                  </span>
                )}>
                <b>{plural(imported.lines.length, 'line')}</b> read from {imported.sheet} · {money(imported.value)}.
                {imported.rateOnly > 0 && ` ${plural(imported.rateOnly, 'line')} ${imported.rateOnly === 1 ? 'is' : 'are'} RA, rate only.`}
                {imported.incomplete > 0 && ` ${plural(imported.incomplete, 'line')} came in without a quantity or rate; fill ${imported.incomplete === 1 ? 'it' : 'them'} in before saving (RA if there is no quantity).`}
                <div style={{ fontSize: 12.5, marginTop: 4 }}>
                  First lines: {imported.lines.slice(0, 3).map((l) => `${l.description} (${l.qty == null ? '—' : qtyRa(l.qty)} ${l.uom})`).join('; ')}
                  {imported.lines.length > 3 ? '…' : ''}
                </div>
              </Banner>
            </div>
          )}

          <div className="tw">
            <table className="sheet" style={{ minWidth: 1100 }}>
              <thead>
                <tr>
                  <th style={{ width: 48 }}>S.No</th>
                  <th style={{ minWidth: 340 }}>Line name</th>
                  <th style={{ width: 96 }}>Unit</th>
                  <th className="rt" style={{ width: 92 }}>Qty</th>
                  <th className="rt" style={{ width: 108 }}>Supply rate</th>
                  <th className="rt" style={{ width: 118 }}>Supply amt</th>
                  <th className="rt" style={{ width: 108 }}>Inst. rate</th>
                  <th className="rt" style={{ width: 118 }}>Inst. amt</th>
                  <th className="rt" style={{ width: 120 }}>Line total</th>
                  <th style={{ width: 40 }} />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const part = l.description.trim() && (!hasQty(l) || (!Number(l.supplyRate) && !Number(l.instRate)));
                  const ra = isRa(l);
                  return (
                    <tr key={i} style={{ verticalAlign: 'top', ...(part ? { background: 'var(--ybg)' } : {}) }}>
                      <td className="mono" style={{ color: 'var(--muted)' }}>{i + 1}</td>
                      <td>
                        {/* a client's line is often a paragraph: the box grows
                            with it, so the whole of it can be read while typing */}
                        <textarea className="inp line-name" rows={1} value={l.description}
                          ref={grow} onInput={(e) => grow(e.target)}
                          onChange={(e) => upd(i, 'description', e.target.value)}
                          placeholder="as written on the client work order" />
                      </td>
                      <td>
                        <select className="inp mono" value={l.uom} onChange={(e) => upd(i, 'uom', e.target.value)}>
                          {(uoms || []).map((u) => <option key={u.id} value={u.code}>{u.code}</option>)}
                          {l.uom && !(uoms || []).some((u) => u.code === l.uom) && <option value={l.uom}>{l.uom}</option>}
                        </select>
                      </td>
                      <td>
                        {/* a number, or RA where the client agreed only a rate */}
                        <input className="inp rt" type="text" value={l.qty} placeholder="qty / RA"
                          title="The quantity, or RA (rate only) where the client agreed a rate and no quantity"
                          onChange={(e) => upd(i, 'qty', e.target.value)}
                          onBlur={(e) => isRaText(e.target.value) && upd(i, 'qty', 'RA')} />
                      </td>
                      <td><input className="inp rt" type="number" min="0" step="any" value={l.supplyRate}
                        onChange={(e) => upd(i, 'supplyRate', e.target.value)} /></td>
                      <td className="rt calc">{ra ? 'RA' : money((Number(l.qty) || 0) * (Number(l.supplyRate) || 0))}</td>
                      <td><input className="inp rt" type="number" min="0" step="any" value={l.instRate}
                        onChange={(e) => upd(i, 'instRate', e.target.value)} /></td>
                      <td className="rt calc">{ra ? 'RA' : money((Number(l.qty) || 0) * (Number(l.instRate) || 0))}</td>
                      <td className="rt mono" style={{ fontWeight: 600 }}>{ra ? 'RA' : money(lineTotal(l))}</td>
                      <td>
                        <button className="btn sm ghost" title="Remove line" aria-label={`Remove line ${i + 1}`}
                          onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, n) => n !== i) : [blankLine(defaultUom)]))}><Icon name="x" size={14} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, padding: '14px 20px', borderTop: '1px solid var(--line)', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span>{plural(lines.filter((l) => l.description.trim()).length, 'line')} · supply {money(totals.supply)} · installation {money(totals.inst)}</span>
              {savedNote && <span role="status" aria-live="polite" style={{ color: draft.state === 'error' ? 'var(--red, #b42318)' : 'var(--muted)' }}>{savedNote}</span>}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="code" style={{ fontSize: 18, fontWeight: 600 }}>{money(totals.supply + totals.inst)}</span>
              {!existing && <button className="btn" onClick={() => setStep(1)}>Back</button>}
              <button className="btn pri" onClick={submit} disabled={busy}>
                {busy ? 'Saving…' : existing ? 'Load the work order' : 'Create the site'}
              </button>
            </div>
          </div>
        </Card>
        <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
          Headers are matched on their wording (description, particulars, scope of work; qty; supply or
          material rate; installation, erection or labour rate), so the client's own sheet usually imports untouched.
          Where the client agreed a rate and no quantity, type <b>RA</b> (rate only) in Qty; the site can indent
          against an RA line as the work needs, unless its BOQ is a hard stop.
        </div>
      </div>
    </>
  );
}
