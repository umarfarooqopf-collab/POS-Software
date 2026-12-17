import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { q, cq, withTx, nextSeq, dt, now, type Conn } from '../db';
import { can, requireAuth, audit, type AuthUser } from '../auth';
import { HttpError, isUuid, money, num, str, uuid } from '../util';
import { saveDataUrl } from './files';

export const syncRouter = Router();
syncRouter.use(requireAuth);

/** The owner only views reports online; he never syncs, takes orders or changes anything. */
const notOwner = (req: Request, _res: Response, next: NextFunction) =>
  next(req.user!.role === 'owner' ? new HttpError(403, 'The owner account is read-only') : undefined);

/* ------------------------------------------------------------------ pull */

// Tables and columns sent to devices. Secrets (password_hash, pin_lookup) never leave the server.
const PULL: { key: string; table: string; cols: string; recentOnly?: boolean; where?: string }[] = [
  { key: 'users', table: 'users', cols: 'id, name, username, role, pin_hash, active, is_super, must_change, created_at, updated_at, deleted_at, seq' },
  { key: 'settings', table: 'settings', cols: 'k, v, updated_at, deleted_at, seq', where: "k NOT LIKE '\\_%'" },
  { key: 'categories', table: 'categories', cols: '*' },
  { key: 'products', table: 'products', cols: '*' },
  { key: 'dining_tables', table: 'dining_tables', cols: '*' },
  { key: 'orders', table: 'orders', cols: '*', recentOnly: true },
  { key: 'order_items', table: 'order_items', cols: '*', recentOnly: true },
  { key: 'tickets', table: 'kitchen_tickets', cols: '*', recentOnly: true },
  { key: 'payments', table: 'payments', cols: '*', recentOnly: true },
  { key: 'shifts', table: 'shifts', cols: '*', recentOnly: true },
];
const PAGE = 400;
const RECENT_DAYS = 2;

const lastSeen = new Map<string, number>();

const PullQuery = z.object({ since: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0) }).passthrough();

syncRouter.get('/sync/pull', notOwner, async (req, res) => {
  const parsed = PullQuery.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, 'since must be a whole number of 0 or more');
  const since = parsed.data.since;
  const head = Number((await q('SELECT v FROM seq_counter WHERE id = 1'))[0]?.v ?? 0);

  // Note the terminal as alive (at most once a minute per device).
  if (req.deviceId && (lastSeen.get(req.deviceId) ?? 0) < Date.now() - 60_000) {
    lastSeen.set(req.deviceId, Date.now());
    q('UPDATE devices SET last_seen_at = ?, last_user_id = ? WHERE id = ?', [now(), req.user!.id, req.deviceId]).catch(() => {});
  }

  if (head <= since) return res.json({ cursor: since, head, more: false, changes: {}, server_time: new Date().toISOString() });

  const changes: Record<string, any[]> = {};
  let cutoff = Infinity; // smallest "last seq" among tables that hit the page limit
  const recentFrom = dt(Date.now() - RECENT_DAYS * 86_400_000);
  for (const t of PULL) {
    const where = [`seq > ?`];
    const params: any[] = [since];
    if (t.where) where.push(t.where);
    // A brand new device only needs recent orders, not the whole history.
    if (t.recentOnly && since === 0) {
      where.push('created_at >= ?');
      params.push(recentFrom);
    }
    const rows = await q(`SELECT ${t.cols} FROM ${t.table} WHERE ${where.join(' AND ')} ORDER BY seq LIMIT ${PAGE}`, params);
    if (rows.length) changes[t.key] = rows;
    if (rows.length === PAGE) cutoff = Math.min(cutoff, Number(rows[rows.length - 1].seq));
  }
  const more = cutoff !== Infinity;
  // Rows past the cutoff are sent again next time; applying them twice is harmless.
  const cursor = more ? cutoff : head;
  res.json({ cursor, head, more, changes, server_time: new Date().toISOString() });
});

/* ------------------------------------------------------------------ push */

/* Validation (Zod). The envelope must be right or the whole request is refused (400). Each op's payload is then
   checked on its own: a bad op is "rejected" (shown as failed on the terminal) without blocking the others.
   Payloads are .passthrough(): the apply functions below still clean and clamp every field they store. */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const zId = z.string().regex(UUID_RE, 'must be a UUID');
const zOptId = zId.nullish();
const zNum = z.coerce.number().finite();

const OP_NAMES = ['order.save', 'ticket.create', 'ticket.status', 'payment.add', 'shift.save'] as const;

export const PushBody = z.object({
  ops: z.array(z.object({
    id: z.string().max(64),
    op: z.string().max(30),
    entity_id: z.string().max(64).nullish(),
    payload: z.unknown(),
    created_at: z.string().max(40).nullish(),
  }).passthrough()).max(100),
}).passthrough();

const OrderItemPayload = z.object({
  id: zId, product_id: zOptId, name: z.string().max(500).nullish(), qty: zNum.min(0).max(100000),
  unit_price: zNum.min(0), voided: z.union([z.number(), z.boolean()]).nullish(), ticket_id: zOptId,
}).passthrough();

export const PAYLOADS: Record<(typeof OP_NAMES)[number], z.ZodTypeAny> = {
  'order.save': z.object({
    id: zId, type: z.enum(['dine_in', 'takeaway', 'delivery']), status: z.string().max(10).nullish(),
    table_id: zOptId, discount: zNum.min(0).nullish(), tax: zNum.min(0).nullish(),
    base_seq: zNum.min(0).nullish(), items: z.array(OrderItemPayload).max(500).default([]),
  }).passthrough(),
  'ticket.create': z.object({ id: zId, order_id: zId, items: z.array(z.object({ qty: zNum.min(0).nullish() }).passthrough()).max(500).default([]) }).passthrough(),
  'ticket.status': z.object({ ticket_id: zId, status: z.enum(['new', 'preparing', 'ready', 'served']), at: z.string().max(40).nullish() }).passthrough(),
  'payment.add': z.object({ id: zId, order_id: zId, method: z.string().max(20), amount: zNum.gt(0), shift_id: zOptId, offline: z.boolean().nullish() }).passthrough(),
  'shift.save': z.object({ id: zId, status: z.enum(['open', 'closed']).nullish(), opening_cash: zNum.nullish(), counted_cash: zNum.nullish() }).passthrough(),
};

const zodMessage = (e: z.ZodError) => e.issues.slice(0, 3).map((i) => `${i.path.join('.') || 'payload'}: ${i.message}`).join('; ');

interface Op {
  id: string;
  op: string;
  entity_id?: string | null;
  payload: any;
  created_at?: string | null;
}

class Retry extends Error {}
class Reject extends Error {}

/** The order an op belongs to: ops for one order must be applied in the order the terminal made them. */
const orderKey = (op: Op) => (op.op === 'order.save' ? op.payload?.id : op.payload?.order_id) || op.entity_id || op.id;

syncRouter.post('/sync/push', notOwner, async (req, res) => {
  const body = PushBody.safeParse(req.body);
  if (!body.success) throw new HttpError(400, 'Bad sync request: ' + zodMessage(body.error));
  const ops = body.data.ops as Op[];
  const results: { id: string; status: 'ok' | 'rejected' | 'retry'; error?: string }[] = [];
  // When an op must be retried, later ops for the same order wait too, so an older change can never land after a newer one.
  const held = new Set<string>();
  for (const op of ops) {
    if (!isUuid(op.id)) {
      results.push({ id: String(op.id), status: 'rejected', error: 'bad op id' });
      continue;
    }
    const schema = PAYLOADS[op.op as (typeof OP_NAMES)[number]];
    if (!schema) {
      results.push({ id: op.id, status: 'rejected', error: `unknown op ${op.op}` });
      continue;
    }
    const payload = schema.safeParse(op.payload);
    if (!payload.success) {
      results.push({ id: op.id, status: 'rejected', error: 'invalid data: ' + zodMessage(payload.error) });
      continue;
    }
    op.payload = payload.data;
    const key = String(orderKey(op));
    if (held.has(key)) {
      results.push({ id: op.id, status: 'retry', error: 'waiting for an earlier change to the same order' });
      continue;
    }
    try {
      await withTx(async (c) => {
        // Idempotency: the op id is recorded in the same transaction as its effect.
        const [r]: any = await c.query('INSERT IGNORE INTO sync_log (op_id, device_id, user_id, op, entity_id, created_at) VALUES (?,?,?,?,?,?)',
          [op.id, req.deviceId ?? null, req.user!.id, str(op.op, 30), isUuid(op.entity_id) ? op.entity_id : null, now()]);
        if (r.affectedRows === 0) return; // already applied earlier
        await apply(c, op, req.user!, req.deviceId ?? null);
      });
      results.push({ id: op.id, status: 'ok' });
    } catch (e: any) {
      if (e instanceof Retry) { held.add(key); results.push({ id: op.id, status: 'retry', error: e.message }); }
      else if (e instanceof Reject || e instanceof HttpError) results.push({ id: op.id, status: 'rejected', error: e.message });
      else {
        console.error('[sync] op failed', op.op, e);
        held.add(key);
        results.push({ id: op.id, status: 'retry', error: e?.message || 'server error' });
      }
    }
  }
  res.json({ results, server_time: new Date().toISOString() });
});

async function apply(c: Conn, op: Op, user: AuthUser, deviceId: string | null) {
  switch (op.op) {
    case 'order.save': return saveOrder(c, op.payload, user, deviceId);
    case 'ticket.create': return createTicket(c, op.payload, user, deviceId);
    case 'ticket.status': return ticketStatus(c, op.payload, user);
    case 'payment.add': return addPayment(c, op.payload, user, deviceId);
    case 'shift.save': return saveShift(c, op.payload, user, deviceId);
    default: throw new Reject(`unknown op ${op.op}`);
  }
}

const ORDER_TYPES = ['dine_in', 'takeaway', 'delivery'];
const ORDER_STATUS = ['open', 'paid', 'void'];

async function saveOrder(c: Conn, o: any, user: AuthUser, deviceId: string | null) {
  if (!can.createOrder(user.role)) throw new Reject('Your role cannot create orders');
  if (!isUuid(o?.id)) throw new Reject('order id must be a UUID');
  if (!ORDER_TYPES.includes(o.type)) throw new Reject('bad order type');
  if (o.type === 'dine_in' && !o.table_id) throw new Reject('Dine-in order needs a table');
  const items: any[] = Array.isArray(o.items) ? o.items : [];

  const existing = (await cq(c, 'SELECT * FROM orders WHERE id = ? FOR UPDATE', [o.id]))[0];
  const discount = money(Math.max(0, num(o.discount)));
  if (discount > 0 && !can.discount(user.role) && money(num(existing?.discount)) !== discount)
    throw new Reject('Your role cannot give discounts');

  let status = ORDER_STATUS.includes(o.status) ? o.status : 'open';
  if (status !== 'open' && status !== existing?.status && !can.takePayment(user.role))
    throw new Reject('Your role cannot close or void orders');
  // Paid and void are final: a late "open" save from another terminal must not reopen the order.
  if (existing && existing.status !== 'open') status = existing.status;

  const seq = await nextSeq(c);
  const t = now();

  // Items: upsert by id, never delete (voiding is a flag).
  const oldItemRows = await cq(c, 'SELECT id, name, qty, unit_price, notes, voided FROM order_items WHERE order_id = ?', [o.id]);
  const oldItems = new Map(oldItemRows.map((r) => [r.id, r]));

  // Two terminals changed this order while offline: the server copy moved on (higher seq) since this terminal last saw it
  // (base_seq), and another terminal made that change. Both changes are kept (items are merged by id, nothing is
  // deleted); the header fields take this later change, and the earlier values are recorded for a manager to review.
  const baseSeq = Math.floor(num(o.base_seq, -1));
  const conflict = !!existing && baseSeq >= 0 && Number(existing.seq) > baseSeq &&
    !!existing.last_device_id && !!deviceId && existing.last_device_id !== deviceId;
  for (const it of items) {
    if (!isUuid(it?.id)) throw new Reject('item id must be a UUID');
    const old = oldItems.get(it.id);
    const voided = it.voided ? 1 : 0;
    if (old && !old.voided && voided && !can.voidOrder(user.role)) throw new Reject('Your role cannot void items');
    await cq(c,
      `INSERT INTO order_items (id, order_id, product_id, kind, name, qty, unit_price, deal_items, notes, voided, ticket_id, created_at, updated_at, seq)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE qty = VALUES(qty), unit_price = VALUES(unit_price), notes = VALUES(notes),
         voided = GREATEST(voided, VALUES(voided)), ticket_id = COALESCE(ticket_id, VALUES(ticket_id)),
         updated_at = VALUES(updated_at), seq = VALUES(seq)`,
      [it.id, o.id, isUuid(it.product_id) ? it.product_id : null, it.kind === 'deal' ? 'deal' : 'item', str(it.name, 120) || 'Item',
        Math.max(0, num(it.qty, 1)), money(num(it.unit_price)), dealJson(it.deal_items),
        str(it.notes, 255) || null, voided, isUuid(it.ticket_id) ? it.ticket_id : null, dt(it.created_at) || t, t, seq]);
  }

  // Server recomputes the money so a bad client cannot store a wrong total.
  const sub = (await cq(c, 'SELECT COALESCE(SUM(qty * unit_price), 0) AS s FROM order_items WHERE order_id = ? AND voided = 0', [o.id]))[0].s;
  const subtotal = money(Number(sub));
  const tax = money(Math.max(0, num(o.tax)));
  const total = money(Math.max(0, subtotal - discount + tax));
  const paid = money(Number((await cq(c, 'SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE order_id = ?', [o.id]))[0].s));

  const fields = {
    order_no: str(o.order_no, 30) || existing?.order_no || 'X',
    type: o.type,
    table_id: o.type === 'dine_in' && isUuid(o.table_id) ? o.table_id : null,
    table_name: o.type === 'dine_in' ? str(o.table_name, 50) || null : null,
    customer_name: str(o.customer_name, 100) || null,
    customer_phone: str(o.customer_phone, 30) || null,
    customer_address: str(o.customer_address, 255) || null,
    guests: Math.max(0, Math.floor(num(o.guests))),
    notes: str(o.notes, 500) || null,
    subtotal, discount, tax, total, paid_amount: paid, status,
    paid_by: status === 'paid' ? existing?.paid_by || o.paid_by || user.id : null,
    paid_by_name: status === 'paid' ? existing?.paid_by_name || str(o.paid_by_name, 100) || user.name : null,
    paid_at: status === 'paid' ? existing?.paid_at || dt(o.paid_at) || t : null,
    void_reason: status === 'void' ? str(o.void_reason, 255) || existing?.void_reason || null : null,
    last_device_id: deviceId ?? existing?.last_device_id ?? null,
    needs_review: conflict ? 1 : Number(existing?.needs_review ?? 0),
    updated_at: t,
    seq,
  };

  if (conflict) {
    const changes: { field: string; before: unknown; after: unknown }[] = [];
    for (const k of ['type', 'table_name', 'customer_name', 'customer_phone', 'customer_address', 'guests', 'notes', 'discount', 'total', 'status'] as const) {
      const before = existing[k] ?? null;
      const after = (fields as any)[k] ?? null;
      if (String(before ?? '') !== String(after ?? '')) changes.push({ field: k, before, after });
    }
    const itemChanges: { name: string; change: string }[] = [];
    for (const it of items) {
      const old = oldItems.get(it.id);
      const name = str(it.name, 120) || 'Item';
      if (!old) itemChanges.push({ name, change: `added ${num(it.qty, 1)}` });
      else if (Number(old.qty) !== num(it.qty, 1)) itemChanges.push({ name, change: `qty ${Number(old.qty)} → ${num(it.qty, 1)}` });
      else if (!old.voided && it.voided) itemChanges.push({ name, change: 'removed' });
    }
    const sent = new Set(items.map((i) => i.id));
    for (const old of oldItemRows) if (!sent.has(old.id) && !old.voided) itemChanges.push({ name: old.name, change: 'added on the other terminal (kept)' });
    await cq(c, `INSERT INTO order_conflicts (id, order_id, order_no, kind, device_id, other_device_id, user_id, user_name, details, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [uuid(), o.id, fields.order_no, 'concurrent_edit', deviceId, existing.last_device_id, user.id, user.name,
      JSON.stringify({ changes, items: itemChanges, total_before: Number(existing.total), total_after: total }).slice(0, 60000), t]);
    await auditTx(c, user, 'order.conflict', o.id, { order_no: fields.order_no, changes: changes.length, items: itemChanges.length }, deviceId);
  }

  if (existing) {
    const keys = Object.keys(fields);
    await cq(c, `UPDATE orders SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => (fields as any)[k]), o.id]);
    if (status === 'void' && existing.status !== 'void') await auditTx(c, user, 'order.void', o.id, { order_no: fields.order_no, reason: fields.void_reason }, deviceId);
    if (discount !== money(num(existing.discount))) await auditTx(c, user, 'order.discount', o.id, { order_no: fields.order_no, discount }, deviceId);
  } else {
    const row: any = { id: o.id, device_id: deviceId, created_by: isUuid(o.created_by) ? o.created_by : user.id,
      created_by_name: str(o.created_by_name, 100) || user.name, created_at: dt(o.created_at) || t, ...fields };
    const keys = Object.keys(row);
    await cq(c, `INSERT INTO orders (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => row[k]));
    if (discount > 0) await auditTx(c, user, 'order.discount', o.id, { order_no: fields.order_no, discount }, deviceId);
    if (status === 'void') await auditTx(c, user, 'order.void', o.id, { order_no: fields.order_no, reason: fields.void_reason }, deviceId);
  }
}

/** Deal lines arrive as an array or as an already-encoded JSON string; store one JSON array either way. */
function dealJson(v: unknown): string | null {
  let arr: unknown = v;
  for (let i = 0; i < 3 && typeof arr === 'string'; i++) {
    try { arr = JSON.parse(arr); } catch { return null; }
  }
  return Array.isArray(arr) && arr.length ? JSON.stringify(arr).slice(0, 5000) : null;
}

async function auditTx(c: Conn, user: AuthUser, action: string, entityId: string, details: unknown, deviceId: string | null) {
  await cq(c, 'INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, details, device_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
    [user.id, user.name, action, 'order', entityId, JSON.stringify(details), deviceId, now()]);
}

async function createTicket(c: Conn, t: any, user: AuthUser, deviceId: string | null) {
  if (!can.createOrder(user.role)) throw new Reject('Your role cannot send to kitchen');
  if (!isUuid(t?.id) || !isUuid(t.order_id)) throw new Reject('bad ticket');
  const order = (await cq(c, 'SELECT id FROM orders WHERE id = ?', [t.order_id]))[0];
  if (!order) throw new Retry('order not on server yet');
  const items: any[] = Array.isArray(t.items) ? t.items : [];
  const seq = await nextSeq(c);
  const ts = now();
  const [r]: any = await c.query(
    `INSERT IGNORE INTO kitchen_tickets (id, order_id, order_no, batch, type, table_name, customer_name, items, notes, status,
      created_by_name, device_id, created_at, updated_at, seq) VALUES (?,?,?,?,?,?,?,?,?,'new',?,?,?,?,?)`,
    [t.id, t.order_id, str(t.order_no, 30), Math.max(1, Math.floor(num(t.batch, 1))), str(t.type, 12), str(t.table_name, 50) || null,
      str(t.customer_name, 100) || null, JSON.stringify(items).slice(0, 60000), str(t.notes, 500) || null,
      str(t.created_by_name, 100) || user.name, deviceId, dt(t.created_at) || ts, ts, seq]);
  if (r.affectedRows === 0) return;

  // Link items to the ticket and take sold quantities out of stock (as deltas, once per ticket).
  for (const it of items) {
    if (isUuid(it.id)) await cq(c, 'UPDATE order_items SET ticket_id = ? WHERE id = ? AND ticket_id IS NULL', [t.id, it.id]);
    if (!isUuid(it.product_id)) continue;
    const p = (await cq(c, 'SELECT id, track_stock FROM products WHERE id = ? FOR UPDATE', [it.product_id]))[0];
    if (!p?.track_stock) continue;
    const qty = Math.max(0, num(it.qty, 1));
    const [m]: any = await c.query(
      `INSERT IGNORE INTO stock_movements (id, product_id, change_qty, reason, ref_id, note, user_id, user_name, created_at)
       VALUES (?,?,?,'sale',?,?,?,?,?)`, [uuid(), p.id, -qty, t.id, str(t.order_no, 30), user.id, user.name, ts]);
    if (m.affectedRows) await cq(c, 'UPDATE products SET stock_qty = stock_qty - ?, seq = ?, updated_at = ? WHERE id = ?', [qty, seq, ts, p.id]);
  }
}

const RANK: Record<string, number> = { new: 0, preparing: 1, ready: 2, served: 3 };

async function ticketStatus(c: Conn, p: any, user: AuthUser) {
  if (!can.kitchen(user.role)) throw new Reject('Your role cannot change kitchen status');
  if (!isUuid(p?.ticket_id) || !(p.status in RANK)) throw new Reject('bad ticket status');
  if ((p.status === 'preparing' || p.status === 'ready') && !can.cook(user.role))
    throw new Reject('Only the kitchen can mark Preparing or Ready');
  const t = (await cq(c, 'SELECT id, status FROM kitchen_tickets WHERE id = ? FOR UPDATE', [p.ticket_id]))[0];
  if (!t) throw new Retry('ticket not on server yet');
  if (RANK[p.status] <= RANK[t.status]) return; // statuses only move forward; late updates are ignored
  const at = dt(p.at) || now();
  const col = p.status === 'preparing' ? 'preparing_at' : p.status === 'ready' ? 'ready_at' : 'served_at';
  await cq(c, `UPDATE kitchen_tickets SET status = ?, ${col} = ?, updated_at = ?, seq = ? WHERE id = ?`,
    [p.status, at, now(), await nextSeq(c), p.ticket_id]);
}

/** Only Cash and Easypaisa. Old terminals may still queue the retired methods: they count as Easypaisa. */
const METHODS = ['cash', 'easypaisa'];
const RETIRED_METHODS = ['jazzcash', 'bank'];

async function addPayment(c: Conn, p: any, user: AuthUser, deviceId: string | null) {
  if (!can.takePayment(user.role)) throw new Reject('Your role cannot take payments');
  if (!isUuid(p?.id) || !isUuid(p.order_id)) throw new Reject('bad payment');
  if (RETIRED_METHODS.includes(p.method)) {
    p.reference = p.reference || p.bank_name || null;
    p.method = 'easypaisa';
    p.bank_name = null;
  }
  if (!METHODS.includes(p.method)) throw new Reject('bad payment method');
  const amount = money(num(p.amount));
  if (amount <= 0) throw new Reject('payment amount must be above 0');
  const order = (await cq(c, 'SELECT * FROM orders WHERE id = ? FOR UPDATE', [p.order_id]))[0];
  if (!order) throw new Retry('order not on server yet');
  if ((await cq(c, 'SELECT id FROM payments WHERE id = ?', [p.id])).length) return;
  // Easypaisa taken while the terminal had no internet: kept, but a manager must check the money arrived.
  const verifyStatus = p.method !== 'cash' && (p.offline === true || p.verify_status === 'pending') ? 'pending' : null;

  let screenshotId: string | null = null;
  if (typeof p.screenshot === 'string' && p.screenshot.startsWith('data:')) screenshotId = await saveDataUrl(c, p.screenshot, 'payment');
  else if (isUuid(p.screenshot_id)) screenshotId = p.screenshot_id;

  const seq = await nextSeq(c);
  const t = now();
  await cq(c,
    `INSERT INTO payments (id, order_id, shift_id, method, bank_name, reference, amount, received, change_amount, screenshot_id,
      user_id, user_name, device_id, verify_status, created_at, updated_at, seq) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [p.id, p.order_id, isUuid(p.shift_id) ? p.shift_id : null, p.method, str(p.bank_name, 60) || null, str(p.reference, 100) || null,
      amount, p.received != null ? money(num(p.received)) : null, p.change_amount != null ? money(num(p.change_amount)) : null,
      screenshotId, user.id, user.name, deviceId, verifyStatus, dt(p.created_at) || t, t, seq]);

  // Payments are append-only, so a payment for an order another terminal cancelled is kept, and the order is flagged.
  const payOnVoid = order.status === 'void';
  if (payOnVoid) {
    await cq(c, `INSERT INTO order_conflicts (id, order_id, order_no, kind, device_id, other_device_id, user_id, user_name, details, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [uuid(), order.id, order.order_no, 'payment_on_cancelled', deviceId, order.last_device_id ?? null, user.id, user.name,
      JSON.stringify({ changes: [{ field: 'payment', before: 'order cancelled', after: `${p.method} ${amount}` }], items: [] }), t]);
    await auditTx(c, user, 'order.conflict', order.id, { order_no: order.order_no, payment: amount }, deviceId);
  }

  const paid = money(Number((await cq(c, 'SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE order_id = ?', [p.order_id]))[0].s));
  const isPaid = order.status === 'open' && paid >= Number(order.total) - 0.009;
  await cq(c,
    `UPDATE orders SET paid_amount = ?, status = ?, paid_by = COALESCE(paid_by, ?), paid_by_name = COALESCE(paid_by_name, ?),
      paid_at = COALESCE(paid_at, ?), last_device_id = COALESCE(?, last_device_id), needs_review = GREATEST(needs_review, ?), updated_at = ?, seq = ? WHERE id = ?`,
    [paid, isPaid ? 'paid' : order.status, isPaid ? user.id : null, isPaid ? user.name : null, isPaid ? dt(p.created_at) || t : null,
      deviceId, payOnVoid ? 1 : 0, t, seq, p.order_id]);
}

async function saveShift(c: Conn, s: any, user: AuthUser, deviceId: string | null) {
  if (!can.takePayment(user.role)) throw new Reject('Your role cannot open shifts');
  if (!isUuid(s?.id)) throw new Reject('bad shift');
  const existing = (await cq(c, 'SELECT * FROM shifts WHERE id = ? FOR UPDATE', [s.id]))[0];
  if (existing && existing.user_id !== user.id && user.role === 'cashier') throw new Reject('Not your shift');
  if (existing?.status === 'closed') return; // closed shifts are final
  const seq = await nextSeq(c);
  const t = now();
  const closing = s.status === 'closed';
  let totals: any = null;
  let expected: number | null = null;
  if (closing) {
    const rows = await cq(c, 'SELECT method, COUNT(*) AS n, SUM(amount) AS total FROM payments WHERE shift_id = ? GROUP BY method', [s.id]);
    totals = Object.fromEntries(rows.map((r) => [r.method, { count: Number(r.n), total: money(Number(r.total)) }]));
    expected = money(num(existing?.opening_cash ?? s.opening_cash) + (totals.cash?.total ?? 0));
  }
  if (!existing) {
    await cq(c,
      `INSERT INTO shifts (id, user_id, user_name, device_id, status, opened_at, closed_at, opening_cash, counted_cash, expected_cash, totals, notes, created_at, updated_at, seq)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [s.id, user.id, user.name, deviceId, closing ? 'closed' : 'open', dt(s.opened_at) || t, closing ? dt(s.closed_at) || t : null,
        money(num(s.opening_cash)), closing ? money(num(s.counted_cash)) : null, expected, totals ? JSON.stringify(totals) : null,
        str(s.notes, 500) || null, t, t, seq]);
  } else {
    await cq(c,
      `UPDATE shifts SET status = ?, closed_at = ?, counted_cash = ?, expected_cash = ?, totals = ?, notes = ?, updated_at = ?, seq = ? WHERE id = ?`,
      [closing ? 'closed' : 'open', closing ? dt(s.closed_at) || t : null, closing ? money(num(s.counted_cash)) : null, expected,
        totals ? JSON.stringify(totals) : null, str(s.notes, 500) || null, t, seq, s.id]);
  }
  if (closing) await cq(c, 'INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, details, device_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
    [user.id, user.name, 'shift.close', 'shift', s.id, JSON.stringify({ expected, counted: num(s.counted_cash), totals }), deviceId, t]);
}

/* ------------------------------------------------------------------ client error log */

syncRouter.post('/log/error', async (req, res) => {
  const b = req.body || {};
  await q('INSERT INTO client_errors (device_id, user_id, message, stack, url, user_agent, created_at) VALUES (?,?,?,?,?,?,?)',
    [req.deviceId ?? null, req.user?.id ?? null, str(b.message, 1000), str(b.stack, 5000), str(b.url, 255), str(req.headers['user-agent'], 255), now()]);
  res.json({ ok: true });
});

export { audit };
