import { Link } from 'react-router-dom';
import { useSync } from '../lib/sync';
import { cls } from '../lib/util';

export function SyncBadge() {
  const s = useSync();
  let text = 'Online';
  let color = 'bg-emerald-500';
  if (!s.online) { text = s.pending ? `Offline · ${s.pending} waiting` : 'Offline'; color = 'bg-red-500'; }
  else if (s.pending) { text = `Syncing ${s.pending}`; color = 'bg-amber-500'; }
  if (s.failed) { text += ` · ${s.failed} failed`; color = 'bg-red-600'; }
  if (s.waitingFor.length) { text += ' · login needed'; color = 'bg-amber-600'; }
  return (
    <Link to="/debug" title={s.lastError || (s.lastSync ? `Last sync ${new Date(s.lastSync).toLocaleTimeString()}` : '')}
      className={cls('flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold text-white', color)}>
      <span className={cls('h-2 w-2 rounded-full bg-white', s.syncing && 'animate-pulse')} />
      {text}
    </Link>
  );
}
