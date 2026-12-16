import { useMemo, useState } from 'react';
import { cls } from '../../lib/util';
import { Card, ErrorNote, Skeleton, useOwnerData } from './shared';

interface Item { id: string; name: string; kind: string; active: number; track_stock: number; stock_qty: number; low_stock: number; category: string | null }
type Show = 'tracked' | 'low' | 'all';

const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function OwnerStock() {
  const { data, error, loading } = useOwnerData<{ rows: Item[] }>('/owner/stock');
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<Show>('tracked');

  const isLow = (i: Item) => !!i.track_stock && i.stock_qty <= i.low_stock;
  const all = data?.rows || [];
  const lowCount = all.filter(isLow).length;
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return all.filter((i) =>
      (show === 'all' || (show === 'tracked' ? !!i.track_stock : isLow(i))) &&
      (!s || i.name.toLowerCase().includes(s) || (i.category || '').toLowerCase().includes(s)));
  }, [all, search, show]);

  return (
    <div className="space-y-3">
      {data && (
        <div className="grid grid-cols-2 gap-3">
          <Card className="p-3"><div className="text-xs font-semibold text-slate-500">Items with stock count</div><div className="text-2xl font-black">{all.filter((i) => i.track_stock).length}</div></Card>
          <Card className={cls('p-3', lowCount > 0 && 'bg-red-50 ring-red-200')}><div className="text-xs font-semibold text-slate-500">Low stock</div><div className={cls('text-2xl font-black', lowCount > 0 && 'text-red-700')}>{lowCount}</div></Card>
        </div>
      )}
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items"
        className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-orange-500 focus:outline-none" />
      <div className="grid grid-cols-3 gap-2">
        {([['tracked', 'Counted'], ['low', `Low (${lowCount})`], ['all', 'All items']] as [Show, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setShow(k)}
            className={cls('min-h-11 rounded-full border text-sm font-semibold', show === k ? 'border-orange-600 bg-orange-600 text-white' : 'border-slate-300 bg-white text-slate-700')}>{l}</button>
        ))}
      </div>

      <ErrorNote text={error} />
      {!data ? <><Skeleton h="h-16" /><Skeleton h="h-16" /><Skeleton h="h-16" /></> : rows.length === 0 ? (
        <Card><p className="py-6 text-center text-slate-500">{show === 'low' ? 'Nothing is low on stock.' : show === 'tracked' && !search ? 'No items have a stock count yet. Try "All items".' : 'No items found.'}</p></Card>
      ) : (
        <ul className={cls('space-y-2', loading && 'opacity-60')}>
          {rows.map((i) => (
            <li key={i.id} className={cls('flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1', isLow(i) ? 'ring-red-300' : 'ring-slate-200/70')}>
              <div className="min-w-0 flex-1">
                <div className="break-words font-semibold leading-snug">{i.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                  {i.category && <span>{i.category}</span>}
                  {!i.active && <span className="rounded-full bg-slate-200 px-2 py-0.5 font-semibold text-slate-600">Hidden</span>}
                  {isLow(i) && <span className="rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700">Low stock</span>}
                </div>
              </div>
              <div className="shrink-0 text-right">
                {i.track_stock ? (
                  <>
                    <div className={cls('text-2xl font-black leading-none', isLow(i) ? 'text-red-700' : 'text-slate-900')}>{qty(i.stock_qty)}</div>
                    <div className="mt-1 text-[11px] text-slate-500">low at {qty(i.low_stock)}</div>
                  </>
                ) : <div className="text-xs text-slate-400">not counted</div>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
