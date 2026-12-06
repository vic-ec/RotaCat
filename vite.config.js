import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { resolveAppVersion } from './scripts/appVersion.mjs'

// The version this build carries (scripts/appVersion.mjs). Baked into the
// app's code as __APP_VERSION__, and published beside it as /version.json
// so a running copy can ask the server what the latest one is
// (src/lib/appUpdate.js).
const appVersion = resolveAppVersion()
const publishVersion = {
  name: 'rotacat-version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(appVersion) })
  },
}

// VHW EC Roster — Vite configuration
// PWA plugin makes the app installable on doctors' phones,
// with offline caching for their personal shift view.
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    react(),
    publishVersion,
    VitePWA({
      // 'prompt', not 'autoUpdate': a new version is downloaded in the
      // background and then waits. src/lib/appUpdate.js switches to it at
      // a moment when nothing can be lost (app just opened, a move to
      // another page, app in the background with nothing typed) instead
      // of reloading under someone mid-form. Nothing is actually prompted.
      registerType: 'prompt',
      includeAssets: ['favicon-16.png', 'favicon-32.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'RotaCat',
        short_name: 'RotaCat',
        description: 'Smart ED shift scheduling app',
        theme_color: '#0F766E',
        background_color: '#F3F8F7',
        display: 'standalone',
        orientation: 'portrait-primary',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            // Extra padding so the face survives Android's circle/squircle masks
            src: 'icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      workbox: {
        // Workbox's own default (the app's code, styles and pages), plus the
        // two login mascots: without them the login page opened from the
        // offline copy showed no cat whenever the network couldn't serve
        // the image (offline, or a lapsed Vercel login on a protected
        // preview). About 140 kB; no other images are precached.
        globPatterns: ['**/*.{js,wasm,css,html}', 'assets/rotacat-mascot-*.webp'],
        // Cache Supabase API responses so doctors can view their
        // shifts even with patchy hospital wifi / signal
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\/rest\/v1\/.*/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'supabase-api-cache',
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 // 24 hours
              },
              networkTimeoutSeconds: 5
            }
          }
        ]
      }
    })
  ],
  server: {
    port: 5173
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    globals: true,
    // supabase.js throws at import time if these are unset — dummy values
    // are enough since unit/component tests mock supabase calls rather than
    // hitting the network.
    env: {
      VITE_SUPABASE_URL: 'https://test.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key'
    }
  }
})
