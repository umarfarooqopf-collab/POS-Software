/**
 * Receipt logo: the shop badge turned into a black-and-white halftone (dotted) picture on the device, so it
 * prints crisp on thermal printers and uses little ink. Made with a canvas from /brand-logo-print.jpg
 * (precached by the service worker), then kept in localStorage so it is ready offline and prints instantly.
 */

export const LOGO_SOURCE = '/brand-logo-print.jpg';
const VERSION = 'v1';
/** Printable dot widths of common thermal printers (203 dpi): 58mm paper -> 384 dots, 80mm -> 576 dots. */
export const LOGO_WIDTH = { '58': 384, '80': 576 } as const;
export type Paper = keyof typeof LOGO_WIDTH;

const memo = new Map<string, Promise<string | null>>();
const storeKey = (w: number) => `receipt_logo_${VERSION}_${w}`;

/** 8x8 clustered-dot threshold matrix: dark areas become round dots that grow with darkness (newspaper halftone). */
const CLUSTER = [
  [24, 10, 12, 26, 35, 47, 49, 37],
  [8, 0, 2, 14, 45, 59, 61, 51],
  [22, 6, 4, 16, 43, 57, 63, 53],
  [30, 20, 18, 28, 33, 41, 55, 39],
  [34, 46, 48, 36, 25, 11, 13, 27],
  [44, 58, 60, 50, 9, 1, 3, 15],
  [42, 56, 62, 52, 23, 7, 5, 17],
  [32, 40, 54, 38, 31, 21, 19, 29],
];

/**
 * Grayscale -> higher contrast -> halftone. Pure black is lifted to a dark dot pattern so the badge's black
 * circle does not print as a solid block (saves ink); white stays paper-white.
 */
export function halftone(px: Uint8ClampedArray, width: number, height: number) {
  const CONTRAST = 1.5; // >1 = stronger difference between light and dark
  const INK_FLOOR = 40; // darkest tone (0-255) after mapping: ~80% ink instead of 100%
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = px[i + 3] / 255;
      // Transparent pixels count as white paper.
      // Red weighted higher than usual so the badge's red lettering prints lighter than its black background.
      let g = (0.55 * px[i] + 0.35 * px[i + 1] + 0.1 * px[i + 2]) * a + 255 * (1 - a);
      g = (g - 128) * CONTRAST + 128;
      g = Math.min(255, Math.max(0, g));
      g = INK_FLOOR + (g * (255 - INK_FLOOR)) / 255;
      const threshold = ((CLUSTER[y & 7][x & 7] + 0.5) / 64) * 255;
      const v = g < threshold ? 0 : 255;
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
}

async function build(width: number): Promise<string | null> {
  const img = new Image();
  img.decoding = 'async';
  img.src = LOGO_SOURCE;
  await img.decode();
  const height = Math.round((img.naturalHeight / img.naturalWidth) * width);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, width, height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, width, height);
  const data = g.getImageData(0, 0, width, height);
  halftone(data.data, width, height);
  g.putImageData(data, 0, 0);
  return canvas.toDataURL('image/png');
}

/** Data URL of the dotted logo for this paper width, or null if it cannot be made. */
export function receiptLogo(paper: Paper = '80'): Promise<string | null> {
  const width = LOGO_WIDTH[paper] ?? LOGO_WIDTH['80'];
  const key = storeKey(width);
  if (!memo.has(key)) {
    memo.set(key, (async () => {
      try {
        const saved = localStorage.getItem(key);
        if (saved) return saved;
        const url = await build(width);
        if (url) try { localStorage.setItem(key, url); } catch { /* storage full: keep it in memory only */ }
        return url;
      } catch {
        memo.delete(key); // try again next time (e.g. the picture was not cached yet)
        return null;
      }
    })());
  }
  return memo.get(key)!;
}

/** Make the logo in the background after start-up, so the first receipt prints without waiting. */
export function warmReceiptLogo(paper: Paper) {
  const run = () => { receiptLogo(paper).catch(() => {}); };
  if ('requestIdleCallback' in window) (window as any).requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 2000);
}
