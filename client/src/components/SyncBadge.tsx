import { Link } from 'react-router-dom';
import { retryFailed, syncNow, useSync } from '../lib/sync';
import { cls } from '../lib/util';

/**
 * Top-bar connection badge: Online · Offline · Syncing (n pending) · Sync failed (with Retry).
 * Tapping the badge opens the Sync page (last sync, pending count, Sync now, failed items).
 */
export function SyncBadge() {
  const s = useSync();
  const failed = s.online && (s.failed > 0 || s.syncError);
  let text = 'Online';
  let color = 'bg-emerald-600';
  if (!s.online) { text = s.pending ? `Offline · ${s.pending} pending` : 'Offline'; color = 'bg-slate-500'; }
  else if (failed) { text = s.failed ? `Sync failed · ${s.failed}` : 'Sync failed'; color = 'bg-red-600'; }
  else if (s.pending) { text = `Syncing (${s.pending} pending)`; color = 'bg-amber-500'; }
  if (s.waitingFor.length) { text += ' · login needed'; color = 'bg-amber-600'; }
  const tip = s.lastError || (s.lastSync ? `Last sync ${new Date(s.lastSync).toLocaleTimeString()}` : 'Not synced yet');
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Link to="/sync" title={tip} aria-label={`Sync status: ${text}`}
        className={cls('flex min-h-[32px] items-center gap-2 whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold text-white', color)}>
        <span className={cls('h-2 w-2 rounded-full bg-white', (s.syncing || (s.online && s.pending > 0)) && 'animate-pulse', !s.online && 'opacity-60')} />
        {text}
      </Link>
      {failed && (
        <button className="min-h-[32px] rounded-full bg-white px-3 py-1 text-xs font-bold text-red-700 hover:bg-red-50"
          onClick={() => { retryFailed(); syncNow(); }}>Retry</button>
      )}
    </div>
  );
}
