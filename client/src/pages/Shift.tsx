import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Shift } from '../lib/db';
import { closeShift, currentShift, openShift, shiftSummary, type ShiftSummary } from '../lib/orders';
import { useSession } from '../lib/session';
import { useSettings } from '../lib/hooks';
import { getPrefix } from '../lib/device';
import { printShiftReport } from '../lib/print';
import { METHOD_LABEL, fmtDateTime, money } from '../lib/util';
import { Btn, Field, inputCls, toast, useBusy } from '../components/ui';

export function ShiftPage() {
  const user = useSession()!;
  const settings = useSettings();
  const [busy, run] = useBusy();
  const [opening, setOpening] = useState('');
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [closed, setClosed] = useState<{ shift: Shift; sum: ShiftSummary } | null>(null);
  const shift = useLiveQuery(() => currentShift(user.id), [user.id]);
  // Recompute when payments change.
  const payCount = useLiveQuery(() => db.payments.count(), [], 0);
  const [sum, setSum] = useState<ShiftSummary | null>(null);
  useEffect(() => { if (shift) shiftSummary(shift).then(setSum); else setSum(null); }, [shift?.id, payCount]);
  const openOrders = useLiveQuery(() => db.orders.where('status').equals('open').count(), [], 0);

  if (closed) {
    const diff = (closed.shift.counted_cash ?? 0) - closed.sum.expectedCash;
    return (
      <div className="mx-auto max-w-md p-4">
        <div className="rounded-xl bg-white p-5 shadow">
          <h1 className="mb-2 text-xl font-black">Shift closed</h1>
          <p>Expected cash {money(closed.sum.expectedCash)}, counted {money(closed.shift.counted_cash)}.</p>
          <p className={diff === 0 ? 'text-emerald-700' : 'font-bold text-red-700'}>Difference: {diff >= 0 ? '+' : ''}{money(diff)}</p>
          <div className="mt-4 flex gap-2">
            <Btn kind="dark" onClick={() => printShiftReport(closed.shift, closed.sum, settings, getPrefix())}>Print again</Btn>
            <Btn onClick={() => setClosed(null)}>Done</Btn>
          </div>
        </div>
      </div>
    );
  }

  if (shift === undefined && !sum) {
    return (
      <div className="mx-auto max-w-md p-4">
        <div className="rounded-xl bg-white p-5 shadow">
          <h1 className="mb-1 text-xl font-black">Open shift</h1>
          <p className="mb-4 text-slate-600">Count the cash in the drawer before the first sale.</p>
          <Field label="Opening cash"><input className={inputCls} inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} autoFocus /></Field>
          <Btn kind="primary" className="w-full py-3" disabled={busy} onClick={() => run(async () => { await openShift(user, Number(opening) || 0); toast('Shift opened', 'success'); })}>Open shift</Btn>
        </div>
      </div>
    );
  }
  if (!shift || !sum) return null;

  const methods = ['cash', 'easypaisa', 'jazzcash', 'bank'];
  return (
    <div className="mx-auto grid max-w-4xl gap-4 p-4 md:grid-cols-2">
      <div className="rounded-xl bg-white p-5 shadow">
        <h1 className="text-xl font-black">Shift open</h1>
        <p className="mb-3 text-sm text-slate-500">{user.name} · terminal {getPrefix()} · since {fmtDateTime(shift.opened_at)}</p>
        <table className="w-full">
          <tbody>
            {methods.map((m) => (
              <tr key={m} className="border-b">
                <td className="py-2">{METHOD_LABEL[m]} <span className="text-sm text-slate-500">({sum.byMethod[m]?.count || 0})</span></td>
                <td className="py-2 text-right font-bold">{money(sum.byMethod[m]?.total || 0)}</td>
              </tr>
            ))}
            {Object.entries(sum.bankBreakdown).map(([b, v]) => (
              <tr key={b} className="text-sm text-slate-500"><td className="pl-4">{b}</td><td className="text-right">{money(v)}</td></tr>
            ))}
            <tr><td className="py-2 font-bold">Total taken</td><td className="py-2 text-right text-lg font-black">{money(sum.totalTaken)}</td></tr>
          </tbody>
        </table>
        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
          <div className="flex justify-between"><span>Opening cash</span><b>{money(shift.opening_cash)}</b></div>
          <div className="flex justify-between"><span>+ Cash sales</span><b>{money(sum.cashIn)}</b></div>
          <div className="flex justify-between text-base"><span>Expected in drawer</span><b>{money(sum.expectedCash)}</b></div>
        </div>
        <Btn className="mt-3" onClick={() => printShiftReport(shift, sum, settings, getPrefix())}>Print X report (mid-shift)</Btn>
      </div>

      <div className="rounded-xl bg-white p-5 shadow">
        <h2 className="mb-3 text-lg font-black">Close shift</h2>
        {openOrders > 0 && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{openOrders} order(s) are still open (unpaid). You can still close.</p>}
        <Field label="Cash counted in drawer"><input className={inputCls} inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
        {counted !== '' && (
          <p className="mb-3">Difference: <b className={Number(counted) - sum.expectedCash === 0 ? 'text-emerald-700' : 'text-red-700'}>{money(Number(counted) - sum.expectedCash)}</b></p>
        )}
        <Field label="Notes (optional)"><input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Btn kind="danger" className="w-full py-3" disabled={busy || counted === ''} onClick={() => run(async () => {
          if (!confirm('Close this shift? This cannot be undone.')) return;
          const c = await closeShift(shift, user, Number(counted) || 0, notes);
          const s = await shiftSummary(c);
          printShiftReport(c, s, settings, getPrefix());
          setClosed({ shift: c, sum: s });
          setCounted('');
          setNotes('');
        })}>Close shift &amp; print report</Btn>
      </div>
    </div>
  );
}
