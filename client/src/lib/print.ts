import { parseJson, type DealLine, type Order, type OrderItem, type Payment, type Shift, type Ticket, type TicketItem } from './db';
import type { ShiftSummary } from './orders';
import { fmtDateTime, METHOD_LABEL, money, TYPE_LABEL } from './util';
import { isNativeApp, nativePrint } from './native';
import { BUILTIN_LOGO, LOGO_PRINT_MM, receiptLogoUrl, type Paper } from './receiptLogo';

type Settings = Record<string, string>;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Receipt paper width chosen in Settings (58mm or 80mm, default 80mm). */
export const paperOf = (s: Settings): Paper => (s.receipt_paper === '58' ? '58' : '80');

/** Printable width: 80mm paper -> 72mm (576 dots), 58mm paper -> 48mm (384 dots). */
const PRINT_WIDTH = { '80': 72, '58': 48 } as const;

const css = (paper: Paper) => `
@page { size: ${paper}mm auto; margin: 0; }
* { box-sizing: border-box; }
body { width: ${paper}mm; margin: 0; padding: 3mm ${(Number(paper) - PRINT_WIDTH[paper]) / 2}mm; font-family: 'Courier New', monospace; font-size: 12px; color: #000; }
.logo { display: block; width: ${LOGO_PRINT_MM[paper]}mm; height: auto; margin: 0 auto 2mm; border: 0; background: transparent; image-rendering: pixelated; image-rendering: crisp-edges; }
h1 { font-size: 16px; margin: 0 0 2px; text-align: center; }
.c { text-align: center; } .r { text-align: right; } .b { font-weight: bold; } .s { font-size: 10px; }
.big { font-size: 20px; font-weight: bold; } .xl { font-size: 26px; font-weight: bold; }
hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
table { width: 100%; border-collapse: collapse; } td { vertical-align: top; padding: 1px 0; }
.row { display: flex; justify-content: space-between; gap: 6px; }
.note { font-style: italic; }
.kitem { font-size: ${paper === '58' ? 16 : 19}px; font-weight: bold; margin-top: 6px; line-height: 1.2; }
.kdeal { font-size: 12px; padding-left: 14px; }
.knote { font-size: 14px; padding-left: 14px; font-weight: bold; }
.credit { margin-top: 6px; text-align: center; font-size: 9px; line-height: 1.35; word-wrap: break-word; }
.credit svg { width: 10px; height: 10px; vertical-align: -1px; margin-right: 2px; }
`;

/** Fixed footer credit (defaults live in code; only the super admin can change them in Settings). */
export const DEFAULT_FOOTER_POWERED_BY = 'POS System is Powered by Mediumminds Technologies';
export const DEFAULT_FOOTER_WHATSAPP = '+92 313 9833396';

/** Black-and-white WhatsApp-style icon (speech bubble with a phone handset) that prints cleanly. */
const WHATSAPP_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="#000" stroke-width="2" stroke-linejoin="round" d="M12 2.8a9.2 9.2 0 0 0-7.9 13.9L3 21l4.4-1.1A9.2 9.2 0 1 0 12 2.8z"/><path fill="#000" d="M9.1 7.3c-.2-.5-.4-.5-.6-.5h-.5c-.2 0-.5.1-.7.3-.3.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.9 4.5 3.9 2.2.9 2.7.7 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.6-.3l-1.9-.9c-.3-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.6.1-.3-.1-1.1-.4-2.1-1.3-.8-.7-1.3-1.5-1.5-1.8-.1-.3 0-.4.1-.5l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2z"/></svg>`;

export function creditFooter(s: Settings) {
  const line = (s.footer_powered_by || '').trim() || DEFAULT_FOOTER_POWERED_BY;
  const wa = (s.footer_whatsapp || '').trim() || DEFAULT_FOOTER_WHATSAPP;
  return `<div class="credit">${esc(line)}<br>${WHATSAPP_SVG}${esc(wa)}</div>`;
}

/** Prints HTML through a hidden iframe so the POS screen stays as it is. */


export function printHtml(body: string, title = 'Print', paper: Paper = '80') {
  // Android app: the WebView has no window.print(); Android's own print dialog is used instead.
  if (isNativeApp()) {
    nativePrint(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css(paper)}</style></head><body>${body}</body></html>`, title, paper)
      .catch((e) => alert(e?.message || 'Could not print'));
    return;
  }
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html><head><title>${esc(title)}</title><style>${css(paper)}</style></head><body>${body}</body></html>`);
  doc.close();
  const go = () => {
    try {
      iframe.contentWindow!.focus();
      iframe.contentWindow!.print();
    } finally {
      setTimeout(() => iframe.remove(), 60_000);
    }
  };
  // Wait for images (logo etc.) before printing.
  const imgs = Array.from(doc.images);
  if (!imgs.length) setTimeout(go, 50);
  else Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; })))).then(() => setTimeout(go, 50));
}

/**
 * Ready-made dotted shop logo for the top of bills, receipts and shift/Z reports, printed as is
 * (Settings: "Show logo on receipt"). If a file is missing, falls back to the 80mm file, then to nothing.
 */
export function logoHtml(s: Settings) {
  if (s.receipt_logo === '0') return '';
  const url = receiptLogoUrl(s, paperOf(s));
  const fallback = BUILTIN_LOGO['80'];
  const onerr = url === fallback ? 'this.remove()' : `if(this.dataset.f){this.remove()}else{this.dataset.f=1;this.src='${fallback}'}`;
  return `<img class="logo" src="${esc(url)}" alt="" onerror="${onerr}">`;
}

function header(s: Settings) {
  return `<h1>${esc(s.shop_name || 'Restaurant')}</h1>
  ${s.shop_address ? `<div class="c s">${esc(s.shop_address)}</div>` : ''}
  <div class="c s">${s.shop_phone ? `Ph: ${esc(s.shop_phone)}` : ''}${s.shop_whatsapp ? ` &nbsp;WhatsApp: ${esc(s.shop_whatsapp)}` : ''}</div>`;
}

function orderInfo(o: Order) {
  return `<div class="row"><span class="b">${esc(o.order_no)}</span><span>${esc(fmtDateTime(o.created_at))}</span></div>
  <div class="row"><span>${esc(TYPE_LABEL[o.type])}${o.table_name ? ' - ' + esc(o.table_name) : ''}</span>${o.guests ? `<span>Guests: ${o.guests}</span>` : ''}</div>
  ${o.customer_name || o.customer_phone ? `<div>${esc(o.customer_name || '')} ${esc(o.customer_phone || '')}</div>` : ''}
  ${o.customer_address ? `<div class="s">${esc(o.customer_address)}</div>` : ''}
  ${o.created_by_name ? `<div class="s">Order by: ${esc(o.created_by_name)}</div>` : ''}`;
}

function itemsTable(items: OrderItem[]) {
  return `<table>${items.filter((i) => !i.voided).map((i) => {
    const deal = parseJson<DealLine[]>(i.deal_items, []);
    return `<tr><td>${i.qty} x ${esc(i.name)}${deal.length ? `<div class="s">${deal.map((d) => `${d.qty} ${esc(d.name)}`).join(', ')}</div>` : ''}${i.notes ? `<div class="s note">* ${esc(i.notes)}</div>` : ''}</td>
      <td class="r">${money(i.qty * i.unit_price, false)}</td></tr>`;
  }).join('')}</table>`;
}

function totalsBlock(o: Order) {
  return `<div class="row"><span>Subtotal</span><span>${money(o.subtotal)}</span></div>
  ${o.discount ? `<div class="row"><span>Discount</span><span>- ${money(o.discount)}</span></div>` : ''}
  ${o.tax ? `<div class="row"><span>Tax</span><span>${money(o.tax)}</span></div>` : ''}
  <div class="row big"><span>TOTAL</span><span>${money(o.total)}</span></div>`;
}

export async function printReceipt(o: Order, items: OrderItem[], payments: Payment[], s: Settings) {
  const logo = logoHtml(s);
  const pays = payments.map((p) => `<div class="row"><span>${esc(METHOD_LABEL[p.method])}${p.bank_name ? ' (' + esc(p.bank_name) + ')' : ''}</span><span>${money(p.amount)}</span></div>
    ${p.reference ? `<div class="s">Ref: ${esc(p.reference)}</div>` : ''}
    ${p.method === 'cash' && p.received ? `<div class="row s"><span>Received ${money(p.received)}</span><span>Change ${money(p.change_amount || 0)}</span></div>` : ''}`).join('');
  const due = Math.max(0, o.total - o.paid_amount);
  printHtml(`${logo}${header(s)}<hr>${orderInfo(o)}<hr>${itemsTable(items)}<hr>${totalsBlock(o)}<hr>
    ${pays || ''}
    ${o.status === 'paid' ? '<div class="c b">PAID</div>' : due > 0 ? `<div class="row b"><span>BALANCE DUE</span><span>${money(due)}</span></div>` : ''}
    ${o.paid_by_name ? `<div class="s">Cashier: ${esc(o.paid_by_name)}</div>` : ''}
    <hr><div class="c">${esc(s.receipt_footer || 'Thank you!')}</div>${creditFooter(s)}<div class="c s">&nbsp;</div>`, `Receipt ${o.order_no}`, paperOf(s));
}

export async function printBill(o: Order, items: OrderItem[], s: Settings) {
  const logo = logoHtml(s);
  printHtml(`${logo}${header(s)}<hr><div class="c b">BILL (NOT PAID)</div>${orderInfo(o)}<hr>${itemsTable(items)}<hr>${totalsBlock(o)}<hr>
    <div class="c">${esc(s.receipt_footer || 'Thank you!')}</div>${creditFooter(s)}<div class="c s">&nbsp;</div>`, `Bill ${o.order_no}`, paperOf(s));
}

/** What a kitchen slip needs about the order (from a saved order, the POS cart or a kitchen ticket). */
export interface SlipHead {
  order_no: string | null;
  type: string;
  table_name: string | null;
  customer_name?: string | null;
  created_at: string | null;
  created_by_name: string | null;
  notes?: string | null;
  batch?: number;
}
export interface SlipItem { qty: number; name: string; notes?: string | null; deal_items?: DealLine[] | string | null; voided?: number }

/**
 * Kitchen slip: items only (no prices, totals, discount or payments), black text, no logo, no credit footer.
 * Printing never changes the order or sends anything to the kitchen.
 */
export function kitchenSlipHtml(h: SlipHead, items: SlipItem[]) {
  const where = h.type === 'dine_in' ? (h.table_name || 'DINE-IN') : (TYPE_LABEL[h.type] || h.type).toUpperCase();
  const lines = items.filter((i) => !i.voided);
  return `<div class="c s">KITCHEN TICKET</div>
  <div class="c xl">${esc(h.order_no || 'NEW ORDER')}${h.batch && h.batch > 1 ? ` <span class="big">ADD-ON #${h.batch}</span>` : ''}</div>
  <div class="c xl">${esc(where)}</div>
  <hr>
  <div class="row"><span>Type</span><span class="b">${esc(TYPE_LABEL[h.type] || h.type)}</span></div>
  <div class="row"><span>Time</span><span class="b">${esc(fmtDateTime(h.created_at || new Date().toISOString()))}</span></div>
  <div class="row"><span>Taken by</span><span class="b">${esc(h.created_by_name || '-')}</span></div>
  ${h.customer_name ? `<div class="row"><span>Customer</span><span class="b">${esc(h.customer_name)}</span></div>` : ''}
  <hr>
  ${lines.map((i) => {
    const deal = typeof i.deal_items === 'string' ? parseJson<DealLine[]>(i.deal_items, []) : (i.deal_items || []);
    return `<div class="kitem">${i.qty} x ${esc(i.name)}</div>
    ${deal.map((d) => `<div class="kdeal">- ${d.qty} ${esc(d.name)}</div>`).join('')}
    ${i.notes ? `<div class="knote">&gt;&gt; ${esc(i.notes)}</div>` : ''}`;
  }).join('') || '<div class="c">No items</div>'}
  ${h.notes ? `<hr><div class="knote">NOTE: ${esc(h.notes)}</div>` : ''}<hr><div class="c s">&nbsp;</div>`;
}

/** Prints a kitchen slip on the receipt paper width from Settings (80mm default, or 58mm). */
export function printKitchenSlip(h: SlipHead, items: SlipItem[], s: Settings) {
  printHtml(kitchenSlipHtml(h, items), `Kitchen ${h.order_no || ''}`.trim(), paperOf(s));
}

/** Kitchen dashboard: reprint one kitchen ticket (one batch of an order). */
export function printKitchenTicket(t: Ticket, s: Settings) {
  printKitchenSlip(t, parseJson<TicketItem[]>(t.items, []), s);
}

export function printShiftReport(sh: Shift, sum: ShiftSummary, s: Settings, devicePrefix: string) {
  const methods = ['cash', 'easypaisa'];
  const diff = sh.counted_cash != null ? sh.counted_cash - sum.expectedCash : null;
  printHtml(`${logoHtml(s)}${header(s)}<hr><div class="c big">SHIFT REPORT</div>
    <div>Cashier: ${esc(sh.user_name)}</div><div>Terminal: ${esc(devicePrefix)}</div>
    <div>Opened: ${esc(fmtDateTime(sh.opened_at))}</div><div>Closed: ${esc(fmtDateTime(sh.closed_at) || '- (still open)')}</div><hr>
    <div class="b">Payments by method</div>
    ${methods.map((m) => `<div class="row"><span>${METHOD_LABEL[m]} (${sum.byMethod[m]?.count || 0})</span><span>${money(sum.byMethod[m]?.total || 0)}</span></div>`).join('')}
    <div class="row b"><span>Total taken</span><span>${money(sum.totalTaken)}</span></div>
    <div class="row"><span>Orders paid</span><span>${sum.orders}</span></div><hr>
    <div class="row"><span>Opening cash</span><span>${money(sh.opening_cash)}</span></div>
    <div class="row"><span>+ Cash sales</span><span>${money(sum.cashIn)}</span></div>
    <div class="row b"><span>Expected in drawer</span><span>${money(sum.expectedCash)}</span></div>
    ${sh.counted_cash != null ? `<div class="row"><span>Counted</span><span>${money(sh.counted_cash)}</span></div>
      <div class="row b"><span>Difference</span><span>${diff! >= 0 ? '+' : ''}${money(diff)}</span></div>` : ''}
    ${sh.notes ? `<div class="s">Note: ${esc(sh.notes)}</div>` : ''}<hr><div class="c s">Printed ${esc(fmtDateTime(new Date().toISOString()))}</div>${creditFooter(s)}<div class="c s">&nbsp;</div>`, 'Shift report', paperOf(s));
}
