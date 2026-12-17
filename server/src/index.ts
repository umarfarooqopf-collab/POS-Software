import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import compression from 'compression';
import { config, usingDefaultSecret } from './config';
import { q } from './db';
import { runMigrations, lastMigration } from './migrations';
import { runSeed } from './seed';
import { checkHash } from './auth';
import { errorHandler, HttpError } from './util';
import { authRouter } from './routes/auth';
import { syncRouter } from './routes/sync';
import { adminRouter } from './routes/admin';
import { reportsRouter } from './routes/reports';
import { filesRouter } from './routes/files';
import { ownerRouter } from './routes/owner';

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(compression());

// CORS for the Android app only (its pages are served from https://localhost and call this API with a bearer token,
// no cookies). The website is same-origin and sends no Origin from these hosts, so it is not affected.
const APP_ORIGINS = new Set(['https://localhost', 'capacitor://localhost']);
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && APP_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') return void res.status(204).end();
  }
  next();
});
app.use(express.json({ limit: '12mb' }));

let dbReady = false;
let startupError: string | null = null;

/* ---------------------------------------------------------------- health (works even when the DB is down) */

app.get('/api/health', async (req, res) => {
  const out: any = {
    ok: false,
    version: config.version,
    started_at: config.startedAt,
    server_time: new Date().toISOString(),
    node: process.version,
    db: 'unknown',
    migrations: lastMigration,
    startup_error: startupError,
    warnings: [] as string[],
  };
  try {
    const t0 = Date.now();
    const [r] = await q('SELECT VERSION() AS v, (SELECT v FROM seq_counter WHERE id = 1) AS head');
    out.db = 'ok';
    out.db_version = r.v;
    out.db_ms = Date.now() - t0;
    out.change_head = Number(r.head ?? 0);
    out.ok = dbReady;
    // ?lite=1: the terminals' 15-second connection check. Skips the slow password checks below.
    if (req.query.lite) {
      res.setHeader('Cache-Control', 'no-store');
      return void res.status(out.ok ? 200 : 503).json({ ok: out.ok, db: out.db, version: out.version, server_time: out.server_time });
    }
    if (usingDefaultSecret) out.warnings.push('JWT_SECRET is not set: set it in Hostinger environment variables.');
    const sa = (await q('SELECT pin_hash, password_hash FROM users WHERE is_super = 1 LIMIT 1'))[0];
    if (sa && ((await checkHash('1234', sa.pin_hash)) || (await checkHash('admin12345', sa.password_hash))))
      out.warnings.push('Super admin still uses the default PIN or password: change it in Users.');
  } catch (e: any) {
    out.db = 'error: ' + (e?.code || e?.message);
  }
  res.status(out.ok ? 200 : 503).json(out);
});

/* ---------------------------------------------------------------- API */

app.use('/api', (req, _res, next) => {
  if (!dbReady && req.path !== '/health' && !req.path.startsWith('/files/')) return next(new HttpError(503, 'Server is starting or the database is unreachable. See /api/health'));
  next();
});
app.use('/api', authRouter);
app.use('/api', filesRouter);
app.use('/api', ownerRouter); // before the routers that use router-level role checks
app.use('/api', syncRouter);
app.use('/api', adminRouter);
app.use('/api', reportsRouter);
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'No such API route')));

/* ---------------------------------------------------------------- built client (PWA) */

const clientDir = [path.resolve(process.cwd(), 'dist/client'), path.resolve(__dirname, 'client')].find((p) => fs.existsSync(path.join(p, 'index.html')));
if (clientDir) {
  app.use(express.static(clientDir, {
    index: false,
    setHeaders(res, file) {
      // Hashed assets can be cached forever; the app shell and service worker must always be revalidated.
      if (/[\\/]assets[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else res.setHeader('Cache-Control', 'no-cache');
    },
  }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(clientDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => res.type('text').send('Client not built. Run "npm run build". API health: /api/health'));
}

app.use(errorHandler);

/* ---------------------------------------------------------------- start */

async function initDb() {
  try {
    await runMigrations();
    await runSeed();
    dbReady = true;
    startupError = null;
    console.log('[startup] database ready');
  } catch (e: any) {
    startupError = e?.code ? `${e.code}: ${e.message}` : String(e?.message || e);
    console.error('[startup] database init failed, retrying in 20s:', startupError);
    setTimeout(initDb, 20_000);
  }
}

app.listen(config.port, () => {
  console.log(`[startup] POS server v${config.version} listening on ${config.port}`);
  initDb();
});

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
