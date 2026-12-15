Online and offline POS system: plan and Claude Code prompts

Dec 15, 2026 @Umar Farooq

Recommended stack

Build an installable offline-first web app (PWA) in React, with one Node.js server and MySQL, all on your Hostinger plan. This works on Hostinger Business/Cloud hosting with Node.js and MySQL, and also on a VPS.

| Layer | Choice | Why |
| Frontend | React + Vite + TypeScript + Tailwind, as a PWA (vite-plugin-pwa) | Fast touch UI like your screenshot; installs on tablet or PC; service worker caches the app so it opens with no internet |
| Local offline database | IndexedDB through Dexie.js | Holds menu, customers, orders and a sync queue on the device |
| Backend | Node.js + Express (or Fastify) + Zod validation | Runs as a Node.js app on Hostinger; one app serves both the built frontend and the API |
| Server database | MySQL (included with Hostinger) with Drizzle ORM or Prisma | No extra cost; fine for single-restaurant and small multi-branch use |
| Auth | JWT access token + refresh token, PIN login for cashiers | Cashiers log in by PIN, also offline against a cached hash |
| Sync | Push/pull over HTTPS with client-generated UUIDs (no WebSockets) | Shared hosting handles plain HTTPS best; polling every 15-30 s is enough |
| Receipts | Browser print (80mm CSS) first, ESC/POS over WebUSB later | Works today with no extra software |

Why not Next.js: server rendering gives a POS no benefit, uses more hosting memory, and makes offline caching harder. A plain React SPA plus an API is simpler to deploy and test on the live site.

Open question: which Hostinger plan do you have (Business web hosting, Cloud, or VPS)? The stack above works on all three; only the deploy steps in the deployment section change.

Product requirements

A restaurant POS matching your screenshot: product grid with categories, live order panel, table and waiter selection, and fast payment. Assumed scope: one restaurant, up to a few branches, 1-10 terminals.

| Module | Must have (v1) | Later |
| Sales screen | Category tabs, product grid with photos, search, quantity, notes, toppings/modifiers, guests count | Barcode scan, combos |
| Order types | Dine-in (table + waiter), takeaway, delivery | Online ordering link |
| Order actions | New order, hold/resume, discount, void item, refund, confirm order | Split bill, merge tables |
| Payment | Cash, card, split payment, change calculation, receipt print | Wallet and QR payments |
| Kitchen | Kitchen order ticket (KOT) print and kitchen display screen | Station routing |
| Products | Categories, items, variants, toppings, prices, images, hot deals | Recipes and ingredient stock |
| Customers | Add customer, phone lookup, order history | Loyalty points |
| Inventory | Stock count per item, low-stock warning | Purchase orders, suppliers |
| Staff | Roles (owner, manager, cashier, waiter), PIN login, shift open/close with cash drawer count | Attendance, commissions |
| Reports | Daily sales, by item, by cashier, payment methods, end-of-day (Z) report | Profit, tax filing exports |
| Settings | Tax/GST rate, receipt header and footer, tables map, currency (PKR) | Multi-language UI |
| Offline and sync | Everything on the sales screen works offline; queued orders upload when online; sync status badge | Multi-device live updates |

Offline-first architecture

The screen always reads and writes the local database; the network only moves data in the background. That is what makes it work the same online and offline.

1. The cashier taps items; the app writes the order to IndexedDB at once and prints the receipt.
2. Each change is also added to a sync queue (an outbox table) with a client-generated UUID, device id and timestamp.
3. When online, a sync worker pushes queued items to POST /api/sync/push in batches, then pulls changes with GET /api/sync/pull?since=<cursor>.
4. The server saves each item once (the UUID makes retries safe), then returns accepted ids and a new cursor.
5. The app marks items as synced, retries failures with backoff, and shows a status badge: Online, Offline, Syncing (n pending).

Rules that prevent trouble:

- IDs and numbers: every record gets a UUID on the device. Invoice numbers use a per-device prefix (for example T1-000123) so two offline terminals never clash.
- Conflicts: orders and payments are append-only and never overwritten. For products and prices, the server version wins (last update time). Stock changes sync as deltas (-2 sold), not absolute numbers.
- Cached for offline: menu, prices, tables, staff PIN hashes, tax settings; refreshed on every pull.
- Offline limits: card payments are marked pending and verified later; refunds and manager overrides can require an online check (configurable).
- Safety: ask for persistent storage so the browser does not clear data; keep an export-to-file button for emergencies.
- Updates: the service worker shows an Update available button instead of changing the app in the middle of a sale.

Database schema outline

Same tables on the server (MySQL) and the device (IndexedDB). Every table has id (UUID), branch_id, created_at, updated_at, deleted_at (soft delete) and device_id where the record is created on a device.

| Table | Key fields |
| branches | name, address, currency, tax_rate |
| users | name, role, pin_hash, password_hash, active |
| categories | name, sort_order, image |
| products | category_id, name, price, image, sku, track_stock, is_hot_deal, active |
| modifiers | product_id, name, extra_price (toppings, sizes) |
| tables | name, area, seats, status |
| customers | name, phone, address, notes |
| orders | order_no, type, table_id, waiter_id, customer_id, guests, subtotal, discount, tax, total, status |
| order_items | order_id, product_id, qty, unit_price, modifiers_json, notes, voided |
| payments | order_id, method, amount, reference, status |
| refunds | order_id, amount, reason, approved_by |
| shifts | user_id, opened_at, closed_at, opening_cash, counted_cash |
| stock_movements | product_id, change_qty, reason, ref_id |
| settings | key, value (receipt text, printer, tax) |
| sync_log | device_id, entity, entity_id, op, payload, server_seq (server only) |
| outbox | entity, entity_id, op, payload, tries (device only) |

Hostinger deployment and live-site testing

You test only on the live site, so the app must deploy from GitHub and expose a health page that shows what is wrong.

1. Create a GitHub repo (for example pos-system) with one folder each for client and server; the server serves the built client.
2. In hPanel, create a MySQL database and user; put the credentials in the Node.js app's environment variables, never in the repo.
3. Add a Node.js app in hPanel, connect it to the GitHub repo, set the build command (npm run build) and start file, and turn on auto-deploy on push.
4. Point a subdomain such as pos.yourdomain.com at it and confirm HTTPS is on; service workers and installing the PWA need HTTPS.
5. Run database migrations automatically on server start, so a push is enough to update the schema.
6. Keep a /api/health page and a /debug screen in the app (version, DB status, queue size, last sync) so you can check problems without a local server.

Live-site test checklist after each push:

- [ ] Log in with PIN and open the sales screen
- [ ] Create and pay an order online; it appears in the server report
- [ ] Turn off the network (browser DevTools or airplane mode), create three orders, print receipts
- [ ] Reload the page while offline; the app must still open
- [ ] Turn the network on; the badge shows Syncing and all three orders reach the server exactly once
- [ ] Open the app on a second device; menu and prices match
- [ ] Close and open a shift; the end-of-day report matches the cash total

Limits to know: shared hosting restarts idle Node apps and gives limited memory, so keep the server light, avoid WebSockets, and move to a Hostinger VPS if you run many terminals or branches.

Claude Code prompts

Paste these into Claude Code one at a time, in order. Check each on the live site after push and auto-deploy before starting the next. Save this document's stack, schema and offline rules in the repo as docs/PLAN.md so Claude Code can read them.

Prompt 1: setup

Read docs/PLAN.md. Create a monorepo: client (React + Vite + TypeScript + Tailwind PWA with vite-plugin-pwa) and server (Node.js + Express + TypeScript + MySQL with Drizzle). The server serves the built client and has /api/health. I never run locally: add auto-migration on start, a /debug page (version, DB status, queue size, last sync), env-based config, a .env.example and README deploy steps for a Hostinger Node.js app with GitHub auto-deploy.

Prompt 2: database and auth

Implement the full MySQL schema from PLAN.md with migrations and seed data (owner user, sample categories, 20 products, tables). Add PIN login and email/password login with JWT + refresh tokens and roles (owner, manager, cashier, waiter) with role guards on routes.

Prompt 3: offline data layer

Add Dexie (IndexedDB) with the same tables plus an outbox. Build the sync engine: push queue to POST /api/sync/push in batches (idempotent by UUID), pull from GET /api/sync/pull?since=cursor, retry with backoff, per-device invoice prefix, and a status badge (Online, Offline, Syncing n). Cache menu, tables, staff PIN hashes and settings for offline login.

Prompt 4: sales screen

Build the touch POS screen like my screenshot: top nav tabs, category strip, product grid with images, right-side order panel (table, waiter, guests, items, totals), buttons for New Order, Discount, Void, Hold, Notes, Confirm Order and Payment. Support modifiers/toppings, dine-in/takeaway/delivery, customer add and lookup. Everything reads and writes IndexedDB first.

Prompt 5: payment, receipts, kitchen

Add split payments (cash/card), change calculation, refunds with manager PIN, an 80mm receipt print layout, a kitchen order ticket print and a kitchen display page that updates after sync. Add shift open/close with cash count.

Prompt 6: back office

Add admin pages: products and categories CRUD with image upload, tables, customers, users, stock with low-stock warning, settings (tax, receipt text, currency PKR), and reports (daily sales, by item, by cashier, payment method, end-of-day Z report) with CSV export.

Prompt 7: harden and test

Add the PWA install prompt and update-available banner, persistent storage request, a data export button, error logging to the server, and an in-app self-test page that checks offline order creation, sync, duplicate prevention and shift totals. Then list what I should test on the live site.

If Claude Code asks about a choice not covered here, tell it: follow docs/PLAN.md and pick the simplest option that works on Hostinger shared Node.js hosting.


---------------------------------------------------------------------
Round 2 requirements (Dec 15, 2026) — these override the outline above where they differ
---------------------------------------------------------------------

Roles (one login each, PIN or username/password):
- super_admin (exactly one, created by seed, cannot be deleted/disabled): everything, including users, settings, audit log.
- admin (manager): menu, categories, deals, tables, stock, reports.
- cashier: take orders, payments, discounts, receipts, open/close shift.
- order_taker: create orders and send to kitchen only (no payment, no discount).
- kitchen: kitchen screen only; moves tickets New -> Preparing -> Ready.

Menu: categories, items and deals (deal = product with kind 'deal' and a list of included items).
Seeded: Solo Deals, Burger Deals, Combo Deals, Chinese Deals, Pizza Deals (see server/src/seed.ts).
Shop info lives in settings and prints on receipts. Currency Rs.

Orders: Dine-in (table required, table shows free/occupied), Takeaway, Delivery (customer name/phone/address). Per-item notes.
Kitchen: each "Send to kitchen" creates a kitchen ticket; kitchen screen polls every 3-5 s (no WebSockets), beeps,
shows a New badge, can auto-print the ticket. Ready tickets raise a notification on cashier/order-taker screens.
Payment: Cash (received, change) and Online (Easypaisa, JazzCash, Bank transfer + bank name, reference, optional screenshot).
Split payment allowed. Shift close report grouped by payment method. 80mm receipt.

Implementation choices made (simplest that works on Hostinger shared Node.js):
- One package.json at the root (no workspaces); `npm run build` builds client (Vite) and bundles server (esbuild).
- Plain SQL migrations embedded in server code (server/src/migrations.ts), run on every start; no ORM.
- Images and payment screenshots stored in MySQL (files table) so redeploys never lose them.
- Change feed: every synced row has a `seq` taken from a locked counter row inside the same transaction, so pull?since=seq never skips rows.
