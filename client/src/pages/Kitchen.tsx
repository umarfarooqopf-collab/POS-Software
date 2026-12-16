import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, parseJson, type Ticket, type TicketItem, type TicketStatus } from '../lib/db';
import { setTicketStatus } from '../lib/orders';
import { useSession } from '../lib/session';
import { useSync } from '../lib/sync';
import { beepNewOrder, soundBlocked } from '../lib/sound';
import { printKitchenTicket } from '../lib/print';
import { TYPE_LABEL, cls, fmtTime, minutesAgo } from '../lib/util';
import { useSettings } from '../lib/hooks';
import { Btn } from '../components/ui';

const AUTOPRINT_KEY = 'pos_kitchen_autoprint';
const PRINTED_KEY = 'pos_kitchen_printed';

export function KitchenPage() {
  const user = useSession()!;
  const sync = useSync();
  const settings = useSettings();
  const isKitchen = user.role === 'kitchen' || user.role === 'admin' || user.role === 'super_admin';
  const [autoPrint, setAutoPrint] = useState(() => localStorage.getItem(AUTOPRINT_KEY) === '1');
  const [, tick] = useState(0);
  const [needTap, setNeedTap] = useState(soundBlocked());
  const since = useRef(new Date(Date.now() - 24 * 3600_000).toISOString());

  const tickets = useLiveQuery(
    () => db.tickets.where('status').anyOf('new', 'preparing', 'ready').filter((t) => t.created_at > since.current).sortBy('created_at'),
    [], [],
  );

  // Re-render every 30s so "x min ago" stays fresh.
  useEffect(() => {
    const i = setInterval(() => { tick((n) => n + 1); setNeedTap(soundBlocked()); }, 30_000);
    return () => clearInterval(i);
  }, []);

  // Beep (and optionally print) when a ticket appears that this screen has not seen yet.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const newOnes = tickets.filter((t) => t.status === 'new');
    if (seen.current === null) {
      seen.current = new Set(tickets.map((t) => t.id));
      return;
    }
    const fresh = newOnes.filter((t) => !seen.current!.has(t.id));
    tickets.forEach((t) => seen.current!.add(t.id));
    if (!fresh.length) return;
    beepNewOrder();
    if (autoPrint) {
      const printed: string[] = JSON.parse(localStorage.getItem(PRINTED_KEY) || '[]');
      for (const t of fresh) {
        if (printed.includes(t.id)) continue;
        printKitchenTicket(t, settings);
        printed.push(t.id);
      }
      localStorage.setItem(PRINTED_KEY, JSON.stringify(printed.slice(-300)));
    }
  }, [tickets.map((t) => t.id + t.status).join()]);

  const col = (s: TicketStatus) => tickets.filter((t) => t.status === s);
  const move = (t: Ticket, s: TicketStatus) => setTicketStatus(t, s, user);

  return (
    <div className="flex h-full flex-col bg-slate-800">
      <div className="flex flex-wrap items-center gap-3 px-3 py-2 text-white">
        <h1 className="text-xl font-black">Kitchen</h1>
        {!sync.online && <span className="rounded bg-red-600 px-2 py-1 text-sm font-bold">OFFLINE: showing saved orders, changes will sync</span>}
        {needTap && (
          <button className="rounded bg-amber-500 px-3 py-1 text-sm font-bold text-black" onClick={() => { beepNewOrder(); setNeedTap(false); }}>
            🔔 Tap to turn on sound
          </button>
        )}
        <label className="ml-auto flex items-center gap-2 text-sm">
          <input type="checkbox" checked={autoPrint} onChange={(e) => { setAutoPrint(e.target.checked); localStorage.setItem(AUTOPRINT_KEY, e.target.checked ? '1' : '0'); }} />
          Auto-print new tickets
        </label>
        <span className="text-sm text-slate-400">Updated {sync.lastSync ? fmtTime(sync.lastSync) : '—'}</span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-y-auto p-2 md:grid-cols-3 md:overflow-hidden">
        <Column title="New" color="bg-orange-600" items={col('new')}>
          {(t) => <TicketCard key={t.id} t={t} isNew action={isKitchen ? <Btn kind="primary" className="w-full py-3 text-lg" onClick={() => move(t, 'preparing')}>Start preparing</Btn> : null} />}
        </Column>
        <Column title="Preparing" color="bg-amber-500" items={col('preparing')}>
          {(t) => <TicketCard key={t.id} t={t} action={isKitchen ? <Btn kind="success" className="w-full py-3 text-lg" onClick={() => move(t, 'ready')}>Ready ✓</Btn> : null} />}
        </Column>
        <Column title="Ready" color="bg-emerald-600" items={col('ready')}>
          {(t) => <TicketCard key={t.id} t={t} action={<Btn kind="dark" className="w-full" onClick={() => move(t, 'served')}>Served / clear</Btn>} />}
        </Column>
      </div>
    </div>
  );
}

function Column({ title, color, items, children }: { title: string; color: string; items: Ticket[]; children: (t: Ticket) => React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-col rounded-xl bg-slate-700">
      <div className={cls('rounded-t-xl px-3 py-2 text-lg font-black text-white', color)}>{title} ({items.length})</div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">{items.map(children)}</div>
    </div>
  );
}

function TicketCard({ t, isNew, action }: { t: Ticket; isNew?: boolean; action: React.ReactNode }) {
  const settings = useSettings();
  const items = parseJson<TicketItem[]>(t.items, []);
  const mins = minutesAgo(t.created_at);
  return (
    <div className={cls('rounded-xl bg-white p-3 shadow', isNew && 'flash-new')}>
      <div className="flex items-start justify-between gap-2">
        <div>
          {isNew && <span className="mr-2 rounded bg-red-600 px-2 py-0.5 text-xs font-black text-white">NEW</span>}
          <span className="text-lg font-black">{t.table_name || TYPE_LABEL[t.type]}</span>
          <div className="text-sm text-slate-600">{t.order_no}{t.batch > 1 && <b className="text-red-600"> · ADD-ON #{t.batch}</b>} · {TYPE_LABEL[t.type]}{t.customer_name ? ` · ${t.customer_name}` : ''}</div>
        </div>
        <div className="text-right">
          <div className={cls('text-lg font-black', mins >= 20 ? 'text-red-600' : mins >= 10 ? 'text-amber-600' : 'text-slate-700')}>{mins}m</div>
          <div className="text-xs text-slate-500">{fmtTime(t.created_at)}</div>
        </div>
      </div>
      <ul className="my-2 space-y-1 border-y py-2">
        {items.map((i) => (
          <li key={i.id}>
            <div className="text-lg font-bold"><span className="text-orange-700">{i.qty}×</span> {i.name}</div>
            {i.deal_items?.length ? <div className="pl-6 text-sm text-slate-600">{i.deal_items.map((d) => `${d.qty} ${d.name}`).join(' · ')}</div> : null}
            {i.notes && <div className="pl-6 font-bold text-red-700">» {i.notes}</div>}
          </li>
        ))}
      </ul>
      {t.notes && <div className="mb-2 rounded bg-yellow-100 p-2 font-semibold">Note: {t.notes}</div>}
      <div className="flex gap-2">
        <div className="flex-1">{action}</div>
        <Btn onClick={() => printKitchenTicket(t, settings)} title="Print kitchen ticket">Print</Btn>
      </div>
    </div>
  );
}
