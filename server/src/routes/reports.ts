import { Router, type Request } from 'express';
import { q, dt } from '../db';
import { requireAuth, requireRole } from '../auth';
import { HttpError, money, str } from '../util';

export const reportsRouter = Router();
// Read-only reports: managers and the owner.
reportsRouter.use(requireAuth, requireRole('admin', 'reception', 'owner'));

/** from/to are ISO timestamps chosen on the device (so "today" follows the shop's local clock). */
function range(req: Request) {
  const from = dt(String(req.query.from || ''));
  const to = dt(String(req.query.to || ''));
  if (!from || !to) throw new HttpError(400, 'from and to are required');
  return { from, to };
}

reportsRouter.get('/reports/summary', async (req, res) => {
  const { from, to } = range(req);
  const r = [from, to];
  const [totals] = await q(`SELECT COUNT(*) AS orders, COALESCE(SUM(subtotal),0) AS gross, COALESCE(SUM(discount),0) AS discount,
      COALESCE(SUM(tax),0) AS tax, COALESCE(SUM(total),0) AS net
    FROM orders WHERE status = 'paid' AND deleted_at IS NULL AND created_at >= ? AND created_at < ?`, r);
  const [voids] = await q(`SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS amount FROM orders WHERE status = 'void' AND created_at >= ? AND created_at < ?`, r);
  const [open] = await q(`SELECT COUNT(*) AS n, COALESCE(SUM(total - paid_amount),0) AS amount FROM orders WHERE status = 'open' AND created_at >= ? AND created_at < ?`, r);
  // Cash and Easypaisa only (any leftover retired method counts as Easypaisa).
  const byMethod = await q(`SELECT IF(method = 'cash', 'cash', 'easypaisa') AS method, COUNT(*) AS count, SUM(amount) AS total
    FROM payments WHERE created_at >= ? AND created_at < ? GROUP BY IF(method = 'cash', 'cash', 'easypaisa') ORDER BY total DESC`, r);
  const byItem = await q(`SELECT i.name, i.kind, SUM(i.qty) AS qty, SUM(i.qty * i.unit_price) AS amount
    FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.status = 'paid' AND i.voided = 0 AND o.created_at >= ? AND o.created_at < ?
    GROUP BY i.name, i.kind ORDER BY amount DESC`, r);
  const byCashier = await q(`SELECT COALESCE(user_name,'?') AS name, COUNT(DISTINCT order_id) AS orders, SUM(amount) AS total
    FROM payments WHERE created_at >= ? AND created_at < ? GROUP BY COALESCE(user_name,'?') ORDER BY total DESC`, r);
  const byTaker = await q(`SELECT COALESCE(created_by_name,'?') AS name, COUNT(*) AS orders, SUM(total) AS total
    FROM orders WHERE status = 'paid' AND created_at >= ? AND created_at < ? GROUP BY COALESCE(created_by_name,'?') ORDER BY total DESC`, r);
  const byType = await q(`SELECT type, COUNT(*) AS orders, SUM(total) AS total FROM orders
    WHERE status = 'paid' AND created_at >= ? AND created_at < ? GROUP BY type`, r);
  const n = (v: any) => money(Number(v || 0));
  res.json({
    from, to,
    totals: { orders: Number(totals.orders), gross: n(totals.gross), discount: n(totals.discount), tax: n(totals.tax), net: n(totals.net) },
    voids: { count: Number(voids.n), amount: n(voids.amount) },
    open: { count: Number(open.n), amount: n(open.amount) },
    by_method: byMethod.map((x) => ({ ...x, count: Number(x.count), total: n(x.total) })),
    by_item: byItem.map((x) => ({ ...x, qty: Number(x.qty), amount: n(x.amount) })),
    by_cashier: byCashier.map((x) => ({ ...x, orders: Number(x.orders), total: n(x.total) })),
    by_order_taker: byTaker.map((x) => ({ ...x, orders: Number(x.orders), total: n(x.total) })),
    by_type: byType.map((x) => ({ ...x, orders: Number(x.orders), total: n(x.total) })),
  });
});

reportsRouter.get('/reports/orders', async (req, res) => {
  const { from, to } = range(req);
  const status = str(req.query.status, 10);
  const params: any[] = [from, to];
  let extra = '';
  if (['open', 'paid', 'void'].includes(status)) { extra = ' AND status = ?'; params.push(status); }
  const rows = await q(`SELECT id, order_no, type, table_name, customer_name, customer_phone, subtotal, discount, tax, total, paid_amount, status,
      created_by_name, paid_by_name, created_at, paid_at, void_reason
    FROM orders WHERE created_at >= ? AND created_at < ?${extra} ORDER BY created_at DESC LIMIT 2000`, params);
  const ids = rows.map((r) => r.id);
  const pays = ids.length ? await q(`SELECT order_id, method, bank_name, reference, amount, screenshot_id FROM payments WHERE order_id IN (?)`, [ids]) : [];
  const byOrder = new Map<string, any[]>();
  for (const p of pays) byOrder.set(p.order_id, [...(byOrder.get(p.order_id) || []), p]);
  res.json({ rows: rows.map((r) => ({ ...r, payments: byOrder.get(r.id) || [] })) });
});

reportsRouter.get('/reports/shifts', async (req, res) => {
  const { from, to } = range(req);
  const rows = await q(`SELECT s.*, d.prefix AS device_prefix FROM shifts s LEFT JOIN devices d ON d.id = s.device_id
    WHERE s.opened_at >= ? AND s.opened_at < ? ORDER BY s.opened_at DESC`, [from, to]);
  res.json({ rows: rows.map((r) => ({ ...r, totals: r.totals ? JSON.parse(r.totals) : null })) });
});
