/**
 * Silent app updates. The service worker is built with skipWaiting + clientsClaim, so a new version installs
 * in the background and takes over at once, but this page is never reloaded: the screen (and any open order)
 * keeps running the code it loaded, and the new version is used from the next page load.
 * (The app is a single JS bundle, so a running page never needs files from the new version.)
 */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
      // Look for a new version every 10 minutes and when the tablet comes back online.
      const check = () => reg.update().catch(() => {});
      setInterval(check, 10 * 60_000);
      window.addEventListener('online', check);
    }).catch(() => {});
  });
}
