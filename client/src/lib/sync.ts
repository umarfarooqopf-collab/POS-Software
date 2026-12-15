import { useSyncExternalStore } from 'react';
import { api, ApiError } from './api';
import { db, getMeta, setMeta, type OutboxItem } from './db';
import { anyToken, getMemoryPin, getSession, getToken, serverLogin, markOnline, forceLogout, dropToken, dropTokenByValue } from './session';
import { nowIso, setCurrency } from './util';

export interface SyncState {
  online: boolean;
  syncing: boolean;
  pending: number;
  failed: number;
  lastSync: string | null;
  lastError: string | null;
  waitingFor: string[]; // users whose queued ops need them to log in again
  cursor: number;
}

let state: SyncState = { online: navigator.onLine, syncing: false, pending: 0, failed: 0, lastSync: null, lastError: null, waitingFor: [], cursor: 0 };
const listeners = new Set<() => void>();
function set(p: Partial<SyncState>) {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}
export const getSyncState = () => state;
export function useSync() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}

let pollMs = 4000;
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let again = false;
let failures = 0;
let started = false;
let lastPrune = 0;

/** Entities with queued changes: server copies must not overwrite them until they are uploaded. */
async function pendingEntityIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  await db.outbox.each((o) => { ids.add(o.entity_id); if (o.payload?.order_id) ids.add(o.payload.order_id); });
  return ids;
}

export async function refreshCounts() {
  const pending = await db.outbox.where('status').equals('pending').count();
  const failed = await db.outbox.where('status').equals('failed').count();
  set({ pending, failed });
}

/* ---------------------------------------------------------------- push */

async function tokenFor(userId: string): Promise<string | null> {
  const t = getToken(userId);
  if (t) return t;
  const pin = getMemoryPin(userId);
  if (pin) {
    try {
      const r = await serverLogin({ pin });
      if (r.user.id === userId) {
        markOnline(userId);
        return r.token;
      }
    } catch (e) {
      if (e instanceof ApiError && e.network) throw e;
    }
  }
  return null;
}

async function push() {
  const waiting = new Set<string>();
  for (let round = 0; round < 20; round++) {
    const batch = await db.outbox.where('status').equals('pending').limit(200).sortBy('seq');
    // Upload each user's ops with that user's token, in the original order.
    const groups: { userId: string; ops: OutboxItem[] }[] = [];
    for (const o of batch) {
      if (waiting.has(o.user_id)) continue;
      let g = groups.find((x) => x.userId === o.user_id);
      if (!g) groups.push((g = { userId: o.user_id, ops: [] }));
      if (g.ops.length < 50) g.ops.push(o);
    }
    if (!groups.length) break;
    let progressed = false;
    for (const g of groups) {
      const token = await tokenFor(g.userId);
      if (!token) { waiting.add(g.userId); continue; }
      let res: { results: { id: string; status: string; error?: string }[] };
      try {
        res = await api('/sync/push', { body: { ops: g.ops.map(({ id, op, entity_id, payload, created_at }) => ({ id, op, entity_id, payload, created_at })) }, token, timeout: 30000 });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          dropToken(g.userId);
          if (getSession()?.id === g.userId && !getMemoryPin(g.userId)) forceLogout(g.userId);
          waiting.add(g.userId);
          continue;
        }
        throw e;
      }
      const byId = new Map(g.ops.map((o) => [o.id, o]));
      await db.transaction('rw', db.outbox, async () => {
        for (const r of res.results) {
          const o = byId.get(r.id);
          if (!o) continue;
          if (r.status === 'ok') { await db.outbox.delete(o.seq!); progressed = true; }
          else if (r.status === 'rejected') { await db.outbox.update(o.seq!, { status: 'failed', error: r.error || 'rejected', tries: o.tries + 1 }); progressed = true; }
          else await db.outbox.update(o.seq!, { tries: o.tries + 1, error: r.error || 'retry' });
        }
      });
    }
    if (!progressed) break;
  }
  const names = await Promise.all([...waiting].map(async (id) => (await db.users.get(id))?.name || id.slice(0, 8)));
  set({ waitingFor: names });
}

/* ---------------------------------------------------------------- pull */

const TABLE_KEYS = ['users', 'settings', 'categories', 'products', 'dining_tables', 'orders', 'order_items', 'tickets', 'payments', 'shifts'] as const;
const LOCAL_FIRST = new Set(['orders', 'order_items', 'tickets', 'payments', 'shifts']);

async function pull() {
  const token = anyToken();
  if (!token) return;
  let cursor = await getMeta<number>('cursor', 0);
  for (let page = 0; page < 50; page++) {
    let res: { cursor: number; more: boolean; changes: Record<string, any[]> };
    try {
      res = await api(`/sync/pull?since=${cursor}`, { token, timeout: 20000 });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        const s = getSession();
        if (s && getToken(s.id) === token) forceLogout(s.id);
        else dropTokenByValue(token);
        return;
      }
      throw e;
    }
    const pendingIds = await pendingEntityIds();
    await db.transaction('rw', [db.users, db.settings, db.categories, db.products, db.dining_tables, db.orders, db.order_items, db.tickets, db.payments, db.shifts, db.meta], async () => {
      for (const key of TABLE_KEYS) {
        const rows = res.changes[key];
        if (!rows?.length) continue;
        const table = (db as any)[key];
        for (const row of rows) {
          const id = key === 'settings' ? row.k : row.id;
          if (LOCAL_FIRST.has(key) && (pendingIds.has(id) || (row.order_id && pendingIds.has(row.order_id)))) continue;
          if (row.deleted_at) await table.delete(id);
          else await table.put(row);
        }
      }
      await setMeta('cursor', res.cursor);
    });
    cursor = res.cursor;
    if (res.changes.settings?.length) await applySettings();
    if (!res.more) break;
  }
  set({ cursor });
}

export async function applySettings() {
  const s = await db.settings.toArray();
  const m = Object.fromEntries(s.map((x) => [x.k, x.v]));
  setCurrency(m.currency || 'Rs');
  const secs = Math.min(30, Math.max(2, Number(m.poll_seconds) || 4));
  pollMs = secs * 1000;
}

/** Keep the device database small: drop finished orders older than 3 days that are already on the server. */
async function prune() {
  if (Date.now() - lastPrune < 3600_000) return;
  lastPrune = Date.now();
  const cutoff = new Date(Date.now() - 3 * 86400_000).toISOString();
  const pendingIds = await pendingEntityIds();
  const openShifts = new Set((await db.shifts.where('status').equals('open').primaryKeys()) as string[]);
  const old = await db.orders.where('created_at').below(cutoff).filter((o) => o.status !== 'open' && !pendingIds.has(o.id)).toArray();
  for (const o of old) {
    const pays = await db.payments.where('order_id').equals(o.id).toArray();
    if (pays.some((p) => p.shift_id && openShifts.has(p.shift_id))) continue;
    await db.transaction('rw', [db.orders, db.order_items, db.tickets, db.payments], async () => {
      await db.order_items.where('order_id').equals(o.id).delete();
      await db.tickets.where('order_id').equals(o.id).delete();
      await db.payments.where('order_id').equals(o.id).delete();
      await db.orders.delete(o.id);
    });
  }
  await db.shifts.filter((s) => s.status === 'closed' && (s.closed_at || '') < cutoff).delete();
}

/* ---------------------------------------------------------------- loop */

async function tick() {
  if (running) { again = true; return; }
  running = true;
  set({ syncing: true });
  try {
    await push();
    await pull();
    await prune();
    failures = 0;
    set({ online: true, lastSync: nowIso(), lastError: null });
    await setMeta('last_sync', nowIso());
  } catch (e: any) {
    failures++;
    const network = e instanceof ApiError ? e.network : true;
    set({ online: network ? false : state.online, lastError: e?.message || String(e) });
  } finally {
    await refreshCounts();
    running = false;
    set({ syncing: false });
    schedule(again ? 50 : undefined);
    again = false;
  }
}

function schedule(ms?: number) {
  if (timer) clearTimeout(timer);
  // Back off when the server is unreachable: 4s, 8s, 16s ... up to 60s.
  const delay = ms ?? (failures ? Math.min(60000, pollMs * 2 ** Math.min(failures - 1, 4)) : pollMs);
  timer = setTimeout(tick, document.hidden ? Math.max(delay, 15000) : delay);
}

/** Sync as soon as possible (after a sale, an admin edit, etc.). */
export function syncNow() {
  if (!started) return;
  failures = 0;
  schedule(30);
}

export async function startSync() {
  if (started) return;
  started = true;
  state.lastSync = await getMeta<string | null>('last_sync', null);
  state.cursor = await getMeta<number>('cursor', 0);
  await applySettings();
  await refreshCounts();
  window.addEventListener('online', () => syncNow());
  window.addEventListener('offline', () => set({ online: false }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  tick();
}

export async function resetCursor() {
  await setMeta('cursor', 0);
  syncNow();
}

/** Add an op to the outbox. Call inside a Dexie transaction that includes db.outbox. */
export function enqueue(op: OutboxItem['op'], entityId: string, payload: any, userId: string, opId: string) {
  return db.outbox.add({ id: opId, op, entity_id: entityId, payload, user_id: userId, created_at: nowIso(), tries: 0, status: 'pending' });
}
