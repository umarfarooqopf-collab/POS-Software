import { Router } from 'express';
import { q, now, withTx, cq, nextSeq } from '../db';
import { audit, checkHash, hashPassword, hashPin, pinLookup, requireAuth, signToken, validPin } from '../auth';
import { HttpError, isUuid, str } from '../util';

export const authRouter = Router();

// Very small in-memory brute-force guard (per IP).
const fails = new Map<string, { n: number; until: number }>();
function guard(ip: string) {
  const f = fails.get(ip);
  if (f && f.n >= 10 && f.until > Date.now()) throw new HttpError(429, 'Too many wrong attempts. Wait 5 minutes.');
}
function fail(ip: string) {
  const f = fails.get(ip) || { n: 0, until: 0 };
  f.n = f.until < Date.now() ? 1 : f.n + 1;
  f.until = Date.now() + 5 * 60_000;
  fails.set(ip, f);
}

export function publicUser(u: any) {
  return { id: u.id, name: u.name, username: u.username, role: u.role, is_super: !!u.is_super, must_change: !!u.must_change,
    has_pin: !!u.pin_hash, has_password: !!u.password_hash };
}

authRouter.post('/auth/login', async (req, res) => {
  const ip = req.ip || 'x';
  guard(ip);
  const { pin, username, password } = req.body || {};
  const remember = req.body?.remember !== false; // "keep me logged in" (default on for shop terminals)
  let user: any;
  if (pin !== undefined) {
    if (!validPin(String(pin))) throw new HttpError(400, 'PIN must be 4-8 digits');
    user = (await q('SELECT * FROM users WHERE pin_lookup = ? AND deleted_at IS NULL', [pinLookup(String(pin))]))[0];
    if (user && !(await checkHash(String(pin), user.pin_hash))) user = undefined;
  } else {
    const un = str(username, 60).toLowerCase();
    user = (await q('SELECT * FROM users WHERE LOWER(username) = ? AND deleted_at IS NULL', [un]))[0];
    if (user && !(await checkHash(String(password || ''), user.password_hash))) user = undefined;
  }
  if (!user) {
    fail(ip);
    throw new HttpError(401, 'Wrong PIN or password');
  }
  if (!user.active) throw new HttpError(403, 'This user is disabled');
  fails.delete(ip);
  await q('UPDATE users SET last_login_at = ? WHERE id = ?', [now(), user.id]);
  const deviceId = typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'] : null;
  await audit({ id: user.id, name: user.name, role: user.role, is_super: !!user.is_super }, 'login', 'user', user.id,
    { method: pin !== undefined ? 'pin' : 'password', remember, temporary: !!user.must_change }, deviceId);
  res.json({ token: signToken(user, remember), user: publicUser(user) });
});

authRouter.get('/auth/me', requireAuth, async (req, res) => {
  res.json({ user: req.user });
});

/**
 * Replace a temporary (or own) PIN and/or password. Users who log in with a temporary login must call this first:
 * every account with a PIN sets a new PIN, every account with a username sets a new password.
 */
authRouter.post('/auth/change-credentials', requireAuth, async (req, res) => {
  const u = (await q('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', [req.user!.id]))[0];
  if (!u) throw new HttpError(404, 'User not found');
  const pin = req.body?.pin != null && req.body.pin !== '' ? String(req.body.pin) : null;
  const password = req.body?.password != null && req.body.password !== '' ? String(req.body.password) : null;
  if (u.must_change) {
    if (u.pin_hash && !pin) throw new HttpError(400, 'Choose a new PIN');
    if (u.password_hash && !password) throw new HttpError(400, 'Choose a new password');
  }
  if (!pin && !password) throw new HttpError(400, 'Nothing to change');
  const set: Record<string, any> = { must_change: 0, token_version: u.token_version + 1 };
  if (pin) {
    if (!validPin(pin)) throw new HttpError(400, 'PIN must be 4-8 digits');
    if (await checkHash(pin, u.pin_hash)) throw new HttpError(400, 'Choose a PIN different from the temporary one');
    const lookup = pinLookup(pin);
    if ((await q('SELECT id FROM users WHERE pin_lookup = ? AND deleted_at IS NULL AND id <> ?', [lookup, u.id]))[0])
      throw new HttpError(400, 'That PIN is taken. Choose another one.');
    set.pin_hash = await hashPin(pin);
    set.pin_lookup = lookup;
  }
  if (password) {
    if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
    if (await checkHash(password, u.password_hash)) throw new HttpError(400, 'Choose a password different from the temporary one');
    set.password_hash = await hashPassword(password);
  }
  const keys = Object.keys(set);
  await withTx(async (c) => {
    const seq = await nextSeq(c);
    await cq(c, `UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ?, seq = ? WHERE id = ?`,
      [...keys.map((k) => set[k]), now(), seq, u.id]);
  });
  const fresh: any = (await q('SELECT * FROM users WHERE id = ?', [u.id]))[0];
  await audit(req.user, 'user.credentials_changed', 'user', u.id, { pin: !!pin, password: !!password, was_temporary: !!u.must_change }, req.deviceId);
  res.json({ token: signToken(fresh, req.body?.remember !== false), user: publicUser(fresh) });
});

authRouter.post('/auth/logout', requireAuth, async (req, res) => {
  await audit(req.user, 'logout', 'user', req.user!.id, null, req.deviceId);
  res.json({ ok: true });
});

/**
 * Registers a terminal and gives it a unique invoice prefix (T1, T2, ...).
 * Called once per browser install; offline terminals keep their prefix so invoice numbers never clash.
 */
authRouter.post('/devices/register', requireAuth, async (req, res) => {
  // The owner's phone only reads reports; it never becomes a sales terminal.
  if (req.user!.role === 'owner') throw new HttpError(403, 'The owner account cannot register a terminal');
  const id = req.body?.device_id;
  if (!isUuid(id)) throw new HttpError(400, 'device_id must be a UUID');
  const name = str(req.body?.name, 100) || null;
  const ua = str(req.headers['user-agent'], 255);
  const existing = (await q('SELECT * FROM devices WHERE id = ?', [id]))[0];
  if (existing) {
    await q('UPDATE devices SET last_seen_at = ?, last_user_id = ? WHERE id = ?', [now(), req.user!.id, id]);
    return res.json({ device_id: id, prefix: existing.prefix, name: existing.name });
  }
  const prefix = await withTx(async (c) => {
    // Lock the table range so two terminals registering together get different prefixes.
    const rows = await cq(c, 'SELECT prefix FROM devices FOR UPDATE');
    const used = new Set(rows.map((r) => r.prefix));
    let n = rows.length + 1;
    while (used.has(`T${n}`)) n++;
    const p = `T${n}`;
    await cq(c, 'INSERT INTO devices (id, prefix, name, user_agent, last_seen_at, last_user_id, created_at) VALUES (?,?,?,?,?,?,?)',
      [id, p, name || `Terminal ${n}`, ua, now(), req.user!.id, now()]);
    return p;
  });
  await audit(req.user, 'device.register', 'device', id, { prefix }, id);
  res.json({ device_id: id, prefix, name: name || null });
});
