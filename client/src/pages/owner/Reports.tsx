import { useState } from 'react';
import { METHOD_LABEL, TYPE_LABEL, cls, fmtDateTime, money, toCsv } from '../../lib/util';
import {
  Card, CardTitle, ErrorNote, RangePicker, Skeleton, btnSecondary, escHtml, presetRange, printPdf, rangeLabel, rangeQs,
  shareCsv, useOwner, useOwnerData, type Range,
} from './shared';

interface Summary {
  totals: { orders: number; gross: number; discount: number; tax: number; net: number };
  voids: { count: number; amount: number };
  open: { count: number; amount: number };
  by_method: { method: string; count: number; total: number }[];
  by_item: { name: string; kind: string; qty: number; amount: number }[];
  by_cashier: { name: string; orders: number; total: number }[];
  by_type: { type: string; orders: number; total: number }[];
}
interface ShiftRow {
  id: string; user_name: string; device_prefix: string | null; opened_at: string; closed_at: string | null;
  opening_cash: number | null; expected_cash: number | null; counted_cash: number | null; totals: Record<string, { count: number; total: number }> | null;
}

let saved: Range | null = null;

export function OwnerReports() {
  const { settings } = useOwner();
  const [range, setRangeState] = useState<Range>(() => saved || presetRange('today'));
  const setRange = (r: Range) => { saved = r; setRangeState(r); };
  const [tab, setTab] = useState<'z' | 'shifts'>('z');
  const qs = rangeQs(range);
  const z = useOwnerData<Summary>(tab === 'z' ? `/reports/summary?${qs}` : null);
  const sh = useOwnerData<{ rows: ShiftRow[] }>(tab === 'shifts' ? `/reports/shifts?${qs}` : null);
  const shop = settings.shop_name || 'Brittian Bite Fast Food';
  const fileBase = `${range.from}_to_${range.to}`;
  const shiftMethod = (s: ShiftRow, m: 'cash' | 'easypaisa') =>
    Object.entries(s.totals || {}).reduce((a, [k, v]) => a + ((k === 'cash') === (m === 'cash') ? Number(v?.total || 0) : 0), 0);

  function zPdf(d: Summary) {
    const r = (a: string, b: string, strong = false) => `<tr${strong ? ' class="b"' : ''}><td>${escHtml(a)}</td><td class="r">${escHtml(b)}</td></tr>`;
    printPdf(`Z report ${fileBase}`, `<h1>${escHtml(shop)}</h1><h2>Sales report (Z) · ${escHtml(rangeLabel(range))}</h2>
      <table>${r('Paid orders', String(d.totals.orders))}${r('Gross', money(d.totals.gross))}${r('Discounts', '- ' + money(d.totals.discount))}${r('Tax', money(d.totals.tax))}${r('Net sales', money(d.totals.net), true)}</table>
      <h3>By payment method</h3><table>${d.by_method.map((m) => r(`${METHOD_LABEL[m.method] || m.method} (${m.count})`, money(m.total))).join('') || r('None', '')}</table>
      <h3>By order type</h3><table>${d.by_type.map((t) => r(`${TYPE_LABEL[t.type] || t.type} (${t.orders})`, money(t.total))).join('') || r('None', '')}</table>
      <h3>Other</h3><table>${r('Cancelled orders', `${d.voids.count} · ${money(d.voids.amount)}`)}${r('Still unpaid', `${d.open.count} · ${money(d.open.amount)}`)}</table>
      <h3>Items sold</h3><table>${d.by_item.map((i) => r(`${i.qty} × ${i.name}`, money(i.amount))).join('') || r('None', '')}</table>
      <p class="s">Generated ${escHtml(fmtDateTime(new Date().toISOString()))}</p>`);
  }

  function zCsv(d: Summary) {
    const rows = [
      { section: 'Totals', name: 'Paid orders', count: d.totals.orders, amount: '' },
      { section: 'Totals', name: 'Gross', count: '', amount: d.totals.gross },
      { section: 'Totals', name: 'Discounts', count: '', amount: d.totals.discount },
      { section: 'Totals', name: 'Tax', count: '', amount: d.totals.tax },
      { section: 'Totals', name: 'Net sales', count: '', amount: d.totals.net },
      { section: 'Totals', name: 'Cancelled', count: d.voids.count, amount: d.voids.amount },
      { section: 'Totals', name: 'Unpaid', count: d.open.count, amount: d.open.amount },
      ...d.by_method.map((m) => ({ section: 'Payment method', name: METHOD_LABEL[m.method] || m.method, count: m.count, amount: m.total })),
      ...d.by_type.map((t) => ({ section: 'Order type', name: TYPE_LABEL[t.type] || t.type, count: t.orders, amount: t.total })),
      ...d.by_cashier.map((c) => ({ section: 'Cashier', name: c.name, count: c.orders, amount: c.total })),
      ...d.by_item.map((i) => ({ section: 'Item', name: i.name, count: i.qty, amount: i.amount })),
    ];
    shareCsv(`z-report-${fileBase}.csv`, toCsv(rows, ['section', 'name', 'count', 'amount']));
  }

  function shiftsCsv(rows: ShiftRow[]) {
    shareCsv(`shifts-${fileBase}.csv`, toCsv(rows.map((s) => ({
      cashier: s.user_name, terminal: s.device_prefix || '', opened: s.opened_at, closed: s.closed_at || 'open',
      cash: shiftMethod(s, 'cash'), easypaisa: shiftMethod(s, 'easypaisa'),
      expected_cash: s.expected_cash ?? '', counted_cash: s.counted_cash ?? '',
      difference: s.counted_cash != null && s.expected_cash != null ? s.counted_cash - s.expected_cash : '',
    }))));
  }

  function shiftsPdf(rows: ShiftRow[]) {
    printPdf(`Shift reports ${fileBase}`, `<h1>${escHtml(shop)}</h1><h2>Shift reports · ${escHtml(rangeLabel(range))}</h2>
      ${rows.map((s) => {
        const diff = s.counted_cash != null && s.expected_cash != null ? s.counted_cash - s.expected_cash : null;
        const r = (a: string, b: string) => `<tr><td>${escHtml(a)}</td><td class="r">${escHtml(b)}</td></tr>`;
        return `<h3>${escHtml(s.user_name)}${s.device_prefix ? ` · ${escHtml(s.device_prefix)}` : ''}</h3><table>
          ${r('Opened', fmtDateTime(s.opened_at))}${r('Closed', s.closed_at ? fmtDateTime(s.closed_at) : 'still open')}
          ${r('Cash sales', money(shiftMethod(s, 'cash')))}${r('Easypaisa sales', money(shiftMethod(s, 'easypaisa')))}
          ${r('Expected cash', s.expected_cash != null ? money(s.expected_cash) : '—')}${r('Counted cash', s.counted_cash != null ? money(s.counted_cash) : '—')}
          ${r('Difference', diff != null ? money(diff) : '—')}</table>`;
      }).join('') || '<p>No shifts in this period.</p>'}
      <p class="s">Generated ${escHtml(fmtDateTime(new Date().toISOString()))}</p>`);
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200 p-1">
        {([['z', 'Sales (Z) report'], ['shifts', 'Shift reports']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cls('min-h-11 rounded-lg text-sm font-bold', tab === k ? 'bg-white shadow' : 'text-slate-600')}>{l}</button>
        ))}
      </div>
      <Card>
        <CardTitle right={<span className="text-sm font-semibold text-slate-700">{rangeLabel(range)}</span>}>Period</CardTitle>
        <RangePicker value={range} onChange={setRange} />
      </Card>

      {tab === 'z' && (
        <>
          <ErrorNote text={z.error} />
          {!z.data ? <Skeleton h="h-64" /> : (
            <div className={cls('space-y-3', z.loading && 'opacity-60')}>
              <ExportBar onPdf={() => zPdf(z.data!)} onCsv={() => zCsv(z.data!)} />
              <Card>
                <div className="text-sm font-semibold text-slate-500">Net sales</div>
                <div className="text-3xl font-black">{money(z.data.totals.net)}</div>
                <dl className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
                  <Line a="Paid orders" b={String(z.data.totals.orders)} />
                  <Line a="Gross" b={money(z.data.totals.gross)} />
                  <Line a="Discounts" b={`- ${money(z.data.totals.discount)}`} />
                  {z.data.totals.tax > 0 && <Line a="Tax" b={money(z.data.totals.tax)} />}
                  <Line a="Cancelled" b={`${z.data.voids.count} · ${money(z.data.voids.amount)}`} />
                  <Line a="Still unpaid" b={`${z.data.open.count} · ${money(z.data.open.amount)}`} />
                </dl>
              </Card>
              <ListCard title="By payment method" rows={z.data.by_method.map((m) => [`${METHOD_LABEL[m.method] || m.method}`, `${m.count} payments`, money(m.total)])} />
              <ListCard title="By order type" rows={z.data.by_type.map((t) => [TYPE_LABEL[t.type] || t.type, `${t.orders} orders`, money(t.total)])} />
              <ListCard title="By cashier" rows={z.data.by_cashier.map((c) => [c.name, `${c.orders} orders`, money(c.total)])} />
              <ListCard title="Items sold" rows={z.data.by_item.map((i) => [i.name, `${i.qty} sold`, money(i.amount)])} />
            </div>
          )}
        </>
      )}

      {tab === 'shifts' && (
        <>
          <ErrorNote text={sh.error} />
          {!sh.data ? <Skeleton h="h-40" /> : (
            <div className={cls('space-y-3', sh.loading && 'opacity-60')}>
              {sh.data.rows.length > 0 && <ExportBar onPdf={() => shiftsPdf(sh.data!.rows)} onCsv={() => shiftsCsv(sh.data!.rows)} />}
              {sh.data.rows.length === 0 ? <Card><p className="py-6 text-center text-slate-500">No shifts in this period.</p></Card> : sh.data.rows.map((s) => {
                const diff = s.counted_cash != null && s.expected_cash != null ? s.counted_cash - s.expected_cash : null;
                return (
                  <Card key={s.id} className="p-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-bold">{s.user_name}{s.device_prefix && <span className="font-normal text-slate-500"> · {s.device_prefix}</span>}</div>
                        <div className="text-xs text-slate-500">{fmtDateTime(s.opened_at)} → {s.closed_at ? fmtDateTime(s.closed_at) : <b className="text-amber-700">still open</b>}</div>
                      </div>
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                      <div><dt className="text-xs text-slate-500">Cash</dt><dd className="font-bold">{money(shiftMethod(s, 'cash'))}</dd></div>
                      <div><dt className="text-xs text-slate-500">Easypaisa</dt><dd className="font-bold">{money(shiftMethod(s, 'easypaisa'))}</dd></div>
                      <div><dt className="text-xs text-slate-500">Expected cash</dt><dd>{s.expected_cash != null ? money(s.expected_cash) : '—'}</dd></div>
                      <div><dt className="text-xs text-slate-500">Counted cash</dt><dd>{s.counted_cash != null ? money(s.counted_cash) : '—'}</dd></div>
                    </dl>
                    {diff != null && <div className={cls('mt-2 rounded-lg px-2 py-1 text-sm font-bold', diff === 0 ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700')}>
                      {diff === 0 ? 'Cash matches' : `Difference ${money(diff)}`}</div>}
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ExportBar({ onPdf, onCsv }: { onPdf: () => void; onCsv: () => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <button className={btnSecondary} onClick={onPdf}>Save / share PDF</button>
      <button className={btnSecondary} onClick={onCsv}>Share CSV</button>
    </div>
  );
}

function Line({ a, b }: { a: string; b: string }) {
  return <div className="flex justify-between gap-3"><dt className="text-slate-600">{a}</dt><dd className="text-right font-semibold">{b}</dd></div>;
}

function ListCard({ title, rows }: { title: string; rows: [string, string, string][] }) {
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      {rows.length === 0 ? <p className="text-sm text-slate-500">Nothing in this period.</p> : (
        <ul className="divide-y divide-slate-200">
          {rows.map(([a, b, c], i) => (
            <li key={i} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1"><div className="break-words font-semibold leading-snug">{a}</div><div className="text-xs text-slate-500">{b}</div></div>
              <div className="shrink-0 font-bold">{c}</div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
