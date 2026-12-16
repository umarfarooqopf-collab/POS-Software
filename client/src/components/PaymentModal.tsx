import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Order, type PayMethod, type Shift } from '../lib/db';
import { addPayments, currentShift, openShift, type PaymentDraft } from '../lib/orders';
import { useSession } from '../lib/session';
import { useSettings } from '../lib/hooks';
import { fileToDataUrl } from '../lib/image';
import { printReceipt } from '../lib/print';
import { METHOD_LABEL, cls, money, round2 } from '../lib/util';
import { Btn, Field, Modal, inputCls, toast } from './ui';

const METHODS: PayMethod[] = ['cash', 'easypaisa', 'jazzcash', 'bank'];

export function PaymentModal({ orderId, onClose, onPaid }: { orderId: string; onClose: () => void; onPaid?: (o: Order) => void }) {
  const user = useSession()!;
  const settings = useSettings();
  const order = useLiveQuery(() => db.orders.get(orderId), [orderId]);
  const prevPaid = useLiveQuery(() => db.payments.where('order_id').equals(orderId).toArray(), [orderId], []);
  const [shift, setShift] = useState<Shift | null | undefined>(undefined);
  const [openingCash, setOpeningCash] = useState('');
  const [lines, setLines] = useState<(PaymentDraft & { key: number })[]>([]);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState('');
  const [bank, setBank] = useState('');
  const [reference, setReference] = useState('');
  const [shot, setShot] = useState<string | null>(null);
  // Set once the order is fully paid: the popup then shows "Payment successful" (nothing prints by itself).
  const [done, setDone] = useState<{ order: Order; change: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { currentShift(user.id).then((s) => setShift(s ?? null)); }, [user.id]);

  const banks = (settings.banks || '').split(',').map((b) => b.trim()).filter(Boolean);
  const total = order?.total ?? 0;
  const already = round2(prevPaid.reduce((s, p) => s + p.amount, 0));
  const added = round2(lines.reduce((s, l) => s + l.amount, 0));
  const remaining = round2(Math.max(0, total - already - added));

  // Default the amount box to what is still owed whenever it changes.
  useEffect(() => { setAmount(remaining ? String(remaining) : ''); setReceived(''); }, [remaining, method]);

  if (done) {
    const printBill = async () => {
      const items = await db.order_items.where('order_id').equals(orderId).toArray();
      const pays = await db.payments.where('order_id').equals(orderId).toArray();
      printReceipt(done.order, items, pays, settings);
    };
    return (
      <Modal title={`Payment · ${done.order.order_no}`} onClose={onClose}
        footer={<><Btn onClick={printBill}>Print bill</Btn><Btn kind="success" className="px-8" autoFocus onClick={onClose}>Done</Btn></>}>
        <div className="py-2 text-center">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-4xl text-emerald-600">✓</div>
          <div className="text-2xl font-black text-emerald-700">Payment successful</div>
          <div className="mt-1 text-slate-600">{done.order.order_no} · {money(done.order.total)} paid</div>
          <div className="mx-auto mt-4 max-w-xs rounded-xl bg-slate-900 p-4 text-white">
            <div className="text-xs uppercase tracking-wide text-slate-400">Change to return</div>
            <div className="text-4xl font-black">{money(done.change)}</div>
          </div>
        </div>
      </Modal>
    );
  }

  if (!order) return null;
  if (order.status !== 'open') {
    return (
      <Modal title="Payment" onClose={onClose}>
        <p className="text-lg">Order {order.order_no} is already <b>{order.status}</b>.</p>
      </Modal>
    );
  }

  if (shift === null) {
    return (
      <Modal title="Open your shift first" onClose={onClose}>
        <p className="mb-3 text-slate-600">Payments are counted per shift. Enter the cash in the drawer now.</p>
        <Field label="Opening cash in drawer">
          <input className={inputCls} inputMode="decimal" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} autoFocus />
        </Field>
        <Btn kind="primary" className="w-full py-3" onClick={async () => setShift(await openShift(user, Number(openingCash) || 0))}>Open shift</Btn>
      </Modal>
    );
  }
  if (shift === undefined) return null;

  const amt = round2(Number(amount) || 0);
  const rec = round2(Number(received) || 0);
  const change = method === 'cash' && rec > amt ? round2(rec - amt) : 0;

  function addLine() {
    if (amt <= 0) return toast('Enter an amount', 'error');
    if (amt > remaining + 0.001) return toast(`Amount is more than the ${money(remaining)} still owed`, 'error');
    if (method === 'cash' && received && rec < amt) return toast('Received is less than the amount', 'error');
    if (method !== 'cash' && !reference.trim()) return toast('Enter the transaction ID / reference', 'error');
    if (method === 'bank' && !bank) return toast('Choose the bank', 'error');
    setLines((ls) => [...ls, {
      key: Date.now(), method, amount: amt,
      received: method === 'cash' ? (received ? rec : amt) : null,
      change_amount: method === 'cash' ? change : null,
      bank_name: method === 'bank' ? bank : null,
      reference: method !== 'cash' ? reference.trim() : null,
      screenshot: method !== 'cash' ? shot : null,
    }]);
    setReference('');
    setShot(null);
    setReceived('');
  }

  async function finish(allLines: PaymentDraft[]) {
    if (!allLines.length) return toast('Add a payment first', 'error');
    setBusy(true);
    try {
      const updated = await addPayments(orderId, allLines, user, shift!);
      if (updated.status === 'paid') {
        setDone({ order: updated, change: round2(allLines.reduce((sum, l) => sum + (l.change_amount || 0), 0)) });
        onPaid?.(updated);
      } else {
        toast(`Part payment saved. ${money(updated.total - updated.paid_amount)} still due.`);
        onClose();
      }
    } catch (e: any) {
      toast(e?.message || 'Payment failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  // One-tap: pay the whole remaining amount with the current form.
  const quickCash = [remaining, ...[500, 1000, 2000, 5000].filter((v) => v > remaining)].slice(0, 4);

  return (
    <Modal title={`Payment · ${order.order_no}`} onClose={onClose} wide
      footer={<>
        <Btn onClick={onClose}>Cancel</Btn>
        {lines.length > 0 && remaining > 0 && <Btn kind="dark" disabled={busy} onClick={() => finish(lines)}>Save part payment</Btn>}
        <Btn kind="success" className="px-6" disabled={busy || remaining > 0 || !lines.length} onClick={() => finish(lines)}>
          {busy ? 'Saving…' : 'Complete payment'}
        </Btn>
      </>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="mb-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-slate-100 p-2"><div className="text-xs text-slate-500">Total</div><div className="text-lg font-bold">{money(total)}</div></div>
            <div className="rounded-lg bg-slate-100 p-2"><div className="text-xs text-slate-500">Paid</div><div className="text-lg font-bold">{money(already + added)}</div></div>
            <div className={cls('rounded-lg p-2', remaining ? 'bg-orange-100' : 'bg-emerald-100')}><div className="text-xs text-slate-500">Remaining</div><div className="text-lg font-bold">{money(remaining)}</div></div>
          </div>

          {prevPaid.length + lines.length > 0 && (
            <div className="mb-3 rounded-lg border">
              {prevPaid.map((p) => (
                <div key={p.id} className="flex justify-between border-b px-3 py-1.5 text-sm text-slate-500 last:border-0">
                  <span>{METHOD_LABEL[p.method]} {p.bank_name && `(${p.bank_name})`} · earlier</span><span>{money(p.amount)}</span>
                </div>
              ))}
              {lines.map((l) => (
                <div key={l.key} className="flex items-center justify-between border-b px-3 py-1.5 text-sm last:border-0">
                  <span>
                    <b>{METHOD_LABEL[l.method]}</b> {l.bank_name && `(${l.bank_name})`} {l.reference && <span className="text-slate-500">ref {l.reference}</span>}
                    {l.method === 'cash' && l.change_amount ? <span className="text-slate-500"> · change {money(l.change_amount)}</span> : null}
                    {l.screenshot && ' 📎'}
                  </span>
                  <span className="flex items-center gap-2">{money(l.amount)}
                    <button className="text-red-600" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>✕</button>
                  </span>
                </div>
              ))}
            </div>
          )}
          {remaining === 0 && lines.length > 0 && <p className="rounded-lg bg-emerald-50 p-3 text-center font-semibold text-emerald-800">Fully covered. Press Complete payment.</p>}
        </div>

        {remaining > 0 && (
          <div>
            <div className="mb-3 grid grid-cols-4 gap-2">
              {METHODS.map((m) => (
                <button key={m} onClick={() => setMethod(m)}
                  className={cls('rounded-lg border-2 px-1 py-3 text-sm font-bold', method === m ? 'border-orange-600 bg-orange-50 text-orange-700' : 'border-slate-200')}>
                  {METHOD_LABEL[m]}
                </button>
              ))}
            </div>
            <Field label={method === 'cash' ? 'Amount to pay in cash' : 'Amount paid online'} hint={lines.length || already ? undefined : 'Lower it to split between cash and online.'}>
              <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            {method === 'cash' ? (
              <>
                <Field label="Cash received from customer">
                  <input className={inputCls} inputMode="decimal" value={received} placeholder={String(amt)} onChange={(e) => setReceived(e.target.value)} autoFocus />
                </Field>
                <div className="mb-3 flex flex-wrap gap-2">
                  {quickCash.map((v) => <Btn key={v} onClick={() => setReceived(String(v))}>{money(v)}</Btn>)}
                </div>
                <div className="mb-3 rounded-lg bg-slate-900 p-3 text-center text-white">
                  <div className="text-xs uppercase text-slate-400">Change to return</div>
                  <div className="text-3xl font-black">{money(change)}</div>
                </div>
              </>
            ) : (
              <>
                {method === 'bank' && (
                  <Field label="Bank">
                    <select className={inputCls} value={bank} onChange={(e) => setBank(e.target.value)}>
                      <option value="">Choose bank…</option>
                      {banks.map((b) => <option key={b}>{b}</option>)}
                    </select>
                  </Field>
                )}
                <Field label="Transaction ID / reference">
                  <input className={inputCls} value={reference} onChange={(e) => setReference(e.target.value)} />
                </Field>
                <Field label="Screenshot (optional)">
                  <input type="file" accept="image/*" className="text-sm"
                    onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { setShot(await fileToDataUrl(f, 1200, 0.7)); } catch (err: any) { toast(err.message, 'error'); } } }} />
                  {shot && <img src={shot} className="mt-2 h-24 rounded border object-contain" alt="screenshot" />}
                </Field>
              </>
            )}
            <div className="flex gap-2">
              <Btn kind="secondary" className="flex-1" onClick={addLine}>Add payment</Btn>
              {lines.length === 0 && amt === remaining && (
                <Btn kind="success" className="flex-1" disabled={busy} onClick={() => {
                  if (method !== 'cash' && !reference.trim()) return toast('Enter the transaction ID / reference', 'error');
                  if (method === 'bank' && !bank) return toast('Choose the bank', 'error');
                  if (method === 'cash' && received && rec < amt) return toast('Received is less than the amount', 'error');
                  finish([{ method, amount: amt, received: method === 'cash' ? (received ? rec : amt) : null, change_amount: method === 'cash' ? change : null,
                    bank_name: method === 'bank' ? bank : null, reference: method !== 'cash' ? reference.trim() : null, screenshot: method !== 'cash' ? shot : null }]);
                }}>Pay {money(amt)} &amp; finish</Btn>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
