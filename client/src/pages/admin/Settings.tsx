import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useSettings } from '../../lib/hooks';
import { syncNow } from '../../lib/sync';
import { useSession } from '../../lib/session';
import { Btn, Field, inputCls, toast, useBusy } from '../../components/ui';

const FIELDS: { k: string; label: string; hint?: string; textarea?: boolean; toggle?: boolean; options?: [string, string][]; superOnly?: boolean }[] = [
  { k: 'shop_name', label: 'Brand / shop name (header and receipts)' },
  { k: 'shop_address', label: 'Address', textarea: true },
  { k: 'shop_phone', label: 'Phone' },
  { k: 'shop_whatsapp', label: 'WhatsApp' },
  { k: 'currency', label: 'Currency symbol', hint: 'e.g. Rs' },
  { k: 'tax_rate', label: 'Tax / GST %', hint: '0 for no tax' },
  { k: 'receipt_footer', label: 'Receipt footer', textarea: true },
  { k: 'receipt_logo', label: 'Show logo on receipt', toggle: true, hint: 'Prints the shop badge as a dotted black-and-white picture at the top of bills and receipts (not kitchen tickets).' },
  { k: 'receipt_paper', label: 'Receipt paper width', options: [['80', '80 mm (logo 576 dots wide)'], ['58', '58 mm (logo 384 dots wide)']] },
  { k: 'footer_powered_by', label: 'Receipt credit line (bottom of every receipt)', hint: 'Super admin only. Leave empty to use the default.', superOnly: true },
  { k: 'footer_whatsapp', label: 'Receipt credit WhatsApp number', hint: 'Printed next to a WhatsApp icon under the credit line.', superOnly: true },
  { k: 'poll_seconds', label: 'Sync / kitchen refresh every (seconds)', hint: '3-5 recommended. Lower = faster kitchen updates, more server load.' },
];

export function SettingsAdmin() {
  const current = useSettings();
  const isSuper = useSession()?.role === 'super_admin';
  const fields = FIELDS.filter((f) => isSuper || !f.superOnly);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, run] = useBusy();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!loaded && Object.keys(current).length) { setVals(current); setLoaded(true); }
  }, [current, loaded]);
  return (
    <div className="mx-auto max-w-2xl p-3">
      <div className="rounded-xl bg-white p-5 shadow-sm">
        <h1 className="mb-4 text-xl font-black">Shop settings</h1>
        {fields.map((f) => (
          f.toggle ? (
            <label key={f.k} className="mb-4 flex cursor-pointer items-start gap-3 rounded-lg bg-slate-50 p-3">
              <input type="checkbox" className="mt-1 h-5 w-5" checked={(vals[f.k] ?? '1') !== '0'}
                onChange={(e) => setVals({ ...vals, [f.k]: e.target.checked ? '1' : '0' })} />
              <span><span className="font-semibold">{f.label}</span>{f.hint && <span className="block text-xs text-slate-500">{f.hint}</span>}</span>
            </label>
          ) : (
          <Field key={f.k} label={f.label} hint={f.hint}>
            {f.options
              ? <select className={inputCls} value={vals[f.k] || f.options[0][0]} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })}>
                  {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              : f.textarea
              ? <textarea className={inputCls} rows={2} value={vals[f.k] ?? ''} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })} />
              : <input className={inputCls} value={vals[f.k] ?? ''} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })} />}
          </Field>
          )
        ))}
        <Btn kind="primary" disabled={busy} onClick={() => run(async () => {
          await api('/admin/settings', { method: 'PUT', body: { values: Object.fromEntries(fields.map((f) => [f.k, vals[f.k] ?? ''])) } });
          syncNow();
          toast('Settings saved', 'success');
        })}>Save settings</Btn>
      </div>
    </div>
  );
}
