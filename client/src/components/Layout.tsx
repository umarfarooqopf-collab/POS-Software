import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { logout, useSession, isManager, canPay, canManageStaff, canManageUsers, verifyManagerPin } from '../lib/session';
import { getPrefix } from '../lib/device';
import { ROLE_LABEL, cls } from '../lib/util';
import { SyncBadge } from './SyncBadge';
import { ReadyNotifier } from './ReadyNotifier';
import { checkConnection, syncNow, useSync } from '../lib/sync';
import { db } from '../lib/db';
import { useLiveQuery } from 'dexie-react-hooks';
import { Btn, Field, Modal, inputCls, toast } from './ui';
import { useEffect, useRef, useState } from 'react';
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
  const [blocked, setBlocked] = useState(0); // unsynced changes found when Logout was tapped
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
          onClick={async () => {
            // Never log out over unsynced changes: they upload with this login, and an offline login can't be recovered later.
            const n = await db.outbox.count();
            if (n) return setBlocked(n);
            logout();
            nav('/login');
          }}>Logout</button>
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
      {blocked > 0 && <LogoutBlocked initial={blocked} onClose={() => setBlocked(0)}
        onForce={() => { setBlocked(0); logout({ keepUploadLogin: true }); nav('/login'); }} />}
    </div>
  );
}

/** Logout is blocked while changes are waiting to upload. A manager PIN can override (the changes stay queued). */
function LogoutBlocked({ initial, onClose, onForce }: { initial: number; onClose: () => void; onForce: () => void }) {
  const sync = useSync();
  const count = useLiveQuery(() => db.outbox.count(), [], initial);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (count === 0) onClose(); }, [count]);
  async function force() {
    setBusy(true);
    try {
      if (!(await verifyManagerPin(pin.trim()))) { toast('Wrong manager PIN', 'error'); setPin(''); return; }
      onForce();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Changes not uploaded yet" onClose={onClose}
      footer={<>
        <Btn onClick={onClose}>Stay logged in</Btn>
        <Btn kind="primary" disabled={sync.syncing} onClick={async () => {
          if (await checkConnection()) { syncNow(); toast('Uploading…'); } else toast('Still no connection to the server', 'error');
        }}>{sync.syncing ? 'Syncing…' : 'Sync now'}</Btn>
      </>}>
      <p className="mb-2 font-semibold text-amber-800">{count} change{count === 1 ? ' is' : 's are'} saved on this device but not on the server yet.</p>
      <p className="mb-4 text-slate-600">
        {sync.online ? 'They are uploading now: this window closes by itself when done, then you can log out.'
          : 'No internet: stay logged in until the connection is back so they can upload. Nothing is lost meanwhile.'}
      </p>
      <details className="rounded-lg bg-slate-50 p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Must change user now? (manager)</summary>
        <p className="my-2 text-slate-600">The changes stay queued on this device and upload when this user logs in again online.</p>
        <Field label="Manager PIN">
          <input className={inputCls} type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && force()} />
        </Field>
        <Btn kind="danger" disabled={busy || pin.length < 4} onClick={force}>Log out anyway</Btn>
      </details>
    </Modal>
  );
}
