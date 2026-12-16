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
}

const SESSION_KEY = 'pos_session';
const TOKENS_KEY = 'pos_tokens';

let session: SessionUser | null = load(SESSION_KEY, null);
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
export async function serverLogin(body: { pin?: string; username?: string; password?: string }) {
  const r = await api<{ token: string; user: SessionUser }>('/auth/login', { body, token: null, timeout: 8000 });
  tokens[r.user.id] = r.token;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
  return r;
}

export async function login(body: { pin?: string; username?: string; password?: string }): Promise<SessionUser> {
  try {
    const r = await serverLogin(body);
    if (!getPrefix()) await registerDevice(r.token);
    else registerDevice(r.token).catch(() => {});
    setSession({ ...r.user, offline: false }, r.token);
    return session!;
  } catch (e) {
    if (!(e instanceof ApiError) || !e.network) throw e; // the server answered: wrong PIN etc.
    if (!body.pin) throw new Error('Offline: only PIN login works without internet.');
    const u = await offlinePinLogin(body.pin);
    if (!u) throw new Error('Offline and PIN not recognised. (The first login on a new device needs internet.)');
    memoryPins.set(u.id, body.pin);
    setSession(u);
    return u;
  }
}

async function offlinePinLogin(pin: string): Promise<SessionUser | null> {
  const users = (await db.users.toArray()).filter((u) => u.active && !u.deleted_at && u.pin_hash);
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

/** Keeps tokens so this user's queued sales still upload after logout. */
export function logout() {
  if (session) memoryPins.delete(session.id);
  setSession(null);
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

export const isManager = (r?: Role) => r === 'super_admin' || r === 'admin';
export const canPay = (r?: Role) => r === 'super_admin' || r === 'admin' || r === 'cashier';
export const homeFor = (r?: Role) => (r === 'kitchen' ? '/kitchen' : '/pos');
