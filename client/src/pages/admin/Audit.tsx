import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { fmtDateTime } from '../../lib/util';
import { Btn, inputCls, toast } from '../../components/ui';

export function AuditPage() {
  const isSuper = useSession()?.role === 'super_admin';
  const [tab, setTab] = useState<'audit' | 'errors'>('audit');
  const [rows, setRows] = useState<any[]>([]);
  const [errors, setErrors] = useState<any[]>([]);
  const [action, setAction] = useState('');
  const [more, setMore] = useState(true);

  async function load(reset = true) {
    const before = !reset && rows.length ? rows[rows.length - 1].id : 0;
    try {
      const r = await api<{ rows: any[] }>(`/admin/audit?limit=200&before=${before}&action=${encodeURIComponent(action)}`);
      setRows(reset ? r.rows : [...rows, ...r.rows]);
      setMore(r.rows.length === 200);
    } catch (e: any) { toast(e.message, 'error'); }
  }
  useEffect(() => { load(); }, [action]);
  useEffect(() => { if (tab === 'errors') api<{ rows: any[] }>('/admin/errors').then((r) => setErrors(r.rows)).catch(() => {}); }, [tab]);

  return (
    <div className="mx-auto max-w-6xl p-3">
      <div className="mb-3 flex flex-wrap gap-2">
        <Btn kind={tab === 'audit' ? 'dark' : 'secondary'} onClick={() => setTab('audit')}>Audit log</Btn>
        {isSuper && <Btn kind={tab === 'errors' ? 'dark' : 'secondary'} onClick={() => setTab('errors')}>App errors</Btn>}
        {tab === 'audit' && (
          <select className={inputCls + ' w-auto'} value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All actions</option>
            {['login', 'order.void', 'order.discount', 'shift.close', 'user.', 'product.', 'category.', 'table.', 'stock.', 'settings.', 'device.'].map((a) => <option key={a} value={a}>{a === 'order.void' ? 'order.void (cancelled orders)' : a}</option>)}
          </select>
        )}
      </div>
      {tab === 'audit' ? (
        <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-slate-500"><th className="p-2">When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b align-top">
                  <td className="whitespace-nowrap p-2">{fmtDateTime(r.created_at)}</td>
                  <td className="whitespace-nowrap">{r.user_name}</td>
                  <td className="whitespace-nowrap font-semibold">{r.action}</td>
                  <td className="max-w-xl break-all font-mono text-xs text-slate-600">{r.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {more && rows.length > 0 && <div className="p-2 text-center"><Btn onClick={() => load(false)}>Load more</Btn></div>}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-white shadow-sm">
          {errors.length === 0 && <p className="p-4 text-slate-500">No errors reported by terminals.</p>}
          {errors.map((e) => (
            <div key={e.id} className="border-b p-2 text-sm">
              <div><b>{fmtDateTime(e.created_at)}</b> · {e.url} · <span className="text-slate-500">{e.user_agent?.slice(0, 80)}</span></div>
              <div className="text-red-700">{e.message}</div>
              {e.stack && <pre className="overflow-x-auto text-xs text-slate-500">{e.stack.slice(0, 600)}</pre>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
