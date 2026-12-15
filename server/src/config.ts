import fs from 'node:fs';
import path from 'node:path';

// Load a .env file if present (Hostinger normally injects env vars itself; this is only a fallback).
function loadDotEnv() {
  const file = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadDotEnv();

function readVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const env = process.env;

export const config = {
  port: Number(env.PORT || 3000),
  version: readVersion(),
  startedAt: new Date().toISOString(),
  db: {
    host: env.DB_HOST || 'localhost',
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'pos',
  },
  jwtSecret: env.JWT_SECRET || 'CHANGE-ME-set-JWT_SECRET-in-hostinger',
  tokenDays: Number(env.TOKEN_DAYS || 30),
  superAdmin: {
    name: env.SUPERADMIN_NAME || 'Super Admin',
    username: env.SUPERADMIN_USERNAME || 'superadmin',
    password: env.SUPERADMIN_PASSWORD || 'admin12345',
    pin: env.SUPERADMIN_PIN || '1234',
  },
};

export const usingDefaultSecret = !env.JWT_SECRET;
