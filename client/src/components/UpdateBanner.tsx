import { useRegisterSW } from 'virtual:pwa-register/react';

/** Shows "Update available" instead of swapping the app in the middle of a sale. */
export function UpdateBanner() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Check for a new version every 10 minutes.
      if (reg) setInterval(() => reg.update().catch(() => {}), 10 * 60_000);
    },
  });
  if (!needRefresh) return null;
  return (
    <div className="fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-slate-900 px-5 py-2 text-white shadow-xl">
      <span>New version available</span>
      <button className="rounded-full bg-orange-500 px-4 py-1 font-bold" onClick={() => updateServiceWorker(true)}>Update now</button>
    </div>
  );
}
