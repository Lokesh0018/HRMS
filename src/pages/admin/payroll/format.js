import { useEffect } from 'react';

export const STATUSES = ['Draft', 'Generated', 'Under Review', 'Approved', 'Finalized', 'Paid'];
export const EDITABLE = ['Draft', 'Generated', 'Under Review'];
export const LOCKED_FOR_APPROVAL = ['Approved', 'Finalized', 'Paid'];

const inrFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const inr = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? '—' : inrFmt.format(Number(v)));
export const num = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 }));
export const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
export const fmtDateTime = (d) => {
  if (!d) return '—';
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};


/** Escape-to-close helper for dialogs. */
export function useEscape(active, onClose) {
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, onClose]);
}

