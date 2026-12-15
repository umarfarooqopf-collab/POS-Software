import { Router } from 'express';
import { q, now, withTx, cq } from '../db';
import { audit, checkHash, pinLookup, requireAuth, signToken, validPin } from '../auth';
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
  return { id: u.id, name: u.name, username: u.username, role: u.role, is_super: !!u.is_super };
}

authRouter.post('/auth/login', async (req, res) => {
  const ip = req.ip || 'x';
  guard(ip);
  const { pin, username, password } = req.body || {};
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
    { method: pin !== undefined ? 'pin' : 'password' }, deviceId);
  res.json({ token: signToken(user), user: publicUser(user) });
});

authRouter.get('/auth/me', requireAuth, async (req, res) => {
  res.json({ user: req.user });
});

/**
 * Registers a terminal and gives it a unique invoice prefix (T1, T2, ...).
 * Called once per browser install; offline terminals keep their prefix so invoice numbers never clash.
 */
authRouter.post('/devices/register', requireAuth, async (req, res) => {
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
