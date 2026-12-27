import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/*
 * A BOQ or a work order opens over the whole window (Planning prototype,
 * 27 Dec 2026). Back, Close, Lock BOQ and Send for approval take you to the
 * page you opened it from. The shell remembers the last page that was not
 * one of these documents; the document goes back there.
 */
const KEY = 'ajp.docFrom';
export const isDocPath = (pathname, search) => /^\/sites\/\d+\/?$/.test(pathname) && /[?&](boq|wo|amendboq)=1(&|$)/.test(search || '');

/** Call once in the shell: keeps the last page that is not a document. */
export function useTrackOrigin() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    if (isDocPath(pathname, search)) return;
    try { sessionStorage.setItem(KEY, pathname + (search || '')); } catch { /* private mode */ }
  }, [pathname, search]);
}

/** Where a document's Back goes: the page it was opened from, else `fallback`. */
export function docOrigin(fallback) {
  try { return sessionStorage.getItem(KEY) || fallback; } catch { return fallback; }
}

/** The words on the Back button for an address. */
export function originLabel(to, siteName) {
  const p = String(to || '').split('?')[0];
  if (p === '/' || p === '' || p.startsWith('/desk')) return 'Home';
  if (/^\/sites\/\d+\/?$/.test(p)) return siteName || 'Site';
  if (p.startsWith('/sites')) return 'Sites';
  if (p.startsWith('/report-center')) return 'Report center';
  if (p.startsWith('/projects')) return 'Projects';
  if (p.startsWith('/approvals')) return 'Approvals';
  return 'Back';
}
