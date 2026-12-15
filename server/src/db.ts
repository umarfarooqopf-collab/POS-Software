import mysql from 'mysql2/promise';
import { config } from './config';

export const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 5, // shared hosting: keep it small
  timezone: 'Z',
  dateStrings: false,
  decimalNumbers: true,
  charset: 'utf8mb4',
  enableKeepAlive: true,
});

export type Conn = mysql.PoolConnection;
export type Row = Record<string, any>;

export async function q<T = Row>(sql: string, params: any[] = []): Promise<T[]> {
  const [rows] = await pool.query(sql, params);
  return rows as T[];
}

export async function cq<T = Row>(conn: Conn, sql: string, params: any[] = []): Promise<T[]> {
  const [rows] = await conn.query(sql, params);
  return rows as T[];
}

/** Run fn inside a transaction. */
export async function withTx<T>(fn: (conn: Conn) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    try { await conn.rollback(); } catch { /* ignore */ }
    throw e;
  } finally {
    conn.release();
  }
}

/**
 * Next change-feed number. The counter row stays locked until the transaction commits,
 * so writers are serialised and a puller can never see seq N+1 before seq N is committed.
 */
export async function nextSeq(conn: Conn): Promise<number> {
  await conn.query('UPDATE seq_counter SET v = LAST_INSERT_ID(v + 1) WHERE id = 1');
  const rows = await cq<{ s: number }>(conn, 'SELECT LAST_INSERT_ID() AS s');
  return Number(rows[0].s);
}

/** JS Date/ISO -> MySQL DATETIME(3) string in UTC. */
export function dt(v?: string | number | Date | null): string | null {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().replace('T', ' ').replace('Z', '');
}

export const now = () => dt(new Date())!;
