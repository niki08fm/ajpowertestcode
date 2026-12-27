import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, PageHead } from '../../App';
import { api, money, isRaText, today, ApiError, withBranch, plural, dmy, canWrite } from '../../api';
import { useApi, Empty, useToast, Loading, Modal, SearchSelect } from '../../components/ui';
import { Btn, Card, Banner, Field, Inp, Sel } from '../../components/proto';
import { ClientModal } from './Clients';
import { Icon } from '../../components/icons';
import { downloadWoTemplate } from './woTemplate';
import { personName } from '../../components/ListCard';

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
  <div className="ns-steps">
    {[['Site details', 'Who runs it, client, dates'], ['Work order', 'The client’s lines, now or later']].map(([t, sub], i) => {
      const n = i + 1;
      return <div key={n} className={`ns-step ${n < at ? 'done' : n === at ? 'now' : ''}`}><span className="n">{n < at ? '✓' : n}</span><div><b>{t}</b><small>{sub}</small></div></div>;
    })}
  </div>
);
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const D = (v, yr) => { const [y, m, d] = String(v).split('-'); return y && m ? `${+d} ${MON[+m - 1]}${yr ? ` ${y.slice(2)}` : ''}` : ''; };
const UNITS = ['m', 'nos', 'set', 'kg', 'lot', 'sqm', 'cum', 'ls'];

/** A project may have no GM or no project manager: chosen as None, never left blank. */
const NONE = 'none';
const idOr = (v) => (v && v !== NONE ? Number(v) : null);
const blankLine = (uom) => ({ description: '', uom, qty: '', supplyRate: '', instRate: '' });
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

  const [pickedBranch, setPickedBranch] = useState(viewing ? String(viewing) : (branches?.length ? String(branches[0].id) : ''));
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
        : draft.savedAt ? `Draft saved ${new Date(draft.savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
          : 'Draft kept as you type';
  const offerBanner = offer && (
    <div className="banner" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
      <span><b style={{ fontWeight: 600 }}>You have a draft</b> · {offer.project?.name || 'a new site'} · {plural((offer.lines || []).filter((l) => (l.description || '').trim()).length, 'line')} · saved {dmy(offer.savedAt)}</span>
      <span style={{ display: 'flex', gap: 8 }}>
        <button className="btn sm" onClick={discardDraft}>Start fresh</button>
        <button className="btn sm pri" onClick={() => { applyDraft(offer); setOffer(null); if ((offer.lines || []).some((l) => (l.description || '').trim())) setStep(2); }}>Continue the draft</button>
      </span>
    </div>
  );

  // people are offered by the job they do: site logins run a site, the
  // GM (or Management) answers for it
  // (everyone, if nobody of that kind has a login yet)
  const pick = (list) => (list.length ? list : users);
  const siteUsers = pick(users.filter((u) => u.department === 'Site'));
  const gms = pick(users.filter((u) => u.department === 'General Manager' || u.department === 'Management'));
  // only a Project Manager login can sign PRNs, so nobody else is offered
  const pms = users.filter((u) => u.department === 'Project Manager');

  const totals = useMemo(() => lines.reduce((a, l) => ({
    supply: a.supply + (Number(l.qty) || 0) * (Number(l.supplyRate) || 0),
    inst: a.inst + (Number(l.qty) || 0) * (Number(l.instRate) || 0),
  }), { supply: 0, inst: 0 }), [lines]);

  const dup = p.name.trim().length > 2 && (allSites || []).find((s) => norm(s.name) === norm(p.name));
  const endBad = p.targetCompletion && p.startDate && p.targetCompletion < p.startDate;

  const check = () => {
    if (p.name.trim().length < 3) return 'Give the site a name';
    if (dup) return `${dup.name} (${dup.code}) already exists`;
    if (!branchId) return 'Pick the branch this site belongs to';
    if (!p.clientId) return 'Pick the client this site belongs to';
    if (!p.headUserId) return 'Choose the project engineer';
    if (!p.keeperUserId) return 'Choose the site store keeper';
    if (!p.gmUserId) return 'Choose the general manager, or None';
    if (!p.pmUserId) return 'Choose the project manager, or None';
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
        headUserId: Number(p.headUserId), pmUserId: idOr(p.pmUserId),
        keeperUserId: Number(p.keeperUserId), gmUserId: idOr(p.gmUserId),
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
        headUserId: Number(p.headUserId), pmUserId: idOr(p.pmUserId),
        keeperUserId: Number(p.keeperUserId), gmUserId: idOr(p.gmUserId),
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
          Correct its lines from the site page until its BOQ is locked; after that it changes only through an amendment.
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
        <PageHead back={{ to: '/sites', label: 'Sites' }} title="New site" />
        <div className="page-body">
          <StepHead at={1} />
          {offerBanner}
          <div className="ns-grid">
            <section className="sh2-panel"><header><div><h3>Site details</h3></div></header>
              <div className="rv-form">
                <Field label="Branch">
                  <Sel value={pickedBranch} blank={pickedBranch ? undefined : 'Choose the branch'} onChange={(v) => { setPickedBranch(v); setP((x) => ({ ...x, clientId: '' })); }}
                    options={(branches || []).map((b) => [String(b.id), b.name])} />
                </Field>
                <Field label="Site name" hint={dup ? 'A site with this name already exists' : ''}>
                  <Inp value={p.name} onChange={(v) => setP((x) => ({ ...x, name: v }))} placeholder="e.g. Nanakramguda block C" />
                </Field>
                <label className="field"><span>Client</span>
                  <span className="gap" style={{ flexWrap: 'nowrap' }}>
                    <SearchSelect ariaLabel="Client" width="100%" empty="No client by that name"
                      placeholder={(clients || []).length ? 'Pick a client' : branchId ? 'No client in this branch yet' : 'Choose the branch first'}
                      value={p.clientId} onChange={(v) => setP((x) => ({ ...x, clientId: String(v) }))}
                      options={(clients || []).map((c) => ({ value: String(c.id), label: c.name, sub: c.gstin || undefined }))} />
                    <Btn kind="sec" icon="plus" title="Add a client" disabled={!branchId}
                      onClick={() => setNewClient({ name: '', branch: String(branchId), gstin: '', contact: '', phone: '', address: '' })}>New</Btn>
                  </span>
                </label>
                <Field label="Site location"><Inp value={p.location} onChange={(v) => setP((x) => ({ ...x, location: v }))} placeholder="Area and city" /></Field>
                <Field label="Project start"><Inp type="date" value={p.startDate} onChange={(v) => setP((x) => ({ ...x, startDate: v }))} /></Field>
                <Field label="Target completion" hint={endBad ? 'Completion cannot be before the start date' : ''}>
                  <Inp type="date" value={p.targetCompletion} onChange={(v) => setP((x) => ({ ...x, targetCompletion: v }))} />
                </Field>
                <div className="full ns-sub">Site team</div>
                <Field label="General manager">
                  <Sel blank="Pick the GM" value={p.gmUserId} onChange={(v) => setP((x) => ({ ...x, gmUserId: v }))} options={opts(gms).concat([[NONE, 'None']])} />
                </Field>
                <Field label="Project manager">
                  <Sel blank="Pick the PM" value={p.pmUserId} onChange={(v) => setP((x) => ({ ...x, pmUserId: v }))} options={opts(pms).concat([[NONE, 'None']])} />
                </Field>
                <Field label="Project engineer">
                  <Sel blank="Pick the engineer" value={p.headUserId} onChange={(v) => setP((x) => ({ ...x, headUserId: v }))} options={opts(siteUsers)} />
                </Field>
                <Field label="Site store keeper">
                  <Sel blank="Pick the keeper" value={p.keeperUserId} onChange={(v) => setP((x) => ({ ...x, keeperUserId: v }))} options={opts(keepers)} />
                </Field>
              </div>
            </section>
            <aside className="sh2-panel ns-aside">
              <small className="ns-cap">The new site</small>
              <div className="ns-id"><span className="stc-i"><Icon name="building" size={18} /></span>
                <div><b>{p.name.trim() || 'Site name'}</b><small>{`${(clients || []).find((c) => String(c.id) === p.clientId)?.name || 'Client'} · ${(branches || []).find((b) => String(b.id) === String(pickedBranch))?.name || 'Branch'}`}</small></div></div>
              <div className="rv-grid">
                <div><small>Dates</small><b>{p.startDate ? `${D(p.startDate)}${p.targetCompletion ? ` to ${D(p.targetCompletion, true)}` : ''}` : '—'}</b></div>
                <div><small>GM</small><b>{p.gmUserId === NONE ? 'None' : personName(gms.find((u) => String(u.id) === p.gmUserId)) || '—'}</b></div>
                <div><small>PM</small><b>{p.pmUserId === NONE ? 'None' : personName(pms.find((u) => String(u.id) === p.pmUserId)) || '—'}</b></div>
                <div><small>Work order</small><b>{p.clientWoNo || 'none yet'}</b></div>
                <div><small>Value</small><b>—</b></div>
              </div>
              <small className="ns-cap">Ready to create</small>
              <ul className="ns-check">{[['Site name', p.name.trim().length >= 3 && !dup], ['Client', !!p.clientId], ['General manager', !!p.gmUserId], ['Project manager', !!p.pmUserId], ['Project engineer', !!p.headUserId], ['Work order lines', false]].map(([l, ok]) => (
                <li key={l} className={ok ? 'ok' : ''}><span>{ok ? <Icon name="check" size={12} /> : null}</span>{l}</li>))}</ul>
            </aside>
          </div>
        </div>
        <div className="ns-foot">
          <span className="ns-saved">{savedNote ? <><Icon name="check" size={14} />{savedNote}</> : null}</span>
          <span className="sp" />
          <Btn kind="sec" onClick={() => nav('/sites')}>Cancel</Btn>
          <Btn kind="sec" disabled={busy} onClick={() => create(false)}>Create without work order</Btn>
          <Btn kind="pri" disabled={busy} onClick={() => create(true)}>Next: work order</Btn>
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
      <PageHead back={{ to: `/sites/${existing.id}`, label: existing.name }} title="Load the work order" sub={existing.client?.name || ''} />
      <div className="page-body">
        <StepHead at={2} />
        {offerBanner}
        {draft.savedAt && filled ? <Banner tone="info">{`Carrying on from the draft kept on ${dmy(draft.savedAt)} — ${plural(filled, 'line')}.`}</Banner> : null}
        <div className="ns-grid wide">
          <section className="sh2-panel ns-wo">
            <header>
              <div><h3>Work order</h3><small>The lines the client signed. Type them, or upload the filled sheet. They can be corrected until the BOQ is locked.</small></div>
              <Btn kind="sec" icon="down" onClick={downloadWoTemplate}>Blank sheet</Btn>
            </header>
            <div className="ns-wo-top">
              <Field label="Client work order no."><Inp value={p.clientWoNo} placeholder="As printed on the client’s order" onChange={(v) => setP((x) => ({ ...x, clientWoNo: v }))} /></Field>
              <button type="button" className="ns-drop" onClick={() => fileRef.current?.click()}>
                <Icon name="up" size={18} /><span><b>Upload the filled work order</b><small>Excel sheet from the blank template; the lines fill in below</small></span>
              </button>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} aria-label="Upload the filled work order"
                onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            <div className="ns-wol">
              <table className="lt">
                <colgroup><col style={{ width: 36 }} /><col /><col style={{ width: 92 }} /><col style={{ width: 74 }} /><col style={{ width: 100 }} /><col style={{ width: 100 }} /><col style={{ width: 92 }} /><col style={{ width: 38 }} /></colgroup>
                <thead><tr><th style={{ width: 40 }}>Sl</th><th>Description</th><th style={{ width: 86 }}>Unit</th><th className="r" style={{ width: 78 }}>Qty</th>
                  <th className="r" style={{ width: 104 }}>Supply rate</th><th className="r" style={{ width: 104 }}>Install rate</th><th className="r" style={{ width: 96 }}>Value</th><th style={{ width: 40 }} /></tr></thead>
                <tbody>
                  {lines.map((l, i) => {
                    const ra = isRa(l); const q = Number(l.qty) || 0;
                    const v = q * ((Number(l.supplyRate) || 0) + (Number(l.instRate) || 0));
                    return (
                      <tr key={i}>
                        <td className="muted">{i + 1}</td>
                        <td><input className="inp sm" value={l.description} placeholder="What the client asked for" aria-label={`Description, line ${i + 1}`} onChange={(e) => upd(i, 'description', e.target.value)} /></td>
                        <td><select className="inp sm" value={l.uom} aria-label={`Unit, line ${i + 1}`} onChange={(e) => upd(i, 'uom', e.target.value)}>
                          {units(l.uom).map((u) => <option key={u} value={u}>{u}</option>)}</select></td>
                        <td><input className="inp sm r" value={l.qty} placeholder="RA" inputMode="decimal" aria-label={`Quantity, line ${i + 1}`}
                          onChange={(e) => upd(i, 'qty', e.target.value)} onBlur={(e) => isRaText(e.target.value) && upd(i, 'qty', 'RA')} /></td>
                        <td><input className="inp sm r" value={l.supplyRate} inputMode="decimal" aria-label={`Supply rate, line ${i + 1}`} onChange={(e) => upd(i, 'supplyRate', e.target.value.replace(/[^\d.]/g, ''))} /></td>
                        <td><input className="inp sm r" value={l.instRate} inputMode="decimal" aria-label={`Installation rate, line ${i + 1}`} onChange={(e) => upd(i, 'instRate', e.target.value.replace(/[^\d.]/g, ''))} /></td>
                        <td className="r">{ra ? 'RA' : v ? inr(v) : '—'}</td>
                        <td>{lines.length > 1 ? <button type="button" className="dv-ib" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))}><Icon name="x" size={15} /></button> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="ns-wolf"><Btn kind="sec" icon="plus" onClick={() => setLines((l) => [...l, blankLine(defaultUom)])}>Add a line</Btn><span className="sp" /><b>{`Total ${inr(totals.supply + totals.inst)}`}</b></div>
          </section>
          <aside className="sh2-panel ns-aside">
            <small className="ns-cap">The new site</small>
            <div className="ns-id"><span className="stc-i"><Icon name="building" size={18} /></span>
              <div><b>{existing.name}</b><small>{`${existing.client?.name || 'Client'} · ${existing.branch?.name || ''}`}</small></div></div>
            <div className="rv-grid">
              <div><small>Dates</small><b>{existing.startDate ? `${D(existing.startDate)}${existing.targetCompletion ? ` to ${D(existing.targetCompletion, true)}` : ''}` : '—'}</b></div>
              <div><small>GM</small><b>{personName(existing.gm) || 'None'}</b></div>
              <div><small>Work order</small><b>{p.clientWoNo || 'none yet'}</b></div>
              <div><small>Value</small><b>{totals.supply + totals.inst ? `₹${Math.round(totals.supply + totals.inst).toLocaleString('en-IN')}` : '—'}</b></div>
            </div>
            <small className="ns-cap">Ready to create</small>
            <ul className="ns-check">{[['Site name', true], ['Client', !!existing.client], ['Project engineer', !!existing.head], ['Work order lines', filled > 0]].map(([l, ok]) => (
              <li key={l} className={ok ? 'ok' : ''}><span>{ok ? <Icon name="check" size={12} /> : null}</span>{l}</li>))}</ul>
          </aside>
        </div>
      </div>
      <div className="ns-foot">
        <span className="ns-saved" role="status" aria-live="polite" style={{ color: draft.state === 'error' ? 'var(--st-stop)' : undefined }}>{savedNote ? <><Icon name="check" size={14} />{savedNote}</> : null}</span>
        <span className="sp" />
        <Btn kind="sec" onClick={() => { toast('Kept as a draft. Finish it from the site page.', 'ok'); nav(`/sites/${existing.id}`); }}>Keep as draft</Btn>
        <Btn kind="pri" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Save work order'}</Btn>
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
