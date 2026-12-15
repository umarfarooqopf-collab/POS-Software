import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, parseJson, type Category, type DealLine, type Product, type Variants } from '../../lib/db';
import { api } from '../../lib/api';
import { syncNow } from '../../lib/sync';
import { fileToDataUrl, imageUrl, imgFallback, picture } from '../../lib/image';
import { haystack, matches, rank } from '../../lib/search';
import { MENU_ART } from '../../lib/menuArt';
import { cls, money } from '../../lib/util';
import { Badge, Btn, Empty, Field, Modal, SearchBox, inputCls, toast, useBusy, useDebounced } from '../../components/ui';

/** Admin edits go straight to the server (they need internet), then sync refreshes every terminal. */
export async function adminSave(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: any) {
  const r = await api(path, { method, body });
  syncNow();
  return r;
}

async function uploadImage(file: File): Promise<string> {
  const data = await fileToDataUrl(file, 800, 0.8);
  const r = await api<{ id: string }>('/files', { body: { data, purpose: 'menu' } });
  return r.id;
}

export function MenuAdmin() {
  const [tab, setTab] = useState<'items' | 'categories'>('items');
  return (
    <div className="mx-auto max-w-6xl p-3">
      <div className="mb-3 flex gap-2">
        <Btn kind={tab === 'items' ? 'dark' : 'secondary'} onClick={() => setTab('items')}>Items &amp; deals</Btn>
        <Btn kind={tab === 'categories' ? 'dark' : 'secondary'} onClick={() => setTab('categories')}>Categories</Btn>
        <span className="ml-auto self-center text-sm text-slate-500">Changes need internet and reach all terminals within seconds.</span>
      </div>
      {tab === 'items' ? <Items /> : <Categories />}
    </div>
  );
}

function useCats() {
  const cats = useLiveQuery(() => db.categories.toArray(), [], []);
  return cats.filter((c) => !c.deleted_at).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

/* ---------------------------------------------------------------- categories */

function Categories() {
  const cats = useCats();
  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const [edit, setEdit] = useState<Partial<Category> | null>(null);
  const [busy, run] = useBusy();
  return (
    <>
      <Btn kind="primary" className="mb-3" onClick={() => setEdit({ name: '', sort_order: (cats.length + 1) * 10, active: 1 })}>+ Add category</Btn>
      {cats.length === 0 ? <Empty>No categories.</Empty> : (
        <div className="overflow-hidden rounded-xl bg-white shadow-sm">
          {cats.map((c) => (
            <div key={c.id} className="flex items-center gap-3 border-b px-3 py-2 last:border-0">
              <img src={picture(c)} onError={imgFallback} className="h-10 w-14 rounded object-cover" alt="" loading="lazy" />
              <div className="flex-1">
                <div className="font-bold">{c.name} {!c.active && <Badge color="red">hidden</Badge>}</div>
                <div className="text-sm text-slate-500">{products.filter((p) => p.category_id === c.id && !p.deleted_at).length} items · order {c.sort_order}</div>
              </div>
              <Btn disabled={busy} onClick={() => run(() => adminSave(`/admin/categories/${c.id}`, 'PUT', { ...c, active: c.active ? 0 : 1 }))}>{c.active ? 'Disable' : 'Enable'}</Btn>
              <Btn onClick={() => setEdit(c)}>Edit</Btn>
              <Btn kind="danger" disabled={busy} onClick={() => confirm(`Delete category ${c.name}?`) && run(async () => { await adminSave(`/admin/categories/${c.id}`, 'DELETE'); toast('Deleted'); })}>Delete</Btn>
            </div>
          ))}
        </div>
      )}
      {edit && <CategoryForm initial={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function CategoryForm({ initial, onClose }: { initial: Partial<Category>; onClose: () => void }) {
  const [f, setF] = useState(initial);
  const [busy, run] = useBusy();
  const save = () => run(async () => {
    await adminSave(f.id ? `/admin/categories/${f.id}` : '/admin/categories', f.id ? 'PUT' : 'POST', f);
    toast('Saved', 'success');
    onClose();
  });
  return (
    <Modal title={f.id ? 'Edit category' : 'New category'} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy} onClick={save}>Save</Btn></>}>
      <Field label="Name"><input className={inputCls} value={f.name || ''} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
      <Field label="Sort order" hint="Lower numbers show first"><input className={inputCls} inputMode="numeric" value={f.sort_order ?? 0} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) || 0 })} /></Field>
      <ImageField value={f.image_id ?? null} url={f.image_url ?? null} onChange={(id, url) => setF({ ...f, image_id: id, image_url: url })} />
      <label className="flex items-center gap-2"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })} /> Visible on POS</label>
    </Modal>
  );
}

/* ---------------------------------------------------------------- items & deals */

function Items() {
  const cats = useCats();
  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const [cat, setCat] = useState('all');
  const [search, setSearch] = useState('');
  const q = useDebounced(search, 150);
  const [edit, setEdit] = useState<Partial<Product> | null>(null);
  const [busy, run] = useBusy();
  const catName = (id: string | null) => cats.find((c) => c.id === id)?.name || 'No category';
  const catRank = new Map(cats.map((c, i) => [c.id, i]));
  const byMenuOrder = (a: Product, b: Product) =>
    (catRank.get(a.category_id || '') ?? 999) - (catRank.get(b.category_id || '') ?? 999) || a.sort_order - b.sort_order || a.name.localeCompare(b.name);
  // Searching looks in every category (name, category, description, deal contents).
  const list = products
    .filter((p) => !p.deleted_at)
    .filter((p) => (q.trim()
      ? matches(haystack(p, catName(p.category_id)), q)
      : cat === 'all' || p.category_id === cat || (cat === 'none' && !p.category_id)))
    .sort((a, b) => (q.trim() ? rank(a, q) - rank(b, q) : 0) || byMenuOrder(a, b));

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <Btn kind="primary" onClick={() => setEdit({ kind: 'item', name: '', price: 0, active: 1, category_id: cat !== 'all' && cat !== 'none' ? cat : cats[0]?.id ?? null, sort_order: 0, track_stock: 0, low_stock: 0 })}>+ Add item</Btn>
        <Btn kind="primary" onClick={() => setEdit({ kind: 'deal', name: '', price: 0, active: 1, category_id: cat !== 'all' && cat !== 'none' ? cat : cats[0]?.id ?? null, sort_order: 0, deal_items: JSON.stringify([{ qty: 1, name: '' }]) })}>+ Add deal</Btn>
        <select className={cls(inputCls, 'w-auto')} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">All categories</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="none">No category</option>
        </select>
        <SearchBox className="w-full max-w-sm" value={search} onChange={setSearch} placeholder="Search all items and deals…"
          onEnter={() => { const first = list[0]; if (first && search === q) setEdit(first); }} />
      </div>
      {q.trim() && <p className="mb-2 text-sm text-slate-500">{list.length} result{list.length === 1 ? '' : 's'} in all categories · Enter opens the first</p>}
      {list.length === 0 ? <Empty>{q.trim() ? <>No items found. <button className="font-semibold text-sky-700" onClick={() => setSearch('')}>Clear search</button></> : 'No items here.'}</Empty> : (
        <div className="overflow-hidden rounded-xl bg-white shadow-sm">
          {list.map((p) => (
            <div key={p.id} className={cls('flex items-center gap-3 border-b px-3 py-2 last:border-0', !p.active && 'bg-slate-50')}>
              <img src={picture(p)} onError={imgFallback} className="h-12 w-16 rounded object-cover" alt="" loading="lazy" />
              <div className="min-w-0 flex-1">
                <div className="font-bold">{p.name} {p.kind === 'deal' && <Badge color="purple">deal</Badge>} {!p.active && <Badge color="red">unavailable</Badge>}
                  {p.track_stock ? <Badge color={p.stock_qty <= p.low_stock ? 'yellow' : 'slate'}>stock {p.stock_qty}</Badge> : null}</div>
                <div className="truncate text-sm text-slate-500">{catName(p.category_id)}{p.description ? ` · ${p.description}` : ''}{variantText(p)}</div>
              </div>
              <div className="w-24 text-right font-black">{money(p.price)}</div>
              <Btn disabled={busy} onClick={() => run(() => adminSave(`/admin/products/${p.id}`, 'PUT', { ...p, deal_items: parseJson(p.deal_items, []), variants: parseJson(p.variants ?? null, null), active: p.active ? 0 : 1 }))}>
                {p.active ? 'Disable' : 'Enable'}
              </Btn>
              <Btn onClick={() => setEdit(p)}>Edit</Btn>
              <Btn kind="danger" disabled={busy} onClick={() => confirm(`Delete ${p.name}?`) && run(async () => { await adminSave(`/admin/products/${p.id}`, 'DELETE'); toast('Deleted'); })}>Delete</Btn>
            </div>
          ))}
        </div>
      )}
      {edit && <ProductForm initial={edit} cats={cats} onClose={() => setEdit(null)} />}
    </>
  );
}

function variantText(p: Product) {
  const v = parseJson<Variants | null>(p.variants ?? null, null);
  return v?.options?.length ? ` · ${v.label}: ${v.options.map((o) => `${o.name} ${o.price}`).join(' / ')}` : '';
}

type VRow = { name: string; price: string };

function ProductForm({ initial, cats, onClose }: { initial: Partial<Product>; cats: Category[]; onClose: () => void }) {
  const [f, setF] = useState<Partial<Product>>(initial);
  const [lines, setLines] = useState<DealLine[]>(parseJson<DealLine[]>(initial.deal_items ?? null, []));
  const v0 = parseJson<Variants | null>(initial.variants ?? null, null);
  const [vLabel, setVLabel] = useState(v0?.label || 'Size');
  const [vRows, setVRows] = useState<VRow[]>((v0?.options || []).map((o) => ({ name: o.name, price: String(o.price) })));
  const [busy, run] = useBusy();
  const isDeal = f.kind === 'deal';
  const hasSizes = !isDeal && vRows.length > 0;
  const save = () => run(async () => {
    const options = vRows.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), price: Number(r.price) }));
    if (hasSizes) {
      if (options.length < 2) throw new Error('Add at least 2 sizes/options, or remove them all');
      if (options.some((o) => !Number.isFinite(o.price) || o.price < 0)) throw new Error('Every size/option needs a price');
    }
    const body = { ...f, deal_items: isDeal ? lines.filter((l) => l.name.trim()) : [], variants: hasSizes ? { label: vLabel.trim() || 'Size', options } : null };
    if (isDeal && !body.deal_items.length) throw new Error('A deal needs at least one included item');
    await adminSave(f.id ? `/admin/products/${f.id}` : '/admin/products', f.id ? 'PUT' : 'POST', body);
    toast('Saved', 'success');
    onClose();
  });
  return (
    <Modal title={`${f.id ? 'Edit' : 'New'} ${isDeal ? 'deal' : 'item'}`} onClose={onClose} wide
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy} onClick={save}>Save</Btn></>}>
      <div className="grid gap-x-4 md:grid-cols-2">
        <div>
          <Field label="Type">
            <div className="grid grid-cols-2 gap-2">
              <Btn kind={!isDeal ? 'dark' : 'secondary'} onClick={() => setF({ ...f, kind: 'item' })}>Single item</Btn>
              <Btn kind={isDeal ? 'dark' : 'secondary'} onClick={() => { setF({ ...f, kind: 'deal' }); if (!lines.length) setLines([{ qty: 1, name: '' }]); }}>Deal</Btn>
            </div>
          </Field>
          <Field label="Name"><input className={inputCls} value={f.name || ''} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
          {hasSizes
            ? <p className="mb-3 rounded-lg bg-orange-50 p-2 text-sm text-orange-800">Price comes from the sizes/options below (the POS asks which one).</p>
            : <Field label="Price (Rs)"><input className={inputCls} inputMode="decimal" value={f.price ?? ''} onChange={(e) => setF({ ...f, price: e.target.value as any })} /></Field>}
          {!isDeal && (
            <Field label="Sizes / options (optional)" hint="e.g. Small / Medium / Large, or a sauce choice. The cashier must pick one.">
              {vRows.length > 0 && (
                <input className={cls(inputCls, 'mb-2')} placeholder="Ask for… (e.g. Size, Sauce)" value={vLabel} onChange={(e) => setVLabel(e.target.value)} />
              )}
              {vRows.map((r, i) => (
                <div key={i} className="mb-2 flex gap-2">
                  <input className={inputCls} placeholder="e.g. Large" value={r.name} onChange={(e) => setVRows(vRows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <input className={cls(inputCls, 'w-28')} inputMode="decimal" placeholder="Price" value={r.price} onChange={(e) => setVRows(vRows.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
                  <Btn kind="ghost" onClick={() => setVRows(vRows.filter((_, j) => j !== i))}>✕</Btn>
                </div>
              ))}
              <Btn onClick={() => setVRows(vRows.length ? [...vRows, { name: '', price: '' }] : [{ name: '', price: String(f.price ?? '') }, { name: '', price: '' }])}>+ Add size / option</Btn>
            </Field>
          )}
          <Field label="Category">
            <select className={inputCls} value={f.category_id || ''} onChange={(e) => setF({ ...f, category_id: e.target.value || null })}>
              <option value="">No category</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Description (optional)" hint={isDeal ? 'Leave empty to build it from the included items' : undefined}>
            <input className={inputCls} value={f.description || ''} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
          <Field label="Sort order"><input className={inputCls} inputMode="numeric" value={f.sort_order ?? 0} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) || 0 })} /></Field>
          <label className="mb-2 flex items-center gap-2"><input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })} /> Active (shown on POS)</label>
        </div>
        <div>
          <ImageField value={f.image_id ?? null} url={f.image_url ?? null} onChange={(id, url) => setF({ ...f, image_id: id, image_url: url })} />
          {isDeal && (
            <Field label="Included items">
              {lines.map((l, i) => (
                <div key={i} className="mb-2 flex gap-2">
                  <input className={cls(inputCls, 'w-20')} inputMode="numeric" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value) || 1 } : x)))} />
                  <input className={inputCls} placeholder="e.g. Zinger Burger" value={l.name} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <Btn kind="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</Btn>
                </div>
              ))}
              <Btn onClick={() => setLines([...lines, { qty: 1, name: '' }])}>+ Add line</Btn>
            </Field>
          )}
          <div className="rounded-lg bg-slate-50 p-3">
            <label className="mb-2 flex items-center gap-2 font-semibold"><input type="checkbox" checked={!!f.track_stock} onChange={(e) => setF({ ...f, track_stock: e.target.checked ? 1 : 0 })} /> Track stock</label>
            {!!f.track_stock && (
              <div className="grid grid-cols-2 gap-2">
                {!f.id && <Field label="Starting stock"><input className={inputCls} inputMode="decimal" value={f.stock_qty ?? 0} onChange={(e) => setF({ ...f, stock_qty: Number(e.target.value) || 0 })} /></Field>}
                <Field label="Low-stock warning at"><input className={inputCls} inputMode="decimal" value={f.low_stock ?? 0} onChange={(e) => setF({ ...f, low_stock: Number(e.target.value) || 0 })} /></Field>
              </div>
            )}
            {!!f.track_stock && f.id && <p className="text-xs text-slate-500">Change quantities on the Stock page.</p>}
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function ImageField({ value, url, onChange }: { value: string | null; url: string | null; onChange: (id: string | null, url: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [gallery, setGallery] = useState(false);
  const src = value ? imageUrl(value) : url || '';
  return (
    <Field label="Photo" hint={src ? undefined : 'No photo chosen: the POS shows a generic food photo.'}>
      <div className="flex items-center gap-3">
        <img src={src || picture({})} onError={imgFallback} className={cls('h-20 w-28 rounded-lg border object-cover', !src && 'opacity-50')} alt="" />
        <div className="flex flex-col gap-1">
          <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-50">
            {busy ? 'Uploading…' : src ? 'Upload new photo (replaces)' : 'Upload photo'}
            <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setBusy(true);
              try { onChange(await uploadImage(file), url); } catch (err: any) { toast(err.message, 'error'); } finally { setBusy(false); }
            }} />
          </label>
          <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-50" onClick={() => setGallery(!gallery)}>
            {gallery ? 'Hide built-in photos' : 'Choose built-in photo'}
          </button>
          {src && <button type="button" className="text-sm text-red-600" onClick={() => onChange(null, null)}>Remove photo</button>}
        </div>
      </div>
      {gallery && (
        <div className="mt-2 grid max-h-64 grid-cols-3 gap-2 overflow-y-auto rounded-lg border p-2">
          {MENU_ART.map((a) => (
            <button type="button" key={a.url} title={a.label} onClick={() => { onChange(null, a.url); setGallery(false); }}
              className={cls('overflow-hidden rounded border-2 text-left', url === a.url && !value ? 'border-orange-500' : 'border-transparent')}>
              <img src={a.url} className="h-14 w-full object-cover" alt="" loading="lazy" />
              <div className="truncate px-1 text-[10px] text-slate-600">{a.label}</div>
            </button>
          ))}
        </div>
      )}
    </Field>
  );
}
