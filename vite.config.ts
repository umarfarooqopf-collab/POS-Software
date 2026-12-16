import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// `vite build --mode android` (npm run build:android) makes the copy bundled in the Android app: it goes to dist/android,
// reads VITE_API_BASE from client/.env.android and has no service worker. The normal web build is unchanged.
export default defineConfig(({ mode }) => {
const android = mode === 'android';
return {
  root: 'client',
  publicDir: 'public',
  build: { outDir: android ? '../dist/android' : '../dist/client', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  server: { proxy: { '/api': 'http://localhost:3000' } },
  plugins: [
    react(),
    tailwindcss(),
    // Android app: let Capacitor keep the page clear of the status and navigation bars.
    android && { name: 'android-viewport', transformIndexHtml: (html: string) => html.replace(', viewport-fit=cover', '') },
    !android && VitePWA({
      registerType: 'autoUpdate', // silent updates; registered by client/src/lib/swUpdate.ts, which never reloads the page
      injectRegister: false,
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'Brittian Bite POS',
        short_name: 'Brittian Bite',
        description: 'Offline-first restaurant point of sale',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0f172a',
        theme_color: '#ea580c',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Menu pictures (/menu/*.jpg, ~3 MB) are precached so every terminal shows them offline.
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,webp,ico,woff2,mp3}'],
        // New version takes over in the background; the open page is not reloaded (see swUpdate.ts).
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Menu pictures: cache so the product grid shows images offline.
            urlPattern: ({ url }) => url.pathname.startsWith('/api/files/'),
            handler: 'CacheFirst',
            options: { cacheName: 'pos-images', expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
        ],
      },
    }),
  ],
};
});
