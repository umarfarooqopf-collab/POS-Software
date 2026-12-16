import type React from 'react';
import { FALLBACK_PHOTO } from './menuArt';
import { API_BASE } from './native';

/** Shrinks a picture on the device (JPEG) so uploads stay small on slow connections. */
export function fileToDataUrl(file: File, maxSide = 900, quality = 0.75): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read this image')); };
    img.src = url;
  });
}

export const imageUrl = (id: string | null | undefined) => (id ? `${API_BASE}/files/${id}` : '');
/** Picture for a menu item/category: an uploaded photo wins over a built-in photo; never empty. */
export const picture = (x: { image_id?: string | null; image_url?: string | null }) =>
  x.image_id ? imageUrl(x.image_id) : x.image_url || FALLBACK_PHOTO;

/**
 * onError handler for menu <img>: a drink SVG that fails to load tries its JPG twin (/menu-images/x.svg -> x.jpg);
 * anything else that is missing or broken shows the generic placeholder.
 */
export function imgFallback(e: React.SyntheticEvent<HTMLImageElement>) {
  const img = e.currentTarget;
  const path = new URL(img.src, location.href).pathname;
  if (path.startsWith('/menu-images/') && path.endsWith('.svg')) img.src = path.replace(/\.svg$/, '.jpg');
  else if (!path.endsWith(FALLBACK_PHOTO)) img.src = FALLBACK_PHOTO;
}
