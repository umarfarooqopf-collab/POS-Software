import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Product } from '../../lib/db';
import { api } from '../../lib/api';
import { syncNow } from '../../lib/sync';
import { cls, fmtDateTime } from '../../lib/util';
import { Badge, Btn, Empty, Field, Modal, inputCls, toast, useBusy } from '../../components/ui';

export function StockAdmin() {
  const products = useLiveQuery(() => db.products.toArray(), [], []);
  const [adjust, setAdjust] = useState<Product | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [moves, setMoves] = useState<any[]>([]);
  const loadMoves = () => api<{ rows: any[] }>('/admin/stock/movements').then((r) => setMoves(r.rows)).catch(() => {});
  useEffect(() => { loadMoves(); }, []);

  const list = products.filter((p) => !p.deleted_at && (showAll || p.track_stock)).sort((a, b) => a.name.localeCompare(b.name));
  const low = products.filter((p) => !p.deleted_at && p.track_stock && p.stock_qty <= p.low_stock);

  return (
    <div className="mx-auto max-w-5xl p-3">
      {low.length > 0 && (
        <div className="mb-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3">
          <b>Low stock:</b> {low.map((p) => `${p.name} (${p.stock_qty})`).join(', ')}
        </div>
      )}
      <div className="mb-3 flex items-center gap-3">
        <label className="flex items-center gap-2"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show items without stock tracking</label>
        <span className="text-sm text-slate-500">Sales reduce stock automatically when an order is sent to the kitchen.</span>
      </div>
      {list.length === 0 ? <Empty>No items track stock yet. Turn on "Track stock" when editing an item, or tick the box above and press Adjust.</Empty> : (
        <div className="mb-6 overflow-hidden rounded-xl bg-white shadow-sm">
          {list.map((p) => (
            <div key={p.id} className="flex items-center gap-3 border-b px-3 py-2 last:border-0">
              <div className="flex-1 font-semibold">{p.name} {!p.track_stock && <Badge>not tracked</Badge>}</div>
              {p.track_stock ? (
                <span className={cls('w-28 text-right text-lg font-black', p.stock_qty <= 0 ? 'text-red-600' : p.stock_qty <= p.low_stock ? 'text-amber-600' : '')}>{p.stock_qty}</span>
              ) : null}
              <span className="w-28 text-sm text-slate-500">warn at {p.low_stock}</span>
              <Btn onClick={() => setAdjust(p)}>Adjust</Btn>
            </div>
          ))}
        </div>
      )}
      <h2 className="mb-2 text-lg font-bold">Recent stock movements</h2>
      <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left text-slate-500"><th className="p-2">When</th><th>Item</th><th>Change</th><th>Reason</th><th>Note / ref</th><th>By</th></tr></thead>
          <tbody>
            {moves.map((m) => (
              <tr key={m.id} className="border-b">
                <td className="p-2">{fmtDateTime(m.created_at)}</td><td>{m.product_name}</td>
                <td className={m.change_qty < 0 ? 'text-red-600' : 'text-emerald-700'}>{m.change_qty > 0 ? '+' : ''}{m.change_qty}</td>
                <td>{m.reason}</td><td>{m.note}</td><td>{m.user_name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {adjust && <AdjustModal p={adjust} onClose={() => { setAdjust(null); loadMoves(); }} />}
    </div>
  );
}

function AdjustModal({ p, onClose }: { p: Product; onClose: () => void }) {
  const [mode, setMode] = useState<'add' | 'remove' | 'set'>('add');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [busy, run] = useBusy();
  return (
    <Modal title={`Stock: ${p.name}`} onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy || qty === ''} onClick={() => run(async () => {
        const n = Number(qty);
        const r = await api<{ new_qty: number }>('/admin/stock/adjust', { body: { product_id: p.id, mode: mode === 'set' ? 'set' : 'add', change_qty: mode === 'remove' ? -n : n, note } });
        syncNow();
        toast(`New stock: ${r.new_qty}`, 'success');
        onClose();
      })}>Save</Btn></>}>
      <p className="mb-3">Current stock: <b>{p.track_stock ? p.stock_qty : 'not tracked (saving turns tracking on)'}</b></p>
      <div className="mb-3 grid grid-cols-3 gap-2">
        <Btn kind={mode === 'add' ? 'dark' : 'secondary'} onClick={() => setMode('add')}>+ Received</Btn>
        <Btn kind={mode === 'remove' ? 'dark' : 'secondary'} onClick={() => setMode('remove')}>− Waste</Btn>
        <Btn kind={mode === 'set' ? 'dark' : 'secondary'} onClick={() => setMode('set')}>= Count</Btn>
      </div>
      <Field label={mode === 'set' ? 'Counted quantity' : 'Quantity'}><input className={inputCls} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></Field>
      <Field label="Note (optional)"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Modal>
  );
}
