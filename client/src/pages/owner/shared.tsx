import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '../../lib/api';
import { forceLogout, getSession } from '../../lib/session';
import { cls, downloadFile } from '../../lib/util';
import { isNativeApp, nativePrint } from '../../lib/native';

/* ---------- refresh + "last updated" shared by all owner tabs ---------- */

export interface OwnerCtx {
  refreshKey: number;
  refresh: () => void;
  markUpdated: () => void;
  setOffline: (v: boolean) => void;
  settings: Record<string, string>;
}
export const OwnerContext = createContext<OwnerCtx>(null as any);
export const useOwner = () => useContext(OwnerContext);

/** GET from the owner API. Network failures flip the "No internet" banner; a revoked session logs out. */
export async function ownerGet<T>(path: string, ctx: OwnerCtx): Promise<T> {
  try {
    const r = await api<T>(path, { timeout: 20000 });
    ctx.setOffline(false);
    ctx.markUpdated();
    return r;
  } catch (e) {
    if (e instanceof ApiError && e.network) ctx.setOffline(true);
    if (e instanceof ApiError && e.status === 401) {
      const s = getSession();
      if (s) forceLogout(s.id);
    }
    throw e;
  }
}

/** Loads data for a tab; reloads when deps change or the user pulls to refresh. Keeps the last data on failure. */
export function useOwnerData<T>(path: string | null) {
  const ctx = useOwner();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    if (!path) return;
    const my = ++seq.current;
    setLoading(true);
    ownerGet<T>(path, ctx)
      .then((d) => { if (my === seq.current) { setData(d); setError(''); } })
      .catch((e) => { if (my === seq.current) setError(e instanceof ApiError && e.network ? '' : e.message); })
      .finally(() => { if (my === seq.current) setLoading(false); });
  }, [path, ctx.refreshKey]);
  return { data, error, loading, setData };
}

/* ---------- dates ---------- */

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fromYmd = (s: string) => new Date(s + 'T00:00:00');

export type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'custom';
export const PRESETS: [Preset, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['custom', 'Custom']];

/** A date range as local calendar days (from and to inclusive). */
export interface Range { preset: Preset; from: string; to: string }

export function presetRange(p: Preset, current?: Range): Range {
  const t = startOfDay(new Date());
  switch (p) {
    case 'yesterday': return { preset: p, from: ymd(addDays(t, -1)), to: ymd(addDays(t, -1)) };
    case '7d': return { preset: p, from: ymd(addDays(t, -6)), to: ymd(t) };
    case '30d': return { preset: p, from: ymd(addDays(t, -29)), to: ymd(t) };
    case 'month': return { preset: p, from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: ymd(t) };
    case 'custom': return { preset: p, from: current?.from || ymd(t), to: current?.to || ymd(t) };
    default: return { preset: 'today', from: ymd(t), to: ymd(t) };
  }
}

/** Query string with the local-day boundaries as UTC instants (to is exclusive: the day after). */
export function rangeQs(r: Range) {
  const f = fromYmd(r.from);
  const t = addDays(fromYmd(r.to < r.from ? r.from : r.to), 1);
  return `from=${encodeURIComponent(f.toISOString())}&to=${encodeURIComponent(t.toISOString())}`;
}

const DF = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
export function rangeLabel(r: Range) {
  if (r.from === r.to) return DF.format(fromYmd(r.from));
  return `${DF.format(fromYmd(r.from))} – ${DF.format(fromYmd(r.to))}`;
}

export function RangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        {PRESETS.map(([k, l]) => (
          <button key={k} onClick={() => onChange(presetRange(k, value))}
            className={cls('min-h-11 rounded-full border text-sm font-semibold transition',
              value.preset === k ? 'border-orange-600 bg-orange-600 text-white' : 'border-slate-300 bg-white text-slate-700 active:bg-slate-100')}>
            {l}
          </button>
        ))}
      </div>
      {value.preset === 'custom' && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="block min-w-0 text-xs font-semibold text-slate-500">From
            <input type="date" className="mt-1 block h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-base text-slate-900"
              value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} />
          </label>
          <label className="block min-w-0 text-xs font-semibold text-slate-500">To
            <input type="date" className="mt-1 block h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-base text-slate-900"
              value={value.to} min={value.from} max={ymd(new Date())} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} />
          </label>
        </div>
      )}
    </div>
  );
}

/* ---------- small UI pieces ---------- */

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cls('rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70', className)}>{children}</section>;
}

export function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <h2 className="flex-1 text-sm font-bold uppercase tracking-wide text-slate-500">{children}</h2>
      {right}
    </div>
  );
}

export function MethodBadge({ method }: { method: string }) {
  const cash = method === 'cash';
  return (
    <span className={cls('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold',
      cash ? 'bg-emerald-100 text-emerald-800' : 'bg-teal-100 text-teal-800')}>
      {cash ? 'Cash' : 'Easypaisa'}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    paid: ['Paid', 'bg-green-100 text-green-800'],
    open: ['Unpaid', 'bg-amber-100 text-amber-800'],
    void: ['Cancelled', 'bg-red-100 text-red-700'],
  };
  const [l, c] = map[status] || [status, 'bg-slate-100 text-slate-700'];
  return <span className={cls('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold', c)}>{l}</span>;
}

/** Bottom sheet that slides up over the tab bar. */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    document.documentElement.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', h); document.documentElement.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="owner-sheet flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl">
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 pb-2 pt-2">
          <div className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-slate-300" />
          <h2 className="mt-2 flex-1 truncate text-lg font-bold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="mt-2 grid h-11 w-11 place-items-center rounded-full text-2xl text-slate-500 active:bg-slate-100">×</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">{children}</div>
        {footer && <div className="border-t border-slate-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
  );
}

export const btnPrimary = 'min-h-11 rounded-xl bg-orange-600 px-4 font-bold text-white active:bg-orange-700 disabled:opacity-50';
export const btnSecondary = 'min-h-11 rounded-xl border border-slate-300 bg-white px-4 font-semibold text-slate-800 active:bg-slate-100 disabled:opacity-50';

export function Skeleton({ h = 'h-24' }: { h?: string }) {
  return <div className={cls('animate-pulse rounded-2xl bg-slate-200', h)} />;
}

export function ErrorNote({ text }: { text: string }) {
  if (!text) return null;
  return <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{text}</p>;
}

/* ---------- export: CSV via the phone's share sheet, PDF via the print dialog ---------- */

export async function shareCsv(name: string, csv: string) {
  const file = new File([csv], name, { type: 'text/csv' });
  const nav = navigator as Navigator & { canShare?: (d: any) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return;
    } catch (e: any) {
      if (e?.name === 'AbortError') return; // user closed the share sheet
    }
  }
  downloadFile(name, csv, 'text/csv');
}

/**
 * Prints an A4-style report from the page itself (works in phone browsers and home-screen apps,
 * where printing a hidden frame is unreliable). Choose "Save as PDF" in the print dialog.
 */
export function printPdf(title: string, html: string) {
  // Android app: Android's print dialog (choose "Save as PDF"), with the same A4 styles as the web print.
  if (isNativeApp()) {
    nativePrint(`<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>${PDF_CSS}</style></head><body><div id="owner-print">${html}</div></body></html>`, title)
      .catch((e) => alert(e?.message || 'Could not print'));
    return;
  }
  const old = document.getElementById('owner-print');
  old?.remove();
  const div = document.createElement('div');
  div.id = 'owner-print';
  div.innerHTML = html;
  document.body.appendChild(div);
  const prevTitle = document.title;
  document.title = title; // used as the PDF file name
  const done = () => { document.title = prevTitle; div.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
  setTimeout(() => { if (document.getElementById('owner-print')) done(); }, 120_000);
}

export const escHtml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** A4 report styles for the Android app's print view (same look as the web print styles in index.css). */
const PDF_CSS = `body{margin:0;font:12pt/1.4 system-ui,sans-serif;color:#000}
#owner-print h1{font-size:18pt;margin:0 0 2pt}#owner-print h2{font-size:13pt;margin:0 0 10pt;font-weight:600}
#owner-print h3{font-size:12pt;margin:12pt 0 4pt;border-bottom:1px solid #000}#owner-print table{width:100%;border-collapse:collapse}
#owner-print td{padding:2pt 0;border-bottom:1px solid #ddd;vertical-align:top}#owner-print .r{text-align:right;white-space:nowrap;padding-left:8pt}
#owner-print .b td{font-weight:700;font-size:13pt}#owner-print .s{margin-top:14pt;font-size:9pt;color:#555}@page{margin:14mm}`;
