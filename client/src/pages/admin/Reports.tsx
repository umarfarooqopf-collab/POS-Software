import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { localOrders, localSummary } from '../../lib/localReports';
import { useSettings } from '../../lib/hooks';
import { creditFooter, logoHtml, paperOf, printHtml } from '../../lib/print';
import { imageUrl } from '../../lib/image';
import { STATUS_LABEL, METHOD_LABEL, TYPE_LABEL, downloadFile, fmtDateTime, money, toCsv } from '../../lib/util';
import { Badge, Btn, Empty, inputCls, toast } from '../../components/ui';

const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function preset(p: string): [string, string] {
  const today = day(new Date());
  switch (p) {
    case 'yesterday': return [ymd(addDays(today, -1)), ymd(addDays(today, -1))];
    case 'week': return [ymd(addDays(today, -((today.getDay() + 6) % 7))), ymd(today)];
    case 'month': return [ymd(new Date(today.getFullYear(), today.getMonth(), 1)), ymd(today)];
    default: return [ymd(today), ymd(today)];
  }
}

export function ReportsPage() {
  const settings = useSettings();
  const [[from, to], setRange] = useState(preset('today'));
  const [tab, setTab] = useState<'summary' | 'orders' | 'shifts'>('summary');
  const [data, setData] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [local, setLocal] = useState(false); // showing this device's own data (server not reachable)

  // Local-day boundaries converted to UTC instants for the server.
  const qs = () => {
    const f = new Date(from + 'T00:00:00');
    const t = addDays(new Date(to + 'T00:00:00'), 1);
    return `from=${encodeURIComponent(f.toISOString())}&to=${encodeURIComponent(t.toISOString())}`;
  };

  async function load() {
    setLoading(true);
    const f = new Date(from + 'T00:00:00').toISOString();
    const t = addDays(new Date(to + 'T00:00:00'), 1).toISOString();
    try {
      if (!navigator.onLine) throw new ApiError('offline', 0, true);
      if (tab === 'summary') setData(await api(`/reports/summary?${qs()}`));
      if (tab === 'orders') setOrders((await api<{ rows: any[] }>(`/reports/orders?${qs()}`)).rows);
      if (tab === 'shifts') setShifts((await api<{ rows: any[] }>(`/reports/shifts?${qs()}`)).rows);
      setLocal(false);
    } catch (e: any) {
      // No connection: summary and orders come from this device's own data instead.
      if (e instanceof ApiError && e.network) {
        setLocal(true);
        if (tab === 'summary') setData(await localSummary(f, t));
        if (tab === 'orders') setOrders(await localOrders(f, t));
        if (tab === 'shifts') setShifts([]);
      } else toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, [from, to, tab]);

  const csv = (name: string, rows: any[], cols?: string[]) => downloadFile(`${name}-${from}_${to}.csv`, toCsv(rows, cols), 'text/csv');

  function printZ() {
    if (!data) return;
    const d = data;
    const r = (a: string, b: string) => `<div class="row"><span>${a}</span><span>${b}</span></div>`;
    printHtml(`${logoHtml(settings)}<h1>${settings.shop_name || ''}</h1><div class="c big">SALES REPORT (Z)</div><div class="c">${from} to ${to}</div><hr>
      ${r('Paid orders', String(d.totals.orders))}${r('Gross', money(d.totals.gross))}${r('Discounts', '- ' + money(d.totals.discount))}${r('Tax', money(d.totals.tax))}
      <div class="row big"><span>NET</span><span>${money(d.totals.net)}</span></div><hr><div class="b">By payment method</div>
      ${d.by_method.map((m: any) => r(`${METHOD_LABEL[m.method]} (${m.count})`, money(m.total))).join('')}<hr>
      <div class="b">By order type</div>${d.by_type.map((t: any) => r(`${TYPE_LABEL[t.type]} (${t.orders})`, money(t.total))).join('')}<hr>
      ${r('Cancelled orders', `${d.voids.count} / ${money(d.voids.amount)}`)}${r('Still open', `${d.open.count} / ${money(d.open.amount)}`)}<hr>
      <div class="b">Items</div>${d.by_item.map((i: any) => r(`${i.qty} x ${i.name}`, money(i.amount))).join('')}
      <hr><div class="c s">Printed ${fmtDateTime(new Date().toISOString())}</div>${creditFooter(settings)}<div class="c s">&nbsp;</div>`, 'Z report', paperOf(settings));
  }

  return (
    <div className="mx-auto max-w-6xl p-3">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month']].map(([k, l]) => (
          <Btn key={k} onClick={() => setRange(preset(k))}>{l}</Btn>
        ))}
        <input type="date" className={inputCls + ' w-auto'} value={from} onChange={(e) => setRange([e.target.value, to])} />
        <span>to</span>
        <input type="date" className={inputCls + ' w-auto'} value={to} onChange={(e) => setRange([from, e.target.value])} />
        <Btn kind="ghost" onClick={load}>{loading ? 'Loading…' : 'Refresh'}</Btn>
      </div>
      <div className="mb-3 flex gap-2">
        {(['summary', 'orders', 'shifts'] as const).map((t) => <Btn key={t} kind={tab === t ? 'dark' : 'secondary'} className="capitalize" onClick={() => setTab(t)}>{t}</Btn>)}
        <span className="ml-auto self-center text-sm text-slate-500">Reports come from the server: sales from offline terminals appear after they sync.</span>
      </div>
      {local && (
        <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          Offline: showing this device's saved data only (about the last 3 days, including orders synced from other terminals before the internet dropped).
          {tab === 'shifts' && ' Shift reports need internet.'} Tap Refresh when back online for the full server report.
        </p>
      )}

      {tab === 'summary' && data && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Net sales" value={money(data.totals.net)} big />
            <Stat label="Paid orders" value={data.totals.orders} />
            <Stat label="Discounts" value={money(data.totals.discount)} />
            <Stat label="Cancelled" value={`${data.voids.count} · ${money(data.voids.amount)}`} />
            <Stat label="Open (unpaid)" value={`${data.open.count} · ${money(data.open.amount)}`} />
          </div>
          <div className="mb-3 flex gap-2"><Btn kind="dark" onClick={printZ}>Print Z report (80mm)</Btn></div>
          <div className="grid gap-4 md:grid-cols-2">
            <Table title="By payment method" rows={data.by_method.map((m: any) => ({ method: METHOD_LABEL[m.method], count: m.count, total: m.total }))}
              cols={[['method', 'Method'], ['count', 'Count'], ['total', 'Total', true]]} onCsv={(r) => csv('payments-by-method', r)} />
            <Table title="By order type" rows={data.by_type.map((t: any) => ({ type: TYPE_LABEL[t.type], orders: t.orders, total: t.total }))}
              cols={[['type', 'Type'], ['orders', 'Orders'], ['total', 'Total', true]]} onCsv={(r) => csv('by-type', r)} />
            <Table title="By cashier (payments taken)" rows={data.by_cashier} cols={[['name', 'Cashier'], ['orders', 'Orders'], ['total', 'Total', true]]} onCsv={(r) => csv('by-cashier', r)} />
            <Table title="By order taker" rows={data.by_order_taker} cols={[['name', 'Created by'], ['orders', 'Orders'], ['total', 'Total', true]]} onCsv={(r) => csv('by-order-taker', r)} />
            <div className="md:col-span-2">
              <Table title="Items sold" rows={data.by_item} cols={[['name', 'Item'], ['kind', 'Type'], ['qty', 'Qty'], ['amount', 'Amount', true]]} onCsv={(r) => csv('items', r)} />
            </div>
          </div>
        </>
      )}

      {tab === 'orders' && (
        <>
          <Btn className="mb-2" onClick={() => csv('orders', orders.map((o) => ({ ...o, payments: o.payments.map((p: any) => `${p.method}:${p.amount}${p.reference ? '(' + p.reference + ')' : ''}`).join(' | ') })),
            ['order_no', 'created_at', 'type', 'table_name', 'customer_name', 'customer_phone', 'subtotal', 'discount', 'tax', 'total', 'paid_amount', 'status', 'created_by_name', 'paid_by_name', 'void_reason', 'payments'])}>Export CSV</Btn>
          {orders.length === 0 ? <Empty>No orders in this period.</Empty> : (
            <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left text-slate-500"><th className="p-2">Order</th><th>Time</th><th>Type</th><th>Status</th><th>By</th><th>Payments</th><th className="pr-2 text-right">Total</th></tr></thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id} className="border-b align-top">
                      <td className="p-2 font-semibold">{o.order_no}</td>
                      <td>{fmtDateTime(o.created_at)}</td>
                      <td>{TYPE_LABEL[o.type]} {o.table_name || o.customer_name || ''}</td>
                      <td><Badge color={o.status === 'paid' ? 'green' : o.status === 'void' ? 'red' : 'orange'}>{STATUS_LABEL[o.status] || o.status}</Badge></td>
                      <td>{o.created_by_name}{o.paid_by_name && ` / ${o.paid_by_name}`}</td>
                      <td>{o.payments.map((p: any, i: number) => (
                        <div key={i}>{METHOD_LABEL[p.method]} {money(p.amount)} {p.reference && <span className="text-slate-500">ref {p.reference}</span>}
                          {p.screenshot_id && <a className="ml-1 text-sky-700 underline" href={imageUrl(p.screenshot_id)} target="_blank" rel="noreferrer">📎</a>}</div>
                      ))}</td>
                      <td className="pr-2 text-right font-bold">{money(o.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'shifts' && (
        shifts.length === 0 ? <Empty>No shifts in this period.</Empty> : (
          <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-slate-500"><th className="p-2">Cashier</th><th>Terminal</th><th>Opened</th><th>Closed</th><th>Cash</th><th>Easypaisa</th><th>Expected</th><th>Counted</th><th>Diff</th></tr></thead>
              <tbody>
                {shifts.map((s) => {
                  const t = s.totals || {};
                  const diff = s.counted_cash != null && s.expected_cash != null ? s.counted_cash - s.expected_cash : null;
                  return (
                    <tr key={s.id} className="border-b">
                      <td className="p-2 font-semibold">{s.user_name}</td><td>{s.device_prefix}</td>
                      <td>{fmtDateTime(s.opened_at)}</td><td>{s.closed_at ? fmtDateTime(s.closed_at) : <Badge color="orange">open</Badge>}</td>
                      {['cash', 'easypaisa'].map((m) => <td key={m}>{t[m] ? money(t[m].total) : '—'}</td>)}
                      <td>{s.expected_cash != null ? money(s.expected_cash) : '—'}</td><td>{s.counted_cash != null ? money(s.counted_cash) : '—'}</td>
                      <td className={diff ? 'font-bold text-red-600' : ''}>{diff != null ? money(diff) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}

function Stat({ label, value, big }: { label: string; value: React.ReactNode; big?: boolean }) {
  return (
    <div className="rounded-xl bg-white p-3 shadow-sm">
      <div className="text-xs uppercase text-slate-500">{label}</div>
      <div className={big ? 'text-2xl font-black text-orange-700' : 'text-lg font-bold'}>{value}</div>
    </div>
  );
}

function Table({ title, rows, cols, onCsv }: { title: string; rows: any[]; cols: [string, string, boolean?][]; onCsv: (rows: any[]) => void }) {
  return (
    <div className="rounded-xl bg-white p-3 shadow-sm">
      <div className="mb-2 flex items-center"><h3 className="flex-1 font-bold">{title}</h3><Btn kind="ghost" onClick={() => onCsv(rows)}>CSV</Btn></div>
      {rows.length === 0 ? <p className="text-sm text-slate-500">Nothing yet.</p> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-500">{cols.map(([k, l, m]) => <th key={k} className={m ? 'text-right' : ''}>{l}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className="border-t">{cols.map(([k, , m]) => <td key={k} className={m ? 'py-1 text-right font-semibold' : 'py-1'}>{m ? money(r[k]) : r[k]}</td>)}</tr>)}</tbody>
        </table>
      )}
    </div>
  );
}
