import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'theme-boot.js', 'icons/apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'NetScope — Network Toolbox',
        short_name: 'NetScope',
        description: 'Public IP, DNS, RDAP, email authentication, website inspection and network math in one console.',
        lang: 'en',
        start_url: '/#/overview',
        scope: '/',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone'],
        background_color: '#060708',
        theme_color: '#060708',
        categories: ['utilities', 'developer', 'productivity'],
        icons: [
          { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'DNS resolver', short_name: 'DNS', url: '/#/dns', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'IP lookup', short_name: 'Lookup', url: '/#/lookup', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Email audit', short_name: 'Email', url: '/#/email', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Network tools', short_name: 'Tools', url: '/#/tools', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        // The API, the plain-text IP endpoint and latency pings must always hit the network.
        navigateFallbackDenylist: [/^\/api\//, /^\/ip$/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
      },
    }),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  base: '/',
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // React rarely changes between deploys; keep it in its own long-cached chunk.
        manualChunks: { react: ['react', 'react-dom'] },
      },
    },
  },
  server: {
    port: 5180,
  },
});
