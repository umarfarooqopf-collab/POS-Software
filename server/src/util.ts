import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export const uuid = () => crypto.randomUUID();
export const isUuid = (s: unknown): s is string =>
  typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function bad(message: string): never {
  throw new HttpError(400, message);
}

export function str(v: unknown, max = 255): string {
  if (v === null || v === undefined) return '';
  return String(v).trim().slice(0, max);
}

export function num(v: unknown, def = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

export const money = (n: number) => Math.round(n * 100) / 100;

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  const status = err instanceof HttpError ? err.status : 500;
  if (status === 500) console.error('[error]', err);
  res.status(status).json({ error: err?.message || 'Server error' });
}
