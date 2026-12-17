import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSearchParams } from 'react-router-dom';
import { db, parseJson, type DealLine, type OrderType, type Product, type VariantOption, type Variants } from '../lib/db';
import { emptyCart, loadCart, saveCart, sendToKitchen, totals, validateCart, voidOrder, type Cart, type CartItem } from '../lib/orders';
import { useSession, canPay } from '../lib/session';
import { useOccupiedTables, usePendingOrderIds, useSettings } from '../lib/hooks';
import { imgFallback, picture } from '../lib/image';
import { haystack, matches, rank } from '../lib/search';
import { printBill, printKitchenSlip } from '../lib/print';
import { TYPE_LABEL, cls, money, nowIso, uuid } from '../lib/util';
import { Badge, Btn, Empty, Field, Modal, SearchBox, inputCls, toast, useBusy, useDebounced } from '../components/ui';
import { PaymentModal } from '../components/PaymentModal';
import { OrderPopup, VoidOrderModal } from '../components/OrderPopup';
import { TYPE_ICON } from '../components/icons';
import { useDragScroll } from '../lib/dragScroll';

const CART_KEY = 'pos_cart';

function loadSavedCart(): Cart {
  try {
    const c = JSON.parse(localStorage.getItem(CART_KEY) || '');
    if (c && Array.isArray(c.items)) return c;
  } catch { /* none */ }
  return emptyCart();
}

export function PosPage() {
  const user = useSession()!;
  const settings = useSettings();
  const taxRate = Number(settings.tax_rate) || 0;
  const [cart, setCartState] = useState<Cart>(loadSavedCart);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<null | 'tables' | 'open' | 'void' | 'customer' | { note: string } | { pay: string; back?: boolean } | { view: string } | { variant: Product }>(null);
  const query = useDebounced(search, 150);
  const [showCart, setShowCart] = useState(false);
  const [busy, run] = useBusy();
  const [params, setParams] = useSearchParams();

  const setCart = (c: Cart) => {
    setCartState(c);
    localStorage.setItem(CART_KEY, JSON.stringify(c));
  };

  // /pos?order=<id> opens an existing order (from the Orders page).
  useEffect(() => {
    const id = params.get('order');
    if (!id) return;
    loadCart(id).then((c) => { if (c) setCart(c); });
    setParams({}, { replace: true });
  }, [params]);

  const categories = useLiveQuery(() => db.categories.toArray(), [], []);
  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const activeCats = categories.filter((c) => c.active && !c.deleted_at).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  const activeCatIds = new Set(activeCats.map((c) => c.id));
  const catRank = new Map(activeCats.map((c, i) => [c.id, i]));
  const searching = query.trim() !== '';
  // Search runs on the menu stored on this device (IndexedDB), so it works offline, over every category.
  const listFor = (q: string) => {
    const catName = new Map(activeCats.map((c) => [c.id, c.name]));
    const byMenuOrder = (a: Product, b: Product) =>
      (catRank.get(a.category_id || '') ?? 999) - (catRank.get(b.category_id || '') ?? 999) || a.sort_order - b.sort_order || a.name.localeCompare(b.name);
    const live = products.filter((p) => p.active && !p.deleted_at && (!p.category_id || activeCatIds.has(p.category_id)));
    if (q.trim()) {
      return live
        .filter((p) => matches(haystack(p, catName.get(p.category_id || '') || ''), q))
        .sort((a, b) => rank(a, q) - rank(b, q) || byMenuOrder(a, b));
    }
    return live.sort(byMenuOrder);
  };
  const visible = useMemo(() => listFor(query), [products, query, categories]);

  // The whole menu is one page: a section per category (search hides the empty ones).
  const sections = useMemo(() => {
    const by = new Map<string, Product[]>();
    for (const p of visible) {
      const k = p.category_id && activeCatIds.has(p.category_id) ? p.category_id : '';
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(p);
    }
    const out = activeCats.filter((c) => by.has(c.id)).map((c) => ({ id: c.id, name: c.name, items: by.get(c.id)! }));
    if (by.has('')) out.push({ id: 'other', name: 'Other', items: by.get('')! });
    return out;
  }, [visible, categories]);

  const menuRef = useRef<HTMLDivElement>(null);
  const pillsRef = useRef<HTMLDivElement>(null);
  const cartListRef = useRef<HTMLDivElement>(null);
  const sectionEls = useRef(new Map<string, HTMLElement>());
  useDragScroll(menuRef);
  useDragScroll(pillsRef, { horizontal: true });
  useDragScroll(cartListRef);
  const [activePill, setActivePill] = useState('all');
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const lockUntil = useRef(0);
  const [pillEdge, setPillEdge] = useState({ start: true, end: false });

  /** Highlights the pill of the section at the top of the menu while scrolling. */
  function trackActive() {
    const el = menuRef.current;
    if (!el || Date.now() < lockUntil.current) return;
    if (el.scrollTop < 4) return setActivePill('all');
    const top = el.getBoundingClientRect().top;
    let cur = sections[0]?.id ?? 'all';
    for (const sec of sections) {
      const node = sectionEls.current.get(sec.id);
      if (node && node.getBoundingClientRect().top - top <= 32) cur = sec.id;
    }
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4 && sections.length) cur = sections[sections.length - 1].id;
    setActivePill(cur);
  }
  function jumpTo(id: string) {
    const el = menuRef.current;
    if (!el) return;
    setActivePill(id);
    lockUntil.current = Date.now() + 2500; // released early by 'scrollend'
    if (id === 'all') return el.scrollTo({ top: 0, behavior: 'smooth' });
    const node = sectionEls.current.get(id);
    if (!node) { setSearch(''); setPendingJump(id); return; } // hidden by the search: clear it, then jump
    el.scrollTo({ top: node.offsetTop - 8, behavior: 'smooth' });
  }
  // When a pill-tap scroll finishes, go back to following the scroll position.
  useEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const done = () => { if (lockUntil.current) { lockUntil.current = 0; trackActive(); } };
    el.addEventListener('scrollend', done);
    return () => el.removeEventListener('scrollend', done);
  });
  useEffect(() => {
    if (pendingJump && sectionEls.current.has(pendingJump)) { jumpTo(pendingJump); setPendingJump(null); }
  }, [sections, pendingJump]);
  // A new search starts at the top of the results.
  useEffect(() => { menuRef.current?.scrollTo({ top: 0 }); if (!pendingJump) setActivePill('all'); }, [query]);
  // Keep the highlighted pill in view inside the pill bar.
  useEffect(() => {
    const bar = pillsRef.current;
    const pill = bar?.querySelector<HTMLElement>(`[data-pill="${activePill}"]`);
    if (bar && pill) bar.scrollTo({ left: pill.offsetLeft - bar.clientWidth / 2 + pill.offsetWidth / 2, behavior: 'smooth' });
  }, [activePill]);
  function trackPillEdges() {
    const b = pillsRef.current;
    if (!b) return;
    const next = { start: b.scrollLeft <= 2, end: b.scrollLeft + b.clientWidth >= b.scrollWidth - 2 };
    setPillEdge((e) => (e.start === next.start && e.end === next.end ? e : next));
  }
  useEffect(() => {
    trackPillEdges();
    window.addEventListener('resize', trackPillEdges);
    return () => window.removeEventListener('resize', trackPillEdges);
  }, [categories]);

  // Cart shows the newest first; an item added again moves back to the top. (Display order only.)
  const [touched, setTouched] = useState<Record<string, number>>({});

  const t = totals(cart, taxRate);
  const live = cart.items.filter((i) => !i.voided);
  const unsent = cart.items.filter((i) => !i.ticket_id && !i.voided);
  const isExisting = !!cart.order_id;
  const payer = canPay(user.role);

  /** Tapping an item with sizes/options asks which one first. */
  function tapProduct(p: Product) {
    if (parseJson<Variants | null>(p.variants ?? null, null)?.options?.length) setModal({ variant: p });
    else addProduct(p);
  }

  function addProduct(p: Product, opt?: VariantOption) {
    const name = opt ? `${p.name} (${opt.name})` : p.name;
    const price = opt ? opt.price : p.price;
    const items = [...cart.items];
    const same = items.find((i) => i.product_id === p.id && i.name === name && !i.ticket_id && !i.voided && !i.notes);
    const id = same ? same.id : uuid();
    if (same) same.qty += 1;
    else items.push({
      id, product_id: p.id, kind: p.kind, name, qty: 1, unit_price: price,
      deal_items: p.kind === 'deal' ? parseJson<DealLine[]>(p.deal_items, []) : null, notes: '', voided: 0, ticket_id: null, created_at: nowIso(),
    });
    setCart({ ...cart, items });
    setTouched((t) => ({ ...t, [id]: Date.now() }));
    cartListRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }
  const updateItem = (id: string, patch: Partial<CartItem>) => setCart({ ...cart, items: cart.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const removeItem = (id: string) => setCart({ ...cart, items: cart.items.filter((i) => i.id !== id) });
  const askRemove = (i: CartItem) => { if (confirm(`Remove ${i.name} from the order?`)) removeItem(i.id); };
  const cartShown = cart.items.map((i, idx) => ({ i, k: touched[i.id] ?? idx })).sort((a, b) => b.k - a.k).map((x) => x.i);

  function newOrder() {
    if (unsent.length && !confirm('Items not sent to the kitchen will be lost. Start a new order?')) return;
    setCart(emptyCart(cart.type));
    setShowCart(false);
  }

  const send = () => run(async () => {
    const err = validateCart(cart);
    if (err) throw new Error(err);
    const c = structuredClone(cart);
    const { order, ticket } = await sendToKitchen(c, user, taxRate);
    toast(ticket ? `${order.order_no} sent to kitchen` : `${order.order_no} saved`, 'success');
    setCart(emptyCart(cart.type));
    setShowCart(false);
  });

  const pay = () => run(async () => {
    const err = validateCart(cart);
    if (err) throw new Error(err);
    const c = structuredClone(cart);
    const { order, ticket } = await sendToKitchen(c, user, taxRate);
    if (ticket) toast(`${order.order_no} sent to kitchen`, 'success');
    setCart(c);
    setModal({ pay: order.id });
  });

  const bill = () => run(async () => {
    const err = validateCart(cart);
    if (err) throw new Error(err);
    const c = structuredClone(cart);
    const { order, items } = await saveCart(c, user, taxRate);
    setCart(c);
    printBill(order, items, settings);
  });

  const occupied = useOccupiedTables();

  return (
    <div className="flex h-full">
      {/* ------------------------------------------------ menu */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="z-10 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
          <div ref={pillsRef} onScroll={trackPillEdges}
            className={cls('no-scrollbar fade-x relative flex gap-2 overflow-x-auto px-3 pb-2 pt-3', pillEdge.start && 'at-start', pillEdge.end && 'at-end')}>
            <CatBtn id="all" active={activePill === 'all'} onClick={() => jumpTo('all')}>All</CatBtn>
            {activeCats.map((c) => (
              <CatBtn key={c.id} id={c.id} active={activePill === c.id} dim={searching && !sections.some((x) => x.id === c.id)} onClick={() => jumpTo(c.id)}>{c.name}</CatBtn>
            ))}
            {sections.some((x) => x.id === 'other') && <CatBtn id="other" active={activePill === 'other'} onClick={() => jumpTo('other')}>Other</CatBtn>}
          </div>
          <div className="px-3 pb-3">
            <SearchBox value={search} onChange={setSearch} placeholder="Search items, deals, categories…"
              inputClass="rounded-xl border-transparent bg-slate-100 focus:bg-white"
              onEnter={() => {
                // Enter adds the top result for exactly what is typed now (no need to wait for the debounce).
                const first = search.trim() ? listFor(search)[0] : undefined;
                if (first) { tapProduct(first); setSearch(''); }
              }} />
            {searching && <div className="mt-1 text-sm text-slate-500">{visible.length} result{visible.length === 1 ? '' : 's'} in all categories · Enter adds the first</div>}
          </div>
        </div>
        <div ref={menuRef} onScroll={trackActive} className="no-scrollbar @container relative flex-1 overflow-y-auto bg-slate-50 px-3 pb-28 pt-3 lg:pb-6">
          {products.length === 0 ? (
            <Empty>Loading menu… (first time needs internet). If it stays empty, check the sync badge.</Empty>
          ) : visible.length === 0 ? (
            <Empty>{searching ? <>No items found for “{query.trim()}”. <button className="min-h-11 font-semibold text-sky-700" onClick={() => setSearch('')}>Clear search</button></> : 'No items on the menu.'}</Empty>
          ) : sections.map((sec) => (
            <section key={sec.id} ref={(n) => { if (n) sectionEls.current.set(sec.id, n); else sectionEls.current.delete(sec.id); }} className="mb-6 scroll-mt-2">
              <h2 className="mb-3 flex items-baseline gap-2 px-1 text-xl font-extrabold text-slate-900">
                {sec.name}<span className="text-base font-semibold text-slate-500">({sec.items.length} item{sec.items.length === 1 ? '' : 's'})</span>
              </h2>
              <div className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @3xl:grid-cols-4 @6xl:grid-cols-5">
                {sec.items.map((p) => {
                  const out = !!p.track_stock && p.stock_qty <= 0;
                  const low = !!p.track_stock && !out && p.stock_qty <= p.low_stock;
                  const sized = parseJson<Variants | null>(p.variants ?? null, null);
                  return (
                    <button key={p.id} onClick={() => tapProduct(p)}
                      className={cls('group flex flex-col overflow-hidden rounded-2xl bg-white text-left shadow-[0_1px_3px_rgba(15,23,42,0.08)] ring-1 ring-slate-200/70 transition hover:shadow-md active:scale-[.98]', out && 'opacity-60')}>
                      <div className="relative">
                        <img src={picture(p)} alt="" onError={imgFallback} className="aspect-[4/3] w-full bg-orange-50 object-cover" loading="lazy" decoding="async" draggable={false} />
                        {(out || low) && <span className="absolute left-2 top-2">{out ? <Badge color="red">Out</Badge> : <Badge color="yellow">Low {p.stock_qty}</Badge>}</span>}
                      </div>
                      <div className="flex flex-1 flex-col p-3">
                        <div className="font-semibold leading-snug text-slate-900">{p.name}</div>
                        {p.description && <div className="mt-1 line-clamp-2 text-sm leading-snug text-slate-500">{p.description}</div>}
                        <div className="mt-auto pt-2 text-lg font-extrabold text-slate-900">
                          {sized?.options?.length ? <><span className="text-sm font-semibold text-slate-500">from </span>{money(p.price)}</> : money(p.price)}
                        </div>
                        <span className="mt-2 flex min-h-11 items-center justify-center rounded-xl bg-orange-600 font-bold text-white transition group-hover:bg-orange-700">+ Add</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------ mobile cart button */}
      <button onClick={() => setShowCart(true)}
        className="fixed bottom-3 left-3 right-3 z-30 flex justify-between rounded-xl bg-orange-600 px-4 py-3 font-bold text-white shadow-xl lg:hidden">
        <span>Order ({live.reduce((s, i) => s + i.qty, 0)} items)</span><span>{money(t.total)}</span>
      </button>

      {/* ------------------------------------------------ order panel */}
      <aside className={cls('flex-col bg-white lg:static lg:border-l lg:z-auto lg:flex lg:w-[400px]',
        showCart ? 'fixed inset-0 top-[74px] z-40 flex w-full' : 'hidden')}>
        <div className="flex items-center gap-2 border-b p-2">
          <button className="min-h-11 rounded-lg bg-slate-100 px-3 py-2 font-bold lg:hidden" onClick={() => setShowCart(false)}>← Menu</button>
          <div className="flex-1">
            <div className="font-bold">{cart.order_no || 'New order'}</div>
            {isExisting && <div className="text-xs text-slate-500">by {cart.created_by_name}</div>}
          </div>
          <Btn kind="ghost" onClick={() => setModal('open')}>Order List</Btn>
          <Btn kind="secondary" onClick={newOrder}>New</Btn>
        </div>

        <div className="grid grid-cols-3 gap-1 p-2">
          {(['dine_in', 'takeaway', 'delivery'] as OrderType[]).map((ty) => {
            const Icon = TYPE_ICON[ty];
            return (
              <button key={ty} onClick={() => setCart({ ...cart, type: ty })}
                className={cls('flex min-h-11 items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-bold', cart.type === ty ? 'bg-slate-900 text-white' : 'bg-slate-100')}>
                <Icon className="h-5 w-5 shrink-0" />{TYPE_LABEL[ty]}
              </button>
            );
          })}
        </div>

        <div className="space-y-2 px-2 pb-2">
          {cart.type === 'dine_in' && (
            <div className="flex gap-2">
              <button onClick={() => setModal('tables')}
                className={cls('min-h-11 flex-1 rounded-lg border-2 px-3 py-2 text-left font-bold', cart.table_id ? 'border-emerald-500 bg-emerald-50' : 'border-dashed border-orange-400 text-orange-700')}>
                {cart.table_name || 'Choose table *'}
              </button>
              <div className="w-24 shrink-0">
                <input className={cls(inputCls, 'min-h-11')} inputMode="numeric" placeholder="Guests" value={cart.guests || ''}
                  onChange={(e) => setCart({ ...cart, guests: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
              </div>
            </div>
          )}
          <button onClick={() => setModal('customer')} className="min-h-11 w-full rounded-lg bg-slate-50 px-3 py-2 text-left text-sm">
            {cart.customer_name || cart.customer_phone
              ? <><b>{cart.customer_name}</b> {cart.customer_phone} {cart.type === 'delivery' && <div className="text-xs text-slate-500">{cart.customer_address || 'No address!'}</div>}</>
              : <span className="text-slate-500">{cart.type === 'delivery' ? 'Add customer phone & address *' : '+ Customer name / phone (optional)'}</span>}
          </button>
        </div>

        <div ref={cartListRef} className="no-scrollbar min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto border-t">
          {cart.items.length === 0 && <p className="p-6 text-center text-slate-400">Tap menu items to add them</p>}
          {cartShown.map((i) => (
            <div key={i.id} className={cls('px-3 py-2', i.voided && 'bg-red-50 opacity-60')}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 pt-1">
                  <div className={cls('font-semibold leading-tight', i.voided && 'line-through')}>{i.name}</div>
                  {i.deal_items && <div className="text-sm text-slate-500">{i.deal_items.map((d) => `${d.qty} ${d.name}`).join(' + ')}</div>}
                  {i.notes && <div className="text-sm font-semibold text-orange-700">Note: {i.notes}</div>}
                  <div className="text-sm text-slate-500">{money(i.unit_price)} each {i.ticket_id && <Badge color="blue">sent</Badge>} {i.voided ? <Badge color="red">void</Badge> : null}</div>
                </div>
                {!i.ticket_id ? (
                  <QtyEditor qty={i.qty} name={i.name}
                    onMinus={() => (i.qty > 1 ? updateItem(i.id, { qty: i.qty - 1 }) : askRemove(i))}
                    onPlus={() => updateItem(i.id, { qty: i.qty + 1 })}
                    onSet={(q) => updateItem(i.id, { qty: q })}
                    onZero={() => askRemove(i)} />
                ) : <span className="flex min-h-11 items-center px-2 font-bold">×{i.qty}</span>}
                <div className="flex min-h-11 w-20 items-center justify-end font-bold">{money(i.qty * i.unit_price, false)}</div>
              </div>
              <div className="flex gap-1 text-sm">
                {!i.ticket_id && <button className="min-h-11 px-1 font-semibold text-sky-700" onClick={() => setModal({ note: i.id })}>{i.notes ? 'Edit note' : '+ Note'}</button>}
                {!i.ticket_id && <button className="min-h-11 px-2 font-semibold text-red-600" onClick={() => removeItem(i.id)}>Remove</button>}
                {i.ticket_id && !i.voided && payer && (
                  <button className="min-h-11 px-1 font-semibold text-red-600" onClick={() => confirm(`Cancel ${i.name}? The kitchen already has it.`) && updateItem(i.id, { voided: 1 })}>Cancel item</button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="border-t bg-slate-50 px-3 py-2">
          <Row label="Subtotal" value={money(t.subtotal)} />
          {(t.discount > 0 || payer) && (
            payer
              ? <DiscountEditor mode={cart.discount_mode} value={cart.discount_value} subtotal={t.subtotal} discount={t.discount}
                  onSave={(mode, value) => setCart({ ...cart, discount_mode: mode, discount_value: value })} />
              : <Row label="Discount" value={`- ${money(t.discount)}`} />
          )}
          {t.tax > 0 && <Row label={`Tax (${taxRate}%)`} value={money(t.tax)} />}
          <div className="mt-1 flex justify-between text-xl font-black"><span>Total</span><span>{money(t.total)}</span></div>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t p-3">
          <Btn kind="primary" className="col-span-2 py-3 text-lg" disabled={busy || (!unsent.length && !isExisting) || !live.length} onClick={send}>
            {unsent.length ? `Send to kitchen (${unsent.reduce((s, i) => s + i.qty, 0)})` : 'Save order'}
          </Btn>
          {payer && <Btn kind="success" className="col-span-2 py-3 text-lg" disabled={busy || !live.length} onClick={pay}>Pay {money(t.total)}</Btn>}
          <Btn disabled={busy || !live.length} onClick={bill}>Print bill</Btn>
          {/* Prints what is on screen; does not save, send to the kitchen or change the order. */}
          <Btn disabled={!live.length} onClick={() => printKitchenSlip({ ...cart, created_by_name: cart.created_by_name || user.name }, live, settings)}>Print kitchen ticket</Btn>
          {payer && isExisting ? <Btn kind="danger" className="col-span-2" onClick={() => setModal('void')}>Cancel Order</Btn> : null}
        </div>
      </aside>

      {/* ------------------------------------------------ modals */}
      {modal && typeof modal === 'object' && 'variant' in modal && (
        <VariantPicker product={modal.variant} onClose={() => setModal(null)} onPick={(opt) => { addProduct(modal.variant, opt); setModal(null); }} />
      )}
      {modal === 'tables' && (
        <TablePicker current={cart.table_id} occupied={occupied} onClose={() => setModal(null)}
          onPick={(id, name) => { setCart({ ...cart, table_id: id, table_name: name }); setModal(null); }}
          onOpenOrder={async (orderId) => {
            if (unsent.length && !confirm('Leave the items not yet sent and open this table\'s order?')) return;
            const c = await loadCart(orderId);
            if (c) setCart(c);
            setModal(null);
          }} />
      )}
      {modal === 'open' && <OrderList onClose={() => setModal(null)} onView={(id) => setModal({ view: id })} />}
      {modal && typeof modal === 'object' && 'view' in modal && (
        <OrderPopup orderId={modal.view}
          onClose={() => setModal('open')}
          onPay={(id) => setModal({ pay: id, back: true })}
          onEdit={async (id) => {
            // Only "Edit order" loads an order into the sales screen.
            if (cart.order_id !== id && unsent.length && !confirm('Items not sent to the kitchen will be lost. Edit this order instead?')) return;
            const c = await loadCart(id);
            if (c) setCart(c);
            setModal(null);
            setShowCart(true);
          }}
          onVoided={(id) => { if (cart.order_id === id) setCart(emptyCart(cart.type)); setModal('open'); }} />
      )}
      {modal === 'customer' && <CustomerModal cart={cart} onClose={() => setModal(null)} onSave={(p) => { setCart({ ...cart, ...p }); setModal(null); }} />}
      {modal && typeof modal === 'object' && 'note' in modal && (
        <NoteModal initial={cart.items.find((i) => i.id === modal.note)?.notes || ''} onClose={() => setModal(null)}
          onSave={(n) => { updateItem(modal.note, { notes: n }); setModal(null); }} />
      )}
      {modal === 'void' && <VoidOrderModal orderNo={cart.order_no || ''} onClose={() => setModal(null)} onVoid={async (reason) => {
        await voidOrder(cart.order_id!, reason, user);
        toast(`${cart.order_no} cancelled`);
        setCart(emptyCart(cart.type));
        setModal(null);
      }} />}
      {modal && typeof modal === 'object' && 'pay' in modal && (
        <PaymentModal orderId={modal.pay}
          // From the Order List: go back to that order's popup; otherwise back to the sales screen.
          onClose={() => setModal(modal.back ? { view: modal.pay } : null)}
          onPaid={(o) => { if (!modal.back || cart.order_id === o.id) { setCart(emptyCart(cart.type)); setShowCart(false); } }} />
      )}
    </div>
  );
}

function VariantPicker({ product, onPick, onClose }: { product: Product; onPick: (o: VariantOption) => void; onClose: () => void }) {
  const v = parseJson<Variants | null>(product.variants ?? null, null);
  const options = v?.options || [];
  return (
    <Modal title={`${product.name}: choose ${(v?.label || 'size').toLowerCase()}`} onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        {options.map((o, i) => (
          <button key={o.name} autoFocus={i === 0} onClick={() => onPick(o)}
            className="rounded-xl border-2 border-orange-200 bg-orange-50 p-4 text-center hover:border-orange-500 focus:border-orange-500 focus:outline-none active:scale-[.98]">
            <div className="text-lg font-black">{o.name}</div>
            <div className="font-bold text-orange-700">{money(o.price)}</div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function CatBtn({ id, active, dim, onClick, children }: { id: string; active: boolean; dim?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button data-pill={id} onClick={onClick}
      className={cls('min-h-11 shrink-0 whitespace-nowrap rounded-full px-5 py-2 text-[15px] font-bold transition-colors',
        active ? 'bg-orange-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200', dim && !active && 'opacity-50')}>
      {children}
    </button>
  );
}
function QtyBtn({ onClick, children, label }: { onClick: () => void; children: React.ReactNode; label: string }) {
  return <button onClick={onClick} aria-label={label} className="h-11 w-11 shrink-0 rounded-xl bg-slate-100 text-xl font-bold active:bg-orange-100">{children}</button>;
}
/** − [qty] +, where the number can be tapped and typed. 0 asks to remove the item. */
function QtyEditor({ qty, name, onMinus, onPlus, onSet, onZero }: {
  qty: number; name: string; onMinus: () => void; onPlus: () => void; onSet: (q: number) => void; onZero: () => void;
}) {
  const [text, setText] = useState<string | null>(null);
  function commit() {
    if (text === null) return;
    const n = parseInt(text, 10);
    setText(null);
    if (text.trim() === '' || Number.isNaN(n) || n === qty) return;
    if (n === 0) return onZero();
    if (n > 999) { toast('Quantity can be at most 999', 'error'); return; }
    onSet(n);
  }
  return (
    <div className="flex items-center gap-1">
      <QtyBtn label={`One less ${name}`} onClick={onMinus}>−</QtyBtn>
      <input aria-label={`Quantity of ${name}`} inputMode="numeric" enterKeyHint="done"
        className="h-11 w-12 rounded-lg border border-transparent bg-transparent text-center text-base font-bold hover:border-slate-200 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-200"
        value={text ?? String(qty)}
        onFocus={(e) => { setText(String(qty)); e.currentTarget.select(); }}
        onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 4))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { setText(null); requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); }
        }} />
      <QtyBtn label={`One more ${name}`} onClick={onPlus}>+</QtyBtn>
    </div>
  );
}
/** Discount row: Rs / % switch and an amount you tap to type. Cannot go below 0 or above the subtotal. */
function DiscountEditor({ mode, value, subtotal, discount, onSave }: {
  mode: 'amount' | 'percent'; value: number; subtotal: number; discount: number; onSave: (m: 'amount' | 'percent', v: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const check = (m: 'amount' | 'percent', n: number) =>
    n < 0 ? 'Discount cannot be negative'
      : m === 'percent' ? (n > 100 ? 'Discount cannot be more than 100%' : '')
        : n > subtotal ? `Discount cannot be more than the subtotal (${money(subtotal)})` : '';
  function commit() {
    if (text === null) return;
    const n = text.trim() === '' ? 0 : Number(text);
    const e = Number.isFinite(n) ? check(mode, n) : 'Enter a number';
    setText(null);
    setErr('');
    if (e) { toast(e, 'error'); return; }
    if (n !== value) onSave(mode, Math.round(n * 100) / 100);
  }
  function switchMode(m: 'amount' | 'percent') {
    if (m === mode) return;
    // Switching Rs <-> % starts a fresh value: the box opens for typing.
    onSave(m, 0);
    setText('');
    setErr('');
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
  }
  const live = text !== null ? check(mode, Number(text) || 0) : '';
  return (
    <div className="py-0.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-slate-600">
          Discount
          <span className="inline-flex rounded-lg bg-slate-200/70 p-0.5 text-sm font-bold">
            {(['amount', 'percent'] as const).map((m) => (
              <button key={m} onMouseDown={(e) => e.preventDefault()} onClick={() => switchMode(m)}
                className={cls('min-h-11 min-w-11 rounded-md px-2', mode === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}>
                {m === 'amount' ? 'Rs' : '%'}
              </button>
            ))}
          </span>
        </span>
        <span className="flex items-center gap-1">
          <span className="font-semibold">-</span>
          <input ref={inputRef} aria-label="Discount" inputMode="decimal" enterKeyHint="done" placeholder="0"
            className={cls('h-11 w-24 rounded-lg border border-dashed border-slate-300 bg-white px-2 text-right text-base font-semibold focus:border-solid focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200',
              live && 'border-red-500 focus:border-red-500 focus:ring-red-200')}
            value={text ?? (value ? String(value) : '')}
            onFocus={(e) => { setText(value ? String(value) : ''); e.currentTarget.select(); }}
            onChange={(e) => {
              const v = e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
              setText(v);
              setErr(check(mode, Number(v) || 0));
            }}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') { setText(null); setErr(''); requestAnimationFrame(() => inputRef.current?.blur()); }
            }} />
          <span className="w-5 text-sm font-semibold text-slate-500">{mode === 'percent' ? '%' : ''}</span>
        </span>
      </div>
      {err && text !== null
        ? <div className="text-right text-sm font-semibold text-red-600">{err}</div>
        : mode === 'percent' && discount > 0 && <div className="text-right text-sm text-slate-500">= {money(discount)} off</div>}
    </div>
  );
}
function Row({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return <div className="flex justify-between py-0.5"><span className="text-slate-600">{label}</span><span className="font-semibold">{value}</span></div>;
}

function TablePicker({ current, occupied, onPick, onOpenOrder, onClose }: {
  current: string | null; occupied: Map<string, { id: string; order_no: string; total: number }>;
  onPick: (id: string, name: string) => void; onOpenOrder: (orderId: string) => void; onClose: () => void;
}) {
  const tables = useLiveQuery(() => db.dining_tables.toArray(), [], []);
  const list = tables.filter((t) => t.active && !t.deleted_at).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const areas = [...new Set(list.map((t) => t.area || ''))];
  return (
    <Modal title="Choose table" onClose={onClose} wide>
      <div className="mb-3 flex gap-3 text-sm"><Badge color="green">Free</Badge><Badge color="red">Occupied: tap to open its order</Badge></div>
      {list.length === 0 && <Empty>No tables yet. An admin can add them under Tables.</Empty>}
      {areas.map((area) => (
        <div key={area} className="mb-4">
          {area && <h3 className="mb-2 font-bold text-slate-600">{area}</h3>}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {list.filter((t) => (t.area || '') === area).map((t) => {
              const occ = occupied.get(t.id);
              return (
                <button key={t.id} onClick={() => (occ ? onOpenOrder(occ.id) : onPick(t.id, t.name))}
                  className={cls('rounded-xl border-2 p-3 text-center', occ ? 'border-red-400 bg-red-50' : 'border-emerald-400 bg-emerald-50', current === t.id && 'ring-4 ring-orange-300')}>
                  <div className="text-lg font-black">{t.name}</div>
                  <div className="text-xs">{occ ? `${occ.order_no} · ${money(occ.total)}` : `${t.seats} seats · free`}</div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </Modal>
  );
}

function OrderList({ onView, onClose }: { onView: (id: string) => void; onClose: () => void }) {
  const pendingIds = usePendingOrderIds();
  const orders = useLiveQuery(() => db.orders.where('status').equals('open').reverse().sortBy('created_at'), [], []);
  const tickets = useLiveQuery(() => db.tickets.where('status').anyOf('new', 'preparing', 'ready').toArray(), [], []);
  const stat = (id: string) => {
    const ts = tickets.filter((t) => t.order_id === id);
    if (ts.some((t) => t.status === 'ready')) return <Badge color="green">Ready</Badge>;
    if (ts.some((t) => t.status === 'preparing')) return <Badge color="yellow">Preparing</Badge>;
    if (ts.some((t) => t.status === 'new')) return <Badge color="orange">In kitchen</Badge>;
    return null;
  };
  return (
    <Modal title={`Order List (${orders.length})`} onClose={onClose} wide>
      {orders.length === 0 && <Empty>The Order List is empty: no unpaid orders.</Empty>}
      <div className="divide-y">
        {orders.map((o) => (
          <button key={o.id} onClick={() => onView(o.id)} className="flex w-full items-center gap-3 px-2 py-3 text-left hover:bg-slate-50">
            <div className="flex-1">
              <div className="font-bold">{o.order_no} <span className="font-normal text-slate-500">· {TYPE_LABEL[o.type]}</span> {stat(o.id)}
                {pendingIds.has(o.id) && <> <Badge color="yellow">Pending sync</Badge></>}</div>
              <div className="text-sm text-slate-600">{o.table_name || o.customer_name || o.customer_phone || '—'} · by {o.created_by_name} · {new Date(o.created_at).toLocaleTimeString()}</div>
            </div>
            <div className="text-right">
              <div className="font-black">{money(o.total)}</div>
              {o.paid_amount > 0 && <div className="text-xs text-emerald-700">paid {money(o.paid_amount)}</div>}
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function CustomerModal({ cart, onSave, onClose }: { cart: Cart; onSave: (p: Partial<Cart>) => void; onClose: () => void }) {
  const [name, setName] = useState(cart.customer_name);
  const [phone, setPhone] = useState(cart.customer_phone);
  const [address, setAddress] = useState(cart.customer_address);
  const [notes, setNotes] = useState(cart.notes);
  // Phone lookup: fill name/address from this customer's last order on this device.
  async function lookup() {
    const p = phone.trim();
    if (p.length < 7) return;
    const prev = (await db.orders.where('customer_phone').equals(p).reverse().sortBy('created_at'))[0];
    if (prev) {
      if (!name) setName(prev.customer_name || '');
      if (!address) setAddress(prev.customer_address || '');
      toast('Found previous customer');
    }
  }
  return (
    <Modal title="Customer" onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" onClick={() => onSave({ customer_name: name, customer_phone: phone, customer_address: address, notes })}>Save</Btn></>}>
      <Field label="Phone"><input className={inputCls} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={lookup} autoFocus /></Field>
      <Field label="Name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {cart.type === 'delivery' && <Field label="Delivery address"><textarea className={inputCls} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} /></Field>}
      <Field label="Order note (for the kitchen)"><input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  );
}

function NoteModal({ initial, onSave, onClose }: { initial: string; onSave: (n: string) => void; onClose: () => void }) {
  const [n, setN] = useState(initial);
  const quick = ['No onion', 'Extra spicy', 'Less spicy', 'No mayo', 'Extra cheese', 'Well done', 'Pack separately'];
  return (
    <Modal title="Item note" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" onClick={() => onSave(n)}>Save</Btn></>}>
      <input className={inputCls} value={n} onChange={(e) => setN(e.target.value)} autoFocus placeholder="e.g. no onion" />
      <div className="mt-3 flex flex-wrap gap-2">
        {quick.map((q) => <button key={q} className="rounded-full bg-slate-100 px-3 py-1 text-sm" onClick={() => setN(n ? `${n}, ${q}` : q)}>{q}</button>)}
      </div>
    </Modal>
  );
}
