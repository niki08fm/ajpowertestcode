import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { api, money, qtyRa, isRaText, today, ApiError, withBranch, plural, dmy, canWrite } from '../../api';
import { useApi, Empty, useToast, Loading, Modal } from '../../components/ui';
import { Btn, Card, Banner, Field, Inp, Sel } from '../../components/proto';
import { ClientModal } from './Clients';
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
/** The two steps, as the prototype heads them. */
const StepHead = ({ at }) => (
  <div className="steps" style={{ maxWidth: '640px' }}>
    {[['Site details', 'Who runs it, client, dates'], ['Work order', 'The client’s lines — now or later']].map(([t, sub], i) => {
      const n = i + 1;
      return <div key={n} className={`step ${n < at ? 'done' : n === at ? 'now' : ''}`}><b>{`Step ${n} · ${t}`}</b><small>{sub}</small></div>;
    })}
  </div>
);
const UNITS = ['m', 'nos', 'set', 'kg', 'lot', 'sqm', 'cum', 'ls'];

const blankLine = (uom) => ({ description: '', uom, qty: '', supplyRate: '', instRate: '' });
const lineTotal = (l) => (Number(l.qty) || 0) * ((Number(l.supplyRate) || 0) + (Number(l.instRate) || 0));
// RA, rate only: the client agreed a rate and no quantity. Typed as
// "RA" or as 0; saved as 0. A blank quantity is not RA, it is missing.
const isRa = (l) => isRaText(l.qty) || (String(l.qty).trim() !== '' && Number(l.qty) === 0);
const hasQty = (l) => isRa(l) || Number(l.qty) > 0;
const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** A new page for each site the form is for, so state never leaks between them. */
export default function NewSitePage() {
  const [params] = useSearchParams();
  return <NewSite key={params.get('site') || 'new'} />;
}

function NewSite() {
  const { branchId: viewing, branches, users, loadPlaces, allSites } = useApp();
  const [params] = useSearchParams();
  const existingId = Number(params.get('site')) || null;
  const { data: existing, loading: loadingExisting } = useApi(existingId ? `/sites/${existingId}` : null, [existingId]);

  const [pickedBranch, setPickedBranch] = useState(viewing ? String(viewing) : '');
  const branchId = existing ? existing.branch.id : (pickedBranch ? Number(pickedBranch) : null);
  const nav = useNavigate();
  const toast = useToast();
  const fileRef = useRef(null);

  const { data: clients, reload: reloadClients } = useApi(
    branchId ? withBranch('/masters/clients', branchId) : null, [branchId]);
  const [newClient, setNewClient] = useState(null);
  const { data: uoms } = useApi('/masters/uoms');
  const defaultUom = uoms?.find((u) => /^no/i.test(u.code))?.code || uoms?.[0]?.code || '';

  const [step, setStep] = useState(existingId ? 2 : 1);
  const [busy, setBusy] = useState(false);
  const [p, setP] = useState({
    name: '', clientId: '', headUserId: '', pmUserId: '', keeperUserId: '', gmUserId: '',
    location: '', billingAddress: '', startDate: today(), targetCompletion: '',
    clientWoNo: params.get('wo') || '', team: [],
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

  const check = () => {
    if (p.name.trim().length < 3) return 'Give the site a name';
    if (dup) return `${dup.name} (${dup.code}) already exists`;
    if (!branchId) return 'Pick the branch this site belongs to';
    if (!p.clientId) return 'Pick the client this site belongs to';
    if (!p.headUserId) return 'Choose the project engineer';
    if (!p.keeperUserId) return 'Choose the site store keeper';
    if (!p.gmUserId) return 'Choose the general manager';
    if (endBad) return 'Completion cannot be before the start date';
    return null;
  };
  /** Step 1 creates the site; the work order comes now (step 2) or later. */
  const create = async (thenWo) => {
    const why = check(); if (why) return toast(why, 'bad');
    setBusy(true);
    try {
      const site = await api.post('/sites', {
        name: p.name.trim(), branchId, clientId: Number(p.clientId),
        headUserId: Number(p.headUserId), ...(p.pmUserId ? { pmUserId: Number(p.pmUserId) } : {}),
        keeperUserId: Number(p.keeperUserId), gmUserId: Number(p.gmUserId),
        location: p.location || undefined, billingAddress: p.billingAddress || undefined,
        startDate: p.startDate || undefined, targetCompletion: p.targetCompletion || undefined,
        team: p.team,
      });
      doneRef.current = true;
      if (draft.id) api.del(`/work-orders/drafts/${draft.id}`).catch(() => {});
      loadPlaces?.();
      toast(`${p.name.trim()} created.${thenWo ? ' Step 2: the work order.' : ' Add the work order whenever it comes — from the site page.'}`, 'ok');
      nav(thenWo ? `/sites/new?site=${site.id}${p.clientWoNo ? `&wo=${encodeURIComponent(p.clientWoNo)}` : ''}` : `/sites/${site.id}`);
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
    return null;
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

  /* ------------------------------------------------------- step 1: the site */
  if (!existingId) {
    const opts = (list, label = (u) => u.name) => list.map((u) => [String(u.id), label(u)]);
    const keepers = siteUsers.filter((u) => String(u.id) !== p.headUserId || String(u.id) === p.keeperUserId);
    return (
      <>
        <PageHead back={{ to: '/sites', label: 'Sites' }} title="New site"
          sub="Name the team that runs it. The client’s work order can come now or later." />
        <div className="page-body">
          <StepHead at={1} />
          {offerBanner}
          <div className="half" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(260px, 1fr)' }}>
            <Card title="The site">
              <div className="form">
                <Field label="Branch" hint="The commercial and tax entity">
                  <Sel value={pickedBranch} blank={pickedBranch ? undefined : 'Choose the branch'} onChange={(v) => { setPickedBranch(v); setP((x) => ({ ...x, clientId: '' })); }}
                    options={(branches || []).map((b) => [String(b.id), b.name])} />
                </Field>
                <Field label="Site name" hint={dup ? 'A site with this name already exists' : ''}>
                  <Inp value={p.name} onChange={(v) => setP((x) => ({ ...x, name: v }))} placeholder="e.g. Nanakramguda block C" />
                </Field>
                <label className="field"><span>Client</span>
                  <span className="gap" style={{ flexWrap: 'nowrap' }}>
                    <Sel label="Client" blank={(clients || []).length ? 'Choose the client' : branchId ? 'No client in this branch yet' : 'Choose the branch first'}
                      value={p.clientId} onChange={(v) => setP((x) => ({ ...x, clientId: v }))} options={opts(clients || [])} />
                    <Btn kind="sm" icon="plus" title="Add a client" disabled={!branchId}
                      onClick={() => setNewClient({ name: '', branch: String(branchId), gstin: '', contact: '', phone: '', address: '' })}>New</Btn>
                  </span>
                  <small>One client belongs to one branch</small>
                </label>
                <Field label="Client work order no."><Inp value={p.clientWoNo} onChange={(v) => setP((x) => ({ ...x, clientWoNo: v }))} placeholder="their number" /></Field>
                <Field label="Project engineer" hint="Runs the site day to day. Site logins only.">
                  <Sel blank="Not yet" value={p.headUserId} onChange={(v) => setP((x) => ({ ...x, headUserId: v }))} options={opts(siteUsers)} />
                </Field>
                <Field label="Project manager" hint="Approves PRNs raised by the site team, alone">
                  <Sel blank="No PM" value={p.pmUserId} onChange={(v) => setP((x) => ({ ...x, pmUserId: v }))} options={opts(pms)} />
                </Field>
                <Field label="Site store keeper" hint="A store keeper login: receives at the site, issues to workers and takes back">
                  <Sel blank="Not yet" value={p.keeperUserId} onChange={(v) => setP((x) => ({ ...x, keeperUserId: v }))} options={opts(keepers)} />
                </Field>
                <Field label="General manager" hint="Signs level 1 on this site's BOQ, orders and bills">
                  <Sel blank="Choose the GM" value={p.gmUserId} onChange={(v) => setP((x) => ({ ...x, gmUserId: v }))} options={opts(gms)} />
                </Field>
                <Field label="Site location"><Inp value={p.location} onChange={(v) => setP((x) => ({ ...x, location: v }))} /></Field>
                <Field label="Billing address"><Inp value={p.billingAddress} onChange={(v) => setP((x) => ({ ...x, billingAddress: v }))} /></Field>
                <Field label="Project start"><Inp type="date" value={p.startDate} onChange={(v) => setP((x) => ({ ...x, startDate: v }))} /></Field>
                <Field label="Target completion" hint={endBad ? 'Completion cannot be before the start date' : ''}>
                  <Inp type="date" value={p.targetCompletion} onChange={(v) => setP((x) => ({ ...x, targetCompletion: v }))} />
                </Field>
              </div>
              <div style={{ marginTop: '14px' }}>
                <span className="lbl">Site team</span>
                <small className="muted" style={{ display: 'block', margin: '4px 0 8px' }}>They can raise PRNs and expense claims for this site. They cannot issue material.</small>
                <TeamPick people={siteUsers} value={p.team} onChange={(t) => setP((x) => ({ ...x, team: t }))} />
              </div>
              {savedNote && <small className="muted" role="status" aria-live="polite" style={{ display: 'block', marginTop: 12 }}>{savedNote}</small>}
            </Card>
            <Card title="What happens next">
              <div className="journey">
                {[['2. Work order', 'Next, or later: type it, or fill the Excel template and upload it. You can stop half way and finish later — it is kept as a draft.', 'now'],
                  ['3. BOQ', 'Build each line from items, type the estimate, choose the overrun rule.'],
                  ['4. Approval', 'The GM signs, then a different Management user.'],
                  ['5. PRNs', 'The site can ask for material against the BOQ.']].map(([l, sub, cls]) => (
                  <div key={l} className={`jstep ${cls || ''}`}><b>{l}</b><small>{sub}</small></div>
                ))}
              </div>
            </Card>
          </div>
          <div className="gap" style={{ justifyContent: 'flex-end' }}>
            <Btn onClick={() => nav('/sites')}>Cancel</Btn>
            <Btn disabled={busy} onClick={() => create(false)}>Create the site · work order later</Btn>
            <Btn kind="pri" disabled={busy} onClick={() => create(true)}>Create and go to step 2</Btn>
          </div>
        </div>
        {newClient ? <ClientModal f={newClient} set={setNewClient} branches={branches} onDone={(c) => { reloadClients(); if (c?.id) setP((x) => ({ ...x, clientId: String(c.id) })); }} /> : null}
      </>
    );
  }

  /* ------------------------------------------------------- step 2: the work order */
  const upd = (i, k, v) => setLines((ls) => ls.map((l, n) => (n === i ? { ...l, [k]: v } : l)));
  const filled = lines.filter((l) => l.description.trim()).length;
  const units = (u) => (!u || UNITS.includes(u) ? UNITS : UNITS.concat([u]));
  const inr = (n) => `₹${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN')}`;
  return (
    <>
      <PageHead back={{ to: `/sites/${existing.id}`, label: existing.name }} title="Enter the work order"
        sub={`${existing.name} · the client’s agreement, line by line`} />
      <div className="page-body">
        <StepHead at={2} />
        {offerBanner}
        {draft.savedAt && filled ? <Banner tone="info">{`Carrying on from the draft kept on ${dmy(draft.savedAt)} — ${plural(filled, 'line')}.`}</Banner> : null}
        <Banner tone="warn">Check every line before you save. The work order is the client’s legal agreement: it can be corrected until the BOQ goes for approval, and after that only through an amendment. Not finished? It is kept as a draft — come back to it.</Banner>
        <div className="form" style={{ maxWidth: '420px' }}>
          <Field label="Client work order no."><Inp value={p.clientWoNo} onChange={(v) => setP((x) => ({ ...x, clientWoNo: v }))} /></Field>
        </div>
        <Card title="Work order lines" flush
          sub={filled ? `${plural(filled, 'line')} · ${money(totals.supply + totals.inst)} · type RA in the quantity, or in Excel, for a rate-only line`
            : 'Type the lines, or download the Excel template, fill it and upload it. Once saved the work order is locked.'}
          act={(
            <div className="gap">
              <Btn kind="sm" icon="down" onClick={downloadWoTemplate}>Download Excel template</Btn>
              <Btn kind="sm" icon="up" onClick={() => fileRef.current?.click()}>Upload filled Excel</Btn>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} aria-label="Upload the filled work order"
                onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
              <Btn kind="sm" icon="plus" onClick={() => setLines((l) => [...l, blankLine(defaultUom)])}>Add a line</Btn>
            </div>
          )}>
          <div className="tw">
            <table className="bq" style={{ minWidth: '1060px', tableLayout: 'fixed' }}>
              <thead><tr>
                <th style={{ width: '58px' }}>Sl no</th><th>Description</th><th style={{ width: '92px' }}>Unit</th>
                <th className="r" style={{ width: '92px' }}>Qty</th>
                <th className="r" style={{ width: '100px', whiteSpace: 'normal' }}>Supply rate</th>
                <th className="r" style={{ width: '112px', whiteSpace: 'normal' }}>Supply amount</th>
                <th className="r" style={{ width: '100px', whiteSpace: 'normal' }}>Installation rate</th>
                <th className="r" style={{ width: '120px', whiteSpace: 'normal' }}>Installation amount</th>
                <th className="r" style={{ width: '116px', whiteSpace: 'normal' }}>Line total</th>
                <th style={{ width: '44px' }} />
              </tr></thead>
              <tbody>
                {lines.length ? lines.map((l, i) => {
                  const ra = isRa(l); const q = Number(l.qty) || 0;
                  const sa = q * (Number(l.supplyRate) || 0); const ia = q * (Number(l.instRate) || 0);
                  return (
                    <tr key={i}>
                      <td className="sn"><b>{i + 1}</b></td>
                      <td><input className="inp" value={l.description} aria-label={`Description, line ${i + 1}`} onChange={(e) => upd(i, 'description', e.target.value)} /></td>
                      <td><select className="inp" value={l.uom} aria-label={`Unit, line ${i + 1}`} onChange={(e) => upd(i, 'uom', e.target.value)}>
                        {units(l.uom).map((u) => <option key={u} value={u}>{u}</option>)}
                      </select></td>
                      <td><input className="inp num" value={l.qty} placeholder="RA" inputMode="decimal" aria-label={`Quantity, line ${i + 1}`}
                        onChange={(e) => upd(i, 'qty', e.target.value)} onBlur={(e) => isRaText(e.target.value) && upd(i, 'qty', 'RA')} /></td>
                      <td><input className="inp num" value={l.supplyRate} inputMode="decimal" aria-label={`Supply rate, line ${i + 1}`} onChange={(e) => upd(i, 'supplyRate', e.target.value.replace(/[^\d.]/g, ''))} /></td>
                      <td className="r mono calc">{ra ? 'RA' : inr(sa)}</td>
                      <td><input className="inp num" value={l.instRate} inputMode="decimal" aria-label={`Installation rate, line ${i + 1}`} onChange={(e) => upd(i, 'instRate', e.target.value.replace(/[^\d.]/g, ''))} /></td>
                      <td className="r mono calc">{ra ? 'RA' : inr(ia)}</td>
                      <td className="r mono"><b>{ra ? 'RA' : inr(sa + ia)}</b></td>
                      <td><button type="button" className="btn sm ghost" aria-label={`Remove line ${i + 1}`} title="Remove line"
                        onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))}><Icon name="x" size={14} /></button></td>
                    </tr>
                  );
                }).concat([
                  <tr key="tot" className="tot-row"><td /><td><b>Total</b><small>{`${plural(lines.length, 'line')} · RA lines carry no amount`}</small></td><td /><td /><td />
                    <td className="r mono"><b>{inr(totals.supply)}</b></td><td /><td className="r mono"><b>{inr(totals.inst)}</b></td>
                    <td className="r mono"><b>{inr(totals.supply + totals.inst)}</b></td><td /></tr>,
                ]) : <tr><td colSpan="10" className="t-empty">No lines yet. Download the template, fill it in Excel and upload it — or add lines here.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
        {savedNote && <small className="muted" role="status" aria-live="polite" style={{ color: draft.state === 'error' ? 'var(--st-stop)' : undefined }}>{savedNote}</small>}
        <div className="gap" style={{ justifyContent: 'flex-end' }}>
          <Btn onClick={() => nav(`/sites/${existing.id}`)}>Cancel</Btn>
          <Btn onClick={() => { toast('Kept as a draft. Finish it from the site page.', 'ok'); nav(`/sites/${existing.id}`); }}>Keep as draft, finish later</Btn>
          <Btn kind="pri" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Save and lock the work order'}</Btn>
        </div>
      </div>
      {imported ? (
        <Modal title="Replace or add to the lines here?" sub={imported.sheet} onClose={() => setImported(null)}
          footer={<>
            <Btn onClick={() => setImported(null)}>Cancel</Btn><span className="sp" />
            {filled ? <Btn onClick={() => applyImport(false)}>{`Add ${imported.lines.length} after them`}</Btn> : null}
            <Btn kind="pri" onClick={() => applyImport(true)}>{filled ? `Replace all ${filled}` : `Take the ${imported.lines.length} lines`}</Btn>
          </>}>
          <p style={{ margin: 0 }}>{`${filled ? `This work order already has ${plural(filled, 'line')}. ` : ''}The file has ${plural(imported.lines.length, 'line')} · ${money(imported.value)}.`}
            {imported.rateOnly > 0 && ` ${plural(imported.rateOnly, 'line')} ${imported.rateOnly === 1 ? 'is' : 'are'} RA, rate only.`}
            {imported.incomplete > 0 && ` ${plural(imported.incomplete, 'line')} came in without a quantity or rate — fill ${imported.incomplete === 1 ? 'it' : 'them'} in before saving.`}</p>
          {filled ? (
            <ul style={{ margin: 0, paddingLeft: '18px' }}>
              <li><b>Replace</b> — throw away the {filled} here and keep only the file’s lines.</li>
              <li><b>Add after them</b> — keep what is here and put the file’s lines at the end, numbered on from {filled + 1}.</li>
            </ul>
          ) : null}
        </Modal>
      ) : null}
    </>
  );
}

/** Pick the site team (design/prototype: TeamPick): chips, a search and an add list. */
function TeamPick({ people, value, onChange }) {
  const [q0, setQ] = useState('');
  const q = q0.trim().toLowerCase();
  const left = people.filter((u) => !value.includes(u.id) && (!q || u.name.toLowerCase().includes(q)));
  const name = (id) => people.find((u) => u.id === id)?.name || id;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div className="gap">
        {value.length ? value.map((id) => (
          <span key={id} className="tag info" style={{ fontSize: '12.5px', padding: '4px 4px 4px 10px', gap: '4px' }}>{name(id)}
            <button type="button" aria-label={`Remove ${name(id)}`} style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', padding: '0 6px', fontSize: '15px', lineHeight: 1 }}
              onClick={() => onChange(value.filter((x) => x !== id))}>×</button>
          </span>
        )) : <span className="muted" style={{ fontSize: '12.5px' }}>Nobody added yet</span>}
      </div>
      <div className="gap">
        <input className="inp" style={{ flex: '1 1 180px', maxWidth: '240px' }} placeholder="Search by name" aria-label="Search people to add" value={q0} onChange={(e) => setQ(e.target.value)} />
        <select className="inp" style={{ flex: '1 1 200px', maxWidth: '280px' }} aria-label="Add a person to the site team" value=""
          onChange={(e) => { if (e.target.value) { onChange(value.concat([Number(e.target.value)])); setQ(''); } }}>
          <option value="">{left.length ? `Add a person… (${left.length})` : q ? 'Nobody matches' : 'Everyone is added'}</option>
          {left.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </div>
    </div>
  );
}
