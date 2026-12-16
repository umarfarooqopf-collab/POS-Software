import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { cls } from '../lib/util';

export function Modal({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cls('flex max-h-[95vh] w-full flex-col rounded-xl bg-white shadow-2xl', wide ? 'max-w-4xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="rounded-lg px-3 py-1 text-2xl leading-none text-slate-500 hover:bg-slate-100" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

type BtnKind = 'primary' | 'secondary' | 'danger' | 'success' | 'ghost' | 'dark';
const BTN: Record<BtnKind, string> = {
  primary: 'bg-orange-600 text-white hover:bg-orange-700 disabled:bg-orange-300',
  secondary: 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-50 disabled:opacity-50',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-emerald-300',
  ghost: 'text-slate-700 hover:bg-slate-100 disabled:opacity-50',
  dark: 'bg-slate-800 text-white hover:bg-slate-900 disabled:opacity-50',
};
export function Btn({ kind = 'secondary', className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind }) {
  return <button {...p} className={cls('min-h-11 rounded-lg px-4 py-2 font-semibold transition active:scale-[.98] disabled:cursor-not-allowed', BTN[kind], className)} />;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-sm font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200';

export function Badge({ children, color = 'slate' }: { children: ReactNode; color?: 'slate' | 'green' | 'red' | 'orange' | 'blue' | 'yellow' | 'purple' }) {
  const c = {
    slate: 'bg-slate-100 text-slate-700', green: 'bg-emerald-100 text-emerald-800', red: 'bg-red-100 text-red-700',
    orange: 'bg-orange-100 text-orange-800', blue: 'bg-sky-100 text-sky-800', yellow: 'bg-yellow-100 text-yellow-800', purple: 'bg-violet-100 text-violet-800',
  }[color];
  return <span className={cls('inline-block rounded-full px-2 py-0.5 text-xs font-semibold', c)}>{children}</span>;
}

/* ---------------------------------------------------------------- toasts */

interface ToastMsg { id: number; text: string; kind: 'info' | 'error' | 'success' }
let toasts: ToastMsg[] = [];
let nextId = 1;
const tl = new Set<() => void>();
const emitT = () => tl.forEach((l) => l());
export function toast(text: string, kind: ToastMsg['kind'] = 'info', ms = 3500) {
  const id = nextId++;
  toasts = [...toasts, { id, text, kind }];
  emitT();
  setTimeout(() => { toasts = toasts.filter((t) => t.id !== id); emitT(); }, ms);
}
export function Toasts() {
  const list = useSyncExternalStore((l) => { tl.add(l); return () => tl.delete(l); }, () => toasts);
  return (
    <div className="pointer-events-none fixed left-1/2 top-16 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
      {list.map((t) => (
        <div key={t.id} className={cls('rounded-lg px-4 py-2 font-medium text-white shadow-lg',
          t.kind === 'error' ? 'bg-red-600' : t.kind === 'success' ? 'bg-emerald-600' : 'bg-slate-800')}>{t.text}</div>
      ))}
    </div>
  );
}

/** Small helper for async buttons: disables while running and shows errors as toasts. */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      toast(e?.message || 'Something went wrong', 'error', 5000);
    } finally {
      setBusy(false);
    }
  };
  return [busy, run] as const;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border-2 border-dashed border-slate-200 p-8 text-center text-slate-500">{children}</div>;
}

/** Value that follows `value` after `ms` of no changes (typing stays smooth on slow tablets). */
export function useDebounced<T>(value: T, ms = 150): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Search input with a clear (x) button. Enter calls onEnter; Escape clears. */
export function SearchBox({ value, onChange, onEnter, placeholder = 'Search…', className, inputClass }: {
  value: string; onChange: (v: string) => void; onEnter?: () => void; placeholder?: string; className?: string; inputClass?: string;
}) {
  return (
    <div className={`relative ${className || ''}`}>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">⌕</span>
      <input type="search" className={`${inputCls} min-h-11 pl-8 pr-12 [&::-webkit-search-cancel-button]:hidden ${inputClass || ''}`} placeholder={placeholder} value={value}
        autoComplete="off" spellCheck={false} enterKeyHint="go"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); }
          if (e.key === 'Escape') onChange('');
        }} />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => onChange('')}
          className="group absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-200 text-sm font-bold text-slate-600 group-hover:bg-slate-300">✕</span>
        </button>
      )}
    </div>
  );
}
