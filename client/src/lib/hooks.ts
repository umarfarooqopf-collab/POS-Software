import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';

export function useSettings(): Record<string, string> {
  const rows = useLiveQuery(() => db.settings.toArray(), [], []);
  return Object.fromEntries(rows.map((r) => [r.k, r.v ?? '']));
}

/** Table id -> open order on it (dine-in tables are "occupied" while an order is open). */
export function useOccupiedTables() {
  return useLiveQuery(async () => {
    const open = await db.orders.where('status').equals('open').toArray();
    const m = new Map<string, { id: string; order_no: string; total: number }>();
    for (const o of open) if (o.type === 'dine_in' && o.table_id) m.set(o.table_id, { id: o.id, order_no: o.order_no, total: o.total });
    return m;
  }, [], new Map());
}
