import { useEffect, useState } from 'react';
import { TYPE_LABEL, cls, fmtDateTime, money } from '../../lib/util';
import {
  Card, ErrorNote, MethodBadge, RangePicker, Sheet, Skeleton, StatusBadge, btnPrimary, btnSecondary,
  ownerGet, presetRange, rangeLabel, rangeQs, useOwner, useOwnerData, type Range,
} from './shared';

interface Row {
  id: string; order_no: string; type: string; table_name: string | null; customer_name: string | null;
  total: number; paid_amount: number; status: string; created_by_name: string | null; paid_by_name: string | null;
  created_at: string; paid_at: string | null; methods: string[];
}
interface Filters { range: Range; method: '' | 'cash' | 'easypaisa'; status: '' | 'paid' | 'open' | 'void'; q: string }

let saved: Filters | null = null;
const defaults = (): Filters => ({ range: presetRange('today'), method: '', status: '', q: '' });

export function OwnerOrders() {
  const ctx = useOwner();
  const [f, setFState] = useState<Filters>(() => saved || defaults());
  const setF = (v: Filters) => { saved = v; setFState(v); };
  const [search, setSearch] = useState(f.q);
  const [sheet, setSheet] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [extra, setExtra] = useState<Row[]>([]);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Search as you type (short pause).
  useEffect(() => {
    const t = setTimeout(() => search !== f.q && setF({ ...f, q: search }), 350);
    return () => clearTimeout(t);
  }, [search]);

  const qs = `${rangeQs(f.range)}${f.method ? `&method=${f.method}` : ''}${f.status ? `&status=${f.status}` : ''}${f.q ? `&q=${encodeURIComponent(f.q)}` : ''}`;
  const page = useOwnerData<{ rows: Row[]; more: boolean }>(`/owner/orders?${qs}`);
  useEffect(() => { setExtra([]); setMore(!!page.data?.more); }, [page.data]);
  const rows = [...(page.data?.rows || []), ...extra];

  async function loadMore() {
    setLoadingMore(true);
    try {
      const r = await ownerGet<{ rows: Row[]; more: boolean }>(`/owner/orders?${qs}&offset=${rows.length}`, ctx);
      setExtra((x) => [...x, ...r.rows]);
      setMore(r.more);
    } catch { /* banner/error shown by ownerGet */ } finally { setLoadingMore(false); }
  }

  const activeFilters = [f.method && (f.method === 'cash' ? 'Cash' : 'Easypaisa'), f.status && { paid: 'Paid', open: 'Unpaid', void: 'Cancelled' }[f.status]].filter(Boolean);
  const paidTotal = rows.filter((r) => r.status === 'paid').reduce((s, r) => s + r.total, 0);

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Order no, table, customer"
          className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-orange-500 focus:outline-none" />
        <button onClick={() => setSheet(true)} className={cls(btnSecondary, 'relative h-12 shrink-0 px-3')} aria-label="Filters">
          <span className="flex items-center gap-1">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M3 5h18M6 12h12M10 19h4" /></svg>
            Filter
          </span>
          {activeFilters.length > 0 && <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-orange-600 text-[11px] font-bold text-white">{activeFilters.length}</span>}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-sm text-slate-600">
        <b>{rangeLabel(f.range)}</b>
        {activeFilters.map((a) => <span key={String(a)} className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold">{a}</span>)}
        {page.data && <span className="ml-auto">{rows.length}{more ? '+' : ''} orders · {money(paidTotal)} paid</span>}
      </div>

      <ErrorNote text={page.error} />
      {!page.data ? <><Skeleton /><Skeleton /><Skeleton /></> : rows.length === 0 ? (
        <Card><p className="py-6 text-center text-slate-500">No orders for these filters.</p></Card>
      ) : (
        <ul className={cls('space-y-2', page.loading && 'opacity-60')}>
          {rows.map((o) => (
            <li key={o.id}>
              <button onClick={() => setOpenId(o.id)} className="block w-full rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-slate-200/70 active:bg-slate-50">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold">{o.order_no}</div>
                    <div className="truncate text-sm text-slate-600">{TYPE_LABEL[o.type] || o.type}{o.table_name ? ` · ${o.table_name}` : o.customer_name ? ` · ${o.customer_name}` : ''}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-lg font-black">{money(o.total)}</div>
                    <div className="text-xs text-slate-500">{fmtDateTime(o.created_at)}</div>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={o.status} />
                  {[...new Set(o.methods.map((m) => (m === 'cash' ? 'cash' : 'easypaisa')))].map((m) => <MethodBadge key={m} method={m} />)}
                  <span className="ml-auto truncate text-xs text-slate-500">by {o.created_by_name || '?'}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {more && <button className={cls(btnSecondary, 'w-full')} disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more'}</button>}

      {sheet && <FilterSheet value={f} onClose={() => setSheet(false)} onApply={(v) => { setF({ ...v, q: search }); setSheet(false); }} />}
      {openId && <OrderSheet id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)}
          className={cls('min-h-11 rounded-xl border text-sm font-semibold', value === k ? 'border-orange-600 bg-orange-50 text-orange-800' : 'border-slate-300 bg-white text-slate-700')}>
          {l}
        </button>
      ))}
    </div>
  );
}

function FilterSheet({ value, onClose, onApply }: { value: Filters; onClose: () => void; onApply: (f: Filters) => void }) {
  const [f, setF] = useState(value);
  return (
    <Sheet title="Filter orders" onClose={onClose}
      footer={<div className="grid grid-cols-2 gap-2">
        <button className={btnSecondary} onClick={() => setF({ ...defaults(), q: f.q })}>Reset</button>
        <button className={btnPrimary} onClick={() => onApply(f)}>Show orders</button>
      </div>}>
      <h3 className="mb-2 text-sm font-bold text-slate-500">Date</h3>
      <RangePicker value={f.range} onChange={(range) => setF({ ...f, range })} />
      <h3 className="mb-2 mt-4 text-sm font-bold text-slate-500">Payment method</h3>
      <Seg value={f.method} onChange={(method) => setF({ ...f, method })} options={[['', 'All'], ['cash', 'Cash'], ['easypaisa', 'Easypaisa']]} />
      <h3 className="mb-2 mt-4 text-sm font-bold text-slate-500">Status</h3>
      <Seg value={f.status} onChange={(status) => setF({ ...f, status })} options={[['', 'All'], ['paid', 'Paid'], ['open', 'Unpaid'], ['void', 'Cancelled']]} />
    </Sheet>
  );
}

interface Detail {
  order: Record<string, any>;
  items: { name: string; qty: number; unit_price: number; deal_items: string | null; notes: string | null; voided: number }[];
  payments: { method: string; reference: string | null; amount: number; received: number | null; change_amount: number | null; user_name: string | null; verify_status?: string | null; created_at: string }[];
  tickets: { batch: number; status: string; created_at: string; preparing_at: string | null; ready_at: string | null; served_at: string | null }[];
}

function OrderSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useOwnerData<Detail>(`/owner/orders/${id}`);
  const o = data?.order;
  const row = (a: string, b: React.ReactNode, strong = false) => (
    <div className={cls('flex justify-between gap-3 py-1', strong && 'text-lg font-black')}><span className="text-slate-600">{a}</span><span className="text-right">{b}</span></div>
  );
  return (
    <Sheet title={o ? `Order ${o.order_no}` : 'Order'} onClose={onClose}>
      <ErrorNote text={error} />
      {!data ? <Skeleton h="h-64" /> : (
        <div className="space-y-4 pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={o!.status} />
            {[...new Set(data.payments.map((p) => (p.method === 'cash' ? 'cash' : 'easypaisa')))].map((m) => <MethodBadge key={m} method={m} />)}
            {Number(o!.needs_review) === 1 && <span className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-bold text-purple-800">Needs review: changed on two terminals offline</span>}
            <span className="text-sm text-slate-600">{TYPE_LABEL[o!.type] || o!.type}{o!.table_name ? ` · ${o!.table_name}` : ''}{o!.guests ? ` · ${o!.guests} guests` : ''}</span>
          </div>
          {(o!.customer_name || o!.customer_phone) && <p className="text-sm">{o!.customer_name} {o!.customer_phone}</p>}

          <section>
            <h3 className="mb-1 text-sm font-bold uppercase text-slate-500">Items</h3>
            <ul className="divide-y divide-slate-200">
              {data.items.map((i, k) => {
                let deal: { qty: number; name: string }[] = [];
                try { deal = i.deal_items ? JSON.parse(i.deal_items) : []; } catch { /* ignore */ }
                return (
                  <li key={k} className={cls('flex gap-2 py-2', i.voided && 'text-slate-400 line-through')}>
                    <span className="w-7 shrink-0 font-bold">{i.qty}×</span>
                    <div className="min-w-0 flex-1">
                      <div className="break-words font-semibold">{i.name}</div>
                      {deal.length > 0 && <div className="text-xs text-slate-500">{deal.map((d) => `${d.qty} ${d.name}`).join(', ')}</div>}
                      {i.notes && <div className="text-xs text-amber-700">* {i.notes}</div>}
                    </div>
                    <span className="shrink-0 font-semibold">{money(i.qty * i.unit_price)}</span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="border-t border-slate-200 pt-2">
            {row('Subtotal', money(o!.subtotal))}
            {Number(o!.discount) > 0 && row('Discount', `- ${money(o!.discount)}`)}
            {Number(o!.tax) > 0 && row('Tax', money(o!.tax))}
            {row('Total', money(o!.total), true)}
            {o!.status !== 'paid' && row('Paid so far', money(o!.paid_amount))}
          </section>

          {data.payments.length > 0 && (
            <section>
              <h3 className="mb-1 text-sm font-bold uppercase text-slate-500">Payments</h3>
              {data.payments.map((p, k) => (
                <div key={k} className="mb-2 rounded-xl bg-slate-50 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2"><MethodBadge method={p.method === 'cash' ? 'cash' : 'easypaisa'} />{p.verify_status === 'pending' && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Pending verification</span>}<b className="ml-auto">{money(p.amount)}</b></div>
                  {p.reference && <div className="mt-1 break-all text-slate-600">Transaction ID: {p.reference}</div>}
                  {p.method === 'cash' && p.received != null && <div className="mt-1 text-slate-600">Received {money(p.received)} · change {money(p.change_amount || 0)}</div>}
                  <div className="mt-1 text-xs text-slate-500">{p.user_name || '?'} · {fmtDateTime(p.created_at)}</div>
                </div>
              ))}
            </section>
          )}

          <section>
            <h3 className="mb-1 text-sm font-bold uppercase text-slate-500">Times</h3>
            <div className="text-sm">
              {row('Ordered', <>{fmtDateTime(o!.created_at)}<div className="text-xs text-slate-500">by {o!.created_by_name || '?'}</div></>)}
              {data.tickets.map((t) => (
                <div key={t.batch}>
                  {t.ready_at && row(data.tickets.length > 1 ? `Kitchen ready (#${t.batch})` : 'Kitchen ready', fmtDateTime(t.ready_at))}
                  {t.served_at && row(data.tickets.length > 1 ? `Served (#${t.batch})` : 'Served', fmtDateTime(t.served_at))}
                </div>
              ))}
              {o!.paid_at && row('Paid', <>{fmtDateTime(o!.paid_at)}<div className="text-xs text-slate-500">by {o!.paid_by_name || '?'}</div></>)}
              {o!.status === 'void' && row('Cancel reason', o!.void_reason || '—')}
            </div>
          </section>
          {o!.notes && <p className="rounded-xl bg-amber-50 p-3 text-sm">Note: {o!.notes}</p>}
        </div>
      )}
    </Sheet>
  );
}
