import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { api } from '../lib/api';
import { getDeviceId, getPrefix } from '../lib/device';
import { useSession } from '../lib/session';
import { resetCursor, syncNow, useSync, refreshCounts } from '../lib/sync';
import { downloadFile, fmtDateTime } from '../lib/util';
import { API_BASE } from '../lib/native';
import { Badge, Btn, toast } from '../components/ui';

export function DebugPage() {
  const user = useSession();
  const sync = useSync();
  const [health, setHealth] = useState<any>(null);
  const [healthErr, setHealthErr] = useState('');
  const [storage, setStorage] = useState<{ persisted?: boolean; usage?: number; quota?: number }>({});
  const outbox = useLiveQuery(() => db.outbox.orderBy('seq').limit(100).toArray(), [], []);
  const counts = useLiveQuery(async () => ({
    products: await db.products.count(), categories: await db.categories.count(), tables: await db.dining_tables.count(),
    users: await db.users.count(), orders: await db.orders.count(), tickets: await db.tickets.count(), payments: await db.payments.count(),
  }), [], null);

  async function loadHealth() {
    setHealthErr('');
    try {
      const r = await fetch(`${API_BASE}/health`, { cache: 'no-store' });
      setHealth(await r.json());
    } catch (e: any) {
      setHealth(null);
      setHealthErr('Server not reachable: ' + (e?.message || ''));
    }
  }
  useEffect(() => {
    loadHealth();
    (async () => {
      const persisted = await navigator.storage?.persisted?.();
      const est = await navigator.storage?.estimate?.();
      setStorage({ persisted, usage: est?.usage, quota: est?.quota });
    })();
  }, []);

  async function exportData() {
    const dump: Record<string, unknown> = { exported_at: new Date().toISOString(), device_id: getDeviceId(), prefix: getPrefix() };
    for (const t of db.tables) dump[t.name] = t.name === 'users' ? (await t.toArray()).map(({ pin_hash, ...u }: any) => u) : await t.toArray();
    downloadFile(`pos-backup-${getPrefix() || 'device'}-${new Date().toISOString().slice(0, 16).replace(':', '')}.json`, JSON.stringify(dump, null, 1), 'application/json');
  }

  async function retryFailed() {
    await db.outbox.where('status').equals('failed').modify({ status: 'pending', error: null });
    await refreshCounts();
    syncNow();
  }

  async function clearCache() {
    const pending = await db.outbox.count();
    if (pending) return toast(`${pending} changes are not uploaded yet. Export a backup first or wait for sync.`, 'error', 6000);
    if (!confirm('Delete all local data on this device and download it again from the server?')) return;
    for (const t of db.tables) if (t.name !== 'meta') await t.clear();
    await resetCursor();
    toast('Local cache cleared, re-downloading…');
  }

  const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <tr className="border-b"><td className="py-1 pr-4 text-slate-500">{k}</td><td className="py-1 font-mono text-sm">{v}</td></tr>
  );

  return (
    <div className="mx-auto max-w-4xl p-4">
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-2xl font-black">Debug</h1>
        <Link className="ml-auto text-sky-700 underline" to={user ? '/' : '/login'}>← Back to app</Link>
      </div>

      <section className="mb-4 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-bold">This device</h2>
        <table className="w-full"><tbody>
          <Row k="App version" v={`${__APP_VERSION__} (built ${fmtDateTime(__BUILD_TIME__)})`} />
          <Row k="Browser online" v={navigator.onLine ? 'yes' : 'no'} />
          <Row k="Server reachable" v={sync.online ? <Badge color="green">yes</Badge> : <Badge color="red">no</Badge>} />
          <Row k="Logged in" v={user ? `${user.name} (${user.role})${user.offline ? ' — offline login' : ''}` : 'no'} />
          <Row k="Device id" v={getDeviceId()} />
          <Row k="Invoice prefix" v={getPrefix() || '(not registered yet — log in once online)'} />
          <Row k="Queue: waiting / failed" v={`${sync.pending} / ${sync.failed}`} />
          <Row k="Waiting for login" v={sync.waitingFor.join(', ') || '—'} />
          <Row k="Last sync" v={sync.lastSync ? fmtDateTime(sync.lastSync) + ' (' + new Date(sync.lastSync).toLocaleTimeString() + ')' : 'never'} />
          <Row k="Last error" v={sync.lastError || '—'} />
          <Row k="Sync cursor" v={sync.cursor} />
          <Row k="Local rows" v={counts ? Object.entries(counts).map(([k, v]) => `${k}:${v}`).join('  ') : '…'} />
          <Row k="Storage" v={`${storage.persisted ? 'persistent' : 'NOT persistent (browser may clear it)'} · ${storage.usage ? (storage.usage / 1e6).toFixed(1) : '?'} MB used`} />
        </tbody></table>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn kind="primary" onClick={() => { syncNow(); toast('Syncing…'); }}>Sync now</Btn>
          <Btn onClick={retryFailed} disabled={!sync.failed}>Retry failed</Btn>
          <Btn onClick={() => { resetCursor(); toast('Full re-download started'); }}>Full re-sync</Btn>
          <Btn onClick={exportData}>Export local data (backup)</Btn>
          <Btn onClick={async () => setStorage({ ...storage, persisted: await navigator.storage?.persist?.() })}>Request persistent storage</Btn>
          <Btn kind="danger" onClick={clearCache}>Clear local cache</Btn>
        </div>
      </section>

      <section className="mb-4 rounded-xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-center gap-2"><h2 className="font-bold">Server /api/health</h2><Btn kind="ghost" onClick={loadHealth}>Refresh</Btn></div>
        {healthErr && <p className="text-red-700">{healthErr}</p>}
        {health && (
          <>
            {health.warnings?.map((w: string) => <p key={w} className="mb-1 rounded bg-amber-50 p-2 text-sm font-semibold text-amber-900">⚠ {w}</p>)}
            <pre className="overflow-x-auto rounded bg-slate-900 p-3 text-xs text-emerald-300">{JSON.stringify(health, null, 2)}</pre>
          </>
        )}
      </section>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-bold">Upload queue (first 100)</h2>
        {outbox.length === 0 ? <p className="text-slate-500">Empty: everything is on the server.</p> : (
          <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>#</th><th>Op</th><th>Status</th><th>Tries</th><th>Error</th><th /></tr></thead>
            <tbody>
              {outbox.map((o) => (
                <tr key={o.seq} className="border-t">
                  <td>{o.seq}</td><td>{o.op} <span className="text-slate-400">{o.payload?.order_no || ''}</span></td>
                  <td>{o.status === 'failed' ? <Badge color="red">failed</Badge> : <Badge color="yellow">waiting</Badge>}</td>
                  <td>{o.tries}</td><td className="text-red-700">{o.error}</td>
                  <td>{o.status === 'failed' && (
                    <button className="text-xs text-red-600 underline" onClick={async () => {
                      if (confirm('Discard this change? It will never reach the server.')) { await db.outbox.delete(o.seq!); refreshCounts(); }
                    }}>discard</button>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {user && <ServerErrorsHint />}
    </div>
  );
}

function ServerErrorsHint() {
  const [ok, setOk] = useState<string>('');
  return (
    <div className="mt-4 text-sm text-slate-500">
      <button className="underline" onClick={async () => {
        try { await api('/auth/me'); setOk('Token valid ✓'); } catch (e: any) { setOk('Token check failed: ' + e.message); }
      }}>Check my login token</button> {ok}
    </div>
  );
}
