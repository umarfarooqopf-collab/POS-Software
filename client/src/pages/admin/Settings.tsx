import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useSettings } from '../../lib/hooks';
import { syncNow } from '../../lib/sync';
import { Btn, Field, inputCls, toast, useBusy } from '../../components/ui';

const FIELDS: { k: string; label: string; hint?: string; textarea?: boolean }[] = [
  { k: 'shop_name', label: 'Brand / shop name (header and receipts)' },
  { k: 'shop_address', label: 'Address', textarea: true },
  { k: 'shop_phone', label: 'Phone' },
  { k: 'shop_whatsapp', label: 'WhatsApp' },
  { k: 'currency', label: 'Currency symbol', hint: 'e.g. Rs' },
  { k: 'tax_rate', label: 'Tax / GST %', hint: '0 for no tax' },
  { k: 'receipt_footer', label: 'Receipt footer', textarea: true },
  { k: 'banks', label: 'Banks for "Bank Transfer" (comma separated)', textarea: true },
  { k: 'footer_powered_by', label: 'Receipt credit line (bottom of every receipt)', hint: 'Super admin only. Leave empty to use the default.' },
  { k: 'footer_whatsapp', label: 'Receipt credit WhatsApp number', hint: 'Printed next to a WhatsApp icon under the credit line.' },
  { k: 'poll_seconds', label: 'Sync / kitchen refresh every (seconds)', hint: '3-5 recommended. Lower = faster kitchen updates, more server load.' },
];

export function SettingsAdmin() {
  const current = useSettings();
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
        {FIELDS.map((f) => (
          <Field key={f.k} label={f.label} hint={f.hint}>
            {f.textarea
              ? <textarea className={inputCls} rows={2} value={vals[f.k] ?? ''} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })} />
              : <input className={inputCls} value={vals[f.k] ?? ''} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })} />}
          </Field>
        ))}
        <Btn kind="primary" disabled={busy} onClick={() => run(async () => {
          await api('/admin/settings', { method: 'PUT', body: { values: vals } });
          syncNow();
          toast('Settings saved', 'success');
        })}>Save settings</Btn>
      </div>
    </div>
  );
}
