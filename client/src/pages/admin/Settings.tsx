import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useSettings } from '../../lib/hooks';
import { syncNow } from '../../lib/sync';
import { useSession } from '../../lib/session';
import { Btn, Field, inputCls, toast, useBusy } from '../../components/ui';
import { BUILTIN_LOGO, LOGO_SETTING, receiptLogoUrl, type Paper } from '../../lib/receiptLogo';

const FIELDS: { k: string; label: string; hint?: string; textarea?: boolean; toggle?: boolean; options?: [string, string][]; superOnly?: boolean }[] = [
  { k: 'shop_name', label: 'Brand / shop name (header and receipts)' },
  { k: 'shop_address', label: 'Address', textarea: true },
  { k: 'shop_phone', label: 'Phone' },
  { k: 'shop_whatsapp', label: 'WhatsApp' },
  { k: 'currency', label: 'Currency symbol', hint: 'e.g. Rs' },
  { k: 'tax_rate', label: 'Tax / GST %', hint: '0 for no tax' },
  { k: 'receipt_footer', label: 'Receipt footer', textarea: true },
  { k: 'receipt_logo', label: 'Show logo on receipt', toggle: true, hint: 'Prints the dotted shop logo at the top of bills, receipts and shift/Z reports (not kitchen tickets).' },
  { k: 'receipt_paper', label: 'Receipt paper width', options: [['80', '80 mm (default)'], ['58', '58 mm']] },
  { k: 'footer_powered_by', label: 'Receipt credit line (bottom of every receipt)', hint: 'Super admin only. Leave empty to use the default.', superOnly: true },
  { k: 'footer_whatsapp', label: 'Receipt credit WhatsApp number', hint: 'Printed next to a WhatsApp icon under the credit line.', superOnly: true },
  { k: 'poll_seconds', label: 'Sync / kitchen refresh every (seconds)', hint: '3 to 5 seconds (values outside are rounded into this range).' },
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
        <div className="mb-4 flex items-center gap-3">
          <h1 className="text-xl font-black">Shop settings</h1>
          <Link to="/sync" className="ml-auto rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold hover:bg-slate-200">Sync status (offline uploads) →</Link>
        </div>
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
        <ReceiptLogos current={current} />
        <Btn kind="primary" disabled={busy} onClick={() => run(async () => {
          await api('/admin/settings', { method: 'PUT', body: { values: Object.fromEntries(fields.map((f) => [f.k, vals[f.k] ?? ''])) } });
          syncNow();
          toast('Settings saved', 'success');
        })}>Save settings</Btn>
      </div>
    </div>
  );
}

/** Read a file exactly as it is (no resizing or conversion), as a data URL for upload. */
function readRaw(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Could not read this file'));
    r.readAsDataURL(file);
  });
}

/** Ready-made dotted receipt logos: preview, upload a replacement (used as is), or go back to the built-in file. */
function ReceiptLogos({ current }: { current: Record<string, string> }) {
  const [busy, run] = useBusy();
  const save = (paper: Paper, id: string) => run(async () => {
    await api('/admin/settings', { method: 'PUT', body: { values: { [LOGO_SETTING[paper]]: id } } });
    syncNow();
    toast(id ? 'New receipt logo saved' : 'Built-in logo restored', 'success');
  });
  const upload = (paper: Paper, file?: File) => file && run(async () => {
    if (!/^image\/(png|gif|webp|jpeg)$/.test(file.type)) throw new Error('Choose a PNG (recommended), GIF, WEBP or JPG file');
    const r = await api<{ id: string }>('/files', { body: { data: await readRaw(file), purpose: 'receipt_logo' } });
    await api('/admin/settings', { method: 'PUT', body: { values: { [LOGO_SETTING[paper]]: r.id } } });
    syncNow();
    toast('New receipt logo saved', 'success');
  });
  return (
    <div className="mb-4 rounded-lg bg-slate-50 p-3">
      <div className="font-semibold">Receipt logo files</div>
      <p className="mb-3 text-xs text-slate-500">Printed exactly as uploaded (no conversion). Use a ready dotted black-and-white PNG: about 240 px wide for 80 mm paper, 170 px for 58 mm.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['80', '58'] as Paper[]).map((paper) => {
          const custom = !!(current[LOGO_SETTING[paper]] || '').trim();
          return (
            <div key={paper} className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="mb-2 text-sm font-bold">{paper} mm paper {custom ? <span className="font-normal text-orange-700">(uploaded)</span> : <span className="font-normal text-slate-500">(built-in)</span>}</div>
              <div className="mb-2 grid h-36 place-items-center bg-white">
                <img src={receiptLogoUrl(current, paper)} alt="" className="max-h-36 max-w-full" style={{ imageRendering: 'pixelated' }}
                  onError={(e) => { const i = e.currentTarget; if (!i.dataset.f) { i.dataset.f = '1'; i.src = BUILTIN_LOGO['80']; } }} />
              </div>
              <label className={'inline-block cursor-pointer rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white ' + (busy ? 'opacity-50' : '')}>
                Upload replacement
                <input type="file" accept="image/png,image/gif,image/webp,image/jpeg" className="hidden" disabled={busy}
                  onChange={(e) => { upload(paper, e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {custom && <Btn kind="ghost" className="ml-2" disabled={busy} onClick={() => save(paper, '')}>Use built-in</Btn>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
