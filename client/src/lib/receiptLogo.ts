/**
 * Receipt logo: a ready-made dotted (black-and-white) picture, printed exactly as it is. No conversion on the device.
 * Built-in files live in /receipt/ and are precached by the service worker; a replacement uploaded in Settings
 * (/api/files/<id>) is cached by the service worker the first time it loads (see warmReceiptLogo).
 */

import { API_BASE } from './native';

export type Paper = '58' | '80';
type Settings = Record<string, string>;

export const BUILTIN_LOGO: Record<Paper, string> = {
  '80': '/receipt/receipt-logo-80mm.png',
  '58': '/receipt/receipt-logo-58mm.png',
};
/** Settings keys holding the id of an uploaded replacement logo, per paper width. */
export const LOGO_SETTING: Record<Paper, string> = { '80': 'receipt_logo_80_file', '58': 'receipt_logo_58_file' };

/** Printed width: ~240 dots on 80mm and ~170 dots on 58mm at 203 dpi, so each dot of the file is one printer dot. */
export const LOGO_PRINT_MM: Record<Paper, number> = { '80': 30, '58': 21 };

/** Logo picture for this paper width: an uploaded replacement wins over the built-in file. */
export function receiptLogoUrl(s: Settings, paper: Paper): string {
  const id = (s[LOGO_SETTING[paper]] || '').trim();
  return id ? `${API_BASE}/files/${id}` : BUILTIN_LOGO[paper];
}

/** Load the logo once in the background so the service worker has it for offline printing. */
export function warmReceiptLogo(s: Settings, paper: Paper) {
  const run = () => { fetch(receiptLogoUrl(s, paper)).catch(() => {}); };
  if ('requestIdleCallback' in window) (window as any).requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 2000);
}
