import { config } from './config';
import { q, withTx, nextSeq, cq, now } from './db';
import { hashPassword, hashPin, pinLookup } from './auth';
import { uuid } from './util';

export const DEFAULT_SETTINGS: Record<string, string> = {
  shop_name: 'Your Restaurant Name',
  shop_address: 'Nasir Bagh Road, Alsyed Tower, Near Canal CNG Pump, Peshawar',
  shop_phone: '0913167847',
  shop_whatsapp: '03136666354',
  currency: 'Rs',
  tax_rate: '0',
  receipt_footer: 'Thank you for your visit!',
  banks: 'Meezan Bank, HBL, UBL, MCB, Allied Bank, Bank Alfalah, Faysal Bank',
  poll_seconds: '4',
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

const PRODUCT_ART: Record<string, string> = {
  'Solo 1': '/menu/solo-1.svg', 'Solo 2': '/menu/solo-2.svg', 'Solo 3': '/menu/solo-3.svg',
  'Burger 1': '/menu/burger-1.svg', 'Burger 2': '/menu/burger-2.svg', 'Burger 3': '/menu/burger-3.svg',
  'Combo Deal': '/menu/combo.svg',
  'Chinese 1': '/menu/chinese-1.svg', 'Chinese 2': '/menu/chinese-2.svg', 'Chinese 3 Special Combo Platter': '/menu/chinese-3.svg',
  'Pizza 1': '/menu/pizza-1.svg', 'Pizza 2': '/menu/pizza-2.svg', 'Pizza 3': '/menu/pizza-3.svg',
  'Mineral Water 500ml': '/menu/water-small.svg', 'Mineral Water 1.5 Litre': '/menu/water-large.svg',
  'Regular Drink 345ml': '/menu/drink-345.svg', 'Cold Drink 500ml': '/menu/drink-500.svg', 'Cold Drink Can': '/menu/drink-can.svg',
  'Cold Drink 1 Litre': '/menu/drink-1l.svg', 'Cold Drink 1.5 Litre': '/menu/drink-1500.svg', 'Cold Drink 2.25 Litre': '/menu/drink-2250.svg',
};
const CATEGORY_ART: Record<string, string> = {
  'Solo Deals': '/menu/solo-1.svg', 'Burger Deals': '/menu/burger-1.svg', 'Combo Deals': '/menu/combo.svg',
  'Chinese Deals': '/menu/chinese-1.svg', 'Pizza Deals': '/menu/pizza-1.svg', Drinks: '/menu/drinks.svg',
};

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

  // 5. Built-in pictures for seeded items that have no picture yet (admins can change them).
  if (!(await flag('_seed_art_v1'))) {
    await withTx(async (c) => {
      for (const [name, url] of Object.entries(PRODUCT_ART)) {
        await cq(c, 'UPDATE products SET image_url = ?, updated_at = ?, seq = ? WHERE name = ? AND image_url IS NULL AND image_id IS NULL',
          [url, t, await nextSeq(c), name]);
      }
      for (const [name, url] of Object.entries(CATEGORY_ART)) {
        await cq(c, 'UPDATE categories SET image_url = ?, updated_at = ?, seq = ? WHERE name = ? AND image_url IS NULL AND image_id IS NULL',
          [url, t, await nextSeq(c), name]);
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_art_v1', t, t, t]);
    });
    console.log('[seed] menu pictures set');
  }

  // 6. A few starter tables.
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
}
