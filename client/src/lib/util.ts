import { isNativeApp, nativeShareFile } from './native';

export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Fallback for old browsers / non-HTTPS.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const nowIso = () => new Date().toISOString();
export const round2 = (n: number) => Math.round(n * 100) / 100;

let currency = 'Rs';
export const setCurrency = (c: string) => { currency = c || 'Rs'; };
export function money(n: number | null | undefined, withSymbol = true): string {
  const v = round2(Number(n || 0));
  const s = v.toLocaleString('en-PK', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return withSymbol ? `${currency} ${s}` : s;
}

export const fmtTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' }) : '';
export const fmtDateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-PK', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
export function minutesAgo(iso?: string | null) {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
}

export const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin',
  owner: 'Owner',
  reception: 'Reception',
  admin: 'Admin / Manager',
  cashier: 'Cashier',
  order_taker: 'Order Taker',
  kitchen: 'Kitchen',
};
/** Order status as staff see it ('void' is stored, shown as Cancelled). */
export const STATUS_LABEL: Record<string, string> = { open: 'Open', paid: 'Paid', void: 'Cancelled' };
export const TYPE_LABEL: Record<string, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' };
/** Retired methods (old data) are shown as Easypaisa; the server also migrates them. */
export const METHOD_LABEL: Record<string, string> = { cash: 'Cash', easypaisa: 'Easypaisa', jazzcash: 'Easypaisa', bank: 'Easypaisa' };

export function cls(...c: (string | number | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

export function downloadFile(name: string, content: string, type = 'text/plain') {
  // Android app: the WebView cannot download, so the file goes to Android's share sheet instead.
  if (isNativeApp()) { nativeShareFile(name, content, type).catch((e) => alert(e?.message || 'Could not share the file')); return; }
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function toCsv(rows: Record<string, any>[], columns?: string[]): string {
  if (!rows.length) return '';
  const cols = columns || Object.keys(rows[0]);
  const esc = (v: any) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}
