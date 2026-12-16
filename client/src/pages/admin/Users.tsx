import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { syncNow } from '../../lib/sync';
import { useSession } from '../../lib/session';
import { ROLE_LABEL, cls, fmtDateTime } from '../../lib/util';
import { Badge, Btn, Field, Modal, inputCls, toast, useBusy } from '../../components/ui';

interface U { id: string; name: string; username: string | null; role: string; active: number; is_super: number; last_login_at: string | null; has_pin: number; has_password: number; must_change?: number }
interface TempCred { name: string; role: string; username: string; pin: string; password: string }

/** Roles the super admin can give (only the super admin manages users; the server enforces the same). */
const ASSIGNABLE = ['owner', 'reception', 'cashier', 'order_taker', 'kitchen'];
const ROLE_HELP: Record<string, string> = {
  owner: 'Read-only phone dashboard: sales, orders, stock, reports. No POS',
  reception: 'Runs the restaurant: POS, payments, menu, stock, reports, shop settings',
  admin: 'Menu, deals, tables, stock, reports',
  cashier: 'Orders, payments, discounts, receipts, shifts',
  order_taker: 'Creates orders and sends them to the kitchen only',
  kitchen: 'Kitchen screen only',
};

export function UsersAdmin() {
  const [rows, setRows] = useState<U[]>([]);
  const [edit, setEdit] = useState<Partial<U> & { pin?: string; password?: string } | null>(null);
  const [busy, run] = useBusy();
  const me = useSession()!;
  const canEdit = (_u: U) => me.role === 'super_admin';
  const [temp, setTemp] = useState<TempCred[]>([]);
  const load = () => api<{ rows: U[] }>('/admin/users').then((r) => setRows(r.rows)).catch((e) => toast(e.message, 'error'));
  useEffect(() => {
    load();
    // Temporary logins made by the server for new Owner/Reception accounts: shown once, then deleted on the server.
    if (me.role === 'super_admin') api<{ rows: TempCred[] }>('/admin/users/temp-credentials').then((r) => setTemp(r.rows)).catch(() => {});
  }, []);

  return (
    <div className="mx-auto max-w-4xl p-3">
      {temp.length > 0 && (
        <div className="mb-4 rounded-xl border-2 border-amber-400 bg-amber-50 p-4">
          <h2 className="text-lg font-bold text-amber-900">Temporary logins: copy them now</h2>
          <p className="mb-3 text-sm text-amber-900">These are shown only once. Give each person their login; they must choose their own PIN and password the first time they sign in.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {temp.map((t) => (
              <div key={t.username} className="rounded-lg bg-white p-3 font-mono text-sm shadow-sm">
                <div className="mb-1 font-sans font-bold">{t.name} <Badge color="purple">{ROLE_LABEL[t.role]}</Badge></div>
                <div>PIN: <b>{t.pin}</b></div>
                <div>Username: <b>{t.username}</b></div>
                <div>Password: <b>{t.password}</b></div>
              </div>
            ))}
          </div>
          <Btn className="mt-3" onClick={() => confirm('Have you copied these logins? They cannot be shown again.') && setTemp([])}>I have copied them</Btn>
        </div>
      )}
      {me.role === 'super_admin' && <Btn kind="primary" className="mb-3" onClick={() => setEdit({ name: '', role: 'cashier', active: 1 })}>+ Add user</Btn>}
      <div className="overflow-hidden rounded-xl bg-white shadow-sm">
        {rows.map((u) => (
          <div key={u.id} className={cls('flex items-center gap-3 border-b px-3 py-2 last:border-0', !u.active && 'bg-slate-50 opacity-70')}>
            <div className="flex-1">
              <div className="font-bold">{u.name} <Badge color={u.is_super || u.role === 'owner' ? 'purple' : 'blue'}>{ROLE_LABEL[u.role]}</Badge> {!u.active && <Badge color="red">disabled</Badge>} {!!u.must_change && <Badge color="orange">temporary login</Badge>}</div>
              <div className="text-xs text-slate-500">
                {u.username ? `@${u.username}` : 'no username'} · {u.has_pin ? 'PIN ✓' : 'no PIN'} · {u.has_password ? 'password ✓' : 'no password'} · last login {fmtDateTime(u.last_login_at) || 'never'}
              </div>
            </div>
            {!u.is_super && canEdit(u) && (
              <Btn disabled={busy} onClick={() => run(async () => { await api(`/admin/users/${u.id}`, { method: 'PUT', body: { ...u, active: u.active ? 0 : 1 } }); syncNow(); load(); })}>
                {u.active ? 'Disable' : 'Enable'}
              </Btn>
            )}
            {canEdit(u) ? <Btn onClick={() => setEdit(u)}>Edit</Btn> : <span className="text-xs text-slate-400">Super admin only</span>}
            {!u.is_super && canEdit(u) && (
              <Btn kind="danger" disabled={busy} onClick={() => confirm(`Delete ${u.name}?`) && run(async () => { await api(`/admin/users/${u.id}`, { method: 'DELETE' }); syncNow(); load(); })}>Delete</Btn>
            )}
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm text-slate-500">Changing a PIN/password, role, or disabling a user logs them out on every terminal. PINs must be unique.</p>
      {edit && <UserForm rows={rows} initial={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); syncNow(); }} />}
    </div>
  );
}

function UserForm({ rows, initial, onClose, onSaved }: { rows: U[]; initial: Partial<U> & { pin?: string; password?: string }; onClose: () => void; onSaved: () => void }) {
  // Username and password start empty (never prefilled by us or the browser). Editing: empty = keep current.
  const [f, setF] = useState({ ...initial, username: '', pin: '', password: '', must_change: initial.must_change ?? 0 });
  const [busy, run] = useBusy();
  const isSuper = !!initial.is_super;
  // An older account (e.g. admin) keeps its role in the list so editing it does not force a change.
  const roles = initial.role && !isSuper && !ASSIGNABLE.includes(initial.role) ? [...ASSIGNABLE, initial.role] : ASSIGNABLE;
  const uname = (f.username || '').trim().toLowerCase();
  const taken = uname ? rows.find((u) => u.id !== f.id && (u.username || '').toLowerCase() === uname) : undefined;
  const save = () => run(async () => {
    if (taken) throw new Error(`The username "${uname}" is already used by ${taken.name}. Choose a different username.`);
    await api(f.id ? `/admin/users/${f.id}` : '/admin/users', { method: f.id ? 'PUT' : 'POST', body: { ...f, username: uname } });
    toast('Saved', 'success');
    onSaved();
  });
  return (
    <Modal title={f.id ? `Edit ${initial.name}` : 'New user'} onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy || !!taken} onClick={save}>Save</Btn></>}>
      <form autoComplete="off" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Field label="Name"><input className={inputCls} value={f.name || ''} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
      {isSuper ? <p className="mb-3 rounded bg-violet-50 p-2 text-sm">Super admin: role cannot change and the account cannot be disabled or deleted.</p> : (
        <Field label="Role">
          <div className="grid gap-2">
            {roles.map((r) => (
              <label key={r} className={cls('flex cursor-pointer items-center gap-2 rounded-lg border p-2', f.role === r && 'border-orange-500 bg-orange-50')}>
                <input type="radio" checked={f.role === r} onChange={() => setF({ ...f, role: r, must_change: !f.id && (r === 'owner' || r === 'reception') ? 1 : f.must_change })} />
                <span><b>{ROLE_LABEL[r]}</b> <span className="text-sm text-slate-500">— {ROLE_HELP[r]}</span></span>
              </label>
            ))}
          </div>
        </Field>
      )}
      <Field label={f.id ? 'New PIN (leave empty to keep)' : 'PIN (4-8 digits)'}>
        <input className={inputCls} inputMode="numeric" name="staff-pin-code" id="staff-pin-code" autoComplete="off" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 8) })} />
      </Field>
      <Field label={f.id ? `Username (now: ${initial.username ? '@' + initial.username : 'none'}; leave empty to keep)` : 'Username (for password login, optional)'}>
        <input className={cls(inputCls, taken && 'border-red-500')} name="staff-handle" id="staff-handle" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          data-lpignore="true" data-1p-ignore="true" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
        {taken && <p className="mt-1 text-sm font-semibold text-red-600">The username "{uname}" is already used by {taken.name}. Choose a different username.</p>}
      </Field>
      <Field label={f.id ? 'New password (leave empty to keep)' : 'Password (optional, min 6)'}>
        <input className={inputCls} type="password" name="staff-new-secret" id="staff-new-secret" autoComplete="new-password"
          data-lpignore="true" data-1p-ignore="true" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      </Field>
      {!isSuper && <label className="mb-2 flex items-center gap-2"><input type="checkbox" checked={!!f.must_change} onChange={(e) => setF({ ...f, must_change: e.target.checked ? 1 : 0 })} /> Must choose own PIN/password at next login</label>}
      {!isSuper && <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })} /> Active</label>}
      <button type="submit" hidden />
      </form>
    </Modal>
  );
}
