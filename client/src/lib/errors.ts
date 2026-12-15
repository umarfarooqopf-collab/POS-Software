import { api } from './api';

let sent = 0;
/** Sends browser errors to the server (shown to the super admin), max 20 per page load. */
export function installErrorLogging() {
  const send = (message: string, stack?: string) => {
    if (sent++ > 20) return;
    api('/log/error', { body: { message, stack, url: location.pathname } }).catch(() => {});
  };
  window.addEventListener('error', (e) => send(e.message, e.error?.stack));
  window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => send(String(e.reason?.message || e.reason), e.reason?.stack));
}
