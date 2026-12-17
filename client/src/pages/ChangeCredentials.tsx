import { useState } from 'react';
import { changeCredentials, logout, useSession } from '../lib/session';
import { ROLE_LABEL } from '../lib/util';

/** Shown after a login with a temporary PIN/password: the user must set their own before anything else. */
export function ChangeCredentialsPage() {
  const user = useSession()!;
  const needPin = !!user.has_pin || !user.has_password;
  const needPassword = !!user.has_password;
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (needPin && !/^\d{4,8}$/.test(pin)) return setError('PIN must be 4 to 8 digits.');
    if (needPin && pin !== pin2) return setError('The two PINs are not the same.');
    if (needPassword && pw.length < 8) return setError('Password must be at least 8 characters.');
    if (needPassword && pw !== pw2) return setError('The two passwords are not the same.');
    setBusy(true);
    try {
      await changeCredentials({ pin: needPin ? pin : undefined, password: needPassword ? pw : undefined });
    } catch (e: any) {
      setError(e?.message || 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  const input = 'mt-1 block h-12 w-full rounded-xl border border-slate-300 px-3 text-base focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200';
  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-slate-900 to-slate-700 p-4">
      <form onSubmit={save} className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <img src="/brand-logo.png" alt="" className="mx-auto mb-2 h-16 w-16 rounded-full object-contain" />
        <h1 className="text-center text-xl font-bold">Set your own login</h1>
        <p className="mb-4 mt-1 text-center text-sm text-slate-600">
          Hi {user.name} ({ROLE_LABEL[user.role]}). You signed in with a temporary login. Choose your own to continue.
        </p>
        {needPin && (
          <>
            <label className="mb-3 block text-sm font-semibold">New PIN (4–8 digits)
              <input className={input} inputMode="numeric" autoComplete="off" type="password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} autoFocus />
            </label>
            <label className="mb-3 block text-sm font-semibold">Repeat PIN
              <input className={input} inputMode="numeric" autoComplete="off" type="password" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 8))} />
            </label>
          </>
        )}
        {needPassword && (
          <>
            <label className="mb-3 block text-sm font-semibold">New password (min 8 characters)
              <input className={input} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </label>
            <label className="mb-3 block text-sm font-semibold">Repeat password
              <input className={input} type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </label>
          </>
        )}
        {error && <p className="mb-3 rounded-lg bg-red-50 p-2 text-center text-sm font-semibold text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className="min-h-12 w-full rounded-xl bg-orange-600 text-lg font-bold text-white active:bg-orange-700 disabled:opacity-50">
          {busy ? 'Saving…' : 'Save and continue'}
        </button>
        <button type="button" onClick={() => logout()} className="mt-2 min-h-11 w-full text-sm font-semibold text-slate-500">Log out</button>
      </form>
    </div>
  );
}
