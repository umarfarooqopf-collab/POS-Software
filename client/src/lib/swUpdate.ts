/**
 * Silent app updates. The service worker is built with skipWaiting + clientsClaim, so a new version installs
 * in the background and takes over at once, but this page is never reloaded: the screen (and any open order)
 * keeps running the code it loaded, and the new version is used from the next page load.
 * (The app is a single JS bundle, so a running page never needs files from the new version.)
 */
export function registerServiceWorker() {
  // The Android app bundles every file itself, so it needs no service worker.
  if (!('serviceWorker' in navigator) || import.meta.env.DEV || import.meta.env.MODE === 'android') return;
  const register = () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
      // Look for a new version every 10 minutes and when the tablet comes back online.
      const check = () => reg.update().catch(() => {});
      setInterval(check, 10 * 60_000);
      window.addEventListener('online', check);
    }).catch((e) => console.warn('[sw] registration failed', e));
  };
  // boot() awaits IndexedDB before calling this, so the page's 'load' event has usually fired already:
  // waiting for it then meant the service worker was never registered and the app could not open offline.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
