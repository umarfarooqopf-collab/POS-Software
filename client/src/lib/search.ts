import { parseJson, type Category, type DealLine, type Product } from './db';

/** Lower-case, trimmed, single spaces: "  Zinger   BURGER " -> "zinger burger". */
export const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Everything a product can be found by: its name, category, description and the items inside a deal. */
export function haystack(p: Product, catName: string): string {
  const deal = parseJson<DealLine[]>(p.deal_items, []).map((d) => d.name).join(' ');
  return normalize(`${p.name} ${catName} ${p.description || ''} ${deal}`);
}

/** Case-insensitive partial match: every word typed must appear somewhere ("zin bur" finds Zinger Burger). */
export function matches(hay: string, query: string): boolean {
  const words = normalize(query).split(' ').filter(Boolean);
  return words.every((w) => hay.includes(w));
}

/** Best results first: name starts with the query, then name contains it, then anything else. */
export function rank(p: Product, query: string): number {
  const n = normalize(p.name);
  const q = normalize(query);
  if (n.startsWith(q)) return 0;
  if (n.includes(q)) return 1;
  return 2;
}

export const catNames = (cats: Category[]) => new Map(cats.map((c) => [c.id, c.name]));
