import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { setTicketStatus } from '../lib/orders';
import { useSession } from '../lib/session';
import { beepReady } from '../lib/sound';
import { TYPE_LABEL } from '../lib/util';

const ACK_KEY = 'pos_ready_ack';

/** Pops up on cashier / order-taker screens when the kitchen marks a ticket Ready. */
export function ReadyNotifier() {
  const user = useSession();
  const onKitchen = useLocation().pathname.startsWith('/kitchen');
  const [acked, setAcked] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem(ACK_KEY) || '[]')));
  const since = useRef(new Date(Date.now() - 3 * 3600_000).toISOString());
  const ready = useLiveQuery(() => db.tickets.where('status').equals('ready').filter((t) => (t.ready_at || '') > since.current).toArray(), [], []);
  const visible = ready.filter((t) => !acked.has(t.id));
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const ids = new Set(visible.map((t) => t.id));
    if (seen.current && !onKitchen && [...ids].some((id) => !seen.current!.has(id))) beepReady();
    seen.current = ids;
  }, [visible.map((t) => t.id).join()]);

  const ack = (id: string) => {
    const next = new Set(acked);
    next.add(id);
    // Keep the list short.
    const arr = [...next].slice(-300);
    localStorage.setItem(ACK_KEY, JSON.stringify(arr));
    setAcked(new Set(arr));
  };

  if (!user || user.role === 'kitchen' || onKitchen || !visible.length) return null;
  return (
    <div className="fixed bottom-3 right-3 z-40 flex max-h-[70vh] w-80 flex-col gap-2 overflow-y-auto">
      {visible.map((t) => (
        <div key={t.id} className="animate-[pulse_1.5s_ease-in-out_2] rounded-xl border-2 border-emerald-500 bg-white p-3 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="rounded bg-emerald-600 px-2 py-0.5 text-sm font-black text-white">READY</span>
            <span className="text-sm text-slate-500">{TYPE_LABEL[t.type]}</span>
          </div>
          <div className="mt-1 text-lg font-bold">{t.order_no}{t.batch > 1 ? ` (add-on ${t.batch})` : ''}</div>
          <div className="text-slate-700">{t.table_name || t.customer_name || ''}</div>
          <div className="mt-2 flex gap-2">
            <button className="flex-1 rounded-lg bg-slate-200 py-2 font-semibold" onClick={() => ack(t.id)}>OK</button>
            <button className="flex-1 rounded-lg bg-emerald-600 py-2 font-semibold text-white"
              onClick={() => { setTicketStatus(t, 'served', user); ack(t.id); }}>Served</button>
          </div>
        </div>
      ))}
    </div>
  );
}
