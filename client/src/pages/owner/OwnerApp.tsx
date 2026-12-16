import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api } from '../../lib/api';
import { logout, useSession } from '../../lib/session';
import { cls, setCurrency } from '../../lib/util';
import { OwnerContext, type OwnerCtx } from './shared';
import { OwnerDashboard } from './Dashboard';
import { OwnerOrders } from './Orders';
import { OwnerStock } from './Stock';
import { OwnerReports } from './Reports';

const ico = { className: 'h-6 w-6', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
const TABS: [string, string, ReactNode][] = [
  ['/owner', 'Dashboard', <svg {...ico}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>],
  ['/owner/orders', 'Orders', <svg {...ico}><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>],
  ['/owner/stock', 'Stock', <svg {...ico}><path d="M3 7l9-4 9 4-9 4-9-4z" /><path d="M3 7v10l9 4 9-4V7" /><path d="M12 11v10" /></svg>],
  ['/owner/reports', 'Reports', <svg {...ico}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>],
];

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** The owner's read-only phone app: no POS, no sync, online only. */
export function OwnerApp() {
  const user = useSession()!;
  const [refreshKey, setRefreshKey] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [settings, setSettings] = useState<Record<string, string>>({});

  useEffect(() => {
    document.documentElement.classList.add('owner-mode');
    const on = () => { setOffline(false); setRefreshKey((k) => k + 1); };
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      document.documentElement.classList.remove('owner-mode');
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    api<{ values: Record<string, string> }>('/owner/settings').then((r) => {
      setCurrency(r.values.currency || 'Rs');
      setSettings(r.values);
    }).catch(() => {});
  }, [refreshKey === 0]);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  const markUpdated = useCallback(() => setUpdatedAt(new Date()), []);
  const ctx: OwnerCtx = useMemo(() => ({ refreshKey, refresh, markUpdated, setOffline, settings }), [refreshKey, refresh, markUpdated, settings]);

  const pull = usePullToRefresh(refresh);
  const brand = settings.shop_name || 'Brittian Bite Fast Food';

  return (
    <OwnerContext.Provider value={ctx}>
      <div className="min-h-dvh bg-slate-100 text-slate-900">
        <header className="sticky top-0 z-30 bg-slate-900 pt-[env(safe-area-inset-top)] text-white shadow">
          <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-4">
            <img src="/brand-logo.png" alt="" className="h-11 w-11 shrink-0 rounded-full bg-white object-contain" />
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-base font-bold">{brand}</div>
              <div className="truncate text-xs text-slate-300">{user.name} · <span className="font-semibold text-orange-300">Owner</span></div>
            </div>
            <button onClick={() => confirm('Log out from this phone?') && logout()} aria-label="Log out"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-200 active:bg-white/10">
              <svg {...ico}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 17l-5-5 5-5" /><path d="M5 12h11" /></svg>
            </button>
          </div>
          {offline && (
            <div role="alert" className="bg-red-600 px-4 py-2 text-center text-sm font-bold">
              No internet. Connect to see live figures.
            </div>
          )}
        </header>

        <div ref={pull.indicatorRef} className="pointer-events-none flex h-0 items-end justify-center overflow-hidden text-xs font-semibold text-slate-500 transition-[height]">
          <span className="pb-2">{pull.label}</span>
        </div>

        <main className="mx-auto max-w-3xl px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-3">
          <div className="mb-2 flex items-center justify-between gap-2 px-1 text-xs text-slate-500">
            <span>{updatedAt ? `Last updated ${TIME.format(updatedAt)}` : 'Loading…'}</span>
            <button onClick={refresh} className="-my-3 min-h-11 px-2 font-semibold text-orange-700">Refresh</button>
          </div>
          <Routes>
            <Route index element={<OwnerDashboard />} />
            <Route path="orders" element={<OwnerOrders />} />
            <Route path="stock" element={<OwnerStock />} />
            <Route path="reports" element={<OwnerReports />} />
            <Route path="*" element={<Navigate to="/owner" replace />} />
          </Routes>
        </main>

        <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(0,0,0,0.06)]">
          <div className="mx-auto grid max-w-3xl grid-cols-4">
            {TABS.map(([to, label, icon]) => (
              <NavLink key={to} to={to} end={to === '/owner'}
                className={({ isActive }) => cls('flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold',
                  isActive ? 'text-orange-600' : 'text-slate-500 active:text-slate-800')}>
                {icon}
                {label}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </OwnerContext.Provider>
  );
}

/** Pull down at the top of the page to reload. */
function usePullToRefresh(onRefresh: () => void) {
  const indicatorRef = useRef<HTMLDivElement>(null);
  const [label, setLabel] = useState('Pull to refresh');
  useEffect(() => {
    let startY = -1, dy = 0;
    const el = () => indicatorRef.current;
    const sheetOpen = () => document.documentElement.style.overflow === 'hidden';
    const start = (e: TouchEvent) => {
      startY = window.scrollY <= 0 && !sheetOpen() ? e.touches[0].clientY : -1;
      dy = 0;
    };
    const move = (e: TouchEvent) => {
      if (startY < 0) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      const h = Math.min(70, dy * 0.5);
      const d = el();
      if (d) { d.style.transition = 'none'; d.style.height = `${h}px`; }
      setLabel(dy > 120 ? 'Release to refresh' : 'Pull to refresh');
    };
    const end = () => {
      if (startY < 0) return;
      const d = el();
      if (d) { d.style.transition = ''; d.style.height = '0px'; }
      if (dy > 120) onRefresh();
      startY = -1;
      dy = 0;
    };
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    return () => {
      window.removeEventListener('touchstart', start);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
    };
  }, [onRefresh]);
  return { indicatorRef, label };
}
