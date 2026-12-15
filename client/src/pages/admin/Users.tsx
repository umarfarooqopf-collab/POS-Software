import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { syncNow } from '../../lib/sync';
import { ROLE_LABEL, cls, fmtDateTime } from '../../lib/util';
import { Badge, Btn, Field, Modal, inputCls, toast, useBusy } from '../../components/ui';

interface U { id: string; name: string; username: string | null; role: string; active: number; is_super: number; last_login_at: string | null; has_pin: number; has_password: number }

const ROLES = ['admin', 'cashier', 'order_taker', 'kitchen'];
const ROLE_HELP: Record<string, string> = {
  admin: 'Menu, deals, tables, stock, reports',
  cashier: 'Orders, payments, discounts, receipts, shifts',
  order_taker: 'Creates orders and sends them to the kitchen only',
  kitchen: 'Kitchen screen only',
};

export function UsersAdmin() {
  const [rows, setRows] = useState<U[]>([]);
  const [edit, setEdit] = useState<Partial<U> & { pin?: string; password?: string } | null>(null);
  const [busy, run] = useBusy();
  const load = () => api<{ rows: U[] }>('/admin/users').then((r) => setRows(r.rows)).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); }, []);

  return (
    <div className="mx-auto max-w-4xl p-3">
      <Btn kind="primary" className="mb-3" onClick={() => setEdit({ name: '', role: 'cashier', active: 1 })}>+ Add user</Btn>
      <div className="overflow-hidden rounded-xl bg-white shadow-sm">
        {rows.map((u) => (
          <div key={u.id} className={cls('flex items-center gap-3 border-b px-3 py-2 last:border-0', !u.active && 'bg-slate-50 opacity-70')}>
            <div className="flex-1">
              <div className="font-bold">{u.name} <Badge color={u.is_super ? 'purple' : 'blue'}>{ROLE_LABEL[u.role]}</Badge> {!u.active && <Badge color="red">disabled</Badge>}</div>
              <div className="text-xs text-slate-500">
                {u.username ? `@${u.username}` : 'no username'} · {u.has_pin ? 'PIN ✓' : 'no PIN'} · {u.has_password ? 'password ✓' : 'no password'} · last login {fmtDateTime(u.last_login_at) || 'never'}
              </div>
            </div>
            {!u.is_super && (
              <Btn disabled={busy} onClick={() => run(async () => { await api(`/admin/users/${u.id}`, { method: 'PUT', body: { ...u, active: u.active ? 0 : 1 } }); syncNow(); load(); })}>
                {u.active ? 'Disable' : 'Enable'}
              </Btn>
            )}
            <Btn onClick={() => setEdit(u)}>Edit</Btn>
            {!u.is_super && (
              <Btn kind="danger" disabled={busy} onClick={() => confirm(`Delete ${u.name}?`) && run(async () => { await api(`/admin/users/${u.id}`, { method: 'DELETE' }); syncNow(); load(); })}>Delete</Btn>
            )}
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm text-slate-500">Changing a PIN/password, role, or disabling a user logs them out on every terminal. PINs must be unique.</p>
      {edit && <UserForm initial={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); syncNow(); }} />}
    </div>
  );
}

function UserForm({ initial, onClose, onSaved }: { initial: Partial<U> & { pin?: string; password?: string }; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ ...initial, pin: '', password: '' });
  const [busy, run] = useBusy();
  const isSuper = !!initial.is_super;
  return (
    <Modal title={f.id ? `Edit ${initial.name}` : 'New user'} onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy} onClick={() => run(async () => {
        await api(f.id ? `/admin/users/${f.id}` : '/admin/users', { method: f.id ? 'PUT' : 'POST', body: f });
        toast('Saved', 'success');
        onSaved();
      })}>Save</Btn></>}>
      <Field label="Name"><input className={inputCls} value={f.name || ''} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
      {isSuper ? <p className="mb-3 rounded bg-violet-50 p-2 text-sm">Super admin: role cannot change and the account cannot be disabled or deleted.</p> : (
        <Field label="Role">
          <div className="grid gap-2">
            {ROLES.map((r) => (
              <label key={r} className={cls('flex cursor-pointer items-center gap-2 rounded-lg border p-2', f.role === r && 'border-orange-500 bg-orange-50')}>
                <input type="radio" checked={f.role === r} onChange={() => setF({ ...f, role: r })} />
                <span><b>{ROLE_LABEL[r]}</b> <span className="text-sm text-slate-500">— {ROLE_HELP[r]}</span></span>
              </label>
            ))}
          </div>
        </Field>
      )}
      <Field label={f.id ? 'New PIN (leave empty to keep)' : 'PIN (4-8 digits)'}>
        <input className={inputCls} inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 8) })} />
      </Field>
      <Field label="Username (for password login, optional)"><input className={inputCls} autoCapitalize="none" value={f.username || ''} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
      <Field label={f.id ? 'New password (leave empty to keep)' : 'Password (optional, min 6)'}>
        <input className={inputCls} type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      </Field>
      {!isSuper && <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })} /> Active</label>}
    </Modal>
  );
}
