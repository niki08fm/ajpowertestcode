import { useState } from 'react';
import { Modal, useToast } from './ui';
import { Btn } from './proto';
import { Icon } from './icons';
import { saveFile } from '../lib/reportFiles';
import { D, todayIso } from '../lib/fmt';

/**
 * Bill photos (design/prototype: PhotoPick, PhotoStrip, PhotoView).
 * Taken with the phone camera or picked from files, made smaller before
 * they are sent: a photo becomes a JPEG of about 1100 px, a PDF must be
 * under 1.5 MB. Each photo is { name, type, src } with src a data URL.
 */
export const MAX_PHOTOS = 6;

const shrink = (file) => new Promise((ok, bad) => {
  if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) {
    if (file.size > 1.5e6) { bad(new Error(`${file.name} is over 1.5 MB. Take a photo of the bill instead.`)); return; }
    const rd = new FileReader();
    rd.onload = () => ok({ name: file.name, type: 'application/pdf', src: rd.result });
    rd.onerror = () => bad(new Error(`Could not read ${file.name}`));
    rd.readAsDataURL(file);
    return;
  }
  if (!/^image\//.test(file.type)) { bad(new Error(`${file.name} is not a photo or a PDF`)); return; }
  const url = URL.createObjectURL(file); const img = new Image();
  img.onload = () => {
    const k = Math.min(1, 1100 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    ok({ name: `${(file.name || 'photo').replace(/\.[^.]+$/, '')}.jpg`, type: 'image/jpeg', src: c.toDataURL('image/jpeg', 0.65) });
  };
  img.onerror = () => { URL.revokeObjectURL(url); bad(new Error(`Could not open ${file.name} as a photo`)); };
  img.src = url;
});

const Thumb = ({ x }) => (x.type === 'application/pdf'
  ? <span className="ph-pdf">PDF<small>{x.name}</small></span>
  : <img src={x.src} alt={x.name} />);

function PhotoView({ list, i, set, title }) {
  const toast = useToast();
  const x = list[i];
  const save = async () => {
    try {
      const b = await (await fetch(x.src)).blob();
      const ext = x.type === 'application/pdf' ? '.pdf' : '.jpg';
      const r = await saveFile(x.name.replace(/\.[^.]+$/, '') + ext, b);
      if (r === 'saved') toast(`${x.name} downloaded.`, 'ok');
    } catch (e) { toast(e.message || 'The download did not go through', 'bad'); }
  };
  return (
    <Modal wide title={x.name} sub={`${title ? `${title} · ` : ''}photo ${i + 1} of ${list.length}${x.at ? ` · added ${D(x.at)}` : ''}`} onClose={() => set(null)}
      footer={<><Btn disabled={i === 0} onClick={() => set(i - 1)}>Previous</Btn><span className="sp" /><Btn icon="down" onClick={save}>Download</Btn><Btn disabled={i === list.length - 1} onClick={() => set(i + 1)}>Next</Btn></>}>
      {x.type === 'application/pdf'
        ? <iframe title={x.name} src={x.src} style={{ width: '100%', height: '68vh', border: 0 }} />
        : <img src={x.src} alt={x.name} style={{ maxWidth: '100%', maxHeight: '68vh', display: 'block', margin: '0 auto', borderRadius: '8px' }} />}
    </Modal>
  );
}

/** Add, view and remove photos; the list is the caller's state. */
export function PhotoPick({ value, onChange }) {
  const toast = useToast();
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = value || [];
  const add = async (e) => {
    let fs = Array.from(e.target.files || []); e.target.value = '';
    if (!fs.length) return;
    const room = MAX_PHOTOS - list.length;
    if (fs.length > room) { toast(`Up to ${MAX_PHOTOS} photos on a claim.`, 'bad'); fs = fs.slice(0, room); }
    setBusy(true);
    const out = list.slice();
    for (const f of fs) {
      try { out.push({ ...(await shrink(f)), at: todayIso() }); } catch (err) { toast(err.message, 'bad'); }
    }
    setBusy(false);
    onChange(out);
  };
  return (
    <div className="ph-pick">
      <div className="ph-row">
        {list.map((x, i) => (
          <div key={i} className="ph">
            <button type="button" className="ph-img" onClick={() => setView(i)} aria-label={`View ${x.name}`}><Thumb x={x} /></button>
            <button type="button" className="ph-x" aria-label={`Remove ${x.name}`} title="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        {list.length < MAX_PHOTOS ? (
          <>
            <label className="ph-add pri"><Icon name="camera" size={22} /><span>Take a photo</span>
              <input type="file" accept="image/*" capture="environment" aria-label="Take a photo of the bill" onChange={add} style={{ display: 'none' }} /></label>
            <label className="ph-add"><Icon name="up" size={20} /><span>Choose a photo or PDF</span>
              <input type="file" accept="image/*,application/pdf" multiple aria-label="Choose bill photos or a PDF" onChange={add} style={{ display: 'none' }} /></label>
          </>
        ) : null}
      </div>
      {busy ? <small className="muted">Preparing the photo…</small> : null}
      {view != null && list[view] ? <PhotoView list={list} i={view} set={setView} /> : null}
    </div>
  );
}

/** The photos on a saved document, larger, click to view. */
export function PhotoStrip({ list, title, empty }) {
  const [view, setView] = useState(null);
  if (!(list || []).length) return <p className="muted" style={{ margin: 0 }}>{empty || 'No photo attached.'}</p>;
  return (
    <div className="ph-row">
      {list.map((x, i) => (
        <button key={i} type="button" className="ph-img lg" aria-label={`View ${x.name}`} onClick={() => setView(i)}><Thumb x={x} /></button>
      ))}
      {view != null ? <PhotoView list={list} i={view} set={setView} title={title} /> : null}
    </div>
  );
}
