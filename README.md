# Restaurant POS (offline-first PWA)

React + Vite PWA (IndexedDB via Dexie) served by one Node/Express server with MySQL.
See `docs/PLAN.md` for the plan and requirements.

## Deploy on Hostinger (Node.js Web App, GitHub auto-deploy)

1. **Database**: hPanel → Databases → MySQL → create a database + user. Note name, user, password.
2. **Node.js app**: hPanel → Websites → Add website → Node.js app → connect this GitHub repo.
   - Domain: `pos.mediumminds.com`
   - Node version: **22.x** (or 24.x). Older versions fail the build with
     `node:util does not provide an export named styleText`.
   - Build command: `npm run build`
   - Start / entry file: `server.js`
   - Turn on auto-deploy on push.
3. **Environment variables**: add everything from `.env.example` with real values
   (at least `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`).
4. **HTTPS**: make sure SSL is active for the subdomain (the PWA and offline mode need HTTPS).
5. Open `https://pos.mediumminds.com/api/health` → must show `"ok": true` and `"db": "ok"`.
   Tables are created automatically on every start (`server/src/migrations.ts`), and the
   super admin, settings, deals and 8 tables are seeded once.
6. Log in with the super admin PIN from your env vars and **change it** in Users right away.

## Useful pages
- `/debug` — app version, server health, sync queue, failed uploads, backup export.
- `/api/health` — server + database status and warnings.

## Scripts
- `npm run build` — builds client to `dist/client` and bundles the server to `dist/server.cjs`.
- `npm start` — runs `server.js`.
- `npm run typecheck` — TypeScript checks for client and server.
