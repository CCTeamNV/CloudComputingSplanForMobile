import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Offline (#35): precache the app shell; the plan itself is kept by the app (api/schedule.ts), because catalog
    // URLs carry an hourly changing signature. Our own manifest.webmanifest stays as it is.
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false,
      workbox: {
        globIgnores: ['**/config.json', 'push-sw.js'],
        importScripts: ['/push-sw.js'],
        navigateFallbackDenylist: [/^\/catalog\//],
        runtimeCaching: [{ urlPattern: ({ url }) => url.pathname === '/config.json', handler: 'NetworkFirst' }],
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // The catalog files come without CORS headers (ADR 0013): locally, proxy them through the dev server.
  server: process.env.SPLAN_CATALOG_ORIGIN
    ? { proxy: { '/catalog': { target: process.env.SPLAN_CATALOG_ORIGIN, changeOrigin: true } } }
    : undefined,
})
