import bcrypt from 'bcryptjs';
import { useSyncExternalStore } from 'react';
import { api, ApiError, setTokenGetter } from './api';
import { db, type Role } from './db';
import { getDeviceId, getPrefix, setPrefix } from './device';

export interface SessionUser {
  id: string;
  name: string;
  role: Role;
  is_super: boolean;
  offline?: boolean; // logged in against the cached PIN hash
  must_change?: boolean; // temporary PIN/password: must set their own before using the app
  has_pin?: boolean;
  has_password?: boolean;
  expires_at?: number; // set when "keep me logged in" is off (12 hours)
}

const SESSION_KEY = 'pos_session';
const TOKENS_KEY = 'pos_tokens';

let session: SessionUser | null = loadSession();
function loadSession(): SessionUser | null {
  const s = load<SessionUser | null>(SESSION_KEY, null);
  // "Keep me logged in" was off and the 12 hours are over.
  if (s?.expires_at && s.expires_at < Date.now()) {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
  return s;
}
let tokens: Record<string, string> = load(TOKENS_KEY, {});
/** PINs typed during an offline login, kept only in memory, used to get a server token once back online. */
const memoryPins = new Map<string, string>();
const listeners = new Set<() => void>();

function load<T>(k: string, def: T): T {
  try {
    return JSON.parse(localStorage.getItem(k) || '') ?? def;
  } catch {
    return def;
  }
}
function emit() {
  listeners.forEach((l) => l());
}

export const getSession = () => session;
export const getToken = (userId?: string) => tokens[userId ?? session?.id ?? ''] || null;
export const anyToken = () => getToken() || Object.values(tokens)[0] || null;
export const getMemoryPin = (userId: string) => memoryPins.get(userId);
export function dropToken(userId: string) {
  delete tokens[userId];
  localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
}
export function dropTokenByValue(token: string) {
  for (const [k, v] of Object.entries(tokens)) if (v === token) dropToken(k);
}
setTokenGetter(() => getToken());

export function useSession() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => session,
  );
}

function setSession(u: SessionUser | null, token?: string) {
  session = u;
  if (u && token) tokens[u.id] = token;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
  if (u) localStorage.setItem(SESSION_KEY, JSON.stringify(u));
  else localStorage.removeItem(SESSION_KEY);
  emit();
}

async function registerDevice(token: string) {
  const r = await api<{ prefix: string }>('/devices/register', { body: { device_id: getDeviceId() }, token });
  if (r.prefix && r.prefix !== getPrefix()) await setPrefix(r.prefix);
}

/** Server login; returns the token. Used by the login screen and by the sync engine after an offline login. */
type LoginBody = { pin?: string; username?: string; password?: string; remember?: boolean };

export async function serverLogin(body: LoginBody) {
  const r = await api<{ token: string; user: SessionUser }>('/auth/login', { body, token: null, timeout: 8000 });
  tokens[r.user.id] = r.token;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
  return r;
}

export async function login(body: LoginBody): Promise<SessionUser> {
  try {
    const r = await serverLogin(body);
    // The owner's phone is not a sales terminal: it gets no invoice prefix.
    if (r.user.role !== 'owner') {
      if (!getPrefix()) await registerDevice(r.token);
      else registerDevice(r.token).catch(() => {});
    }
    const expires_at = body.remember === false ? Date.now() + 12 * 3600_000 : undefined;
    setSession({ ...r.user, offline: false, expires_at }, r.token);
    return session!;
  } catch (e) {
    if (!(e instanceof ApiError) || !e.network) throw e; // the server answered: wrong PIN etc.
    if (!body.pin) throw new Error('No internet. Only PIN login works offline (not for the owner).');
    const u = await offlinePinLogin(body.pin);
    if (!u) throw new Error('Offline and PIN not recognised. (The first login on a new device needs internet.)');
    memoryPins.set(u.id, body.pin);
    setSession(u);
    return u;
  }
}

async function offlinePinLogin(pin: string): Promise<SessionUser | null> {
  // The owner works online only; a temporary PIN must be changed online first.
  const users = (await db.users.toArray()).filter((u) => u.active && !u.deleted_at && u.pin_hash && u.role !== 'owner' && !u.must_change);
  for (const u of users) {
    if (await bcrypt.compare(pin, u.pin_hash!)) return { id: u.id, name: u.name, role: u.role, is_super: !!u.is_super, offline: true };
  }
  return null;
}

/**
 * Manager approval: checks a PIN against the managers (admin / super admin) stored on this device,
 * so it also works offline. Returns the approving manager's name, or null.
 */
export async function verifyManagerPin(pin: string): Promise<string | null> {
  if (!/^\d{4,8}$/.test(pin)) return null;
  const managers = (await db.users.toArray()).filter((u) => u.active && !u.deleted_at && u.pin_hash && isManager(u.role));
  for (const u of managers) if (await bcrypt.compare(pin, u.pin_hash!)) return u.name;
  return null;
}

/**
 * Keeps tokens so this user's queued sales still upload after logout. keepUploadLogin (manager override with unsynced
 * changes): the PIN of an offline login also stays in memory until the page is closed, so those changes can still upload.
 */
export function logout(opts: { keepUploadLogin?: boolean } = {}) {
  if (session) {
    if (!opts.keepUploadLogin) memoryPins.delete(session.id);
    if (!session.offline) api('/auth/logout', { method: 'POST', timeout: 4000 }).catch(() => {}); // audit log
  }
  setSession(null);
}

/** Replace a temporary PIN/password with the user's own (server checks the rules). */
export async function changeCredentials(body: { pin?: string; password?: string }) {
  if (!session) throw new Error('Not logged in');
  const r = await api<{ token: string; user: SessionUser }>('/auth/change-credentials', {
    method: 'POST', body: { ...body, remember: !session.expires_at },
  });
  setSession({ ...session, ...r.user, must_change: false, offline: false }, r.token);
}

/** Called by sync after it got a fresh token for an offline-logged-in user. */
export function markOnline(userId: string) {
  if (session?.id === userId && session.offline) setSession({ ...session, offline: false });
}

/** Called when the server says this user is disabled or revoked. */
export function forceLogout(userId: string) {
  dropToken(userId);
  if (session?.id === userId) setSession(null);
}

/** Runs the restaurant (menu, stock, tables, reports, staff). The owner is read-only and never a manager here. */
export const isManager = (r?: Role) => r === 'super_admin' || r === 'admin' || r === 'reception';
/** Shop settings and the audit log. */
export const canManageStaff = (r?: Role) => r === 'super_admin' || r === 'reception';
/** Creating, editing and disabling user accounts: super admin only (the server enforces the same). */
export const canManageUsers = (r?: Role) => r === 'super_admin';
export const canPay = (r?: Role) => isManager(r) || r === 'cashier';
export const homeFor = (r?: Role) => (r === 'owner' ? '/owner' : r === 'kitchen' ? '/kitchen' : '/pos');
