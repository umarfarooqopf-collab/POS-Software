import Dexie, { type Table } from 'dexie';

export type Role = 'super_admin' | 'owner' | 'reception' | 'admin' | 'cashier' | 'order_taker' | 'kitchen';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export type OrderStatus = 'open' | 'paid' | 'void';
export type TicketStatus = 'new' | 'preparing' | 'ready' | 'served';
/** Cash and Easypaisa only. ('jazzcash' / 'bank' exist only in very old data and show as Easypaisa.) */
export type PayMethod = 'cash' | 'easypaisa' | 'jazzcash' | 'bank';
export const PAY_METHODS = ['cash', 'easypaisa'] as const;

interface Synced {
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  seq?: number;
}

export interface User extends Synced {
  id: string;
  name: string;
  username: string | null;
  role: Role;
  pin_hash: string | null;
  active: number;
  is_super: number;
  must_change?: number;
}
export interface Setting { k: string; v: string; updated_at?: string; deleted_at?: string | null; seq?: number }
export interface Category extends Synced { id: string; name: string; sort_order: number; image_id: string | null; image_url?: string | null; active: number }
export interface DealLine { qty: number; name: string }
export interface VariantOption { name: string; price: number }
export interface Variants { label: string; options: VariantOption[] }
export interface Product extends Synced {
  id: string;
  category_id: string | null;
  kind: 'item' | 'deal';
  name: string;
  description: string | null;
  price: number;
  image_id: string | null;
  image_url?: string | null; // picture shipped with the app (/menu/<slug>.jpg)
  deal_items: string | null; // JSON DealLine[]
  variants?: string | null; // JSON Variants: the POS asks which one when tapped
  active: number;
  sort_order: number;
  track_stock: number;
  stock_qty: number;
  low_stock: number;
}
export interface DiningTable extends Synced { id: string; name: string; area: string | null; seats: number; sort_order: number; active: number }
export interface Order extends Synced {
  id: string;
  order_no: string;
  device_id: string | null;
  type: OrderType;
  table_id: string | null;
  table_name: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_address: string | null;
  guests: number;
  notes: string | null;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paid_amount: number;
  status: OrderStatus;
  created_by: string | null;
  created_by_name: string | null;
  paid_by: string | null;
  paid_by_name: string | null;
  paid_at: string | null;
  void_reason: string | null;
  needs_review?: number; // 1 = changed on two terminals while offline; a manager should check it (server sets it)
  last_device_id?: string | null;
}
export interface OrderItem extends Synced {
  id: string;
  order_id: string;
  product_id: string | null;
  kind: 'item' | 'deal';
  name: string;
  qty: number;
  unit_price: number;
  deal_items: string | null; // JSON DealLine[]
  notes: string | null;
  voided: number;
  ticket_id: string | null;
}
export interface TicketItem { id: string; product_id: string | null; name: string; qty: number; notes: string | null; deal_items: DealLine[] | null }
export interface Ticket extends Synced {
  id: string;
  order_id: string;
  order_no: string;
  batch: number;
  type: OrderType;
  table_name: string | null;
  customer_name: string | null;
  items: string; // JSON TicketItem[]
  notes: string | null;
  status: TicketStatus;
  created_by_name: string | null;
  device_id: string | null;
  preparing_at: string | null;
  ready_at: string | null;
  served_at: string | null;
}
export interface Payment extends Synced {
  id: string;
  order_id: string;
  shift_id: string | null;
  method: PayMethod;
  bank_name: string | null;
  reference: string | null;
  amount: number;
  received: number | null;
  change_amount: number | null;
  screenshot_id: string | null;
  user_id: string | null;
  user_name: string | null;
  device_id: string | null;
  verify_status?: 'pending' | 'verified' | null; // pending = Easypaisa taken offline, not yet checked by a manager
  verified_by_name?: string | null;
}
export interface Shift extends Synced {
  id: string;
  user_id: string;
  user_name: string | null;
  device_id: string | null;
  status: 'open' | 'closed';
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  counted_cash: number | null;
  expected_cash: number | null;
  totals: string | null;
  notes: string | null;
}
export interface OutboxItem {
  seq?: number;
  id: string; // op id (UUID) — the server applies each op once
  op: 'order.save' | 'ticket.create' | 'ticket.status' | 'payment.add' | 'shift.save';
  entity_id: string;
  payload: any;
  user_id: string;
  created_at: string;
  tries: number;
  status: 'pending' | 'failed';
  error?: string | null;
}
export interface Meta { k: string; v: any }

class PosDB extends Dexie {
  users!: Table<User, string>;
  settings!: Table<Setting, string>;
  categories!: Table<Category, string>;
  products!: Table<Product, string>;
  dining_tables!: Table<DiningTable, string>;
  orders!: Table<Order, string>;
  order_items!: Table<OrderItem, string>;
  tickets!: Table<Ticket, string>;
  payments!: Table<Payment, string>;
  shifts!: Table<Shift, string>;
  outbox!: Table<OutboxItem, number>;
  meta!: Table<Meta, string>;

  constructor() {
    super('pos');
    this.version(1).stores({
      users: 'id',
      settings: 'k',
      categories: 'id',
      products: 'id, category_id',
      dining_tables: 'id',
      orders: 'id, status, created_at, table_id, customer_phone',
      order_items: 'id, order_id',
      tickets: 'id, order_id, status, created_at',
      payments: 'id, order_id, shift_id, created_at',
      shifts: 'id, user_id, status',
      outbox: '++seq, id, entity_id, user_id, status',
      meta: 'k',
    });
  }
}

export const db = new PosDB();

export async function getMeta<T = any>(k: string, def: T): Promise<T> {
  const r = await db.meta.get(k);
  return r ? (r.v as T) : def;
}
export const setMeta = (k: string, v: any) => db.meta.put({ k, v });

/** Parses JSON columns defensively: tolerates double-encoded strings and wrong shapes. */
export function parseJson<T>(s: unknown, def: T): T {
  let v: unknown = s;
  for (let i = 0; i < 3 && typeof v === 'string'; i++) {
    try { v = JSON.parse(v); } catch { return def; }
  }
  if (v === null || v === undefined) return def;
  if (Array.isArray(def) !== Array.isArray(v)) return def;
  return v as T;
}
