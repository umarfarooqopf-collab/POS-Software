import { config } from './config';
import { q, withTx, nextSeq, cq, now } from './db';
import { hashPassword, hashPin, pinLookup } from './auth';
import { uuid } from './util';
import { menuImageFor } from './menuImages';
import crypto from 'node:crypto';

export const BRAND = 'Brittian Bite Fast Food';
const OLD_DEFAULT_NAME = 'Your Restaurant Name';

export const DEFAULT_SETTINGS: Record<string, string> = {
  shop_name: BRAND,
  shop_address: 'Nasir Bagh Road, Alsyed Tower, Near Canal CNG Pump, Peshawar',
  shop_phone: '0913167847',
  shop_whatsapp: '03136666354',
  currency: 'Rs',
  tax_rate: '0',
  receipt_footer: 'Thank you for your visit!',
  banks: 'Meezan Bank, HBL, UBL, MCB, Allied Bank, Bank Alfalah, Faysal Bank',
  poll_seconds: '4',
  // Receipt footer credit: editable only by the super admin (Settings); empty falls back to these in code.
  footer_powered_by: 'POS System is Powered by Mediumminds Technologies',
  footer_whatsapp: '+92 313 9833396',
  receipt_logo: '1', // dotted shop logo at the top of bills and receipts
  receipt_logo_80_file: '', // uploaded replacement logo (file id) for 80mm paper; empty = built-in file
  receipt_logo_58_file: '', // same for 58mm paper
  receipt_paper: '80', // 80 or 58 (mm)
};

type DealLine = [qty: number, name: string];
const deals: { category: string; items: { name: string; price: number; desc: string; lines: DealLine[] }[] }[] = [
  {
    category: 'Solo Deals',
    items: [
      { name: 'Solo 1', price: 400, desc: '1 Crunch Burger + Fries + 1 Regular Drink', lines: [[1, 'Crunch Burger'], [1, 'Fries'], [1, 'Regular Drink']] },
      { name: 'Solo 2', price: 700, desc: '2 Crunch Burger + Fries + 2 Regular Drink', lines: [[2, 'Crunch Burger'], [1, 'Fries'], [2, 'Regular Drink']] },
      { name: 'Solo 3', price: 1199, desc: '3 Crunch Burger + Fries + 3 Regular Drink', lines: [[3, 'Crunch Burger'], [1, 'Fries'], [3, 'Regular Drink']] },
    ],
  },
  {
    category: 'Burger Deals',
    items: [
      { name: 'Burger 1', price: 549, desc: '1 Zinger Burger + Fries + 1 Regular Drink', lines: [[1, 'Zinger Burger'], [1, 'Fries'], [1, 'Regular Drink']] },
      { name: 'Burger 2', price: 1049, desc: '2 Zinger Burger + Fries + 2 Regular Drink', lines: [[2, 'Zinger Burger'], [1, 'Fries'], [2, 'Regular Drink']] },
      { name: 'Burger 3', price: 1499, desc: '3 Zinger Burger + Fries + 3 Regular Drink', lines: [[3, 'Zinger Burger'], [1, 'Fries'], [3, 'Regular Drink']] },
    ],
  },
  {
    category: 'Combo Deals',
    items: [{ name: 'Combo Deal', price: 1099, desc: '4 Crunch Burger + 1 Litre Cold Drink', lines: [[4, 'Crunch Burger'], [1, 'Cold Drink 1 Litre']] }],
  },
  {
    category: 'Chinese Deals',
    items: [
      { name: 'Chinese 1', price: 549, desc: 'Chili Dry + Rice + Chow Mein 100g + 1 Cold Drink', lines: [[1, 'Chili Dry'], [1, 'Rice'], [1, 'Chow Mein 100g'], [1, 'Cold Drink']] },
      { name: 'Chinese 2', price: 1049, desc: 'Rice + Manchurian + Chili Dry + Chow Mein 200g + 1 Litre Drink', lines: [[1, 'Rice'], [1, 'Manchurian'], [1, 'Chili Dry'], [1, 'Chow Mein 200g'], [1, 'Drink 1 Litre']] },
      {
        name: 'Chinese 3 Special Combo Platter',
        price: 2099,
        desc: 'Rice + Chow Mein + Manchurian + Chili Dry + Pasta + 1 Litre Drink',
        lines: [[1, 'Rice'], [1, 'Chow Mein'], [1, 'Manchurian'], [1, 'Chili Dry'], [1, 'Pasta'], [1, 'Drink 1 Litre']],
      },
    ],
  },
  {
    category: 'Pizza Deals',
    items: [
      { name: 'Pizza 1', price: 1149, desc: '2 Small Pizza + Cold Drink', lines: [[2, 'Small Pizza'], [1, 'Cold Drink']] },
      { name: 'Pizza 2', price: 2449, desc: '2 Medium Pizza + Cold Drink', lines: [[2, 'Medium Pizza'], [1, 'Cold Drink']] },
      { name: 'Pizza 3', price: 3049, desc: '2 Large Pizza + 1.5 Litre Cold Drink', lines: [[2, 'Large Pizza'], [1, 'Cold Drink 1.5 Litre']] },
    ],
  },
];

const DRINKS: [string, number][] = [
  ['Mineral Water 500ml', 60],
  ['Mineral Water 1.5 Litre', 120],
  ['Regular Drink 345ml', 100],
  ['Cold Drink 500ml', 130],
  ['Cold Drink Can', 150],
  ['Cold Drink 1 Litre', 200],
  ['Cold Drink 1.5 Litre', 250],
  ['Cold Drink 2.25 Litre', 330],
];

type V = { label: string; options: [string, number][] };
type MenuItem = { name: string; price: number; desc?: string; variants?: V };
const size2 = (single: number, family: number): V => ({ label: 'Size', options: [['Single', single], ['Family', family]] });
const pizza = (s: number | null, m: number, l: number, xl: number): V => ({
  label: 'Size',
  options: ([['Small', s], ['Medium', m], ['Large', l], ['X-Large', xl]] as [string, number | null][]).filter((o): o is [string, number] => o[1] != null),
});

/** Full menu (v2). Upserted by item name once; admins edit freely afterwards. */
const MENU: { category: string; sort: number; items: MenuItem[] }[] = [
  { category: 'Soups', sort: 70, items: [
    { name: 'Chicken Corn Soup', price: 249, variants: size2(249, 699) },
    { name: 'Special Soup', price: 299, variants: size2(299, 799) },
    { name: 'Hot & Sour Soup', price: 249, variants: size2(249, 699) },
  ] },
  { category: 'Wings', sort: 80, items: [
    { name: 'Crispy Hot Wings', price: 349, desc: '6 pcs' },
    { name: 'Honey Chilli Wings', price: 399, desc: '6 pcs' },
    { name: 'Buffalo Wings', price: 399, desc: '6 pcs' },
  ] },
  { category: 'Strips', sort: 90, items: [
    { name: 'Crispy Hot Strips', price: 299, desc: '6 pcs' },
    { name: 'Honey Chilli Strips', price: 349, desc: '6 pcs' },
    { name: 'Buffalo Strips', price: 349, desc: '6 pcs' },
  ] },
  { category: 'Starters', sort: 100, items: [
    { name: 'Chicken Nuggets', price: 349, desc: '6 pcs' },
    { name: 'Plain Fries', price: 249 },
    { name: 'Pizza Fries', price: 549 },
    { name: 'Crunchy Fries', price: 499 },
    { name: 'Chicken Loaded Fries', price: 399 },
  ] },
  { category: 'Pasta', sort: 110, items: [
    { name: 'Crunchy Pasta', price: 999 },
    { name: 'Alfredo Pasta', price: 699 },
    { name: 'Penne Pasta', price: 699 },
  ] },
  { category: 'Burgers', sort: 120, items: [
    { name: 'Zinger Burger', price: 449 },
    { name: 'Patty Burger', price: 349 },
    { name: 'Monster Burger', price: 699 },
    { name: 'Afghani Sausage Burger', price: 349 },
    { name: 'Afghani Zinger Burger', price: 249 },
    { name: 'Afghani Tikka Burger', price: 249 },
    { name: 'Crunch Burger', price: 299 },
    { name: 'Tower Burger', price: 549 },
    { name: 'Honey Chilli Burger', price: 549 },
    { name: 'Buffalo Burger', price: 549 },
  ] },
  { category: 'Rolls & Wraps', sort: 130, items: [
    { name: 'Shawarma Chicken', price: 200 },
    { name: 'Zinger Shawarma', price: 300 },
    { name: 'Malai Boti Shawarma', price: 249 },
    { name: 'Zinger Paratha Roll', price: 300 },
    { name: 'Chicken Paratha Roll', price: 249 },
    { name: 'Malai Boti Paratha Roll', price: 249 },
    { name: 'Zinger Wrap', price: 349 },
    { name: 'Turkish Wrap', price: 449 },
    { name: 'Special Wrap', price: 549 },
  ] },
  { category: 'Grilled', sort: 140, items: [
    { name: 'Grilled Chicken', price: 899,
      variants: { label: 'Sauce', options: [['Tarragon', 899], ['Moroccan', 899], ['Mushroom', 899]] } },
  ] },
  { category: 'Chinese', sort: 150, items: [
    { name: 'Fried Rice', price: 349 },
    { name: 'Chicken Fried Rice', price: 499 },
    { name: 'Chicken Chowmein', price: 649 },
    { name: 'Manchurian With Rice', price: 749 },
    { name: 'Chicken Chilli Dry With Rice', price: 749 },
  ] },
  { category: 'Sandwiches', sort: 160, items: [
    { name: 'Club Fried Egg Chicken Sandwich', price: 699 },
    { name: 'BBQ Sandwich', price: 449 },
    { name: 'Chicken Fries Chicken Sandwich', price: 749 },
    { name: 'Mix Chicken Sandwich', price: 899 },
  ] },
  { category: 'Pizza', sort: 170, items: [
    { name: 'Chicken Tikka Pizza', price: 549, variants: pizza(549, 1199, 1499, 2000) },
    { name: 'Fajita Pizza', price: 549, variants: pizza(549, 1199, 1499, 2000) },
    { name: 'Cheese Lover Pizza', price: 499, variants: pizza(499, 1099, 1349, 1949) },
    { name: 'Creamy Melt Pizza', price: 599, variants: pizza(599, 1249, 1649, 2049) },
    { name: 'Special Pizza', price: 649, variants: pizza(649, 1349, 1649, 2299) },
    { name: 'Kabab Stuff Pizza', price: 1399, variants: pizza(null, 1399, 1649, 2299) },
    { name: 'Crown Crust Pizza', price: 1299, variants: pizza(null, 1299, 1549, 2199) },
  ] },
  { category: 'Drinks', sort: 200, items: [
    { name: 'Mint Margarita', price: 249 },
    { name: 'Mango Shake', price: 299 },
    { name: 'Oreo Shake', price: 349 },
    { name: 'Banana Shake', price: 299 },
    { name: 'Special Tea', price: 179 },
  ] },
];

const variantsJson = (v?: V) => (v ? JSON.stringify({ label: v.label, options: v.options.map(([name, price]) => ({ name, price })) }) : null);

async function flag(key: string): Promise<boolean> {
  const r = await q('SELECT v FROM settings WHERE k = ?', [key]);
  return r.length > 0;
}

export async function runSeed() {
  const t = now();

  // 1. The one and only super admin.
  const supers = await q('SELECT id FROM users WHERE is_super = 1');
  if (supers.length === 0) {
    const sa = config.superAdmin;
    await withTx(async (c) => {
      const seq = await nextSeq(c);
      await cq(c,
        `INSERT INTO users (id, name, username, role, pin_hash, pin_lookup, password_hash, active, is_super, created_at, updated_at, seq)
         VALUES (?,?,?,?,?,?,?,1,1,?,?,?)`,
        [uuid(), sa.name, sa.username, 'super_admin', await hashPin(sa.pin), pinLookup(sa.pin), await hashPassword(sa.password), t, t, seq]);
    });
    console.log('[seed] created super admin', sa.username);
  }

  // 2. Settings defaults (only keys that do not exist yet, so edits are never overwritten).
  await withTx(async (c) => {
    const existing = new Set((await cq<{ k: string }>(c, 'SELECT k FROM settings')).map((r) => r.k));
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      if (existing.has(k)) continue;
      const seq = await nextSeq(c);
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,?)', [k, v, t, t, seq]);
    }
  });

  // 3. Menu deals (once; admins can then edit or delete them freely).
  if (!(await flag('_seed_menu_v1'))) {
    await withTx(async (c) => {
      let catOrder = 0;
      for (const cat of deals) {
        catOrder += 10;
        let catId: string;
        const found = await cq(c, 'SELECT id FROM categories WHERE name = ? AND deleted_at IS NULL', [cat.category]);
        if (found.length) catId = found[0].id;
        else {
          catId = uuid();
          await cq(c, 'INSERT INTO categories (id, name, sort_order, active, created_at, updated_at, seq) VALUES (?,?,?,1,?,?,?)',
            [catId, cat.category, catOrder, t, t, await nextSeq(c)]);
        }
        let order = 0;
        for (const d of cat.items) {
          order += 10;
          const dealItems = d.lines.map(([qty, name]) => ({ qty, name }));
          await cq(c,
            `INSERT INTO products (id, category_id, kind, name, description, price, deal_items, active, sort_order, created_at, updated_at, seq)
             VALUES (?,?,?,?,?,?,?,1,?,?,?,?)`,
            [uuid(), catId, 'deal', d.name, d.desc, d.price, JSON.stringify(dealItems), order, t, t, await nextSeq(c)]);
        }
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_menu_v1', t, t, t]);
    });
    console.log('[seed] menu deals created');
  }

  // 4. Drinks & water (prices are starting values: edit them in Menu).
  if (!(await flag('_seed_drinks_v1'))) {
    await withTx(async (c) => {
      let catId: string;
      const found = await cq(c, 'SELECT id FROM categories WHERE name = ? AND deleted_at IS NULL', ['Drinks']);
      if (found.length) catId = found[0].id;
      else {
        catId = uuid();
        await cq(c, 'INSERT INTO categories (id, name, sort_order, active, created_at, updated_at, seq) VALUES (?,?,?,1,?,?,?)',
          [catId, 'Drinks', 60, t, t, await nextSeq(c)]);
      }
      let order = 0;
      for (const [name, price] of DRINKS) {
        order += 10;
        const exists = await cq(c, 'SELECT id FROM products WHERE name = ? AND deleted_at IS NULL', [name]);
        if (exists.length) continue;
        await cq(c,
          `INSERT INTO products (id, category_id, kind, name, price, active, sort_order, created_at, updated_at, seq)
           VALUES (?,?,'item',?,?,1,?,?,?,?)`, [uuid(), catId, name, price, order, t, t, await nextSeq(c)]);
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_drinks_v1', t, t, t]);
    });
    console.log('[seed] drinks created');
  }

  // 5. Brand name: replace the old placeholder (a name an admin typed is kept).
  if (!(await flag('_seed_brand_v1'))) {
    await withTx(async (c) => {
      await cq(c, 'UPDATE settings SET v = ?, updated_at = ?, seq = ? WHERE k = ? AND (v IS NULL OR v = ? OR v = ?)',
        [BRAND, t, await nextSeq(c), 'shop_name', OLD_DEFAULT_NAME, '']);
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_brand_v1', t, t, t]);
    });
  }

  // 6. Full menu v2: categories and items upserted by name (no duplicates; deals are untouched).
  if (!(await flag('_seed_menu_v2'))) {
    let added = 0, updated = 0;
    await withTx(async (c) => {
      for (const cat of MENU) {
        let catId: string;
        const found = await cq(c, 'SELECT id FROM categories WHERE name = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1', [cat.category]);
        if (found.length) {
          catId = found[0].id;
          await cq(c, 'UPDATE categories SET sort_order = ?, updated_at = ?, seq = ? WHERE id = ?', [cat.sort, t, await nextSeq(c), catId]);
        } else {
          catId = uuid();
          await cq(c, 'INSERT INTO categories (id, name, sort_order, image_url, active, created_at, updated_at, seq) VALUES (?,?,?,?,1,?,?,?)',
            [catId, cat.category, cat.sort, cat.items.map((i) => menuImageFor(i.name)).find(Boolean) ?? null, t, t, await nextSeq(c)]);
        }
        let order = 0;
        for (const it of cat.items) {
          order += 10;
          const v = variantsJson(it.variants);
          const price = it.variants ? Math.min(...it.variants.options.map((o) => o[1])) : it.price;
          const exists = await cq(c, 'SELECT id FROM products WHERE name = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1', [it.name]);
          if (exists.length) {
            await cq(c, `UPDATE products SET category_id = ?, kind = 'item', price = ?, variants = ?, description = COALESCE(description, ?),
              sort_order = ?, updated_at = ?, seq = ? WHERE id = ?`,
              [catId, price, v, it.desc ?? null, order, t, await nextSeq(c), exists[0].id]);
            updated++;
          } else {
            await cq(c,
              `INSERT INTO products (id, category_id, kind, name, description, price, variants, image_url, active, sort_order, created_at, updated_at, seq)
               VALUES (?,?,'item',?,?,?,?,?,1,?,?,?,?)`,
              [uuid(), catId, it.name, it.desc ?? null, price, v, menuImageFor(it.name), order, t, t, await nextSeq(c)]);
            added++;
          }
        }
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_menu_v2', t, t, t]);
    });
    console.log(`[seed] menu v2: ${added} items added, ${updated} updated`);
  }

  // 7. Pictures shipped with the app (client/public/menu/<slug of the name>.jpg, see manifest.csv).
  //    Replaces every older built-in picture (/menu/*.webp, *.svg). An uploaded photo (image_id) is kept and still
  //    shows first; image_url is only what shows if it is removed. No matching file -> no image_url -> local placeholder.
  if (!(await flag('_seed_menu_images_v1'))) {
    let set = 0, none = 0;
    await withTx(async (c) => {
      const builtIn = `(image_url IS NULL OR image_url LIKE '/menu/%')`;
      const products = await cq<{ id: string; name: string; category_id: string | null; sort_order: number }>(c,
        `SELECT id, name, category_id, sort_order FROM products WHERE deleted_at IS NULL AND ${builtIn}`);
      for (const p of products) {
        const url = menuImageFor(p.name);
        await cq(c, 'UPDATE products SET image_url = ?, updated_at = ?, seq = ? WHERE id = ?', [url, t, await nextSeq(c), p.id]);
        if (url) set++; else none++;
      }
      // A category shows its own picture if one exists, else the picture of its first item that has one.
      const cats = await cq<{ id: string; name: string }>(c, `SELECT id, name FROM categories WHERE deleted_at IS NULL AND ${builtIn}`);
      for (const cat of cats) {
        const items = await cq<{ name: string }>(c, 'SELECT name FROM products WHERE category_id = ? AND deleted_at IS NULL ORDER BY sort_order, name', [cat.id]);
        const url = menuImageFor(cat.name) ?? items.map((i) => menuImageFor(i.name)).find(Boolean) ?? null;
        await cq(c, 'UPDATE categories SET image_url = ?, updated_at = ?, seq = ? WHERE id = ?', [url, t, await nextSeq(c), cat.id]);
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_menu_images_v1', t, t, t]);
    });
    console.log(`[seed] menu pictures: ${set} items matched, ${none} without a picture file`);
  }

  // 7b. Drink pictures (client/public/menu-images/<slug>.svg, .jpg fallback). Only items that still use a built-in
  //     picture or none; an uploaded photo (image_id) keeps showing first. Each row gets its own seq.
  if (!(await flag('_seed_drink_images_v1'))) {
    let set = 0;
    await withTx(async (c) => {
      const products = await cq<{ id: string; name: string; image_url: string | null }>(c,
        `SELECT id, name, image_url FROM products WHERE deleted_at IS NULL
           AND (image_url IS NULL OR image_url LIKE '/menu/%' OR image_url LIKE '/menu-images/%')`);
      for (const p of products) {
        const url = menuImageFor(p.name);
        if (!url || url === p.image_url) continue;
        await cq(c, 'UPDATE products SET image_url = ?, updated_at = ?, seq = ? WHERE id = ?', [url, t, await nextSeq(c), p.id]);
        set++;
      }
      // A category still without a picture takes its first item's picture.
      const cats = await cq<{ id: string }>(c, 'SELECT id FROM categories WHERE deleted_at IS NULL AND image_url IS NULL AND image_id IS NULL');
      for (const cat of cats) {
        const items = await cq<{ name: string }>(c, 'SELECT name FROM products WHERE category_id = ? AND deleted_at IS NULL ORDER BY sort_order, name', [cat.id]);
        const url = items.map((i) => menuImageFor(i.name)).find(Boolean);
        if (url) await cq(c, 'UPDATE categories SET image_url = ?, updated_at = ?, seq = ? WHERE id = ?', [url, t, await nextSeq(c), cat.id]);
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_drink_images_v1', t, t, t]);
    });
    console.log(`[seed] drink pictures: ${set} items updated`);
  }

  // 8. A few starter tables.
  if (!(await flag('_seed_tables_v1'))) {
    await withTx(async (c) => {
      const count = (await cq(c, 'SELECT COUNT(*) AS n FROM dining_tables'))[0].n;
      if (Number(count) === 0) {
        for (let i = 1; i <= 8; i++) {
          await cq(c, 'INSERT INTO dining_tables (id, name, area, seats, sort_order, active, created_at, updated_at, seq) VALUES (?,?,?,?,?,1,?,?,?)',
            [uuid(), `Table ${i}`, 'Hall', 4, i, t, t, await nextSeq(c)]);
        }
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_tables_v1', t, t, t]);
    });
  }
  // 9. Two more tables after the existing ones (next numbers).
  if (!(await flag('_seed_tables_v2'))) {
    await withTx(async (c) => {
      const rows = await cq<{ name: string; sort_order: number }>(c, 'SELECT name, sort_order FROM dining_tables WHERE deleted_at IS NULL');
      let max = 0, maxSort = 0;
      for (const r of rows) {
        const m = /(\d+)\s*$/.exec(r.name);
        if (m) max = Math.max(max, Number(m[1]));
        maxSort = Math.max(maxSort, Number(r.sort_order) || 0);
      }
      for (let i = 1; i <= 2; i++) {
        await cq(c, 'INSERT INTO dining_tables (id, name, area, seats, sort_order, active, created_at, updated_at, seq) VALUES (?,?,?,?,?,1,?,?,?)',
          [uuid(), `Table ${max + i}`, 'Hall', 4, Math.max(maxSort, max) + i, t, t, await nextSeq(c)]);
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_tables_v2', t, t, t]);
    });
    console.log('[seed] 2 more tables added');
  }
  // 10. Payment methods are now Cash and Easypaisa only: old JazzCash / bank transfer payments become Easypaisa.
  //     (The bank name is kept in the reference. Each row gets its own seq so every terminal picks it up.)
  if (!(await flag('_migrate_methods_v1'))) {
    let moved = 0;
    await withTx(async (c) => {
      const rows = await cq<{ id: string }>(c, "SELECT id FROM payments WHERE method IN ('jazzcash', 'bank')");
      for (const r of rows) {
        await cq(c, `UPDATE payments SET method = 'easypaisa', reference = COALESCE(NULLIF(reference, ''), bank_name), bank_name = NULL,
          updated_at = ?, seq = ? WHERE id = ?`, [t, await nextSeq(c), r.id]);
        moved++;
      }
      // Closed shifts store their totals per method: merge the retired methods into Easypaisa.
      const shifts = await cq<{ id: string; totals: string }>(c, "SELECT id, totals FROM shifts WHERE totals LIKE '%jazzcash%' OR totals LIKE '%\"bank\"%'");
      for (const sh of shifts) {
        let tot: Record<string, { count: number; total: number }> = {};
        try { tot = JSON.parse(sh.totals || '{}'); } catch { continue; }
        const e = tot.easypaisa || { count: 0, total: 0 };
        for (const m of ['jazzcash', 'bank']) {
          if (!tot[m]) continue;
          e.count += Number(tot[m].count) || 0;
          e.total = Math.round((e.total + (Number(tot[m].total) || 0)) * 100) / 100;
          delete tot[m];
        }
        tot.easypaisa = e;
        await cq(c, 'UPDATE shifts SET totals = ?, updated_at = ?, seq = ? WHERE id = ?', [JSON.stringify(tot), t, await nextSeq(c), sh.id]);
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_migrate_methods_v1', t, t, t]);
    });
    console.log(`[seed] payment methods: ${moved} old online payments are now Easypaisa`);
  }

  // 11. Owner (Saeed Khan) and Reception accounts with temporary logins. The temporary PIN/password are kept
  //     (not synced) until the super admin opens Users once; both must be changed at first login.
  if (!(await flag('_seed_roles_v1'))) {
    const created: { name: string; role: string; username: string; pin: string; password: string }[] = [];
    await withTx(async (c) => {
      for (const u of [{ name: 'Saeed Khan', role: 'owner', username: 'saeed' }, { name: 'Reception', role: 'reception', username: 'reception' }]) {
        const exists = await cq(c, 'SELECT id FROM users WHERE role = ? AND deleted_at IS NULL LIMIT 1', [u.role]);
        if (exists.length) continue;
        let username = u.username;
        for (let i = 2; (await cq(c, 'SELECT id FROM users WHERE LOWER(username) = ? AND deleted_at IS NULL', [username])).length; i++) username = `${u.username}${i}`;
        let pin = '';
        do pin = String(crypto.randomInt(100000, 1000000));
        while ((await cq(c, 'SELECT id FROM users WHERE pin_lookup = ?', [pinLookup(pin)])).length);
        const password = crypto.randomBytes(6).toString('base64url'); // 8 characters
        await cq(c,
          `INSERT INTO users (id, name, username, role, pin_hash, pin_lookup, password_hash, active, is_super, must_change, created_at, updated_at, seq)
           VALUES (?,?,?,?,?,?,?,1,0,1,?,?,?)`,
          [uuid(), u.name, username, u.role, await hashPin(pin), pinLookup(pin), await hashPassword(password), t, t, await nextSeq(c)]);
        created.push({ name: u.name, role: u.role, username, pin, password });
      }
      if (created.length) {
        await cq(c, `INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES ('_temp_credentials', ?, ?, ?, 0)
          ON DUPLICATE KEY UPDATE v = VALUES(v)`, [JSON.stringify(created), t, t]);
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_roles_v1', t, t, t]);
    });
    if (created.length) console.log(`[seed] created ${created.map((u) => u.name).join(' and ')} (temporary logins: super admin > Users)`);
  }
}
