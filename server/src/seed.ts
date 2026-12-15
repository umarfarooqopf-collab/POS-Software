import { config } from './config';
import { q, withTx, nextSeq, cq, now } from './db';
import { hashPassword, hashPin, pinLookup } from './auth';
import { uuid } from './util';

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
type MenuItem = { name: string; price: number; photo: string; desc?: string; variants?: V };
const size2 = (single: number, family: number): V => ({ label: 'Size', options: [['Single', single], ['Family', family]] });
const pizza = (s: number | null, m: number, l: number, xl: number): V => ({
  label: 'Size',
  options: ([['Small', s], ['Medium', m], ['Large', l], ['X-Large', xl]] as [string, number | null][]).filter((o): o is [string, number] => o[1] != null),
});

/** Full menu (v2). Upserted by item name once; admins edit freely afterwards. */
const MENU: { category: string; sort: number; photo: string; items: MenuItem[] }[] = [
  { category: 'Soups', sort: 70, photo: 'soup-chicken-corn', items: [
    { name: 'Chicken Corn Soup', price: 249, photo: 'soup-chicken-corn', variants: size2(249, 699) },
    { name: 'Special Soup', price: 299, photo: 'soup-special', variants: size2(299, 799) },
    { name: 'Hot & Sour Soup', price: 249, photo: 'soup-hot-sour', variants: size2(249, 699) },
  ] },
  { category: 'Wings', sort: 80, photo: 'wings-buffalo', items: [
    { name: 'Crispy Hot Wings', price: 349, photo: 'wings-crispy-hot', desc: '6 pcs' },
    { name: 'Honey Chilli Wings', price: 399, photo: 'wings-honey-chilli', desc: '6 pcs' },
    { name: 'Buffalo Wings', price: 399, photo: 'wings-buffalo', desc: '6 pcs' },
  ] },
  { category: 'Strips', sort: 90, photo: 'strips-crispy-hot', items: [
    { name: 'Crispy Hot Strips', price: 299, photo: 'strips-crispy-hot', desc: '6 pcs' },
    { name: 'Honey Chilli Strips', price: 349, photo: 'strips-honey-chilli', desc: '6 pcs' },
    { name: 'Buffalo Strips', price: 349, photo: 'strips-buffalo', desc: '6 pcs' },
  ] },
  { category: 'Starters', sort: 100, photo: 'fries-loaded', items: [
    { name: 'Chicken Nuggets', price: 349, photo: 'nuggets', desc: '6 pcs' },
    { name: 'Plain Fries', price: 249, photo: 'fries-plain' },
    { name: 'Pizza Fries', price: 549, photo: 'fries-pizza' },
    { name: 'Crunchy Fries', price: 499, photo: 'fries-crunchy' },
    { name: 'Chicken Loaded Fries', price: 399, photo: 'fries-loaded' },
  ] },
  { category: 'Pasta', sort: 110, photo: 'pasta-alfredo', items: [
    { name: 'Crunchy Pasta', price: 999, photo: 'pasta-crunchy' },
    { name: 'Alfredo Pasta', price: 699, photo: 'pasta-alfredo' },
    { name: 'Penne Pasta', price: 699, photo: 'pasta-penne' },
  ] },
  { category: 'Burgers', sort: 120, photo: 'burger-zinger', items: [
    { name: 'Zinger Burger', price: 449, photo: 'burger-zinger' },
    { name: 'Patty Burger', price: 349, photo: 'burger-patty' },
    { name: 'Monster Burger', price: 699, photo: 'burger-monster' },
    { name: 'Afghani Sausage Burger', price: 349, photo: 'burger-afghani-sausage' },
    { name: 'Afghani Zinger Burger', price: 249, photo: 'burger-afghani-zinger' },
    { name: 'Afghani Tikka Burger', price: 249, photo: 'burger-afghani-tikka' },
    { name: 'Crunch Burger', price: 299, photo: 'burger-crunch' },
    { name: 'Tower Burger', price: 549, photo: 'burger-tower' },
    { name: 'Honey Chilli Burger', price: 549, photo: 'burger-honey-chilli' },
    { name: 'Buffalo Burger', price: 549, photo: 'burger-buffalo' },
  ] },
  { category: 'Rolls & Wraps', sort: 130, photo: 'wrap-turkish', items: [
    { name: 'Shawarma Chicken', price: 200, photo: 'shawarma-chicken' },
    { name: 'Zinger Shawarma', price: 300, photo: 'shawarma-zinger' },
    { name: 'Malai Boti Shawarma', price: 249, photo: 'shawarma-malai-boti' },
    { name: 'Zinger Paratha Roll', price: 300, photo: 'roll-zinger-paratha' },
    { name: 'Chicken Paratha Roll', price: 249, photo: 'roll-chicken-paratha' },
    { name: 'Malai Boti Paratha Roll', price: 249, photo: 'roll-malai-boti-paratha' },
    { name: 'Zinger Wrap', price: 349, photo: 'wrap-zinger' },
    { name: 'Turkish Wrap', price: 449, photo: 'wrap-turkish' },
    { name: 'Special Wrap', price: 549, photo: 'wrap-special' },
  ] },
  { category: 'Grilled', sort: 140, photo: 'grilled-chicken', items: [
    { name: 'Grilled Chicken', price: 899, photo: 'grilled-chicken',
      variants: { label: 'Sauce', options: [['Tarragon', 899], ['Moroccan', 899], ['Mushroom', 899]] } },
  ] },
  { category: 'Chinese', sort: 150, photo: 'chowmein', items: [
    { name: 'Fried Rice', price: 349, photo: 'rice-fried' },
    { name: 'Chicken Fried Rice', price: 499, photo: 'rice-chicken-fried' },
    { name: 'Chicken Chowmein', price: 649, photo: 'chowmein' },
    { name: 'Manchurian With Rice', price: 749, photo: 'manchurian' },
    { name: 'Chicken Chilli Dry With Rice', price: 749, photo: 'chilli-dry' },
  ] },
  { category: 'Sandwiches', sort: 160, photo: 'sandwich-club', items: [
    { name: 'Club Fried Egg Chicken Sandwich', price: 699, photo: 'sandwich-club' },
    { name: 'BBQ Sandwich', price: 449, photo: 'sandwich-bbq' },
    { name: 'Chicken Fries Chicken Sandwich', price: 749, photo: 'sandwich-chicken-fries' },
    { name: 'Mix Chicken Sandwich', price: 899, photo: 'sandwich-mix' },
  ] },
  { category: 'Pizza', sort: 170, photo: 'pizza-chicken-tikka', items: [
    { name: 'Chicken Tikka Pizza', price: 549, photo: 'pizza-chicken-tikka', variants: pizza(549, 1199, 1499, 2000) },
    { name: 'Fajita Pizza', price: 549, photo: 'pizza-fajita', variants: pizza(549, 1199, 1499, 2000) },
    { name: 'Cheese Lover Pizza', price: 499, photo: 'pizza-cheese-lover', variants: pizza(499, 1099, 1349, 1949) },
    { name: 'Creamy Melt Pizza', price: 599, photo: 'pizza-creamy-melt', variants: pizza(599, 1249, 1649, 2049) },
    { name: 'Special Pizza', price: 649, photo: 'pizza-special', variants: pizza(649, 1349, 1649, 2299) },
    { name: 'Kabab Stuff Pizza', price: 1399, photo: 'pizza-kabab-stuff', variants: pizza(null, 1399, 1649, 2299) },
    { name: 'Crown Crust Pizza', price: 1299, photo: 'pizza-crown-crust', variants: pizza(null, 1299, 1549, 2199) },
  ] },
  { category: 'Drinks', sort: 200, photo: 'shake-mango', items: [
    { name: 'Mint Margarita', price: 249, photo: 'mint-margarita' },
    { name: 'Mango Shake', price: 299, photo: 'shake-mango' },
    { name: 'Oreo Shake', price: 349, photo: 'shake-oreo' },
    { name: 'Banana Shake', price: 299, photo: 'shake-banana' },
    { name: 'Special Tea', price: 179, photo: 'tea-special' },
  ] },
];

/** Photos for the items and categories that existed before the v2 menu. */
const PHOTO_BY_NAME: Record<string, string> = {
  'Solo 1': 'deal-solo-1', 'Solo 2': 'deal-solo-2', 'Solo 3': 'deal-solo-3',
  'Burger 1': 'deal-burger-1', 'Burger 2': 'deal-burger-2', 'Burger 3': 'deal-burger-3',
  'Combo Deal': 'deal-combo',
  'Chinese 1': 'deal-chinese-1', 'Chinese 2': 'deal-chinese-2', 'Chinese 3 Special Combo Platter': 'deal-chinese-3',
  'Pizza 1': 'deal-pizza-1', 'Pizza 2': 'deal-pizza-2', 'Pizza 3': 'deal-pizza-3',
  'Mineral Water 500ml': 'water-small', 'Mineral Water 1.5 Litre': 'water-large',
  'Regular Drink 345ml': 'drink-regular', 'Cold Drink 500ml': 'drink-500', 'Cold Drink Can': 'drink-can',
  'Cold Drink 1 Litre': 'drink-1l', 'Cold Drink 1.5 Litre': 'drink-1500', 'Cold Drink 2.25 Litre': 'drink-2250',
};
const CATEGORY_PHOTO: Record<string, string> = {
  'Solo Deals': 'deal-solo-1', 'Burger Deals': 'deal-burger-1', 'Combo Deals': 'deal-combo',
  'Chinese Deals': 'deal-chinese-3', 'Pizza Deals': 'deal-pizza-1',
};
for (const c of MENU) {
  CATEGORY_PHOTO[c.category] = c.photo;
  for (const it of c.items) PHOTO_BY_NAME[it.name] = it.photo;
}
const photoUrl = (file: string) => `/menu/${file}.webp`;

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
            [catId, cat.category, cat.sort, photoUrl(cat.photo), t, t, await nextSeq(c)]);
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
              [uuid(), catId, it.name, it.desc ?? null, price, v, photoUrl(it.photo), order, t, t, await nextSeq(c)]);
            added++;
          }
        }
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_menu_v2', t, t, t]);
    });
    console.log(`[seed] menu v2: ${added} items added, ${updated} updated`);
  }

  // 7. Real photos for every known item and category that has no uploaded photo
  //    (replaces the old drawn /menu/*.svg pictures; an uploaded photo is never touched).
  if (!(await flag('_seed_photos_v1'))) {
    await withTx(async (c) => {
      for (const [name, file] of Object.entries(PHOTO_BY_NAME)) {
        await cq(c, `UPDATE products SET image_url = ?, updated_at = ?, seq = ? WHERE name = ? AND image_id IS NULL AND (image_url IS NULL OR image_url LIKE '%.svg')`,
          [photoUrl(file), t, await nextSeq(c), name]);
      }
      for (const [name, file] of Object.entries(CATEGORY_PHOTO)) {
        await cq(c, `UPDATE categories SET image_url = ?, updated_at = ?, seq = ? WHERE name = ? AND image_id IS NULL AND (image_url IS NULL OR image_url LIKE '%.svg')`,
          [photoUrl(file), t, await nextSeq(c), name]);
      }
      await cq(c, 'INSERT INTO settings (k, v, created_at, updated_at, seq) VALUES (?,?,?,?,0)', ['_seed_photos_v1', t, t, t]);
    });
    console.log('[seed] menu photos set');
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
}
