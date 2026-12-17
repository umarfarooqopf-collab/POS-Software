import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db, parseJson, type DealLine, type OrderStatus } from '../lib/db';
import { useSession, canPay, isManager } from '../lib/session';
import { usePendingOrderIds, useSettings } from '../lib/hooks';
import { api } from '../lib/api';
import { syncNow, useSync } from '../lib/sync';
import { printBill, printKitchenSlip, printReceipt } from '../lib/print';
import { imageUrl } from '../lib/image';
import { STATUS_LABEL, METHOD_LABEL, TYPE_LABEL, cls, fmtDateTime, money } from '../lib/util';
import { Badge, Btn, Empty, Modal, inputCls, toast } from '../components/ui';
import { PaymentModal } from '../components/PaymentModal';

const STATUS_COLOR = { open: 'orange', paid: 'green', void: 'red' } as const;

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<OrderStatus | 'all' | 'review'>('open');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const orders = useLiveQuery(() => db.orders.orderBy('created_at').reverse().limit(500).toArray(), [], []);
  const pendingIds = usePendingOrderIds();
  const reviewCount = orders.filter((o) => o.needs_review === 1).length;
  // /orders?review=<id> (from the Sync page) opens that order.
  useEffect(() => {
    const id = params.get('review');
    if (id) { setSelected(id); setParams({}, { replace: true }); }
  }, [params]);
  const s = q.trim().toLowerCase();
  const list = orders.filter((o) => (status === 'all' || (status === 'review' ? o.needs_review === 1 : o.status === status)) &&
    (!s || [o.order_no, o.table_name, o.customer_name, o.customer_phone, o.created_by_name].some((v) => (v || '').toLowerCase().includes(s))));

  return (
    <div className="mx-auto max-w-5xl p-3">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(['open', 'paid', 'void', 'all'] as const).map((st) => (
          <Btn key={st} kind={status === st ? 'dark' : 'secondary'} onClick={() => setStatus(st)} className="capitalize">{st === 'void' ? 'Cancelled' : st}</Btn>
        ))}
        {reviewCount > 0 && <Btn kind={status === 'review' ? 'dark' : 'secondary'} onClick={() => setStatus('review')}>Needs review ({reviewCount})</Btn>}
        <input className={cls(inputCls, 'max-w-xs')} placeholder="Search order no, table, phone…" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="ml-auto text-sm text-slate-500">Last 3 days on this device. Older: Reports.</span>
      </div>
      {list.length === 0 ? <Empty>No orders.</Empty> : (
        <div className="overflow-hidden rounded-xl bg-white shadow-sm">
          {list.map((o) => (
            <button key={o.id} onClick={() => setSelected(o.id)} className="flex w-full items-center gap-3 border-b px-3 py-3 text-left last:border-0 hover:bg-slate-50">
              <div className="flex-1">
                <div className="font-bold">{o.order_no} <Badge color={STATUS_COLOR[o.status]}>{o.status}</Badge>{' '}
                  {pendingIds.has(o.id) && <><Badge color="yellow">Pending sync</Badge>{' '}</>}
                  {o.needs_review === 1 && <><Badge color="purple">Needs review</Badge>{' '}</>}
                  <span className="text-sm font-normal text-slate-500">{TYPE_LABEL[o.type]}</span></div>
                <div className="text-sm text-slate-600">{o.table_name || o.customer_name || o.customer_phone || '—'} · {o.created_by_name} · {fmtDateTime(o.created_at)}</div>
              </div>
              <div className="text-right font-black">{money(o.total)}</div>
            </button>
          ))}
        </div>
      )}
      {selected && <OrderDetail id={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function OrderDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const user = useSession()!;
  const nav = useNavigate();
  const settings = useSettings();
  const sync = useSync();
  const pendingIds = usePendingOrderIds();
  const [paying, setPaying] = useState(false);
  const order = useLiveQuery(() => db.orders.get(id), [id]);
  const items = useLiveQuery(() => db.order_items.where('order_id').equals(id).toArray(), [id], []);
  const pays = useLiveQuery(() => db.payments.where('order_id').equals(id).toArray(), [id], []);
  const tickets = useLiveQuery(() => db.tickets.where('order_id').equals(id).toArray(), [id], []);
  if (!order) return null;
  if (paying) return <PaymentModal orderId={id} onClose={() => setPaying(false)} />;
  return (
    <Modal title={`Order ${order.order_no}`} onClose={onClose} wide
      footer={<>
        {order.status === 'open' && <Btn onClick={() => nav(`/pos?order=${order.id}`)}>Open in POS</Btn>}
        {order.status === 'open' && <Btn onClick={() => printBill(order, items, settings)}>Print bill</Btn>}
        {order.status !== 'void' && <Btn onClick={() => printKitchenSlip(order, items, settings)}>Print kitchen ticket</Btn>}
        {order.status === 'paid' && <Btn kind="dark" onClick={() => printReceipt(order, items, pays, settings)}>Reprint receipt</Btn>}
        {order.status === 'open' && canPay(user.role) && <Btn kind="success" onClick={() => setPaying(true)}>Take payment</Btn>}
      </>}>
      <div className="mb-3 grid gap-1 text-sm sm:grid-cols-2">
        <div><b>Status:</b> <Badge color={STATUS_COLOR[order.status]}>{STATUS_LABEL[order.status] || order.status}</Badge> {order.void_reason && `(${order.void_reason})`}
          {pendingIds.has(order.id) && <> <Badge color="yellow">Pending sync</Badge></>}</div>
        <div><b>Type:</b> {TYPE_LABEL[order.type]} {order.table_name && `· ${order.table_name}`}</div>
        <div><b>Created:</b> {fmtDateTime(order.created_at)} by {order.created_by_name}</div>
        {order.paid_at && <div><b>Paid:</b> {fmtDateTime(order.paid_at)} by {order.paid_by_name}</div>}
        {(order.customer_name || order.customer_phone) && <div><b>Customer:</b> {order.customer_name} {order.customer_phone}</div>}
        {order.customer_address && <div><b>Address:</b> {order.customer_address}</div>}
        {tickets.length > 0 && <div><b>Kitchen:</b> {tickets.map((t) => `#${t.batch} ${t.status}`).join(', ')}</div>}
      </div>
      {order.needs_review === 1 && <ReviewPanel orderId={order.id} canResolve={isManager(user.role) && sync.online} />}
      <table className="w-full text-sm">
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className={cls('border-b', i.voided && 'text-red-500 line-through')}>
              <td className="py-1">{i.qty} × {i.name}
                {parseJson<DealLine[]>(i.deal_items, []).length > 0 && <div className="text-xs text-slate-500">{parseJson<DealLine[]>(i.deal_items, []).map((d) => `${d.qty} ${d.name}`).join(' + ')}</div>}
                {i.notes && <div className="text-xs text-orange-700">{i.notes}</div>}
              </td>
              <td className="py-1 text-right">{money(i.qty * i.unit_price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 space-y-0.5 text-right text-sm">
        <div>Subtotal {money(order.subtotal)}</div>
        {order.discount > 0 && <div>Discount −{money(order.discount)}</div>}
        {order.tax > 0 && <div>Tax {money(order.tax)}</div>}
        <div className="text-lg font-black">Total {money(order.total)}</div>
      </div>
      {pays.length > 0 && (
        <div className="mt-3 rounded-lg bg-slate-50 p-2 text-sm">
          <b>Payments</b>
          {pays.map((p) => (
            <div key={p.id} className="flex justify-between">
              <span>{METHOD_LABEL[p.method]} {p.bank_name && `(${p.bank_name})`} {p.reference && `ref ${p.reference}`} · {p.user_name}
                {p.verify_status === 'pending' && <> <Badge color="yellow">Pending verification</Badge>
                  {isManager(user.role) && sync.online && p.seq ? <button className="ml-1 text-xs text-emerald-700 underline" onClick={() => verifyPayment(p.id)}>mark verified</button> : null}</>}
                {p.verify_status === 'verified' && <> <Badge color="green">Verified{p.verified_by_name ? ` by ${p.verified_by_name}` : ''}</Badge></>}
                {p.screenshot_id && <a className="ml-2 text-sky-700 underline" href={imageUrl(p.screenshot_id)} target="_blank" rel="noreferrer">screenshot</a>}
              </span>
              <span>{money(p.amount)}</span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

async function verifyPayment(id: string) {
  try {
    await api(`/admin/payments/${id}/verify`, { method: 'POST' });
    toast('Payment marked as verified', 'success');
    syncNow();
  } catch (e: any) {
    toast(e.message, 'error');
  }
}

interface Conflict {
  id: string; kind: string; user_name: string | null; device_prefix: string | null; other_device_prefix: string | null; created_at: string;
  resolved_at: string | null; details: { changes?: { field: string; before: unknown; after: unknown }[]; items?: { name: string; change: string }[] } | null;
}
const FIELD_LABEL: Record<string, string> = {
  type: 'Order type', table_name: 'Table', customer_name: 'Customer', customer_phone: 'Phone', customer_address: 'Address', guests: 'Guests',
  notes: 'Note', discount: 'Discount', total: 'Total', status: 'Status', payment: 'Payment',
};

/** Order changed on two terminals while offline: both changes were kept; shows what differed so a manager can check it. */
function ReviewPanel({ orderId, canResolve }: { orderId: string; canResolve: boolean }) {
  const [rows, setRows] = useState<Conflict[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api<{ rows: Conflict[] }>(`/admin/orders/${orderId}/conflicts`).then((r) => setRows(r.rows)).catch((e) => setErr(e.message));
  }, [orderId]);
  async function done() {
    try {
      await api(`/admin/orders/${orderId}/reviewed`, { method: 'POST' });
      await db.orders.update(orderId, { needs_review: 0 });
      toast('Marked as reviewed', 'success');
      syncNow();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }
  const open = (rows || []).filter((r) => !r.resolved_at);
  return (
    <div className="mb-3 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm">
      <div className="mb-1 font-bold text-violet-900">Needs review: this order was changed on two terminals while offline. Both changes were kept.</div>
      {err && <p className="text-slate-600">Details need internet (and a manager login): {err}</p>}
      {open.map((c) => (
        <div key={c.id} className="mt-2 rounded bg-white p-2">
          <div className="text-xs text-slate-500">{fmtDateTime(c.created_at)} · {c.user_name} on {c.device_prefix || 'a terminal'}
            {c.other_device_prefix && ` (other change from ${c.other_device_prefix})`}</div>
          {c.details?.changes?.map((ch, k) => (
            <div key={k}>{FIELD_LABEL[ch.field] || ch.field}: <span className="text-slate-500 line-through">{String(ch.before ?? '—')}</span> → <b>{String(ch.after ?? '—')}</b></div>
          ))}
          {c.details?.items?.map((it, k) => <div key={'i' + k}>{it.name}: {it.change}</div>)}
          {!c.details?.changes?.length && !c.details?.items?.length && <div className="text-slate-500">Only kitchen/payment timing differed.</div>}
        </div>
      ))}
      {canResolve && <Btn kind="dark" className="mt-2" onClick={done}>Checked: mark as reviewed</Btn>}
    </div>
  );
}
