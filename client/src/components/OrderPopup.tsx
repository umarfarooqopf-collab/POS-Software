import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, parseJson, type DealLine } from '../lib/db';
import { voidOrder } from '../lib/orders';
import { canPay, isManager, useSession, verifyManagerPin } from '../lib/session';
import { usePendingOrderIds, useSettings } from '../lib/hooks';
import { printBill, printKitchenSlip, printReceipt } from '../lib/print';
import { TYPE_LABEL, cls, fmtDateTime, money, round2 } from '../lib/util';
import { Badge, Btn, Field, Modal, inputCls, toast } from './ui';
import { TYPE_ICON } from './icons';

/**
 * Read-only view of one order (from the Order List). Nothing here changes the sales screen
 * except "Edit order", which hands the order over to be loaded there.
 */
export function OrderPopup({ orderId, onClose, onPay, onEdit, onVoided }: {
  orderId: string;
  onClose: () => void;
  onPay: (id: string) => void;
  onEdit: (id: string) => void;
  onVoided: (id: string) => void;
}) {
  const user = useSession()!;
  const settings = useSettings();
  const [voiding, setVoiding] = useState(false);
  const pendingIds = usePendingOrderIds();
  const order = useLiveQuery(() => db.orders.get(orderId), [orderId]);
  const items = useLiveQuery(() => db.order_items.where('order_id').equals(orderId).sortBy('created_at'), [orderId], []);
  const pays = useLiveQuery(() => db.payments.where('order_id').equals(orderId).toArray(), [orderId], []);
  if (!order) return null;

  const isOpen = order.status === 'open';
  const payer = canPay(user.role);
  const paid = round2(order.paid_amount);
  const due = round2(Math.max(0, order.total - paid));
  const Icon = TYPE_ICON[order.type];
  const status =
    order.status === 'void' ? <Badge color="red">Cancelled{order.void_reason ? `: ${order.void_reason}` : ''}</Badge>
    : order.status === 'paid' ? <Badge color="green">Paid</Badge>
    : paid > 0 ? <Badge color="yellow">Part paid · {money(due)} due</Badge>
    : <Badge color="orange">Not paid</Badge>;

  if (voiding) {
    return (
      <VoidOrderModal orderNo={order.order_no} onClose={() => setVoiding(false)}
        onVoid={async (reason) => {
          await voidOrder(order.id, reason, user);
          toast(`${order.order_no} cancelled`);
          setVoiding(false);
          onVoided(order.id);
        }} />
    );
  }

  return (
    <Modal title={`Order ${order.order_no}`} onClose={onClose}
      footer={<div className="flex w-full flex-wrap justify-end gap-2">
        {isOpen && payer && <Btn kind="danger" className="mr-auto" onClick={() => setVoiding(true)}>Cancel Order</Btn>}
        <Btn onClick={onClose}>Close</Btn>
        {order.status !== 'void' && (
          <Btn onClick={() => (order.status === 'paid' ? printReceipt(order, items, pays, settings) : printBill(order, items, settings))}>Print bill</Btn>
        )}
        {order.status !== 'void' && <Btn onClick={() => printKitchenSlip(order, items, settings)}>Print kitchen ticket</Btn>}
        {isOpen && <Btn kind="dark" onClick={() => onEdit(order.id)}>Edit order</Btn>}
        {isOpen && payer && <Btn kind="success" onClick={() => onPay(order.id)}>Pay {money(due)}</Btn>}
      </div>}>
      <div className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <div className="text-slate-500">Type</div>
        <div className="flex items-center gap-1.5 font-semibold"><Icon className="h-4 w-4" />{TYPE_LABEL[order.type]}</div>
        <div className="text-slate-500">Table</div><div className="font-semibold">{order.table_name || '—'}</div>
        <div className="text-slate-500">Time</div><div className="font-semibold">{fmtDateTime(order.created_at)}</div>
        <div className="text-slate-500">Cashier</div><div className="font-semibold">{order.paid_by_name || order.created_by_name || '—'}</div>
        {(order.customer_name || order.customer_phone) && <><div className="text-slate-500">Customer</div><div className="font-semibold">{order.customer_name} {order.customer_phone}</div></>}
        <div className="text-slate-500">Payment</div><div>{status}</div>
        {pendingIds.has(order.id) && <><div className="text-slate-500">Server</div><div><Badge color="yellow">Pending sync</Badge></div></>}
        {order.needs_review === 1 && <><div className="text-slate-500">Check</div><div><Badge color="purple">Needs review (changed on two terminals)</Badge></div></>}
        {pays.some((p) => p.verify_status === 'pending') && <><div className="text-slate-500">Easypaisa</div><div><Badge color="yellow">Pending verification</Badge></div></>}
      </div>

      <div className="rounded-lg border">
        {items.length === 0 && <p className="p-3 text-center text-sm text-slate-400">No items</p>}
        {items.map((i) => {
          const deal = parseJson<DealLine[]>(i.deal_items, []);
          return (
            <div key={i.id} className={cls('flex gap-2 border-b px-3 py-2 text-sm last:border-0', i.voided && 'text-red-500 line-through')}>
              <span className="w-8 shrink-0 font-bold">{i.qty}×</span>
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{i.name}</span>
                {deal.length > 0 && <span className="block text-xs text-slate-500">{deal.map((d) => `${d.qty} ${d.name}`).join(' + ')}</span>}
                {i.notes && <span className="block text-xs text-orange-700">Note: {i.notes}</span>}
                <span className="block text-xs text-slate-500">{money(i.unit_price)} each</span>
              </span>
              <span className="font-semibold">{money(i.qty * i.unit_price)}</span>
            </div>
          );
        })}
      </div>

      <div className="mt-3 space-y-1 text-sm">
        <div className="flex justify-between"><span className="text-slate-600">Subtotal</span><span>{money(order.subtotal)}</span></div>
        <div className="flex justify-between"><span className="text-slate-600">Discount</span><span>{order.discount ? `− ${money(order.discount)}` : money(0)}</span></div>
        {order.tax > 0 && <div className="flex justify-between"><span className="text-slate-600">Tax</span><span>{money(order.tax)}</span></div>}
        <div className="flex justify-between text-xl font-black"><span>Total</span><span>{money(order.total)}</span></div>
        {paid > 0 && <div className="flex justify-between text-emerald-700"><span>Paid</span><span>{money(paid)}</span></div>}
        {isOpen && paid > 0 && <div className="flex justify-between font-bold text-orange-700"><span>Due</span><span>{money(due)}</span></div>}
      </div>
    </Modal>
  );
}

/**
 * Void with a reason. A manager (admin / super admin) is already trusted; anyone else needs a manager's PIN,
 * checked on this device so it also works offline. The approver's name is saved with the reason (audit log).
 */
export function VoidOrderModal({ orderNo, onVoid, onClose }: { orderNo: string; onVoid: (reason: string) => Promise<void> | void; onClose: () => void }) {
  const user = useSession()!;
  const needPin = !isManager(user.role);
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!reason.trim()) return toast('Enter a reason', 'error');
    setBusy(true);
    try {
      let approver = user.name;
      if (needPin) {
        const name = await verifyManagerPin(pin.trim());
        if (!name) { toast('Wrong manager PIN', 'error'); setPin(''); return; }
        approver = name;
      }
      await onVoid(`${reason.trim()} (approved by ${approver})`);
    } catch (e: any) {
      toast(e?.message || 'Could not cancel the order', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`Cancel Order ${orderNo}`} onClose={onClose}
      footer={<><Btn onClick={onClose}>Keep order</Btn><Btn kind="danger" disabled={busy || !reason.trim() || (needPin && pin.length < 4)} onClick={submit}>Cancel Order</Btn></>}>
      <p className="mb-3 text-slate-600">The order is cancelled and its table is freed. This is recorded in the audit log.</p>
      <Field label="Reason"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
      {needPin && (
        <Field label="Manager PIN" hint="A manager (Reception or Super Admin) must approve cancelling an order.">
          <input className={inputCls} type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        </Field>
      )}
    </Modal>
  );
}
