import { pool, cq } from './db';

/**
 * Append-only list of migrations. Never edit one that has shipped; add a new entry instead.
 * Each entry is a list of statements run in order. SQL is kept compatible with MySQL 5.7+/8 and MariaDB 10.3+.
 */
const syncCols = `
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  deleted_at DATETIME(3) NULL,
  seq BIGINT NOT NULL DEFAULT 0,
  KEY idx_seq (seq)`;

export const migrations: { name: string; statements: string[] }[] = [
  {
    name: '001_initial',
    statements: [
      `CREATE TABLE IF NOT EXISTS seq_counter (id TINYINT PRIMARY KEY, v BIGINT NOT NULL) ENGINE=InnoDB`,
      `INSERT IGNORE INTO seq_counter (id, v) VALUES (1, 0)`,

      `CREATE TABLE IF NOT EXISTS users (
        id CHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        username VARCHAR(60) NULL,
        role VARCHAR(20) NOT NULL,
        pin_hash VARCHAR(100) NULL,
        pin_lookup CHAR(64) NULL,
        password_hash VARCHAR(100) NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        is_super TINYINT(1) NOT NULL DEFAULT 0,
        token_version INT NOT NULL DEFAULT 0,
        last_login_at DATETIME(3) NULL,
        ${syncCols},
        UNIQUE KEY uq_username (username),
        UNIQUE KEY uq_pin_lookup (pin_lookup)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS devices (
        id CHAR(36) PRIMARY KEY,
        prefix VARCHAR(10) NOT NULL,
        name VARCHAR(100) NULL,
        user_agent VARCHAR(255) NULL,
        last_seen_at DATETIME(3) NULL,
        last_user_id CHAR(36) NULL,
        created_at DATETIME(3) NOT NULL,
        UNIQUE KEY uq_prefix (prefix)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS settings (
        k VARCHAR(64) PRIMARY KEY,
        v TEXT NULL,
        ${syncCols}
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS files (
        id CHAR(36) PRIMARY KEY,
        mime VARCHAR(60) NOT NULL,
        size INT NOT NULL,
        purpose VARCHAR(30) NULL,
        data MEDIUMBLOB NOT NULL,
        created_at DATETIME(3) NOT NULL
      ) ENGINE=InnoDB`,

      `CREATE TABLE IF NOT EXISTS categories (
        id CHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        sort_order INT NOT NULL DEFAULT 0,
        image_id CHAR(36) NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        ${syncCols}
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS products (
        id CHAR(36) PRIMARY KEY,
        category_id CHAR(36) NULL,
        kind VARCHAR(10) NOT NULL DEFAULT 'item',
        name VARCHAR(120) NOT NULL,
        description VARCHAR(500) NULL,
        price DECIMAL(12,2) NOT NULL DEFAULT 0,
        image_id CHAR(36) NULL,
        deal_items TEXT NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        sort_order INT NOT NULL DEFAULT 0,
        track_stock TINYINT(1) NOT NULL DEFAULT 0,
        stock_qty DECIMAL(12,2) NOT NULL DEFAULT 0,
        low_stock DECIMAL(12,2) NOT NULL DEFAULT 0,
        ${syncCols},
        KEY idx_cat (category_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS dining_tables (
        id CHAR(36) PRIMARY KEY,
        name VARCHAR(50) NOT NULL,
        area VARCHAR(50) NULL,
        seats INT NOT NULL DEFAULT 4,
        sort_order INT NOT NULL DEFAULT 0,
        active TINYINT(1) NOT NULL DEFAULT 1,
        ${syncCols}
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS orders (
        id CHAR(36) PRIMARY KEY,
        order_no VARCHAR(30) NOT NULL,
        device_id CHAR(36) NULL,
        type VARCHAR(12) NOT NULL,
        table_id CHAR(36) NULL,
        table_name VARCHAR(50) NULL,
        customer_name VARCHAR(100) NULL,
        customer_phone VARCHAR(30) NULL,
        customer_address VARCHAR(255) NULL,
        guests INT NOT NULL DEFAULT 0,
        notes VARCHAR(500) NULL,
        subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
        discount DECIMAL(12,2) NOT NULL DEFAULT 0,
        tax DECIMAL(12,2) NOT NULL DEFAULT 0,
        total DECIMAL(12,2) NOT NULL DEFAULT 0,
        paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        status VARCHAR(10) NOT NULL DEFAULT 'open',
        created_by CHAR(36) NULL,
        created_by_name VARCHAR(100) NULL,
        paid_by CHAR(36) NULL,
        paid_by_name VARCHAR(100) NULL,
        paid_at DATETIME(3) NULL,
        void_reason VARCHAR(255) NULL,
        ${syncCols},
        KEY idx_created (created_at),
        KEY idx_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS order_items (
        id CHAR(36) PRIMARY KEY,
        order_id CHAR(36) NOT NULL,
        product_id CHAR(36) NULL,
        kind VARCHAR(10) NOT NULL DEFAULT 'item',
        name VARCHAR(120) NOT NULL,
        qty DECIMAL(10,2) NOT NULL DEFAULT 1,
        unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
        deal_items TEXT NULL,
        notes VARCHAR(255) NULL,
        voided TINYINT(1) NOT NULL DEFAULT 0,
        ticket_id CHAR(36) NULL,
        ${syncCols},
        KEY idx_order (order_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS kitchen_tickets (
        id CHAR(36) PRIMARY KEY,
        order_id CHAR(36) NOT NULL,
        order_no VARCHAR(30) NOT NULL,
        batch INT NOT NULL DEFAULT 1,
        type VARCHAR(12) NOT NULL,
        table_name VARCHAR(50) NULL,
        customer_name VARCHAR(100) NULL,
        items TEXT NOT NULL,
        notes VARCHAR(500) NULL,
        status VARCHAR(12) NOT NULL DEFAULT 'new',
        created_by_name VARCHAR(100) NULL,
        device_id CHAR(36) NULL,
        preparing_at DATETIME(3) NULL,
        ready_at DATETIME(3) NULL,
        served_at DATETIME(3) NULL,
        ${syncCols},
        KEY idx_order (order_id),
        KEY idx_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS payments (
        id CHAR(36) PRIMARY KEY,
        order_id CHAR(36) NOT NULL,
        shift_id CHAR(36) NULL,
        method VARCHAR(20) NOT NULL,
        bank_name VARCHAR(60) NULL,
        reference VARCHAR(100) NULL,
        amount DECIMAL(12,2) NOT NULL,
        received DECIMAL(12,2) NULL,
        change_amount DECIMAL(12,2) NULL,
        screenshot_id CHAR(36) NULL,
        user_id CHAR(36) NULL,
        user_name VARCHAR(100) NULL,
        device_id CHAR(36) NULL,
        ${syncCols},
        KEY idx_order (order_id),
        KEY idx_shift (shift_id),
        KEY idx_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS shifts (
        id CHAR(36) PRIMARY KEY,
        user_id CHAR(36) NOT NULL,
        user_name VARCHAR(100) NULL,
        device_id CHAR(36) NULL,
        status VARCHAR(10) NOT NULL DEFAULT 'open',
        opened_at DATETIME(3) NOT NULL,
        closed_at DATETIME(3) NULL,
        opening_cash DECIMAL(12,2) NOT NULL DEFAULT 0,
        counted_cash DECIMAL(12,2) NULL,
        expected_cash DECIMAL(12,2) NULL,
        totals TEXT NULL,
        notes VARCHAR(500) NULL,
        ${syncCols},
        KEY idx_opened (opened_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS stock_movements (
        id CHAR(36) PRIMARY KEY,
        product_id CHAR(36) NOT NULL,
        change_qty DECIMAL(12,2) NOT NULL,
        reason VARCHAR(30) NOT NULL,
        ref_id CHAR(36) NULL,
        note VARCHAR(255) NULL,
        user_id CHAR(36) NULL,
        user_name VARCHAR(100) NULL,
        created_at DATETIME(3) NOT NULL,
        KEY idx_product (product_id),
        UNIQUE KEY uq_ref (product_id, reason, ref_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS audit_log (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        user_id CHAR(36) NULL,
        user_name VARCHAR(100) NULL,
        action VARCHAR(60) NOT NULL,
        entity VARCHAR(30) NULL,
        entity_id VARCHAR(64) NULL,
        details TEXT NULL,
        device_id CHAR(36) NULL,
        created_at DATETIME(3) NOT NULL,
        KEY idx_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

      `CREATE TABLE IF NOT EXISTS sync_log (
        op_id CHAR(36) PRIMARY KEY,
        device_id CHAR(36) NULL,
        user_id CHAR(36) NULL,
        op VARCHAR(30) NOT NULL,
        entity_id CHAR(36) NULL,
        created_at DATETIME(3) NOT NULL
      ) ENGINE=InnoDB`,

      `CREATE TABLE IF NOT EXISTS client_errors (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        device_id CHAR(36) NULL,
        user_id CHAR(36) NULL,
        message VARCHAR(1000) NULL,
        stack TEXT NULL,
        url VARCHAR(255) NULL,
        user_agent VARCHAR(255) NULL,
        created_at DATETIME(3) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
];

migrations.push({
  name: '002_image_url',
  statements: [
    // Built-in pictures shipped with the app (/menu/*.svg); an uploaded image_id still wins.
    `ALTER TABLE products ADD COLUMN image_url VARCHAR(255) NULL`,
    `ALTER TABLE categories ADD COLUMN image_url VARCHAR(255) NULL`,
  ],
});

migrations.push({
  name: '003_variants',
  statements: [
    // JSON {"label":"Size","options":[{"name":"Small","price":549},...]}: the POS asks which one when the item is tapped.
    `ALTER TABLE products ADD COLUMN variants TEXT NULL`,
  ],
});

migrations.push({
  name: '004_must_change',
  statements: [
    // 1 = the user logged in with a temporary PIN/password and must set their own first.
    `ALTER TABLE users ADD COLUMN must_change TINYINT(1) NOT NULL DEFAULT 0`,
  ],
});

migrations.push({
  name: '005_order_review',
  statements: [
    // needs_review = 1: two terminals changed the same order while offline; both changes were kept (see order_conflicts).
    // last_device_id: terminal that last changed the order, used to tell a real conflict from a terminal's own later edit.
    `ALTER TABLE orders ADD COLUMN needs_review TINYINT(1) NOT NULL DEFAULT 0, ADD COLUMN last_device_id CHAR(36) NULL`,
  ],
});

migrations.push({
  name: '006_payment_verify',
  statements: [
    // 'pending' = Easypaisa taken while the terminal was offline: a manager checks it arrived, then marks it 'verified'.
    `ALTER TABLE payments ADD COLUMN verify_status VARCHAR(12) NULL, ADD COLUMN verified_by_name VARCHAR(100) NULL, ADD COLUMN verified_at DATETIME(3) NULL`,
  ],
});

migrations.push({
  name: '007_order_conflicts',
  statements: [
    `CREATE TABLE IF NOT EXISTS order_conflicts (
      id CHAR(36) PRIMARY KEY,
      order_id CHAR(36) NOT NULL,
      order_no VARCHAR(30) NULL,
      kind VARCHAR(30) NOT NULL,
      device_id CHAR(36) NULL,
      other_device_id CHAR(36) NULL,
      user_id CHAR(36) NULL,
      user_name VARCHAR(100) NULL,
      details TEXT NULL,
      created_at DATETIME(3) NOT NULL,
      resolved_at DATETIME(3) NULL,
      resolved_by_name VARCHAR(100) NULL,
      KEY idx_order (order_id),
      KEY idx_open (resolved_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  ],
});

export interface MigrationStatus {
  ok: boolean;
  applied: string[];
  error?: string;
}

export let lastMigration: MigrationStatus = { ok: false, applied: [] };

export async function runMigrations(): Promise<MigrationStatus> {
  const conn = await pool.getConnection();
  try {
    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(100) PRIMARY KEY, applied_at DATETIME(3) NOT NULL) ENGINE=InnoDB`);
    // Make sure only one app instance migrates at a time.
    await conn.query(`SELECT GET_LOCK('pos_migrations', 30)`);
    const done = new Set((await cq<{ name: string }>(conn, 'SELECT name FROM schema_migrations')).map((r) => r.name));
    const applied: string[] = [];
    for (const m of migrations) {
      if (done.has(m.name)) continue;
      for (const s of m.statements) await conn.query(s);
      await conn.query('INSERT INTO schema_migrations (name, applied_at) VALUES (?, UTC_TIMESTAMP(3))', [m.name]);
      applied.push(m.name);
      console.log('[migrate] applied', m.name);
    }
    lastMigration = { ok: true, applied: [...done, ...applied] };
    return lastMigration;
  } catch (e: any) {
    lastMigration = { ok: false, applied: [], error: e?.message };
    throw e;
  } finally {
    try { await conn.query(`SELECT RELEASE_LOCK('pos_migrations')`); } catch { /* ignore */ }
    conn.release();
  }
}
