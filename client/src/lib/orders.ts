import { db, parseJson, type DealLine, type Order, type OrderItem, type OrderType, type Payment, type PayMethod, type Shift, type Ticket, type TicketItem, type TicketStatus } from './db';
import { getDeviceId, nextOrderNo } from './device';
import type { SessionUser } from './session';
import { enqueue, getSyncState, syncNow } from './sync';
import { nowIso, round2, uuid } from './util';

export interface CartItem {
  id: string;
  product_id: string | null;
  kind: 'item' | 'deal';
  name: string;
  qty: number;
  unit_price: number;
  deal_items: DealLine[] | null;
  notes: string;
  voided: number;
  ticket_id: string | null; // set once sent to the kitchen
  created_at: string;
}

export interface Cart {
  order_id: string | null;
  order_no: string | null;
  created_at: string | null;
  created_by: string | null;
  created_by_name: string | null;
  type: OrderType;
  table_id: string | null;
  table_name: string | null;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  guests: number;
  notes: string;
  discount_mode: 'amount' | 'percent';
  discount_value: number;
  items: CartItem[];
}

export const emptyCart = (type: OrderType = 'dine_in'): Cart => ({
  order_id: null, order_no: null, created_at: null, created_by: null, created_by_name: null,
  type, table_id: null, table_name: null, customer_name: '', customer_phone: '', customer_address: '',
  guests: 0, notes: '', discount_mode: 'amount', discount_value: 0, items: [],
});

export function totals(cart: Pick<Cart, 'items' | 'discount_mode' | 'discount_value'>, taxRate: number) {
  const subtotal = round2(cart.items.filter((i) => !i.voided).reduce((s, i) => s + i.qty * i.unit_price, 0));
  let discount = cart.discount_mode === 'percent' ? (subtotal * Math.min(100, cart.discount_value)) / 100 : cart.discount_value;
  discount = round2(Math.min(subtotal, Math.max(0, discount || 0)));
  const tax = round2(((subtotal - discount) * Math.max(0, taxRate || 0)) / 100);
  return { subtotal, discount, tax, total: round2(subtotal - discount + tax) };
}

export function validateCart(cart: Cart): string | null {
  if (!cart.items.some((i) => !i.voided)) return 'Add at least one item';
  if (cart.type === 'dine_in' && !cart.table_id) return 'Pick a table for dine-in';
  if (cart.type === 'delivery' && (!cart.customer_phone.trim() || !cart.customer_address.trim())) return 'Delivery needs customer phone and address';
  return null;
}

/** base_seq: the server version this terminal last saw, so the server can tell when another terminal changed the order meanwhile. */
function orderPayload(o: Order, items: OrderItem[]) {
  return { ...o, items, base_seq: o.seq ?? 0 };
}

/** Writes the cart as an order (local DB + outbox). Returns the saved order. */
export async function saveCart(cart: Cart, user: SessionUser, taxRate: number, extra: Partial<Order> = {}): Promise<{ order: Order; items: OrderItem[] }> {
  const t = nowIso();
  const isNew = !cart.order_id;
  const id = cart.order_id || uuid();
  const order_no = cart.order_no || (await nextOrderNo());
  const tt = totals(cart, taxRate);
  const existing = isNew ? undefined : await db.orders.get(id);
  const order: Order = {
    id, order_no, device_id: existing?.device_id ?? getDeviceId(), type: cart.type,
    table_id: cart.type === 'dine_in' ? cart.table_id : null,
    table_name: cart.type === 'dine_in' ? cart.table_name : null,
    customer_name: cart.customer_name.trim() || null, customer_phone: cart.customer_phone.trim() || null,
    customer_address: cart.type === 'delivery' ? cart.customer_address.trim() || null : null,
    guests: cart.guests || 0, notes: cart.notes.trim() || null,
    subtotal: tt.subtotal, discount: tt.discount, tax: tt.tax, total: tt.total,
    paid_amount: existing?.paid_amount ?? 0, status: existing?.status ?? 'open',
    created_by: cart.created_by || user.id, created_by_name: cart.created_by_name || user.name,
    paid_by: existing?.paid_by ?? null, paid_by_name: existing?.paid_by_name ?? null, paid_at: existing?.paid_at ?? null,
    void_reason: existing?.void_reason ?? null,
    created_at: cart.created_at || t, updated_at: t,
    needs_review: existing?.needs_review, last_device_id: existing?.last_device_id, seq: existing?.seq,
    ...extra,
  };
  const items: OrderItem[] = cart.items.map((i) => ({
    id: i.id, order_id: id, product_id: i.product_id, kind: i.kind, name: i.name, qty: i.qty, unit_price: i.unit_price,
    deal_items: i.deal_items ? JSON.stringify(i.deal_items) : null, notes: i.notes.trim() || null, voided: i.voided,
    ticket_id: i.ticket_id, created_at: i.created_at, updated_at: t,
  }));
  await db.transaction('rw', [db.orders, db.order_items, db.outbox], async () => {
    await db.orders.put(order);
    await db.order_items.bulkPut(items);
    await enqueue('order.save', id, orderPayload(order, items), user.id, uuid());
  });
  cart.order_id = id;
  cart.order_no = order_no;
  cart.created_at = order.created_at;
  syncNow();
  return { order, items };
}

/**
 * Saves the order and sends every not-yet-sent item to the kitchen as a new ticket.
 * Returns the ticket (or null if nothing new had to go to the kitchen).
 */
export async function sendToKitchen(cart: Cart, user: SessionUser, taxRate: number): Promise<{ order: Order; ticket: Ticket | null }> {
  const unsent = cart.items.filter((i) => !i.ticket_id && !i.voided);
  const ticketId = unsent.length ? uuid() : null;
  if (ticketId) for (const i of unsent) i.ticket_id = ticketId;
  const { order } = await saveCart(cart, user, taxRate);
  if (!ticketId) return { order, ticket: null };
  const batch = (await db.tickets.where('order_id').equals(order.id).count()) + 1;
  const ticketItems: TicketItem[] = unsent.map((i) => ({ id: i.id, product_id: i.product_id, name: i.name, qty: i.qty, notes: i.notes.trim() || null, deal_items: i.deal_items }));
  const t = nowIso();
  const ticket: Ticket = {
    id: ticketId, order_id: order.id, order_no: order.order_no, batch, type: order.type,
    table_name: order.table_name, customer_name: order.customer_name, items: JSON.stringify(ticketItems),
    notes: order.notes, status: 'new', created_by_name: user.name, device_id: getDeviceId(),
    preparing_at: null, ready_at: null, served_at: null, created_at: t, updated_at: t,
  };
  await db.transaction('rw', [db.tickets, db.outbox], async () => {
    await db.tickets.put(ticket);
    await enqueue('ticket.create', ticketId, { ...ticket, items: ticketItems }, user.id, uuid());
  });
  syncNow();
  return { order, ticket };
}

export async function setTicketStatus(ticket: Ticket, status: TicketStatus, user: SessionUser) {
  const at = nowIso();
  const col = status === 'preparing' ? 'preparing_at' : status === 'ready' ? 'ready_at' : status === 'served' ? 'served_at' : null;
  await db.transaction('rw', [db.tickets, db.outbox], async () => {
    await db.tickets.update(ticket.id, { status, updated_at: at, ...(col ? { [col]: at } : {}) });
    await enqueue('ticket.status', ticket.id, { ticket_id: ticket.id, status, at }, user.id, uuid());
  });
  syncNow();
}

export interface PaymentDraft {
  method: PayMethod;
  amount: number;
  received?: number | null;
  change_amount?: number | null;
  bank_name?: string | null;
  reference?: string | null;
  screenshot?: string | null; // data URL, uploaded with the sync op
}

/** Records payments; marks the order paid when fully covered. Payments go to the outbox before the order update. */
export async function addPayments(orderId: string, drafts: PaymentDraft[], user: SessionUser, shift: Shift): Promise<Order> {
  const t = nowIso();
  // Easypaisa without internet cannot be checked now: it is saved as "pending verification" for a manager.
  const offline = !getSyncState().online;
  const result = await db.transaction('rw', [db.orders, db.order_items, db.payments, db.outbox], async () => {
    const order = await db.orders.get(orderId);
    if (!order) throw new Error('Order not found');
    for (const d of drafts) {
      const p: Payment = {
        id: uuid(), order_id: orderId, shift_id: shift.id, method: d.method, bank_name: d.bank_name || null, reference: d.reference || null,
        amount: round2(d.amount), received: d.received ?? null, change_amount: d.change_amount ?? null, screenshot_id: null,
        user_id: user.id, user_name: user.name, device_id: getDeviceId(), created_at: t, updated_at: t,
        verify_status: d.method !== 'cash' && offline ? 'pending' : null,
      };
      await db.payments.put(p);
      await enqueue('payment.add', p.id, { ...p, offline, screenshot: d.screenshot || null }, user.id, uuid());
    }
    const paid = round2((await db.payments.where('order_id').equals(orderId).toArray()).reduce((s, p) => s + p.amount, 0));
    const done = paid >= order.total - 0.009;
    const updated: Order = { ...order, paid_amount: paid, updated_at: t, ...(done ? { status: 'paid', paid_at: t, paid_by: user.id, paid_by_name: user.name } : {}) };
    await db.orders.put(updated);
    const items = await db.order_items.where('order_id').equals(orderId).toArray();
    await enqueue('order.save', orderId, orderPayload(updated, items), user.id, uuid());
    return updated;
  });
  syncNow();
  return result;
}

export async function voidOrder(orderId: string, reason: string, user: SessionUser) {
  const t = nowIso();
  await db.transaction('rw', [db.orders, db.order_items, db.outbox], async () => {
    const order = await db.orders.get(orderId);
    if (!order) throw new Error('Order not found');
    const updated: Order = { ...order, status: 'void', void_reason: reason || null, updated_at: t };
    await db.orders.put(updated);
    const items = await db.order_items.where('order_id').equals(orderId).toArray();
    await enqueue('order.save', orderId, orderPayload(updated, items), user.id, uuid());
  });
  syncNow();
}

export async function loadCart(orderId: string): Promise<Cart | null> {
  const o = await db.orders.get(orderId);
  if (!o) return null;
  const items = await db.order_items.where('order_id').equals(orderId).sortBy('created_at');
  return {
    order_id: o.id, order_no: o.order_no, created_at: o.created_at, created_by: o.created_by, created_by_name: o.created_by_name,
    type: o.type, table_id: o.table_id, table_name: o.table_name,
    customer_name: o.customer_name || '', customer_phone: o.customer_phone || '', customer_address: o.customer_address || '',
    guests: o.guests, notes: o.notes || '', discount_mode: 'amount', discount_value: o.discount,
    items: items.map((i) => ({
      id: i.id, product_id: i.product_id, kind: i.kind, name: i.name, qty: i.qty, unit_price: i.unit_price,
      deal_items: parseJson<DealLine[] | null>(i.deal_items, null), notes: i.notes || '', voided: i.voided, ticket_id: i.ticket_id, created_at: i.created_at,
    })),
  };
}

/* ---------------------------------------------------------------- shifts */

export async function currentShift(userId: string): Promise<Shift | undefined> {
  return db.shifts.where('user_id').equals(userId).filter((s) => s.status === 'open' && s.device_id === getDeviceId()).first();
}

export async function openShift(user: SessionUser, openingCash: number): Promise<Shift> {
  const t = nowIso();
  const s: Shift = {
    id: uuid(), user_id: user.id, user_name: user.name, device_id: getDeviceId(), status: 'open', opened_at: t, closed_at: null,
    opening_cash: round2(openingCash), counted_cash: null, expected_cash: null, totals: null, notes: null, created_at: t, updated_at: t,
  };
  await db.transaction('rw', [db.shifts, db.outbox], async () => {
    await db.shifts.put(s);
    await enqueue('shift.save', s.id, s, user.id, uuid());
  });
  syncNow();
  return s;
}

export interface ShiftSummary {
  byMethod: Record<string, { count: number; total: number }>;
  cashIn: number;
  totalTaken: number;
  orders: number;
  expectedCash: number;
}

export async function shiftSummary(shift: Shift): Promise<ShiftSummary> {
  const pays = await db.payments.where('shift_id').equals(shift.id).toArray();
  const byMethod: ShiftSummary['byMethod'] = {};
  for (const p of pays) {
    const key = p.method === 'cash' ? 'cash' : 'easypaisa'; // old JazzCash/bank payments count as Easypaisa
    const m = (byMethod[key] ||= { count: 0, total: 0 });
    m.count++;
    m.total = round2(m.total + p.amount);
  }
  const cashIn = byMethod.cash?.total || 0;
  return {
    byMethod, cashIn,
    totalTaken: round2(pays.reduce((s, p) => s + p.amount, 0)),
    orders: new Set(pays.map((p) => p.order_id)).size,
    expectedCash: round2(shift.opening_cash + cashIn),
  };
}

export async function closeShift(shift: Shift, user: SessionUser, countedCash: number, notes: string): Promise<Shift> {
  const sum = await shiftSummary(shift);
  const t = nowIso();
  const closed: Shift = {
    ...shift, status: 'closed', closed_at: t, counted_cash: round2(countedCash), expected_cash: sum.expectedCash,
    totals: JSON.stringify(sum.byMethod), notes: notes || null, updated_at: t,
  };
  await db.transaction('rw', [db.shifts, db.outbox], async () => {
    await db.shifts.put(closed);
    await enqueue('shift.save', closed.id, closed, user.id, uuid());
  });
  syncNow();
  return closed;
}
