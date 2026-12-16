import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { logout, useSession, isManager, canPay, canManageStaff, canManageUsers } from '../lib/session';
import { getPrefix } from '../lib/device';
import { ROLE_LABEL, cls } from '../lib/util';
import { SyncBadge } from './SyncBadge';
import { ReadyNotifier } from './ReadyNotifier';
import { useSync } from '../lib/sync';
import { useEffect, useRef } from 'react';
import { useDragScroll } from '../lib/dragScroll';
import { useSettings } from '../lib/hooks';
import { paperOf } from '../lib/print';
import { warmReceiptLogo } from '../lib/receiptLogo';

export function Layout() {
  const user = useSession()!;
  const nav = useNavigate();
  const sync = useSync();
  const settings = useSettings();
  const navRef = useRef<HTMLElement>(null);
  useDragScroll(navRef, { horizontal: true });
  const brand = settings.shop_name || 'Brittian Bite Fast Food';
  // Prepare the dotted receipt logo in the background so the first bill prints without waiting (works offline).
  const paper = paperOf(settings);
  useEffect(() => { if (settings.receipt_logo !== '0') warmReceiptLogo(settings, paper); }, [paper, settings.receipt_logo, settings.receipt_logo_80_file, settings.receipt_logo_58_file]);
  const r = user.role;
  const links: [string, string][] = [];
  if (r !== 'kitchen') links.push(['/pos', 'POS'], ['/orders', 'Orders']);
  links.push(['/kitchen', 'Kitchen']);
  if (canPay(r)) links.push(['/shift', 'Shift']);
  if (isManager(r)) links.push(['/admin/menu', 'Menu'], ['/admin/tables', 'Tables'], ['/admin/stock', 'Stock'], ['/admin/reports', 'Reports']);
  if (canManageUsers(r)) links.push(['/admin/users', 'Users']);
  if (canManageStaff(r)) links.push(['/admin/settings', 'Settings'], ['/admin/audit', 'Audit']);
  if (isManager(r)) links.push(['/admin/devices', 'Devices']);

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex min-h-[74px] items-center gap-2 bg-slate-900 px-2 py-1.5 text-white">
        <div className="mr-1 flex shrink-0 items-center gap-2" title={brand}>
          <img src="/brand-logo.png" alt={brand} width={60} height={60} className="h-[60px] w-[60px] shrink-0 rounded-full object-contain" />
          <span className="hidden max-w-[9rem] text-sm font-black leading-tight sm:block">{brand}</span>
        </div>
        <nav ref={navRef} className="no-scrollbar flex flex-1 gap-1 overflow-x-auto">
          {links.map(([to, label]) => (
            <NavLink key={to} to={to}
              className={({ isActive }) => cls('flex min-h-[44px] items-center whitespace-nowrap rounded-lg px-4 py-3 text-sm font-semibold', isActive ? 'bg-orange-600' : 'hover:bg-slate-700')}>
              {label}
            </NavLink>
          ))}
        </nav>
        <SyncBadge />
        <div className="max-w-[8rem] text-right leading-tight sm:max-w-[12rem]">
          <div className="truncate text-sm font-bold">{user.name}{user.offline && <span className="ml-1 text-xs text-amber-400">(offline)</span>}</div>
          <div className="truncate text-xs text-orange-300">{ROLE_LABEL[r]}<span className="hidden text-slate-400 md:inline"> · {getPrefix() || 'no terminal id'}</span></div>
        </div>
        <button className="min-h-[44px] rounded-lg bg-slate-700 px-4 py-3 text-sm font-semibold hover:bg-slate-600"
          onClick={() => { logout(); nav('/login'); }}>Logout</button>
      </header>
      {sync.waitingFor.length > 0 && (
        <div className="bg-amber-100 px-3 py-1 text-sm text-amber-900">
          Sales by <b>{sync.waitingFor.join(', ')}</b> are waiting to upload: that user must log in once on this terminal while online.
        </div>
      )}
      <main className="min-h-0 flex-1 overflow-auto">
        <Outlet />
      </main>
      <ReadyNotifier />
    </div>
  );
}
