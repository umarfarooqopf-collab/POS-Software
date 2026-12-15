import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { config } from './config';
import { q, now } from './db';
import { HttpError } from './util';

export const ROLES = ['super_admin', 'admin', 'cashier', 'order_taker', 'kitchen'] as const;
export type Role = (typeof ROLES)[number];

export interface AuthUser {
  id: string;
  name: string;
  role: Role;
  is_super: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      deviceId?: string;
    }
  }
}

/** PIN hashes are sent to devices for offline login, so use a lower cost to keep tablets fast. */
export const hashPin = (pin: string) => bcrypt.hash(pin, 8);
export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const checkHash = (plain: string, hash: string | null) => (hash ? bcrypt.compare(plain, hash) : Promise.resolve(false));
/** Deterministic lookup key so PIN login is one indexed query and PINs are unique. Never leaves the server. */
export const pinLookup = (pin: string) => crypto.createHmac('sha256', 'pos-pin-lookup').update(pin).digest('hex');

export function validPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4,8}$/.test(pin);
}

export function signToken(u: { id: string; token_version: number }) {
  return jwt.sign({ sub: u.id, tv: u.token_version }, config.jwtSecret, { expiresIn: `${config.tokenDays}d` });
}

/** Verifies the bearer token and re-reads the user every request, so disabling a user takes effect at once. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token) throw new HttpError(401, 'Not logged in');
    let payload: any;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      throw new HttpError(401, 'Session expired, log in again');
    }
    const rows = await q('SELECT id, name, role, is_super, active, token_version, deleted_at FROM users WHERE id = ?', [payload.sub]);
    const u = rows[0];
    if (!u || !u.active || u.deleted_at || u.token_version !== payload.tv) throw new HttpError(401, 'User disabled or session revoked');
    req.user = { id: u.id, name: u.name, role: u.role, is_super: !!u.is_super };
    const dev = req.headers['x-device-id'];
    if (typeof dev === 'string' && dev.length === 36) req.deviceId = dev;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Not logged in'));
    if (req.user.role === 'super_admin' || roles.includes(req.user.role)) return next();
    next(new HttpError(403, 'Your role cannot do this'));
  };
}

export const can = {
  takePayment: (r: Role) => r === 'super_admin' || r === 'admin' || r === 'cashier',
  createOrder: (r: Role) => r !== 'kitchen',
  discount: (r: Role) => r === 'super_admin' || r === 'admin' || r === 'cashier',
  voidOrder: (r: Role) => r === 'super_admin' || r === 'admin' || r === 'cashier',
  kitchen: (r: Role) => r === 'super_admin' || r === 'admin' || r === 'kitchen' || r === 'cashier' || r === 'order_taker',
};

export async function audit(
  user: AuthUser | null | undefined,
  action: string,
  entity?: string | null,
  entityId?: string | null,
  details?: unknown,
  deviceId?: string | null,
) {
  try {
    await q(
      'INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, details, device_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [user?.id ?? null, user?.name ?? null, action, entity ?? null, entityId ?? null,
        details === undefined ? null : typeof details === 'string' ? details : JSON.stringify(details), deviceId ?? null, now()],
    );
  } catch (e) {
    console.error('[audit] failed', e);
  }
}
