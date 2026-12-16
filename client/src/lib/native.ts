/**
 * Android app (Capacitor) support. Everything here is inert on the website:
 * - API_BASE is '/api' on the web (same origin, as before). The Android build sets VITE_API_BASE
 *   (client/.env.android) to the live server, because the app's own pages are served from https://localhost.
 * - isNativeApp is true only inside the Android app (Capacitor injects window.Capacitor).
 * - nativePrint / nativeShareFile call the small PosNative plugin in android/ (MainActivity.java), because the
 *   Android WebView cannot run window.print() or download files.
 */

export const API_BASE: string = String(import.meta.env.VITE_API_BASE || '/api').replace(/\/+$/, '');

type Cap = { isNativePlatform?: () => boolean; nativePromise?: (plugin: string, method: string, options?: unknown) => Promise<any> };
const cap = (): Cap | undefined => (globalThis as any).Capacitor;

export const isNativeApp = (): boolean => !!cap()?.isNativePlatform?.();

/** Pictures in printed HTML are inlined, because the native print view cannot read the app's local files. */
async function inlineImages(html: string): Promise<string> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  await Promise.all(Array.from(doc.images).map(async (img) => {
    const src = img.getAttribute('src');
    if (!src || src.startsWith('data:')) return;
    try {
      const blob = await (await fetch(new URL(src, location.href).href)).blob();
      img.setAttribute('src', await new Promise<string>((ok, fail) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = fail;
        r.readAsDataURL(blob);
      }));
    } catch {
      img.remove(); // missing picture: print without it
    }
    img.removeAttribute('onerror');
  }));
  return '<!doctype html>' + doc.documentElement.outerHTML;
}

/** Opens Android's print dialog for a full HTML page. paper: '80' | '58' for receipts, omitted for A4 reports. */
export async function nativePrint(html: string, title: string, paper?: '80' | '58') {
  const c = cap();
  if (!c?.nativePromise) throw new Error('Printing is not available');
  await c.nativePromise('PosNative', 'print', { html: await inlineImages(html), title, paper: paper || '' });
}

/** Saves a text file (e.g. CSV) and opens Android's share sheet (WhatsApp, Gmail, Drive, Files…). */
export async function nativeShareFile(name: string, text: string, mime = 'text/csv') {
  const c = cap();
  if (!c?.nativePromise) throw new Error('Sharing is not available');
  await c.nativePromise('PosNative', 'shareFile', { name, text, mime });
}
