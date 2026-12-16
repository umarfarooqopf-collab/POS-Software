import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { login, homeFor } from '../lib/session';
import { Btn, inputCls } from '../components/ui';
import { cls } from '../lib/util';

export function LoginPage() {
  const nav = useNavigate();
  const [mode, setMode] = useState<'pin' | 'password'>('pin');
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [remember, setRemember] = useState(true);

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  async function submit(body: { pin?: string; username?: string; password?: string }) {
    setBusy(true);
    setError('');
    try {
      const u = await login({ ...body, remember });
      nav(homeFor(u.role), { replace: true });
    } catch (e: any) {
      setError(e?.message || 'Login failed');
      setPin('');
    } finally {
      setBusy(false);
    }
  }

  const press = (d: string) => {
    if (busy) return;
    if (d === 'C') return setPin('');
    if (d === '<') return setPin((p) => p.slice(0, -1));
    setPin((p) => (p.length < 8 ? p + d : p));
  };

  useEffect(() => {
    if (mode !== 'pin') return;
    const h = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('<');
      else if (e.key === 'Enter' && pin.length >= 4) submit({ pin });
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-slate-900 to-slate-700 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
        <div className="mb-4 text-center">
          <img src="/brand-logo.png" alt="" className="mx-auto mb-2 h-20 w-20 rounded-full object-contain" />
          <h1 className="text-xl font-bold">Sign in</h1>
          {!online && <p className="mt-1 text-sm font-semibold text-amber-700">Offline: PIN login uses this device's saved staff list.</p>}
        </div>

        <div className="mb-4 grid grid-cols-2 rounded-lg bg-slate-100 p-1">
          {(['pin', 'password'] as const).map((m) => (
            <button key={m} onClick={() => { setMode(m); setError(''); }}
              className={cls('rounded-md py-2 text-sm font-semibold', mode === m ? 'bg-white shadow' : 'text-slate-500')}>
              {m === 'pin' ? 'PIN' : 'Username & password'}
            </button>
          ))}
        </div>

        {mode === 'pin' ? (
          <>
            <div className="mb-4 flex h-12 items-center justify-center gap-3 rounded-lg bg-slate-50 text-3xl tracking-widest">
              {pin ? '•'.repeat(pin.length) : <span className="text-base text-slate-400">Enter your PIN</span>}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '<'].map((d) => (
                <button key={d} onClick={() => press(d)}
                  className="h-14 rounded-xl bg-slate-100 text-2xl font-bold hover:bg-slate-200 active:bg-orange-100">
                  {d === '<' ? '⌫' : d}
                </button>
              ))}
            </div>
            <Btn kind="primary" className="mt-4 w-full py-3 text-lg" disabled={busy || pin.length < 4} onClick={() => submit({ pin })}>
              {busy ? 'Checking…' : 'Login'}
            </Btn>
          </>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); submit({ username, password }); }}>
            <input className={cls(inputCls, 'mb-3')} placeholder="Username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
            <input className={cls(inputCls, 'mb-3')} placeholder="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <Btn kind="primary" type="submit" className="w-full py-3 text-lg" disabled={busy || !username || !password}>{busy ? 'Checking…' : 'Login'}</Btn>
          </form>
        )}

        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-slate-700">
          <input type="checkbox" className="h-5 w-5 accent-orange-600" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Keep me logged in (30 days)
        </label>

        {error && <p className="mt-3 rounded-lg bg-red-50 p-2 text-center text-sm font-semibold text-red-700">{error}</p>}
        <div className="mt-4 text-center text-xs text-slate-400">
          v{__APP_VERSION__} · <Link to="/debug" className="underline">Debug</Link>
        </div>
      </div>
    </div>
  );
}
