import { Router, type Request } from 'express';
import { q, cq, withTx, nextSeq, now } from '../db';
import { audit, hashPassword, hashPin, pinLookup, requireAuth, requireRole, validPin, type Role } from '../auth';
import { HttpError, isUuid, money, num, str, uuid } from '../util';
import { DEFAULT_SETTINGS } from '../seed';
import { publicUser } from './auth';

export const adminRouter = Router();
adminRouter.use(requireAuth);

const manager = requireRole('admin', 'reception'); // super_admin always passes
const superOnly = requireRole(); // only super_admin passes
/** Staff management and shop settings: super admin and reception. */
const staffAdmin = requireRole('reception');

const bool = (v: unknown) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);

/** Insert or update a row of a synced table, stamping seq/updated_at so devices pick it up. */
async function saveRow(table: string, id: string | null, fields: Record<string, any>) {
  return withTx(async (c) => {
    const seq = await nextSeq(c);
    const t = now();
    if (id) {
      const keys = Object.keys(fields);
      const [r]: any = await c.query(
        `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ?, seq = ? WHERE id = ? AND deleted_at IS NULL`,
        [...keys.map((k) => fields[k]), t, seq, id]);
      if (!r.affectedRows) throw new HttpError(404, 'Not found');
      return id;
    }
    const newId = uuid();
    const row = { id: newId, ...fields, created_at: t, updated_at: t, seq };
    const keys = Object.keys(row);
    await cq(c, `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => (row as any)[k]));
    return newId;
  });
}

async function softDelete(table: string, id: string) {
  await withTx(async (c) => {
    const seq = await nextSeq(c);
    const [r]: any = await c.query(`UPDATE ${table} SET deleted_at = ?, updated_at = ?, seq = ? WHERE id = ? AND deleted_at IS NULL`, [now(), now(), seq, id]);
    if (!r.affectedRows) throw new HttpError(404, 'Not found');
  });
}

function idParam(req: Request) {
  const id = String(req.params.id);
  if (!isUuid(id)) throw new HttpError(400, 'Bad id');
  return id;
}

/** Only built-in pictures shipped with the app are allowed as URLs. */
const artUrl = (v: unknown) => (typeof v === 'string' && /^\/menu\/[a-z0-9-]+\.(svg|webp|jpg|png)$/.test(v) ? v : null);

/** Sizes / options: {label, options:[{name, price}]} or null. Accepts an object or its JSON string. */
function variantsJson(v: unknown): string | null {
  let o: any = v;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch { return null; } }
  if (!o || !Array.isArray(o.options)) return null;
  const options = o.options
    .map((x: any) => ({ name: str(x?.name, 40), price: money(num(x?.price, NaN)) }))
    .filter((x: any) => x.name && Number.isFinite(x.price) && x.price >= 0)
    .slice(0, 12);
  if (options.length < 2) return null;
  return JSON.stringify({ label: str(o.label, 30) || 'Size', options });
}

/* ---------------------------------------------------------------- categories */

function categoryFields(b: any) {
  const name = str(b.name, 100);
  if (!name) throw new HttpError(400, 'Name is required');
  return { name, sort_order: Math.floor(num(b.sort_order)), image_id: isUuid(b.image_id) ? b.image_id : null, image_url: artUrl(b.image_url), active: bool(b.active ?? 1) };
}

adminRouter.post('/admin/categories', manager, async (req, res) => {
  const id = await saveRow('categories', null, categoryFields(req.body));
  await audit(req.user, 'category.create', 'category', id, req.body.name, req.deviceId);
  res.json({ id });
});
adminRouter.put('/admin/categories/:id', manager, async (req, res) => {
  const id = idParam(req);
  await saveRow('categories', id, categoryFields(req.body));
  await audit(req.user, 'category.update', 'category', id, req.body, req.deviceId);
  res.json({ id });
});
adminRouter.delete('/admin/categories/:id', manager, async (req, res) => {
  const id = idParam(req);
  const n = (await q('SELECT COUNT(*) AS n FROM products WHERE category_id = ? AND deleted_at IS NULL', [id]))[0].n;
  if (Number(n) > 0) throw new HttpError(400, `This category still has ${n} item(s). Move or delete them first.`);
  await softDelete('categories', id);
  await audit(req.user, 'category.delete', 'category', id, null, req.deviceId);
  res.json({ ok: true });
});

/* ---------------------------------------------------------------- products & deals */

function productFields(b: any) {
  const name = str(b.name, 120);
  if (!name) throw new HttpError(400, 'Name is required');
  const kind = b.kind === 'deal' ? 'deal' : 'item';
  const variants = kind === 'item' ? variantsJson(b.variants) : null;
  // With sizes, the card shows the cheapest one ("from Rs ...").
  const price = variants ? Math.min(...JSON.parse(variants).options.map((o: any) => o.price)) : money(num(b.price, NaN));
  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'Price must be 0 or more');
  const dealItems = kind === 'deal' && Array.isArray(b.deal_items)
    ? b.deal_items.map((d: any) => ({ qty: Math.max(1, num(d.qty, 1)), name: str(d.name, 100) })).filter((d: any) => d.name)
    : [];
  return {
    category_id: isUuid(b.category_id) ? b.category_id : null,
    kind,
    name,
    description: str(b.description, 500) || (dealItems.length ? dealItems.map((d: any) => `${d.qty} ${d.name}`).join(' + ') : null),
    price,
    image_id: isUuid(b.image_id) ? b.image_id : null,
    image_url: artUrl(b.image_url),
    deal_items: dealItems.length ? JSON.stringify(dealItems) : null,
    variants,
    active: bool(b.active ?? 1),
    sort_order: Math.floor(num(b.sort_order)),
    track_stock: bool(b.track_stock),
    low_stock: Math.max(0, num(b.low_stock)),
  };
}

adminRouter.post('/admin/products', manager, async (req, res) => {
  const f: any = productFields(req.body);
  f.stock_qty = Math.max(0, num(req.body.stock_qty));
  const id = await saveRow('products', null, f);
  await audit(req.user, 'product.create', 'product', id, { name: f.name, price: f.price, kind: f.kind }, req.deviceId);
  res.json({ id });
});
adminRouter.put('/admin/products/:id', manager, async (req, res) => {
  const id = idParam(req);
  const before = (await q('SELECT name, price, active FROM products WHERE id = ?', [id]))[0];
  const f = productFields(req.body);
  await saveRow('products', id, f);
  await audit(req.user, 'product.update', 'product', id, { name: f.name, price: f.price, active: f.active, before }, req.deviceId);
  res.json({ id });
});
adminRouter.delete('/admin/products/:id', manager, async (req, res) => {
  const id = idParam(req);
  await softDelete('products', id);
  await audit(req.user, 'product.delete', 'product', id, null, req.deviceId);
  res.json({ ok: true });
});

/* ---------------------------------------------------------------- tables */

function tableFields(b: any) {
  const name = str(b.name, 50);
  if (!name) throw new HttpError(400, 'Name is required');
  return { name, area: str(b.area, 50) || null, seats: Math.max(1, Math.floor(num(b.seats, 4))), sort_order: Math.floor(num(b.sort_order)), active: bool(b.active ?? 1) };
}
adminRouter.post('/admin/tables', manager, async (req, res) => {
  const id = await saveRow('dining_tables', null, tableFields(req.body));
  await audit(req.user, 'table.create', 'table', id, req.body.name, req.deviceId);
  res.json({ id });
});
adminRouter.put('/admin/tables/:id', manager, async (req, res) => {
  const id = idParam(req);
  await saveRow('dining_tables', id, tableFields(req.body));
  await audit(req.user, 'table.update', 'table', id, req.body, req.deviceId);
  res.json({ id });
});
adminRouter.delete('/admin/tables/:id', manager, async (req, res) => {
  const id = idParam(req);
  await softDelete('dining_tables', id);
  await audit(req.user, 'table.delete', 'table', id, null, req.deviceId);
  res.json({ ok: true });
});

/* ---------------------------------------------------------------- stock */

adminRouter.post('/admin/stock/adjust', manager, async (req, res) => {
  const productId = req.body?.product_id;
  if (!isUuid(productId)) throw new HttpError(400, 'Pick an item');
  const change = num(req.body?.change_qty, NaN);
  const mode = req.body?.mode === 'set' ? 'set' : 'add';
  if (!Number.isFinite(change)) throw new HttpError(400, 'Enter a quantity');
  const note = str(req.body?.note, 255) || null;
  const result = await withTx(async (c) => {
    const p = (await cq(c, 'SELECT id, name, stock_qty FROM products WHERE id = ? AND deleted_at IS NULL FOR UPDATE', [productId]))[0];
    if (!p) throw new HttpError(404, 'Item not found');
    const delta = mode === 'set' ? change - Number(p.stock_qty) : change;
    const seq = await nextSeq(c);
    const t = now();
    await cq(c, 'UPDATE products SET stock_qty = stock_qty + ?, track_stock = 1, updated_at = ?, seq = ? WHERE id = ?', [delta, t, seq, p.id]);
    await cq(c, `INSERT INTO stock_movements (id, product_id, change_qty, reason, ref_id, note, user_id, user_name, created_at)
      VALUES (?,?,?,?,?,?,?,?,?)`, [uuid(), p.id, delta, mode === 'set' ? 'count' : delta >= 0 ? 'purchase' : 'adjust', uuid(), note, req.user!.id, req.user!.name, t]);
    return { name: p.name, delta, new_qty: Number(p.stock_qty) + delta };
  });
  await audit(req.user, 'stock.adjust', 'product', productId, { ...result, note }, req.deviceId);
  res.json(result);
});

adminRouter.get('/admin/stock/movements', manager, async (req, res) => {
  const pid = req.query.product_id;
  const rows = isUuid(pid)
    ? await q('SELECT m.*, p.name AS product_name FROM stock_movements m LEFT JOIN products p ON p.id = m.product_id WHERE m.product_id = ? ORDER BY m.created_at DESC LIMIT 200', [pid])
    : await q('SELECT m.*, p.name AS product_name FROM stock_movements m LEFT JOIN products p ON p.id = m.product_id ORDER BY m.created_at DESC LIMIT 200');
  res.json({ rows });
});

/* ---------------------------------------------------------------- users */

/**
 * Who may create/edit/delete which accounts. Only the super admin manages Owner, Reception and Admin accounts;
 * reception manages the floor staff. Nobody but the super admin touches the super admin.
 */
const MANAGEABLE: Partial<Record<Role, Role[]>> = {
  super_admin: ['owner', 'reception', 'admin', 'cashier', 'order_taker', 'kitchen'],
  reception: ['cashier', 'order_taker', 'kitchen'],
};
const manageable = (actor: Role) => MANAGEABLE[actor] || [];

adminRouter.get('/admin/users', staffAdmin, async (_req, res) => {
  const rows = await q(`SELECT id, name, username, role, active, is_super, last_login_at, created_at,
    must_change, pin_hash IS NOT NULL AS has_pin, password_hash IS NOT NULL AS has_password FROM users WHERE deleted_at IS NULL ORDER BY is_super DESC, role, name`);
  res.json({ rows });
});

/** Temporary logins of the seeded Owner and Reception accounts, shown once to the super admin. */
adminRouter.get('/admin/users/temp-credentials', superOnly, async (req, res) => {
  const row = (await q("SELECT v FROM settings WHERE k = '_temp_credentials'"))[0];
  if (!row) return res.json({ rows: [] });
  await q("DELETE FROM settings WHERE k = '_temp_credentials'");
  await audit(req.user, 'user.temp_credentials_shown', 'user', null, null, req.deviceId);
  res.json({ rows: JSON.parse(row.v || '[]') });
});

async function userPayload(b: any, existing: any | null, actor: Role) {
  const out: Record<string, any> = {};
  const name = str(b.name, 100);
  if (!name) throw new HttpError(400, 'Name is required');
  out.name = name;
  if (!existing?.is_super) {
    if (!manageable(actor).includes(b.role)) throw new HttpError(403, 'You cannot give this role');
    out.role = b.role;
    out.active = bool(b.active ?? 1);
    if (b.must_change !== undefined) out.must_change = bool(b.must_change);
  }
  const username = str(b.username, 60).toLowerCase();
  if (username && !/^[a-z0-9._-]{3,60}$/.test(username)) throw new HttpError(400, 'Username: 3+ letters/numbers, no spaces');
  out.username = username || null;
  let secretsChanged = false;
  if (b.pin) {
    if (!validPin(String(b.pin))) throw new HttpError(400, 'PIN must be 4-8 digits');
    const lookup = pinLookup(String(b.pin));
    const clash = (await q('SELECT id FROM users WHERE pin_lookup = ? AND deleted_at IS NULL AND id <> ?', [lookup, existing?.id ?? '']))[0];
    if (clash) throw new HttpError(400, 'Another user already has this PIN. Pick a different one.');
    out.pin_hash = await hashPin(String(b.pin));
    out.pin_lookup = lookup;
    secretsChanged = true;
  }
  if (b.password) {
    if (String(b.password).length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
    out.password_hash = await hashPassword(String(b.password));
    secretsChanged = true;
  }
  if (username) {
    const clash = (await q('SELECT id FROM users WHERE LOWER(username) = ? AND deleted_at IS NULL AND id <> ?', [username, existing?.id ?? '']))[0];
    if (clash) throw new HttpError(400, 'Username already taken');
  }
  return { out, secretsChanged };
}

/** The target account must be one the actor may manage (the super admin may edit his own name/PIN/password). */
function assertCanManage(actor: AuthUserLike, target: any) {
  if (target.is_super) {
    if (actor.role !== 'super_admin') throw new HttpError(403, 'Only the super admin can change the super admin');
    return;
  }
  if (!manageable(actor.role).includes(target.role)) throw new HttpError(403, `You cannot change ${target.role} accounts`);
}
type AuthUserLike = { role: Role };

adminRouter.post('/admin/users', staffAdmin, async (req, res) => {
  const { out } = await userPayload(req.body || {}, null, req.user!.role);
  if (!out.pin_hash && !out.password_hash) throw new HttpError(400, 'Give the user a PIN or a password');
  if (out.password_hash && !out.username) throw new HttpError(400, 'A password login needs a username');
  const id = await saveRow('users', null, { ...out, is_super: 0 });
  await audit(req.user, 'user.create', 'user', id, { name: out.name, role: out.role }, req.deviceId);
  res.json({ id });
});

adminRouter.put('/admin/users/:id', staffAdmin, async (req, res) => {
  const id = idParam(req);
  const existing = (await q('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', [id]))[0];
  if (!existing) throw new HttpError(404, 'User not found');
  assertCanManage(req.user!, existing);
  const { out, secretsChanged } = await userPayload(req.body || {}, existing, req.user!.role);
  // Changing a PIN/password, role or disabling logs the user out everywhere.
  const revoke = secretsChanged || (out.role && out.role !== existing.role) || (out.active === 0 && existing.active);
  if (revoke) out.token_version = existing.token_version + 1;
  await saveRow('users', id, out);
  await audit(req.user, 'user.update', 'user', id, { name: out.name, role: out.role ?? existing.role, before_role: existing.role, active: out.active, secretsChanged }, req.deviceId);
  res.json({ id });
});

adminRouter.delete('/admin/users/:id', staffAdmin, async (req, res) => {
  const id = idParam(req);
  const u = (await q('SELECT is_super, name, role, token_version FROM users WHERE id = ?', [id]))[0];
  if (!u) throw new HttpError(404, 'User not found');
  if (u.is_super) throw new HttpError(400, 'The super admin cannot be deleted');
  assertCanManage(req.user!, u);
  // Free the PIN and username so they can be reused.
  await saveRow('users', id, { active: 0, pin_lookup: null, username: null, token_version: u.token_version + 1 });
  await softDelete('users', id);
  await audit(req.user, 'user.delete', 'user', id, { name: u.name, role: u.role }, req.deviceId);
  res.json({ ok: true });
});

/* ---------------------------------------------------------------- settings (super admin and reception) */

/** Only the super admin may change these (the Mediumminds receipt credit). */
const SUPER_ONLY_SETTINGS = ['footer_powered_by', 'footer_whatsapp'];

adminRouter.put('/admin/settings', staffAdmin, async (req, res) => {
  const values = req.body?.values || {};
  const changed: Record<string, string> = {};
  const isSuper = req.user!.role === 'super_admin';
  await withTx(async (c) => {
    for (const k of Object.keys(DEFAULT_SETTINGS)) {
      if (!(k in values)) continue;
      if (!isSuper && SUPER_ONLY_SETTINGS.includes(k)) continue;
      const v = str(values[k], 2000);
      const seq = await nextSeq(c);
      await cq(c, `INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,?)
        ON DUPLICATE KEY UPDATE v = VALUES(v), updated_at = VALUES(updated_at), seq = VALUES(seq)`, [k, v, now(), now(), seq]);
      changed[k] = v;
    }
  });
  await audit(req.user, 'settings.update', 'settings', null, changed, req.deviceId);
  res.json({ ok: true });
});

/* ---------------------------------------------------------------- devices */

adminRouter.get('/admin/devices', manager, async (_req, res) => {
  const rows = await q(`SELECT d.*, u.name AS last_user_name FROM devices d LEFT JOIN users u ON u.id = d.last_user_id ORDER BY d.created_at`);
  res.json({ rows });
});
adminRouter.put('/admin/devices/:id', manager, async (req, res) => {
  const id = idParam(req);
  await q('UPDATE devices SET name = ? WHERE id = ?', [str(req.body?.name, 100) || null, id]);
  res.json({ ok: true });
});

/* ---------------------------------------------------------------- audit log (read-only) & client errors */

// Read-only for everyone: there is no way to clear or edit the audit log.
adminRouter.get('/admin/audit', staffAdmin, async (req, res) => {
  const limit = Math.min(500, Math.max(1, Math.floor(num(req.query.limit, 200))));
  const before = Math.floor(num(req.query.before, 0));
  const action = str(req.query.action, 60);
  const where: string[] = [];
  const params: any[] = [];
  if (before > 0) { where.push('id < ?'); params.push(before); }
  if (action) { where.push('action LIKE ?'); params.push(`${action}%`); }
  const rows = await q(`SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ${limit}`, params);
  res.json({ rows });
});

adminRouter.get('/admin/errors', superOnly, async (_req, res) => {
  res.json({ rows: await q('SELECT * FROM client_errors ORDER BY id DESC LIMIT 100') });
});

export { publicUser };
