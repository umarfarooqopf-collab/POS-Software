import { useMemo, useState } from 'react';
import { money } from '../../lib/util';
import { Card, CardTitle, ErrorNote, RangePicker, Skeleton, addDays, fromYmd, presetRange, rangeLabel, rangeQs, startOfDay, useOwnerData, type Range } from './shared';

interface Sales { orders: number; sales: number }
interface Cards { today: Sales; week: Sales; month: Sales }
interface Dash {
  totals: { orders: number; sales: number; average: number };
  methods: { cash: { count: number; total: number }; easypaisa: { count: number; total: number } };
  top_items: { name: string; qty: number; amount: number }[];
  points: { t: string; total: number }[];
  voids: { count: number; amount: number };
  open: { count: number; amount: number };
}

let savedRange: Range | null = null; // keeps the chosen range while switching tabs

export function OwnerDashboard() {
  const [range, setRangeState] = useState<Range>(() => savedRange || presetRange('today'));
  const setRange = (r: Range) => { savedRange = r; setRangeState(r); };

  const cardsQs = useMemo(() => {
    const now = new Date();
    const t = startOfDay(now);
    const week = addDays(t, -((t.getDay() + 6) % 7)); // weeks start on Monday
    const month = new Date(t.getFullYear(), t.getMonth(), 1);
    const iso = (d: Date) => encodeURIComponent(d.toISOString());
    return `today=${iso(t)}&week=${iso(week)}&month=${iso(month)}&to=${iso(addDays(t, 1))}`;
  }, []);
  const cards = useOwnerData<Cards>(`/owner/cards?${cardsQs}`);
  const dash = useOwnerData<Dash>(`/owner/dashboard?${rangeQs(range)}`);
  const d = dash.data;

  return (
    <div className="space-y-3">
      {/* Today / week / month */}
      {cards.data ? (
        <>
          <Card className="bg-gradient-to-br from-orange-600 to-orange-500 text-white ring-0">
            <div className="text-sm font-semibold text-orange-100">Sales today</div>
            <div className="mt-1 text-4xl font-black tracking-tight">{money(cards.data.today.sales)}</div>
            <div className="mt-1 text-sm text-orange-100">{cards.data.today.orders} paid orders</div>
          </Card>
          <div className="grid grid-cols-2 gap-3">
            <BigStat label="This week" sales={cards.data.week} />
            <BigStat label="This month" sales={cards.data.month} />
          </div>
        </>
      ) : cards.error ? <ErrorNote text={cards.error} /> : <><Skeleton h="h-32" /><div className="grid grid-cols-2 gap-3"><Skeleton /><Skeleton /></div></>}

      {/* Range picker */}
      <Card>
        <CardTitle right={<span className="text-sm font-semibold text-slate-700">{rangeLabel(range)}</span>}>Period</CardTitle>
        <RangePicker value={range} onChange={setRange} />
      </Card>

      <ErrorNote text={dash.error} />
      {!d ? <><Skeleton h="h-28" /><Skeleton h="h-48" /></> : (
        <div className={dash.loading ? 'space-y-3 opacity-60 transition-opacity' : 'space-y-3 transition-opacity'}>
          <Card>
            <div className="text-sm font-semibold text-slate-500">Total sales</div>
            <div className="text-3xl font-black text-slate-900">{money(d.totals.sales)}</div>
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-200 pt-3">
              <div><div className="text-xs font-semibold text-slate-500">Orders</div><div className="text-xl font-bold">{d.totals.orders}</div></div>
              <div><div className="text-xs font-semibold text-slate-500">Average order</div><div className="text-xl font-bold">{money(d.totals.average)}</div></div>
            </div>
            {(d.open.count > 0 || d.voids.count > 0) && (
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-3 text-sm text-slate-600">
                {d.open.count > 0 && <span>Unpaid: <b className="text-amber-700">{d.open.count} · {money(d.open.amount)}</b></span>}
                {d.voids.count > 0 && <span>Cancelled: <b className="text-red-700">{d.voids.count} · {money(d.voids.amount)}</b></span>}
              </div>
            )}
          </Card>

          <MethodSplit m={d.methods} />
          <SalesChart points={d.points} range={range} />

          <Card>
            <CardTitle>Top 5 items</CardTitle>
            {d.top_items.length === 0 ? <p className="text-sm text-slate-500">No sales in this period.</p> : (
              <ol className="space-y-2">
                {d.top_items.map((it, i) => (
                  <li key={it.name} className="flex items-center gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange-100 text-sm font-bold text-orange-700">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{it.name}</div>
                      <div className="text-xs text-slate-500">{it.qty} sold</div>
                    </div>
                    <div className="shrink-0 font-bold">{money(it.amount)}</div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function BigStat({ label, sales }: { label: string; sales: Sales }) {
  return (
    <Card className="p-3">
      <div className="text-xs font-semibold text-slate-500">{label}</div>
      <div className="mt-1 break-words text-xl font-black leading-tight">{money(sales.sales)}</div>
      <div className="text-xs text-slate-500">{sales.orders} orders</div>
    </Card>
  );
}

function MethodSplit({ m }: { m: Dash['methods'] }) {
  const total = m.cash.total + m.easypaisa.total;
  const cashPct = total ? Math.round((m.cash.total / total) * 100) : 0;
  return (
    <Card>
      <CardTitle>Cash vs Easypaisa</CardTitle>
      <div className="flex h-4 overflow-hidden rounded-full bg-slate-100">
        {total > 0 && <div className="bg-emerald-500" style={{ width: `${cashPct}%` }} />}
        {total > 0 && <div className="bg-teal-700" style={{ width: `${100 - cashPct}%` }} />}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Cash · {total ? cashPct : 0}%</div>
          <div className="text-lg font-bold">{money(m.cash.total)}</div>
          <div className="text-xs text-slate-500">{m.cash.count} payments</div>
        </div>
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500"><span className="h-2.5 w-2.5 rounded-full bg-teal-700" />Easypaisa · {total ? 100 - cashPct : 0}%</div>
          <div className="text-lg font-bold">{money(m.easypaisa.total)}</div>
          <div className="text-xs text-slate-500">{m.easypaisa.count} payments</div>
        </div>
      </div>
    </Card>
  );
}

const HOUR = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);
const DAYF = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const MONF = new Intl.DateTimeFormat(undefined, { month: 'short' });

/** Bars sized with flexbox, so the chart always fits the phone's width. Tap a bar to see its value. */
function SalesChart({ points, range }: { points: Dash['points']; range: Range }) {
  const [sel, setSel] = useState<number | null>(null);
  const buckets = useMemo(() => {
    const from = fromYmd(range.from), to = fromYmd(range.to < range.from ? range.from : range.to);
    const days = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
    type B = { label: string; tick: string; total: number };
    let list: B[] = [];
    let index: (d: Date) => number;
    if (days === 1) {
      list = Array.from({ length: 24 }, (_, h) => ({ label: `${HOUR(h)}–${HOUR((h + 1) % 24)}`, tick: h % 3 === 0 ? HOUR(h) : '', total: 0 }));
      index = (d) => d.getHours();
    } else if (days <= 31) {
      const every = Math.ceil(days / 6);
      list = Array.from({ length: days }, (_, i) => {
        const d = addDays(from, i);
        return { label: DAYF.format(d), tick: i % every === 0 ? String(d.getDate()) : '', total: 0 };
      });
      index = (d) => Math.round((startOfDay(d).getTime() - from.getTime()) / 86400000);
    } else if (days <= 180) {
      const weeks = Math.ceil(days / 7);
      const every = Math.ceil(weeks / 6);
      list = Array.from({ length: weeks }, (_, i) => {
        const d = addDays(from, i * 7);
        return { label: `Week of ${DAYF.format(d)}`, tick: i % every === 0 ? DAYF.format(d) : '', total: 0 };
      });
      index = (d) => Math.floor(Math.round((startOfDay(d).getTime() - from.getTime()) / 86400000) / 7);
    } else {
      const months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() + 1;
      const every = Math.ceil(months / 6);
      list = Array.from({ length: months }, (_, i) => {
        const d = new Date(from.getFullYear(), from.getMonth() + i, 1);
        return { label: `${MONF.format(d)} ${d.getFullYear()}`, tick: i % every === 0 ? MONF.format(d) : '', total: 0 };
      });
      index = (d) => (d.getFullYear() - from.getFullYear()) * 12 + d.getMonth() - from.getMonth();
    }
    for (const p of points) {
      const i = index(new Date(p.t));
      if (i >= 0 && i < list.length) list[i].total += p.total;
    }
    return { list, unit: days === 1 ? 'hour' : days <= 31 ? 'day' : days <= 180 ? 'week' : 'month' };
  }, [points, range]);

  const max = Math.max(1, ...buckets.list.map((b) => b.total));
  const picked = sel != null ? buckets.list[sel] : null;
  return (
    <Card>
      <CardTitle right={<span className="text-xs text-slate-500">by {buckets.unit}</span>}>Sales chart</CardTitle>
      <div className="mb-2 h-10 text-sm">
        {picked ? <><div className="font-semibold text-slate-500">{picked.label}</div><div className="font-bold">{money(picked.total)}</div></>
          : <div className="text-slate-500">Tap a bar to see the amount.</div>}
      </div>
      <div className="flex h-40 items-end gap-[2px] border-b border-slate-300" role="img" aria-label={`Sales by ${buckets.unit}`}>
        {buckets.list.map((b, i) => (
          <button key={i} onClick={() => setSel(sel === i ? null : i)} aria-label={`${b.label}: ${money(b.total)}`}
            className="flex h-full min-w-0 flex-1 items-end">
            <span className={sel === i ? 'w-full rounded-t-sm bg-orange-700' : 'w-full rounded-t-sm bg-orange-500'}
              style={{ height: b.total > 0 ? `${Math.max(2, (b.total / max) * 100)}%` : '0' }} />
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] overflow-hidden text-[10px] leading-none text-slate-500">
        {buckets.list.map((b, i) => <span key={i} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">{b.tick}</span>)}
      </div>
      <div className="mt-2 text-right text-xs text-slate-500">Highest: {money(max === 1 && !buckets.list.some((b) => b.total) ? 0 : max)}</div>
    </Card>
  );
}
