import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { logout, useSession, isManager, canPay } from '../lib/session';
import { getPrefix } from '../lib/device';
import { ROLE_LABEL, cls } from '../lib/util';
import { SyncBadge } from './SyncBadge';
import { ReadyNotifier } from './ReadyNotifier';
import { useSync } from '../lib/sync';
import { useSettings } from '../lib/hooks';

export function Layout() {
  const user = useSession()!;
  const nav = useNavigate();
  const sync = useSync();
  const brand = useSettings().shop_name || 'Brittian Bite Fast Food';
  const r = user.role;
  const links: [string, string][] = [];
  if (r !== 'kitchen') links.push(['/pos', 'POS'], ['/orders', 'Orders']);
  links.push(['/kitchen', 'Kitchen']);
  if (canPay(r)) links.push(['/shift', 'Shift']);
  if (isManager(r)) links.push(['/admin/menu', 'Menu'], ['/admin/tables', 'Tables'], ['/admin/stock', 'Stock'], ['/admin/reports', 'Reports']);
  if (r === 'super_admin') links.push(['/admin/users', 'Users'], ['/admin/settings', 'Settings'], ['/admin/audit', 'Audit']);
  if (isManager(r)) links.push(['/admin/devices', 'Devices']);

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex min-h-[60px] items-center gap-2 bg-slate-900 px-2 py-2 text-white">
        <div className="mr-1 flex shrink-0 items-center gap-2" title={brand}>
          <img src="/brand-logo.png" alt={brand} width={44} height={44} className="h-11 w-11 shrink-0 rounded-full object-contain" />
          <span className="hidden max-w-[10rem] text-sm font-black leading-tight xl:block">{brand}</span>
        </div>
        <nav className="flex flex-1 gap-1 overflow-x-auto">
          {links.map(([to, label]) => (
            <NavLink key={to} to={to}
              className={({ isActive }) => cls('flex min-h-[44px] items-center whitespace-nowrap rounded-lg px-4 py-3 text-sm font-semibold', isActive ? 'bg-orange-600' : 'hover:bg-slate-700')}>
              {label}
            </NavLink>
          ))}
        </nav>
        <SyncBadge />
        <div className="hidden text-right leading-tight md:block">
          <div className="text-sm font-bold">{user.name}{user.offline && <span className="ml-1 text-xs text-amber-400">(offline login)</span>}</div>
          <div className="text-xs text-slate-400">{ROLE_LABEL[r]} · {getPrefix() || 'no terminal id'}</div>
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
