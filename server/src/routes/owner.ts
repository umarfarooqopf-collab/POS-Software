import { Router, type Request } from 'express';
import { q, dt } from '../db';
import { requireAuth, requireRole } from '../auth';
import { HttpError, isUuid, money, num, str } from '../util';

/**
 * Read-only API for the owner's phone dashboard. Every route is GET; nothing here changes data.
 * Middleware is attached per route (not router.use) because all routers share the /api prefix.
 */
export const ownerRouter = Router();
const owner = [requireAuth, requireRole('owner')]; // super admin always passes

/** from/to are ISO timestamps chosen on the phone (so "today" follows the shop's local clock). */
function range(req: Request, fromKey = 'from', toKey = 'to') {
  const from = dt(String(req.query[fromKey] || ''));
  const to = dt(String(req.query[toKey] || ''));
  if (!from || !to) throw new HttpError(400, 'from and to are required');
  return { from, to };
}
const n = (v: unknown) => money(Number(v || 0));

async function salesBetween(from: string, to: string) {
  const [r] = await q(`SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS sales FROM orders
    WHERE status = 'paid' AND deleted_at IS NULL AND created_at >= ? AND created_at < ?`, [from, to]);
  return { orders: Number(r.orders), sales: n(r.sales) };
}

/** Big cards: today, this week, this month (each from its own start until now). */
ownerRouter.get('/owner/cards', ...owner, async (req, res) => {
  const to = dt(String(req.query.to || ''));
  const starts = ['today', 'week', 'month'].map((k) => dt(String(req.query[k] || '')));
  if (!to || starts.some((s) => !s)) throw new HttpError(400, 'today, week, month and to are required');
  const [today, week, month] = await Promise.all(starts.map((s) => salesBetween(s!, to)));
  res.json({ today, week, month, server_time: new Date().toISOString() });
});

/** Everything the dashboard shows for one date range. */
ownerRouter.get('/owner/dashboard', ...owner, async (req, res) => {
  const { from, to } = range(req);
  const r = [from, to];
  const totals = await salesBetween(from, to);
  const methods = await q(`SELECT IF(method = 'cash', 'cash', 'easypaisa') AS method, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total
    FROM payments WHERE created_at >= ? AND created_at < ? GROUP BY IF(method = 'cash', 'cash', 'easypaisa')`, r);
  const top = await q(`SELECT i.name, SUM(i.qty) AS qty, SUM(i.qty * i.unit_price) AS amount
    FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.status = 'paid' AND i.voided = 0 AND o.created_at >= ? AND o.created_at < ?
    GROUP BY i.name ORDER BY amount DESC LIMIT 5`, r);
  // Raw points; the phone groups them by its own local hour/day for the chart.
  const points = await q(`SELECT created_at AS t, total FROM orders
    WHERE status = 'paid' AND deleted_at IS NULL AND created_at >= ? AND created_at < ? ORDER BY created_at LIMIT 20000`, r);
  const [voids] = await q(`SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS amount FROM orders WHERE status = 'void' AND created_at >= ? AND created_at < ?`, r);
  const [open] = await q(`SELECT COUNT(*) AS n, COALESCE(SUM(total - paid_amount), 0) AS amount FROM orders WHERE status = 'open' AND created_at >= ? AND created_at < ?`, r);
  const byMethod = Object.fromEntries(methods.map((m) => [m.method, { count: Number(m.count), total: n(m.total) }]));
  res.json({
    from, to,
    totals: { ...totals, average: totals.orders ? money(totals.sales / totals.orders) : 0 },
    methods: { cash: byMethod.cash || { count: 0, total: 0 }, easypaisa: byMethod.easypaisa || { count: 0, total: 0 } },
    top_items: top.map((t) => ({ name: t.name, qty: Number(t.qty), amount: n(t.amount) })),
    points: points.map((p) => ({ t: p.t, total: n(p.total) })),
    voids: { count: Number(voids.n), amount: n(voids.amount) },
    open: { count: Number(open.n), amount: n(open.amount) },
    server_time: new Date().toISOString(),
  });
});

/** Order cards with filters: method (cash|easypaisa), status (open|paid|void), q (order no, table, customer). */
ownerRouter.get('/owner/orders', ...owner, async (req, res) => {
  const { from, to } = range(req);
  const where = ['o.created_at >= ?', 'o.created_at < ?', 'o.deleted_at IS NULL'];
  const params: any[] = [from, to];
  const status = str(req.query.status, 10);
  if (['open', 'paid', 'void'].includes(status)) { where.push('o.status = ?'); params.push(status); }
  const method = str(req.query.method, 12);
  if (['cash', 'easypaisa'].includes(method)) { where.push('EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.method = ?)'); params.push(method); }
  const search = str(req.query.q, 60).trim();
  if (search) {
    where.push('(o.order_no LIKE ? OR o.table_name LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)');
    params.push(...Array(4).fill(`%${search}%`));
  }
  const offset = Math.max(0, Math.floor(num(req.query.offset, 0)));
  const rows = await q(`SELECT o.id, o.order_no, o.type, o.table_name, o.customer_name, o.total, o.paid_amount, o.status,
      o.created_by_name, o.paid_by_name, o.created_at, o.paid_at, o.needs_review
    FROM orders o WHERE ${where.join(' AND ')} ORDER BY o.created_at DESC LIMIT 101 OFFSET ${offset}`, params);
  const page = rows.slice(0, 100);
  const ids = page.map((r) => r.id);
  const pays = ids.length ? await q('SELECT order_id, method FROM payments WHERE order_id IN (?)', [ids]) : [];
  const m = new Map<string, Set<string>>();
  for (const p of pays) (m.get(p.order_id) || m.set(p.order_id, new Set()).get(p.order_id)!).add(p.method);
  res.json({
    rows: page.map((r) => ({ ...r, total: n(r.total), paid_amount: n(r.paid_amount), methods: [...(m.get(r.id) || [])] })),
    more: rows.length > 100,
  });
});

ownerRouter.get('/owner/orders/:id', ...owner, async (req, res) => {
  const id = String(req.params.id);
  if (!isUuid(id)) throw new HttpError(400, 'Bad order id');
  const order = (await q(`SELECT id, order_no, type, table_name, customer_name, customer_phone, guests, notes, subtotal, discount, tax, total,
      paid_amount, status, created_by_name, paid_by_name, created_at, paid_at, void_reason, needs_review FROM orders WHERE id = ?`, [id]))[0];
  if (!order) throw new HttpError(404, 'Order not found');
  const items = await q('SELECT name, qty, unit_price, deal_items, notes, voided FROM order_items WHERE order_id = ? ORDER BY created_at', [id]);
  const payments = await q('SELECT method, reference, amount, received, change_amount, user_name, verify_status, created_at FROM payments WHERE order_id = ? ORDER BY created_at', [id]);
  const tickets = await q('SELECT batch, status, created_at, preparing_at, ready_at, served_at FROM kitchen_tickets WHERE order_id = ? ORDER BY batch', [id]);
  res.json({ order, items, payments, tickets });
});

ownerRouter.get('/owner/stock', ...owner, async (_req, res) => {
  const rows = await q(`SELECT p.id, p.name, p.kind, p.active, p.track_stock, p.stock_qty, p.low_stock, c.name AS category
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
    WHERE p.deleted_at IS NULL ORDER BY p.track_stock DESC, c.sort_order, p.sort_order, p.name`);
  res.json({ rows: rows.map((r) => ({ ...r, stock_qty: Number(r.stock_qty), low_stock: Number(r.low_stock) })), server_time: new Date().toISOString() });
});

/** The few shop settings the phone needs (name, currency). The owner does not sync, so it can't read them locally. */
ownerRouter.get('/owner/settings', ...owner, async (_req, res) => {
  const rows = await q(`SELECT k, v FROM settings WHERE k IN ('shop_name', 'currency', 'shop_address', 'shop_phone', 'footer_powered_by', 'footer_whatsapp')`);
  res.json({ values: Object.fromEntries(rows.map((r) => [r.k, r.v ?? ''])) });
});
