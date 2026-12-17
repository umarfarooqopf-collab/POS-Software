import { db } from './db';
import { round2 } from './util';

/**
 * Sales summary from this device's own database, in the same shape as the server's /reports/summary.
 * Used when the server can't be reached. The device keeps about the last 3 days (its own orders plus those synced
 * from other terminals), so this covers "today" and recent days, not older periods.
 */
export async function localSummary(fromIso: string, toIso: string) {
  const orders = (await db.orders.where('created_at').between(fromIso, toIso, true, false).toArray()).filter((o) => !o.deleted_at);
  const ids = orders.map((o) => o.id);
  const paidOrders = orders.filter((o) => o.status === 'paid');
  const paidIds = new Set(paidOrders.map((o) => o.id));
  const items = ids.length ? await db.order_items.where('order_id').anyOf(ids).toArray() : [];
  const payments = (await db.payments.where('created_at').between(fromIso, toIso, true, false).toArray()).filter((p) => !p.deleted_at);

  const sum = (xs: number[]) => round2(xs.reduce((a, b) => a + b, 0));
  const group = <T,>(xs: T[], key: (x: T) => string) => {
    const m = new Map<string, T[]>();
    for (const x of xs) (m.get(key(x)) || m.set(key(x), []).get(key(x))!).push(x);
    return m;
  };
  const voids = orders.filter((o) => o.status === 'void');
  const open = orders.filter((o) => o.status === 'open');

  return {
    local: true,
    totals: {
      orders: paidOrders.length,
      gross: sum(paidOrders.map((o) => o.subtotal)),
      discount: sum(paidOrders.map((o) => o.discount)),
      tax: sum(paidOrders.map((o) => o.tax)),
      net: sum(paidOrders.map((o) => o.total)),
    },
    voids: { count: voids.length, amount: sum(voids.map((o) => o.total)) },
    open: { count: open.length, amount: sum(open.map((o) => o.total - o.paid_amount)) },
    by_method: [...group(payments, (p) => (p.method === 'cash' ? 'cash' : 'easypaisa'))]
      .map(([method, ps]) => ({ method, count: ps.length, total: sum(ps.map((p) => p.amount)) }))
      .sort((a, b) => b.total - a.total),
    by_item: [...group(items.filter((i) => !i.voided && paidIds.has(i.order_id)), (i) => `${i.name}\u0000${i.kind}`)]
      .map(([k, is]) => ({ name: k.split('\u0000')[0], kind: is[0].kind, qty: sum(is.map((i) => i.qty)), amount: sum(is.map((i) => i.qty * i.unit_price)) }))
      .sort((a, b) => b.amount - a.amount),
    by_cashier: [...group(payments, (p) => p.user_name || '?')]
      .map(([name, ps]) => ({ name, orders: new Set(ps.map((p) => p.order_id)).size, total: sum(ps.map((p) => p.amount)) }))
      .sort((a, b) => b.total - a.total),
    by_order_taker: [...group(paidOrders, (o) => o.created_by_name || '?')]
      .map(([name, os]) => ({ name, orders: os.length, total: sum(os.map((o) => o.total)) }))
      .sort((a, b) => b.total - a.total),
    by_type: [...group(paidOrders, (o) => o.type)].map(([type, os]) => ({ type, orders: os.length, total: sum(os.map((o) => o.total)) })),
  };
}

/** Orders list (same fields as /reports/orders) from this device. */
export async function localOrders(fromIso: string, toIso: string) {
  const orders = await db.orders.where('created_at').between(fromIso, toIso, true, false).reverse().toArray();
  const ids = orders.map((o) => o.id);
  const pays = ids.length ? await db.payments.where('order_id').anyOf(ids).toArray() : [];
  return orders.filter((o) => !o.deleted_at).map((o) => ({ ...o, payments: pays.filter((p) => p.order_id === o.id) }));
}
