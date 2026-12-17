import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type OutboxItem } from '../lib/db';
import { api } from '../lib/api';
import { getPrefix } from '../lib/device';
import { canManageStaff, isManager, useSession } from '../lib/session';
import { checkConnection, retryFailed, syncNow, useSync } from '../lib/sync';
import { cls, fmtDateTime, money } from '../lib/util';
import { Badge, Btn, Empty, toast } from '../components/ui';

const OP_LABEL: Record<OutboxItem['op'], string> = {
  'order.save': 'Order saved',
  'ticket.create': 'Sent to kitchen',
  'ticket.status': 'Kitchen status',
  'payment.add': 'Payment',
  'shift.save': 'Shift',
};

/** Settings › Sync: connection, last sync, pending uploads, Sync now, and the log of items the server refused. */
export function SyncPage() {
  const user = useSession()!;
  const s = useSync();
  const manager = isManager(user.role);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const outbox = useLiveQuery(() => db.outbox.orderBy('seq').limit(300).toArray(), [], []);
  const orderNos = useLiveQuery(async () => {
    const ids = [...new Set(outbox.map((o) => o.payload?.order_id || (o.op === 'order.save' ? o.entity_id : null)).filter(Boolean))] as string[];
    const rows = await db.orders.bulkGet(ids);
    return new Map(rows.filter(Boolean).map((o) => [o!.id, o!.order_no]));
  }, [outbox], new Map<string, string>());
  const review = useLiveQuery(() => db.orders.filter((o) => o.needs_review === 1).toArray(), [], []);
  const unverified = useLiveQuery(() => db.payments.filter((p) => p.verify_status === 'pending').toArray(), [], []);
  const reviewNos = useLiveQuery(async () => {
    const rows = await db.orders.bulkGet([...new Set(unverified.map((p) => p.order_id))]);
    return new Map(rows.filter(Boolean).map((o) => [o!.id, o!.order_no]));
  }, [unverified], new Map<string, string>());

  useEffect(() => { navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null)); }, []);

  const pending = outbox.filter((o) => o.status === 'pending');
  const failed = outbox.filter((o) => o.status === 'failed');
  const orderNo = (o: OutboxItem) => o.payload?.order_no || orderNos.get(o.payload?.order_id || o.entity_id) || '';
  const status = !s.online ? ['Offline', 'slate'] : s.failed || s.syncError ? ['Sync failed', 'red'] : s.pending ? [`Syncing (${s.pending} pending)`, 'yellow'] : ['Online', 'green'];

  async function syncNowClick() {
    const ok = await checkConnection();
    if (!ok) return toast('No connection to the server. Changes stay saved on this device and upload automatically later.', 'error', 5000);
    syncNow();
    toast('Syncing…');
  }

  async function verify(paymentId: string) {
    try {
      await api(`/admin/payments/${paymentId}/verify`, { method: 'POST' });
      toast('Payment marked as verified', 'success');
      syncNow();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-3">
      <section className="rounded-xl bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-black">Sync</h1>
          <Badge color={status[1] as any}>{status[0]}</Badge>
          {canManageStaff(user.role) && (
            <Link className="ml-auto text-sm text-sky-700 underline" to="/admin/settings">← Shop settings</Link>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="Last sync" value={s.lastSync ? fmtDateTime(s.lastSync) : 'Never'} />
          <Stat label="Waiting to upload" value={s.pending} warn={s.pending > 0} />
          <Stat label="Failed" value={s.failed} bad={s.failed > 0} />
          <Stat label="Terminal" value={getPrefix() || '—'} />
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Everything is saved on this device first, then uploaded to the server in order. Nothing is deleted from this device until the server confirms it.
          {s.lastPing && <> Last connection check {new Date(s.lastPing).toLocaleTimeString()}.</>}
        </p>
        {s.lastError && <p className="mt-2 rounded bg-red-50 p-2 text-sm text-red-800">Last problem: {s.lastError}</p>}
        {s.waitingFor.length > 0 && (
          <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">Sales by <b>{s.waitingFor.join(', ')}</b> need that person to log in once on this terminal while online.</p>
        )}
        {persisted === false && (
          <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">
            The browser has not granted permanent storage, so it could clear saved data if the disk gets full.
            Install the app (browser menu › Install) and tap <b>Keep data safe</b>.
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Btn kind="primary" onClick={syncNowClick} disabled={s.syncing}>{s.syncing ? 'Syncing…' : 'Sync now'}</Btn>
          <Btn onClick={() => { retryFailed(); toast('Trying the failed items again'); }} disabled={!s.failed}>Retry failed</Btn>
          {persisted === false && (
            <Btn onClick={async () => setPersisted((await navigator.storage?.persist?.()) ?? false)}>Keep data safe</Btn>
          )}
          <Link to="/debug" className="ml-auto self-center text-sm text-slate-500 underline">Advanced (debug, backup)</Link>
        </div>
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="mb-2 font-bold">Failed items ({failed.length})</h2>
        {failed.length === 0 ? <p className="text-sm text-slate-500">None. Nothing was refused by the server.</p> : (
          <>
            <p className="mb-2 text-sm text-slate-600">The server refused these changes. They stay on this device. Fix the cause (for example a role without permission) and tap Retry failed.</p>
            <OutboxTable rows={failed} orderNo={orderNo} />
          </>
        )}
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="mb-2 font-bold">Waiting to upload ({pending.length})</h2>
        {pending.length === 0 ? <Empty>Everything is on the server.</Empty> : <OutboxTable rows={pending} orderNo={orderNo} />}
      </section>

      {(review.length > 0 || unverified.length > 0) && (
        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h2 className="mb-2 font-bold">To check</h2>
          {review.map((o) => (
            <div key={o.id} className="flex items-center gap-2 border-b py-2 text-sm last:border-0">
              <Badge color="purple">Needs review</Badge>
              <span className="flex-1"><b>{o.order_no}</b>: changed on two terminals while offline; both changes were kept.</span>
              <Link className="text-sky-700 underline" to={`/orders?review=${o.id}`}>Open</Link>
            </div>
          ))}
          {unverified.map((p) => (
            <div key={p.id} className="flex items-center gap-2 border-b py-2 text-sm last:border-0">
              <Badge color="yellow">Pending verification</Badge>
              <span className="flex-1">Easypaisa {money(p.amount)} for <b>{reviewNos.get(p.order_id) || '…'}</b>{p.reference && ` · ref ${p.reference}`} · {p.user_name} · {fmtDateTime(p.created_at)}</span>
              {manager && <Btn kind="success" className="min-h-9 py-1" disabled={!s.online || !p.seq} title={!p.seq ? 'Upload it first' : ''} onClick={() => verify(p.id)}>Mark verified</Btn>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function OutboxTable({ rows, orderNo }: { rows: OutboxItem[]; orderNo: (o: OutboxItem) => string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-slate-500"><th className="py-1">Time</th><th>Change</th><th>Order</th><th>Tries</th><th>Message</th></tr></thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.seq} className="border-t align-top">
              <td className="whitespace-nowrap py-1 pr-2">{fmtDateTime(o.created_at)}</td>
              <td className="pr-2">{OP_LABEL[o.op] || o.op}{o.op === 'payment.add' && o.payload?.amount ? ` ${money(o.payload.amount)}` : ''}</td>
              <td className="pr-2 font-semibold">{orderNo(o)}</td>
              <td className="pr-2">{o.tries}</td>
              <td className={cls(o.status === 'failed' ? 'text-red-700' : 'text-slate-500')}>{o.error || (o.status === 'pending' ? 'waiting' : '')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value, warn, bad }: { label: string; value: React.ReactNode; warn?: boolean; bad?: boolean }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <div className="text-xs uppercase text-slate-500">{label}</div>
      <div className={cls('text-lg font-bold', bad ? 'text-red-700' : warn ? 'text-amber-700' : 'text-slate-800')}>{value}</div>
    </div>
  );
}
