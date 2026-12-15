import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { getDeviceId } from '../../lib/device';
import { fmtDateTime } from '../../lib/util';
import { Badge, Btn, toast } from '../../components/ui';

export function DevicesAdmin() {
  const [rows, setRows] = useState<any[]>([]);
  const load = () => api<{ rows: any[] }>('/admin/devices').then((r) => setRows(r.rows)).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); }, []);
  return (
    <div className="mx-auto max-w-4xl p-3">
      <p className="mb-3 text-slate-600">Each browser/tablet gets its own invoice prefix (T1, T2…) so order numbers never clash, even offline.</p>
      <div className="overflow-hidden rounded-xl bg-white shadow-sm">
        {rows.map((d) => {
          const alive = d.last_seen_at && Date.now() - new Date(d.last_seen_at).getTime() < 3 * 60_000;
          return (
            <div key={d.id} className="flex items-center gap-3 border-b px-3 py-2 last:border-0">
              <span className="w-12 text-lg font-black">{d.prefix}</span>
              <div className="flex-1">
                <div className="font-semibold">{d.name} {d.id === getDeviceId() && <Badge color="blue">this device</Badge>}</div>
                <div className="text-xs text-slate-500">Last seen {fmtDateTime(d.last_seen_at)} · {d.last_user_name || '—'} · {d.user_agent?.slice(0, 60)}</div>
              </div>
              {alive ? <Badge color="green">online</Badge> : <Badge>not seen recently</Badge>}
              <Btn onClick={async () => {
                const name = prompt('Terminal name', d.name || '');
                if (name === null) return;
                await api(`/admin/devices/${d.id}`, { method: 'PUT', body: { name } });
                load();
              }}>Rename</Btn>
            </div>
          );
        })}
      </div>
    </div>
  );
}
